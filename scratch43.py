import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

css_addition = '''
        @media screen and (max-width: 768px) {
            body { padding-bottom: 30px; }
            .control-panel { margin: 10px; padding: 15px 12px; width: calc(100% - 20px); border-radius: 12px; }
            .panel-header { flex-direction: column; align-items: flex-start; gap: 12px; }
            .header-actions { flex-wrap: wrap; justify-content: flex-start; gap: 8px; width: 100%; }
            .header-actions .btn { font-size: 13px; padding: 6px 12px; height: 34px !important; margin-top: 0 !important; flex: 1; min-width: 100px; text-align: center; }
            .form-row { flex-direction: column; align-items: stretch; gap: 12px; }
            .form-group, .form-group.small, .form-group.large { flex: none; width: 100%; min-width: unset; }
            .form-group label { font-size: 14px; margin-bottom: 4px; }
            .btn-primary { height: 44px; margin-top: 5px; }
            .item-row { flex-direction: column; align-items: stretch; gap: 10px; padding: 12px 10px; position: relative; }
            .item-row > div:first-child { position: absolute; top: 12px; left: 10px; width: auto !important; font-size: 16px !important; }
            .item-row > div:nth-child(2), .item-row > div:nth-child(3) { margin-left: 25px; }
            .item-row > div:last-child { display: flex; justify-content: flex-end; margin-top: 5px; }
            .item-row > div[style*="flex: 1"], .item-row > div[style*="flex: 2"] { flex: none !important; width: auto !important; }
            .preview-container { overflow-x: auto; -webkit-overflow-scrolling: touch; justify-content: flex-start; padding: 10px; }
            .page { transform: scale(0.65); transform-origin: top left; margin-bottom: -45%; box-shadow: 0 0 10px rgba(0,0,0,0.3); }
        }
    </style>
'''

code = code.replace('    </style>', css_addition)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
