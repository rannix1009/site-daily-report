/**
 * 專業版訂閱狀態。由 Apple（StoreKit）確認，結果存在手機裡，離線時沿用上次的結果。
 * 畫面用 useIsPro()；其他程式用 isPro()。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import {
  MANAGE_SUBSCRIPTIONS_URL, PRO_PRODUCT_IDS, PRO_PRODUCT_LIST, isProActive,
  type ProProductId, type ProSubscription,
} from '@/constants/pro-plan';
import * as iap from './iapNative';

const CACHE_KEY = '@site_pro_subscription_v1';
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

let state: ProSubscription = { status: 'unknown' };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(listener => listener());
}

function setState(next: ProSubscription) {
  state = next;
  emit();
  void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next)).catch(() => {});
}

export function readProSubscription(): ProSubscription {
  return state;
}

export function subscribeProSubscription(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function isPro(nowMs = Date.now()): boolean {
  return isProActive(state, nowMs);
}

export function useProSubscription(): ProSubscription {
  return useSyncExternalStore(subscribeProSubscription, readProSubscription, readProSubscription);
}

export function useIsPro(): boolean {
  return isProActive(useProSubscription(), Date.now());
}

/** 是否能在這支裝置上訂閱（只有 iPhone App 可以，網頁版不行） */
export const canPurchasePro = iap.iapSupported && Platform.OS === 'ios';

let connection: Promise<boolean> | null = null;

function connect(): Promise<boolean> {
  if (!canPurchasePro) return Promise.resolve(false);
  if (!connection) {
    connection = iap.initConnection()
      .then(ok => Boolean(ok))
      .catch(() => {
        connection = null;
        return false;
      });
  }
  return connection;
}

/** StoreKit 的日期有時是秒、有時是毫秒，統一成毫秒 */
function toMs(value: number | null | undefined): number | null {
  if (!value || !Number.isFinite(value)) return null;
  return value < 1e12 ? value * 1000 : value;
}

const proIds = new Set<string>(PRO_PRODUCT_LIST);

export type PurchaseOutcome = 'purchased' | 'cancelled' | 'pending' | 'failed';
let pendingPurchase: ((outcome: PurchaseOutcome) => void) | null = null;
let lastPurchaseError = '';

function settlePurchase(outcome: PurchaseOutcome) {
  const resolve = pendingPurchase;
  pendingPurchase = null;
  resolve?.(outcome);
}

export function lastPurchaseErrorMessage() {
  return lastPurchaseError;
}

async function handlePurchase(purchase: iap.Purchase) {
  if (!proIds.has(purchase.productId)) return;
  if (purchase.purchaseState === 'pending') {
    settlePurchase('pending');
    return;
  }
  try {
    await iap.finishTransaction({ purchase, isConsumable: false });
  } catch {
    // 沒有結束的交易下次開 App 會再送一次，不影響這次的結果
  }
  const expiresAt = toMs((purchase as { expirationDateIOS?: number | null }).expirationDateIOS);
  // 先依這筆購買開啟專業版，再跟 Apple 確認一次
  if (!expiresAt || expiresAt > Date.now()) {
    setState({ status: 'pro', productId: purchase.productId, expiresAt, checkedAt: Date.now() });
  }
  await refreshProSubscription();
  settlePurchase(isPro() ? 'purchased' : 'failed');
}

let started = false;
let lastRefresh = 0;

/** App 一打開就呼叫：讀出上次的結果，再跟 Apple 確認 */
export async function startSubscription() {
  if (started) return;
  started = true;
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    const saved = raw ? JSON.parse(raw) as ProSubscription : null;
    if (saved && (saved.status === 'pro' || saved.status === 'free')) {
      state = saved;
      emit();
    }
  } catch {
    // 讀不到就當作還沒確認
  }
  if (!(await connect())) {
    // 網頁版、或連不到 Apple：沒有確認過的就當作免費版
    if (state.status === 'unknown') setState({ status: 'free', checkedAt: Date.now() });
    return;
  }
  iap.purchaseUpdatedListener(purchase => { void handlePurchase(purchase); });
  iap.purchaseErrorListener(error => {
    lastPurchaseError = error.message || '';
    if (error.code === iap.ErrorCode.UserCancelled) settlePurchase('cancelled');
    else if (error.code === iap.ErrorCode.DeferredPayment || error.code === iap.ErrorCode.Pending) settlePurchase('pending');
    else settlePurchase('failed');
  });
  AppState.addEventListener('change', next => {
    if (next === 'active' && Date.now() - lastRefresh > REFRESH_INTERVAL_MS) void refreshProSubscription();
  });
  await refreshProSubscription();
}

