import {
  PRIVACY_APP_NAME,
  PRIVACY_POLICY_EFFECTIVE_DATE,
  PRIVACY_POLICY_INTRO,
  PRIVACY_POLICY_SECTIONS,
  privacyContactText,
} from '@/constants/privacy-policy';

/**
 * Public privacy policy page for App Store Connect:
 * https://<your EAS Hosting domain>/privacy-policy
 * Same text as the in-app screen (constants/privacy-policy.ts).
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderPrivacyPolicyHtml(): string {
  const paragraphs = (items?: string[]) =>
    (items ?? []).map((text) => `<p>${escapeHtml(text)}</p>`).join('\n');
  const bullets = (items?: string[]) =>
    items?.length ? `<ul>${items.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul>` : '';

  const sections = PRIVACY_POLICY_SECTIONS.map(
    (section) => `<section>
<h2>${escapeHtml(section.heading)}</h2>
${paragraphs(section.paragraphs)}
${bullets(section.bullets)}
${paragraphs(section.closing)}
</section>`,
  ).join('\n');

  const title = `${PRIVACY_APP_NAME} 隱私權政策`;
  return `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: -apple-system, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif;
    max-width: 720px; margin: 0 auto; padding: 32px 20px 64px; line-height: 1.75; }
  h1 { font-size: 1.6rem; margin-bottom: 4px; }
  h2 { font-size: 1.1rem; margin-top: 2rem; }
  .meta { opacity: 0.7; margin-top: 0; }
  li { margin-bottom: 0.35rem; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p class="meta">生效日期：${escapeHtml(PRIVACY_POLICY_EFFECTIVE_DATE)}</p>
<p>${escapeHtml(PRIVACY_POLICY_INTRO)}</p>
${sections}
<section>
<h2>十、聯絡我們</h2>
<p>${escapeHtml(privacyContactText())}</p>
</section>
</body>
</html>`;
}

export function GET() {
  return new Response(renderPrivacyPolicyHtml(), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
