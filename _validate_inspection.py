from pathlib import Path
import re

html = Path(r"C:\Users\USER\site-daily-report\assets\html\inspectionFormPrint.html").read_text(
    encoding="utf-8"
)
start = html.find('class="form-scroll"')
end = html.find("<script>")
chunk = html[start:end]
opens = len(re.findall(r"<div\b", chunk))
closes = chunk.count("</div>")
print("form-scroll..script div open/close", opens, closes, "delta", opens - closes)

print("num white bug still present?", bool(re.search(r"\.num-input\s*\{[^}]*color:\s*white", html)))
print("num-text present?", "var(--num-text)" in html)
print("axis-block count", html.count("axis-block"))
print("檢查位置預覽?", "檢查位置預覽" in html)
print("tabs 2x2?", "grid-template-columns: 1fr 1fr" in html)

# Overall body div balance from body to /body
body = html[html.find("<body>") : html.find("</body>")]
print("body div open/close", len(re.findall(r"<div\b", body)), body.count("</div>"), "delta", len(re.findall(r"<div\b", body)) - body.count("</div>"))

# Show control panel snippet
i = html.find('<div class="control-panel">')
print("--- control panel start ---")
print(html[i : i + 700])
print("--- around form-scroll ---")
j = html.find("form-scroll")
print(html[j - 80 : j + 200])
print("--- before script ---")
print(html[end - 200 : end + 40])

# htmlAssets contains updated inspection?
assets = Path(r"C:\Users\USER\site-daily-report\lib\htmlAssets.ts").read_text(encoding="utf-8")
# decode first few hundred of inspection
m = re.search(r"const _inspectionFormPrintHtml_b64 = '([^']+)'", assets)
import base64

decoded = base64.b64decode(m.group(1)).decode("utf-8")
print("assets has axis-block?", "axis-block" in decoded)
print("assets has 檢查位置預覽?", "檢查位置預覽" in decoded)
print("assets len", len(decoded))