/** 跟 Apple 確認目前有沒有有效的專業版訂閱；離線或失敗時維持上次的結果 */
export async function refreshProSubscription(): Promise<boolean> {
  if (!(await connect())) return isPro();
  try {
    const active = await iap.getActiveSubscriptions(PRO_PRODUCT_LIST);
    lastRefresh = Date.now();
    const current = active
      .filter(item => item.isActive && proIds.has(item.productId))
      .sort((a, b) => (toMs(b.expirationDateIOS) ?? Infinity) - (toMs(a.expirationDateIOS) ?? Infinity))[0];
    setState(current
      ? { status: 'pro', productId: current.productId, expiresAt: toMs(current.expirationDateIOS), checkedAt: lastRefresh }
      : { status: 'free', checkedAt: lastRefresh });
  } catch {
    // 沒有網路時沿用上次的結果；從來沒確認過就先當作免費版
    if (state.status === 'unknown') setState({ status: 'free' });
  }
  return isPro();
}

/** 只在已同意的 AI 請求取得當下的 StoreKit 簽章，不快取憑證。 */
export async function aiPurchaseProof(): Promise<string | null> {
  if (!canPurchasePro || !isPro()) return null;
  const sku = state.productId;
  if (sku && proIds.has(sku) && await connect()) {
    const proof = await iap.getTransactionJwsIOS(sku).catch(() => null);
    if (proof) return proof;
  }
  if (!(await refreshProSubscription())) return null;
  throw new Error('無法取得 Apple 訂閱憑證，請到「專業版」恢復購買後再試。');
}

export type ProOffer = {
  id: ProProductId;
  period: 'month' | 'year';
  /** Apple 提供的價格文字，例如「NT$130」 */
  displayPrice: string;
  price: number | null;
  /** 免費試用天數；沒有試用是 null */
  freeTrialDays: number | null;
};

const PERIOD_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };

/** 從 Apple 讀出訂閱方案的價格、試用天數，以及這個 Apple 帳號能不能免費試用 */
export async function loadProOffers(): Promise<{ offers: ProOffer[]; trialEligible: boolean }> {
  if (!(await connect())) return { offers: [], trialEligible: false };
  const products = ((await iap.fetchProducts({ skus: PRO_PRODUCT_LIST, type: 'subs' })) ?? []) as iap.ProductSubscription[];
  let groupId: string | null = null;
  const offers: ProOffer[] = [];
  for (const id of PRO_PRODUCT_LIST) {
    const product = products.find(item => item.id === id);
    if (!product || product.platform !== 'ios') continue;
    groupId = groupId ?? product.subscriptionInfoIOS?.subscriptionGroupId ?? null;
    const trial = product.introductoryPricePaymentModeIOS === 'free-trial';
    const periods = Number(product.introductoryPriceNumberOfPeriodsIOS) || 1;
    const unitDays = PERIOD_DAYS[product.introductoryPriceSubscriptionPeriodIOS ?? ''] ?? 0;
    offers.push({
      id,
      period: id === PRO_PRODUCT_IDS.yearly ? 'year' : 'month',
      displayPrice: product.displayPrice,
      price: typeof product.price === 'number' ? product.price : null,
      freeTrialDays: trial && unitDays ? periods * unitDays : null,
    });
  }
  let trialEligible = false;
  if (groupId) {
    try {
      trialEligible = Boolean(await iap.isEligibleForIntroOfferIOS(groupId));
    } catch {
      trialEligible = false;
    }
  }
  return { offers, trialEligible };
}

/** 打開 Apple 的付款畫面；結果是已購買、取消、等待核准（例如家人共享要家長同意）或失敗 */
export async function buyPro(productId: ProProductId): Promise<PurchaseOutcome> {
  if (!(await connect())) return 'failed';
  lastPurchaseError = '';
  settlePurchase('cancelled');
  return new Promise<PurchaseOutcome>(resolve => {
    pendingPurchase = resolve;
    iap.requestPurchase({ request: { apple: { sku: productId } }, type: 'subs' }).catch((error: unknown) => {
      if (pendingPurchase !== resolve) return;
      const code = (error as { code?: string } | null)?.code;
      lastPurchaseError = error instanceof Error ? error.message : '';
      settlePurchase(code === iap.ErrorCode.UserCancelled ? 'cancelled' : 'failed');
    });
  });
}

/** 「恢復購買」：換手機或重裝後，找回這個 Apple 帳號的訂閱 */
export async function restorePro(): Promise<boolean> {
  if (!(await connect())) return false;
  try {
    await iap.restorePurchases();
  } catch {
    // 繼續用下面的確認結果
  }
  return refreshProSubscription();
}

/** 打開 iPhone 的訂閱管理（取消、換方案） */
export async function openManageSubscriptions() {
  try {
    if (canPurchasePro) {
      await iap.deepLinkToSubscriptions();
      return;
    }
  } catch {
    // 改用網址打開
  }
  await Linking.openURL(MANAGE_SUBSCRIPTIONS_URL).catch(() => {});
}
