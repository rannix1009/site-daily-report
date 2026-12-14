import {
  PRIVACY_APP_NAME,
  PRIVACY_POLICY_EFFECTIVE_DATE,
  PRIVACY_POLICY_INTRO,
  PRIVACY_POLICY_SECTIONS,
  privacyContactText,
} from '@/constants/privacy-policy';
import { bulletsHtml, escapeHtml, htmlResponse, paragraphsHtml, renderHtmlPage } from '@/server/htmlPage';

/**
 * Public privacy policy page for App Store Connect:
 * https://<your EAS Hosting domain>/privacy-policy
 * Same text as the in-app screen (constants/privacy-policy.ts).
 */
export function renderPrivacyPolicyHtml(): string {
  const sections = PRIVACY_POLICY_SECTIONS.map(
    (section) => `<section>
<h2>${escapeHtml(section.heading)}</h2>
${paragraphsHtml(section.paragraphs)}
${bulletsHtml(section.bullets)}
${paragraphsHtml(section.closing)}
</section>`,
  ).join('\n');

  return renderHtmlPage(
    `${PRIVACY_APP_NAME} 隱私權政策`,
    `<p class="meta">生效日期：${escapeHtml(PRIVACY_POLICY_EFFECTIVE_DATE)}</p>
<p>${escapeHtml(PRIVACY_POLICY_INTRO)}</p>
${sections}
<section>
<h2>十、聯絡我們</h2>
<p>${escapeHtml(privacyContactText())}</p>
</section>`,
  );
}

export function GET() {
  return htmlResponse(renderPrivacyPolicyHtml());
}
