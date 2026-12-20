/**
 * AI 失敗時給使用者看的說明：不出現 OpenAI、Proxy、金鑰這些技術名詞，只說發生什麼事、可以怎麼做。
 * 首頁 AI 總機、自訂表單、現場翻譯、AI 週報共用。
 */
export function explainAiError(error: unknown): string {
  const message = String((error as { message?: unknown } | null)?.message || error || '');
  const lower = message.toLowerCase();
  if (
    lower.includes('proxy_not_configured')
    || lower.includes('proxy_url_not_configured')
    || lower.includes('openai_api_key')
    || lower.includes('api key')
    || /\b401\b/.test(lower)
  ) {
    return 'AI 服務暫時連不上，請稍後再試。';
  }
  if (/\b429\b/.test(lower) || lower.includes('quota')) {
    return 'AI 服務現在太忙，請等一下再試。';
  }
  if (/\b413\b/.test(lower) || lower.includes('too large')) {
    return '錄音檔太大，請縮短內容後分次輸入。';
  }
  if (lower.includes('multipart') || lower.includes('audio file')) {
    return '錄音檔格式不正確，請重新錄音。';
  }
  if (/\b504\b/.test(lower) || lower.includes('timed out') || lower.includes('timeout')) {
    return 'AI 服務回應太慢，請稍後再試。';
  }
  if (lower.includes('network request failed') || lower.includes('failed to fetch') || lower.includes('network error')) {
    return '網路連線失敗，請確認手機有網路。';
  }
  // 已經是中文說明的錯誤（例如「沒有產生錄音檔」）直接顯示
  if (/[\u3400-\u9fff]/u.test(message)) return message.slice(0, 200);
  return `沒有完成，請再試一次。${message ? `\n（${message.slice(0, 160)}）` : ''}`;
}
