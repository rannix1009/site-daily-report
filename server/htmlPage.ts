/** Small helpers for the public pages served by API routes (privacy policy, support). */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function paragraphsHtml(items?: readonly string[]): string {
  return (items ?? []).map((text) => `<p>${escapeHtml(text)}</p>`).join('\n');
}

export function bulletsHtml(items?: readonly string[]): string {
  return items?.length ? `<ul>${items.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul>` : '';
}

/** A complete, script-free HTML page. `bodyHtml` must already be escaped. */
export function renderHtmlPage(title: string, bodyHtml: string): string {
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
  a { color: #2563eb; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${bodyHtml}
</body>
</html>`;
}

export function htmlResponse(html: string): Response {
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
