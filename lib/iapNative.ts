/**
 * App 內購買（Apple 訂閱）的原生模組。網頁版用 iapNative.web.ts（沒有購買功能）。
 * 只在這裡 import expo-iap，其他地方都透過 lib/subscription.ts 使用。
 */
export {
  ErrorCode,
  deepLinkToSubscriptions,
  fetchProducts,
  finishTransaction,
  getActiveSubscriptions,
  getTransactionJwsIOS,
  initConnection,
  isEligibleForIntroOfferIOS,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  restorePurchases,
} from 'expo-iap';
export type { ActiveSubscription, ProductSubscription, Purchase, PurchaseError } from 'expo-iap';

export const iapSupported = true;
