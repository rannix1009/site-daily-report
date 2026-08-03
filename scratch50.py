import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

with open('c:/Users/USER/site-daily-report/logo_base64.txt', 'r', encoding='utf-8') as f:
    logo_base64 = f.read().strip()

# Add the constant right before buildEntryExitFormHtml
logo_const = f"const ENTRY_EXIT_LOGO_BASE64 = '{logo_base64}';\n\nconst buildEntryExitFormHtml"
code = code.replace("const buildEntryExitFormHtml", logo_const)

# Modify the body of buildEntryExitFormHtml to include the header
old_body_html = '''      </head>
      <body>
        '''

new_body_html = '''      </head>
      <body>
        <div style="display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1.5px solid #000; padding-bottom: 3px; margin-bottom: 6px;">
          <div style="font-size: 11px; line-height: 1.3;">
            <div style="letter-spacing: 1px;">臺北市西區門戶計畫臺北車站特定專用區</div>
            <div style="letter-spacing: 1px;">C1/D1(東半街廓)土地開發案新建工程</div>
          </div>
          <div>
            <img src="" style="height: 18px; width: auto;" />
          </div>
        </div>
        '''

code = code.replace(old_body_html, new_body_html)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
