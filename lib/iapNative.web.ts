/** 網頁版沒有 Apple 訂閱：所有購買功能都回報「不支援」，介面會顯示「請在 iPhone 上訂閱」。 */
import type { ActiveSubscription, ProductSubscription, Purchase, PurchaseError } from 'expo-iap';

export type { ActiveSubscription, ProductSubscription, Purchase, PurchaseError };

export const iapSupported = false;

export enum ErrorCode {
  UserCancelled = 'user-cancelled',
  DeferredPayment = 'deferred-payment',
  Pending = 'pending',
}

const unsupported = async (): Promise<never> => {
  throw new Error('網頁版不能訂閱，請在 iPhone 上操作。');
};

type Subscription = { remove: () => void };
const noListener = (): Subscription => ({ remove: () => {} });

export const initConnection = async () => false;
export const fetchProducts = async (): Promise<ProductSubscription[]> => [];
export const getActiveSubscriptions = async (): Promise<ActiveSubscription[]> => [];
export const getTransactionJwsIOS = async () => null;
export const isEligibleForIntroOfferIOS = async () => false;
export const requestPurchase = unsupported;
export const finishTransaction = unsupported;
export const restorePurchases = unsupported;
export const deepLinkToSubscriptions = unsupported;
export const purchaseUpdatedListener = (listener: (purchase: Purchase) => void): Subscription => {
  void listener;
  return noListener();
};
export const purchaseErrorListener = (listener: (error: PurchaseError) => void): Subscription => {
  void listener;
  return noListener();
};
