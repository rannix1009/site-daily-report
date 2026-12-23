import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import {
  AppStoreServerAPIClient, Environment, SignedDataVerifier, Status,
  VerificationException, VerificationStatus, type JWSTransactionDecodedPayload,
} from '@apple/app-store-server-library';
import { PRO_PRODUCT_LIST } from '../constants/pro-plan';

const bundle = 'com.curtainwall.sitedailyreport2026';
const appId = 6803694520;
// Public trust anchor from https://www.apple.com/certificateauthority/AppleRootCA-G3.cer
const rootG3 = 'MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==';
const products = new Set<string>(PRO_PRODUCT_LIST);

function isOurProduct(tx: JWSTransactionDecodedPayload, env: Environment) {
  return tx.bundleId === bundle && tx.environment === env && products.has(tx.productId ?? '')
    && !tx.isUpgraded && tx.revocationDate == null && !!tx.transactionId && !!tx.originalTransactionId;
}

async function verify(jws: string): Promise<string | null> {
  const key = process.env.APPLE_IAP_PRIVATE_KEY?.trim().replace(/\\n/g, '\n');
  const kid = process.env.APPLE_IAP_KEY_ID?.trim();
  const issuer = process.env.APPLE_IAP_ISSUER_ID?.trim();
  if (!key || !kid || !issuer) throw new Error('Missing Apple configuration');

  // Never select Xcode or LocalTesting based on untrusted claims. Only retry a
  // verified environment mismatch when Sandbox was explicitly enabled.
  let env = Environment.PRODUCTION;
  const verifierFor = (target: Environment) =>
    new SignedDataVerifier([Buffer.from(rootG3, 'base64')], false, target, bundle, appId);
  let verifier = verifierFor(env);
  let proof: JWSTransactionDecodedPayload;
  try {
    proof = await verifier.verifyAndDecodeTransaction(jws);
  } catch (e) {
    if (!(e instanceof VerificationException) || e.status !== VerificationStatus.INVALID_ENVIRONMENT
      || process.env.APPLE_IAP_ALLOW_SANDBOX !== 'true') throw e;
    env = Environment.SANDBOX;
    verifier = verifierFor(env);
    proof = await verifier.verifyAndDecodeTransaction(jws);
  }
  if (!isOurProduct(proof, env) || !/^\d{1,32}$/.test(proof.transactionId!)) return null;

  // A signed transaction alone does not reflect subsequent refunds or revocation.
  const api = new AppStoreServerAPIClient(key, kid, issuer, bundle, env);
  const live = await api.getAllSubscriptionStatuses(proof.transactionId!);
  if (live.bundleId !== bundle || live.environment !== env
    || (env === Environment.PRODUCTION && live.appAppleId !== appId)) return null;
  for (const group of live.data ?? []) {
    for (const item of group.lastTransactions ?? []) {
      if (item.originalTransactionId !== proof.originalTransactionId || !item.signedTransactionInfo
        || (item.status !== Status.ACTIVE && item.status !== Status.BILLING_GRACE_PERIOD)) continue;
      const current = await verifier.verifyAndDecodeTransaction(item.signedTransactionInfo);
      if (!isOurProduct(current, env) || current.originalTransactionId !== proof.originalTransactionId
        || current.transactionId !== proof.transactionId || current.productId !== proof.productId) continue;
      if (item.status === Status.BILLING_GRACE_PERIOD) {
        if (!item.signedRenewalInfo) continue;
        const renewal = await verifier.verifyAndDecodeRenewalInfo(item.signedRenewalInfo);
        if (renewal.originalTransactionId !== proof.originalTransactionId
          || !(Number(renewal.gracePeriodExpiresDate) > Date.now())) continue;
      } else if (!(Number(current.expiresDate) > Date.now())) continue;
      return 'sub-' + createHash('sha256').update([env, bundle, current.originalTransactionId].join(':')).digest('hex');
    }
  }
  return null;
}

// No receipt = free. Rejected receipt = ask the app to refresh. A service
// failure must never silently consume a paying customer's free allowance.
export async function appleEntitlement(request: Request): Promise<string | null | 'invalid'> {
  const proof = request.headers.get('X-Site-Transaction');
  if (proof === null) return null;
  if (proof.length > 16384 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(proof)) return 'invalid';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([verify(proof), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Apple verification timeout')), 9500);
    })]);
    return result ?? 'invalid';
  } catch (e) {
    if (e instanceof VerificationException && e.status !== VerificationStatus.RETRYABLE_VERIFICATION_FAILURE) return 'invalid';
    throw new Error('Apple subscription service unavailable');
  } finally {
    clearTimeout(timer);
  }
}
