import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# We need to replace the buildEntryExitFormHtml block.
# We will use regex to find the block.
# The block starts with "const buildEntryExitFormHtml = (data: EntryExitFormData) => {"
# and ends with "const ENTRY_EXIT_GATE_PRESETS = ['C1', 'D1', '大車', '小車'];"

start_marker = "const buildEntryExitFormHtml = (data: EntryExitFormData) => {"
end_marker = "const ENTRY_EXIT_GATE_PRESETS = ['C1', 'D1', '大車', '小車'];"

idx1 = code.find(start_marker)
idx2 = code.find(end_marker)

if idx1 == -1 or idx2 == -1:
    print("Failed to find markers")
    exit(1)

new_func = """const buildEntryExitFormHtml = (data: EntryExitFormData) => {
    const tableBlock = `
      <table>
        <tr>
          <td class="label-cell">申請單位</td>
          <td class="value-cell">${escapeHtml(data.unit)}</td>
          <td class="label-cell">車號</td>
          <td class="value-cell">${escapeHtml(data.vehicleNo)}</td>
        </tr>
        <tr>
          <td class="label-cell">日期、時間</td>
          <td colspan="3" class="value-cell">${escapeHtml(data.dateTimeRange)}</td>
        </tr>
        <tr>
          <td class="label-cell" rowspan="2">名稱</td>
          <td class="value-cell" rowspan="2">${escapeHtml(data.itemName)}</td>
          <td class="label-cell">進場大門</td>
          <td class="value-cell">${escapeHtml(data.inGate)}</td>
        </tr>
        <tr>
          <td class="label-cell">出場大門</td>
          <td class="value-cell">${escapeHtml(data.outGate)}</td>
        </tr>
        <tr>
          <td class="label-cell">數量</td>
          <td class="value-cell">${escapeHtml(data.quantity)}</td>
          <td class="label-cell" rowspan="2">申請人簽名</td>
          <td class="value-cell sign-cell" rowspan="2">${escapeHtml(data.applicant)}</td>
        </tr>
        <tr>
          <td colspan="2" class="center-text">□ 下至 B3F 以下樓層，車輛限高 2.1M</td>
        </tr>
        <tr>
          <td class="label-cell">存放位置</td>
          <td class="value-cell">${escapeHtml(data.storageLocation)}</td>
          <td class="label-cell">TBJ 工程師簽核</td>
          <td class="value-cell sign-cell">&nbsp;</td>
        </tr>
        <tr>
          <td class="notice-cell" colspan="3">
            夜間進、出場請先知會警衛人員以免造成不便。<br>
            物料進、出場時請遵守安全衛生事項。<br>
            進、出場物料請依規定位置，否則依規定逕行代工清理。<br>
            出場時請務必清洗輪胎以免造成路面污染。
          </td>
          <td class="vtop">安品環部：</td>
        </tr>
      </table>
    `;
  
    const copyBlock = (copyLabel: string) => `
      <div class="copy">
        <p class="title">【材料】【機具】進、出場申請單</p>
        ${tableBlock}
        <p class="copy-label">${escapeHtml(copyLabel)}</p>
      </div>
    `;
  
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          @page { size: A4; margin: 10mm; }
          * { box-sizing: border-box; }
          body {
            font-family: "DFKai-SB", "BiauKai", "標楷體", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif;
            font-size: 13px;
            color: #000;
            margin: 0;
            background: #fff;
          }
          .header-container {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            margin-bottom: 2px;
          }
          .header-left {
            font-size: 13px;
            line-height: 1.3;
            border-bottom: 1px solid #000;
            padding-bottom: 2px;
            margin-bottom: 5px;
          }
          .header-left div {
            letter-spacing: 1px;
          }
          .copy { padding: 0 0 5px; page-break-inside: avoid; }
          .title {
            text-align: left;
            font-size: 16px;
            font-weight: bold;
            letter-spacing: 1px;
            margin: 0 0 4px 5px;
          }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          td {
            border: 1px solid #000;
            padding: 4px 6px;
            vertical-align: middle;
            font-size: 13px;
            line-height: 1.3;
          }
          .label-cell { text-align: left; width: 18%; }
          .value-cell { text-align: center; width: 32%; }
          .center-text { text-align: center; }
          .vtop { vertical-align: top; }
          .notice-cell { font-size: 12px; line-height: 1.5; text-align: left; padding: 4px 8px; vertical-align: top; }
          .sign-cell { height: 32px; }
          .cut-line {
            border-top: 1px solid #000;
            margin: 8px 0;
          }
          .copy-label {
            text-align: left;
            font-size: 13px;
            margin: 4px 0 0 5px;
          }
          .footer-text {
            text-align: center;
            font-size: 15px;
            font-weight: bold;
            margin-top: 20px;
          }
    
          @media screen and (max-width: 768px) {
              body { padding: 10mm; padding-bottom: 30px; }
              .preview-container { overflow: hidden; padding: 10px; display: block; position: relative; }
              .page { transform-origin: top left; box-shadow: 0 0 10px rgba(0,0,0,0.3); }
          }
        </style>
      </head>
      <body>
        <div class="header-container">
          <div class="header-left">
            <div>臺北市西區門戶計畫臺北車站特定專用區</div>
            <div>C1/D1(東半街廓)土地開發案新建工程</div>
          </div>
          <div>
            <img src="${ENTRY_EXIT_LOGO_BASE64}" style="height: 32px; width: auto;" />
          </div>
        </div>
        
        ${copyBlock('第一聯：警衛室存查')}
        <div class="cut-line"></div>
        ${copyBlock('第二聯：承包商存查')}
        <div class="cut-line"></div>
        ${copyBlock('第三聯：安品環部存查')}
        
        <div class="footer-text">表2-14 【材料】【機具】進、出場申請單</div>
      </body>
      </html>
    `;
  };

"""

with open('c:/Users/USER/site-daily-report/new_logo_base64.txt', 'r', encoding='utf-8') as f:
    new_logo = f.read().strip()

# Now we also want to replace ENTRY_EXIT_LOGO_BASE64
# Find ENTRY_EXIT_LOGO_BASE64
logo_start = code.find("const ENTRY_EXIT_LOGO_BASE64 = '")
if logo_start != -1:
    logo_end = code.find("';", logo_start) + 2
    code = code[:logo_start] + "const ENTRY_EXIT_LOGO_BASE64 = '" + new_logo + "';" + code[logo_end:]

# Now replace the function
idx1 = code.find(start_marker)
idx2 = code.find(end_marker)
code = code[:idx1] + new_func + code[idx2:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Replacement complete.")
