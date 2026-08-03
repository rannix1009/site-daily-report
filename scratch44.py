import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

old_css = '.page { transform: scale(0.65); transform-origin: top left; margin-bottom: -45%; box-shadow: 0 0 10px rgba(0,0,0,0.3); }'
new_css = '.page { transform-origin: top left; box-shadow: 0 0 10px rgba(0,0,0,0.3); }'
code = code.replace(old_css, new_css)

old_preview = '.preview-container { overflow-x: auto; -webkit-overflow-scrolling: touch; justify-content: flex-start; padding: 10px; }'
new_preview = '.preview-container { overflow: hidden; padding: 10px; display: block; position: relative; }'
code = code.replace(old_preview, new_preview)

# Add the JS logic to the script blocks
js_addition = '''
        function adjustPreviewScale() {
            const page = document.getElementById('print-page');
            const container = document.querySelector('.preview-container');
            if (page && container && window.innerWidth <= 768) {
                const containerWidth = window.innerWidth - 20;
                const scale = containerWidth / 794; // 210mm ~ 794px
                page.style.transform = 'scale(' + scale + ')';
                const scaledHeight = 1122 * scale; // 297mm ~ 1122px
                container.style.height = scaledHeight + 20 + 'px';
            } else if (page && container) {
                page.style.transform = 'none';
                container.style.height = 'auto';
            }
        }
        window.addEventListener('resize', adjustPreviewScale);
        window.addEventListener('DOMContentLoaded', adjustPreviewScale);
        // Also call it initially in case DOMContentLoaded already fired
        setTimeout(adjustPreviewScale, 100);
        let reportData = {'''

code = code.replace('        let reportData = {', js_addition)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
