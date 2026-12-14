import { PRIVACY_APP_NAME } from '@/constants/privacy-policy';
import { SUPPORT_EMAIL, SUPPORT_FAQ, SUPPORT_INTRO } from '@/constants/support';
import { escapeHtml, htmlResponse, paragraphsHtml, renderHtmlPage } from '@/server/htmlPage';

/**
 * Public support page for the App Store Connect "Support URL":
 * https://<your EAS Hosting domain>/support
 */
export function renderSupportHtml(): string {
  const email = escapeHtml(SUPPORT_EMAIL);
  const faq = SUPPORT_FAQ.map(
    (item) => `<section>
<h2>${escapeHtml(item.question)}</h2>
${paragraphsHtml(item.answer)}
</section>`,
  ).join('\n');

  return renderHtmlPage(
    `${PRIVACY_APP_NAME} 支援`,
    `<p>${escapeHtml(SUPPORT_INTRO)}</p>
<section>
<h2>聯絡我們</h2>
<p>電子郵件：<a href="mailto:${email}">${email}</a></p>
<p>來信時請附上 iPhone 型號、iOS 版本，以及問題發生的畫面或步驟，方便我們協助。</p>
</section>
<h2 style="margin-top:2.5rem">常見問題</h2>
${faq}
<section>
<h2>隱私權政策</h2>
<p><a href="/privacy-policy">查看「${escapeHtml(PRIVACY_APP_NAME)}」隱私權政策</a></p>
</section>`,
  );
}

export function GET() {
  return htmlResponse(renderSupportHtml());
}
