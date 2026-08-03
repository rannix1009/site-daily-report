import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace renderEditorList
old_render = '''        function renderEditorList() {
            const container = document.getElementById('items-list-container');
            container.innerHTML = '';
            reportData.rows.forEach((row, index) => {
                const rowDiv = document.createElement('div');
                rowDiv.className = 'item-row';
                rowDiv.innerHTML = '<div style="width: 40px; font-weight: bold; text-align: center; font-size: 18px; color: var(--primary-color);">' + (index + 1) + '</div><div style="flex: 1;"><div class="textarea-wrapper"><textarea rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'work\\', this.value)" placeholder="工作內容">' + escapeHtml(row.work) + '</textarea></div></div><div style="flex: 2;"><div class="textarea-wrapper"><textarea rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'desc\\', this.value)" placeholder="說明">' + escapeHtml(row.desc) + '</textarea></div></div><div><button class="btn btn-danger" onclick="deleteRow(' + row.id + ')">🗑️ 刪除</button></div>';
                container.appendChild(rowDiv);
            });
            triggerAutoExpandAll();
        }'''
new_render = '''        function clearRowInput(id, field) {
            const elId = 'row-' + id + '-' + field;
            const el = document.getElementById(elId);
            if (el) {
                el.value = '';
                autoExpand(el);
                updateRowField(id, field, '');
            }
        }
        function renderEditorList() {
            const container = document.getElementById('items-list-container');
            container.innerHTML = '';
            reportData.rows.forEach((row, index) => {
                const rowDiv = document.createElement('div');
                rowDiv.className = 'item-row';
                rowDiv.innerHTML = '<div style="width: 40px; font-weight: bold; text-align: center; font-size: 18px; color: var(--primary-color);">' + (index + 1) + '</div><div style="flex: 1;"><div class="textarea-wrapper"><textarea id="row-' + row.id + '-work" rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'work\\', this.value)" placeholder="工作內容">' + escapeHtml(row.work) + '</textarea><button class="clear-btn" onclick="clearRowInput(' + row.id + ', \\'work\\')">×</button></div></div><div style="flex: 2;"><div class="textarea-wrapper"><textarea id="row-' + row.id + '-desc" rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'desc\\', this.value)" placeholder="說明">' + escapeHtml(row.desc) + '</textarea><button class="clear-btn" onclick="clearRowInput(' + row.id + ', \\'desc\\')">×</button></div></div><div><button class="btn btn-danger" onclick="deleteRow(' + row.id + ')">🗑️ 刪除</button></div>';
                container.appendChild(rowDiv);
            });
            triggerAutoExpandAll();
        }'''
code = code.replace(old_render, new_render)

# Now, we also need to clear these row inputs when "clearAllInputs" is clicked
old_clear_all = '''        function clearAllInputs() {
            clearInput('control-reporter');
            clearInput('control-date');
            clearInput('new-work');
            clearInput('new-desc');
        }'''
new_clear_all = '''        function clearAllInputs() {
            clearInput('control-reporter');
            clearInput('control-date');
            clearInput('new-work');
            clearInput('new-desc');
            reportData.rows.forEach(row => {
                clearRowInput(row.id, 'work');
                clearRowInput(row.id, 'desc');
            });
        }'''
code = code.replace(old_clear_all, new_clear_all)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
