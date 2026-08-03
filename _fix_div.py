from pathlib import Path
import re

p = Path(r"C:\Users\USER\site-daily-report\assets\html\inspectionFormPrint.html")
html = p.read_text(encoding="utf-8")
idx = html.find("<script>")
print("before script repr:")
print(repr(html[idx - 150 : idx + 30]))
print("form-scroll open tags:", html.count('<div class="form-scroll">'))
print("container opens:", html.count('<div class="container">'))

# If form-scroll was opened but not closed before script, insert closing div
if '<div class="form-scroll">' in html:
    # Ensure pattern: </div> (container) then </div> (form-scroll) then script
    # Current might be only one closing
    before = html[:idx]
    after = html[idx:]
    # Count divs from form-scroll start to script
    start = html.find('<div class="form-scroll">')
    chunk = html[start:idx]
    opens = len(re.findall(r"<div\b", chunk))
    closes = chunk.count("</div>")
    print("form-scroll to script balance:", opens, closes, opens - closes)
    if opens - closes == 1:
        # insert one closing div before script
        html = before.rstrip() + "\n    </div>\n\n    " + after.lstrip()
        p.write_text(html, encoding="utf-8")
        print("Inserted missing </div>")
    elif opens == closes:
        print("Already balanced")
    else:
        print("Unexpected imbalance", opens - closes)

# recheck body balance
html = p.read_text(encoding="utf-8")
body = html[html.find("<body>") : html.find("</body>")]
opens = len(re.findall(r"<div\b", body))
closes = body.count("</div>")
print("body balance", opens, closes, opens - closes)

# regenerate assets
import runpy
runpy.run_path(r"C:\Users\USER\site-daily-report\gen_html_assets3.py")
