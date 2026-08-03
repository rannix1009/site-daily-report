import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Add CSS
css_old = ".textarea-wrapper textarea::placeholder { color: #665040; }"
css_new = ".textarea-wrapper textarea::placeholder { color: #665040; }\n        .clear-btn { background: transparent; border: none; color: #a06b35; font-size: 18px; cursor: pointer; padding: 0 4px; margin-left: 4px; display: flex; align-items: center; justify-content: center; height: 100%; }\n        .clear-btn:active { opacity: 0.5; }"
code = code.replace(css_old, css_new)

# 2. Add Clear All Button
header_actions_old = '''            <div class="header-actions">
                <button class="btn btn-warning" onclick="document.getElementById('batch-upload').click()">批次匯入照片</button>'''
header_actions_new = '''            <div class="header-actions">
                <button class="btn btn-warning" onclick="clearAllInputs()" style="background-color: #9c3328;">清除全部</button>
                <button class="btn btn-warning" onclick="document.getElementById('batch-upload').click()">批次匯入照片</button>'''
code = code.replace(header_actions_old, header_actions_new)

# 3. Add clear buttons to textareas
reporter_old = '''<div class="form-group"><label>填表人</label><div class="textarea-wrapper small-wrapper"><textarea id="control-reporter" rows="1" oninput="autoExpand(this); updateHeaderMeta()">未填寫</textarea></div></div>'''
reporter_new = '''<div class="form-group"><label>填表人</label><div class="textarea-wrapper small-wrapper"><textarea id="control-reporter" rows="1" oninput="autoExpand(this); updateHeaderMeta()">未填寫</textarea><button class="clear-btn" onclick="clearInput('control-reporter')">×</button></div></div>'''
code = code.replace(reporter_old, reporter_new)

date_old = '''<div class="form-group"><label>日期</label><div class="textarea-wrapper small-wrapper"><textarea id="control-date" rows="1" oninput="autoExpand(this); updateHeaderMeta()">2026 年 08 月 02 日</textarea></div></div>'''
date_new = '''<div class="form-group"><label>日期</label><div class="textarea-wrapper small-wrapper"><textarea id="control-date" rows="1" oninput="autoExpand(this); updateHeaderMeta()">2026 年 08 月 02 日</textarea><button class="clear-btn" onclick="clearInput('control-date')">×</button></div></div>'''
code = code.replace(date_old, date_new)

work_old = '''<div class="form-group"><label>工作內容</label><div class="textarea-wrapper"><textarea id="new-work" rows="1" oninput="autoExpand(this)"></textarea></div></div>'''
work_new = '''<div class="form-group"><label>工作內容</label><div class="textarea-wrapper"><textarea id="new-work" rows="1" oninput="autoExpand(this)"></textarea><button class="clear-btn" onclick="clearInput('new-work')">×</button></div></div>'''
code = code.replace(work_old, work_new)

desc_old = '''<div class="form-group large"><label>說明</label><div class="textarea-wrapper"><textarea id="new-desc" rows="1" oninput="autoExpand(this)"></textarea></div></div>'''
desc_new = '''<div class="form-group large"><label>說明</label><div class="textarea-wrapper"><textarea id="new-desc" rows="1" oninput="autoExpand(this)"></textarea><button class="clear-btn" onclick="clearInput('new-desc')">×</button></div></div>'''
code = code.replace(desc_old, desc_new)

# 4. Add JS functions
script_old = '''    <script>
        let reportData = {'''
script_new = '''    <script>
        function clearInput(id) {
            const el = document.getElementById(id);
            if (el) {
                el.value = '';
                autoExpand(el);
                if (id === 'control-reporter' || id === 'control-date') {
                    updateHeaderMeta();
                }
            }
        }
        function clearAllInputs() {
            clearInput('control-reporter');
            clearInput('control-date');
            clearInput('new-work');
            clearInput('new-desc');
        }
        let reportData = {'''
code = code.replace(script_old, script_new)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
