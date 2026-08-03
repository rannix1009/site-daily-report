import re

path = 'c:/Users/USER/site-daily-report/components/HtmlWebViewForm.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

code = code.replace("import { WebView, WebViewMessageEvent } from 'react-native-webview';", "import WebView, { WebViewMessageEvent } from 'react-native-webview';")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

path2 = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path2, 'r', encoding='utf-8') as f:
    code2 = f.read()

code2 = code2.replace("import HtmlWebViewForm from './HtmlWebViewForm';", "import HtmlWebViewForm from '@/components/HtmlWebViewForm';")

with open(path2, 'w', encoding='utf-8') as f:
    f.write(code2)

print("Modifications done.")
