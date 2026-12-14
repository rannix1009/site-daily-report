# 舊版 HTML 表單（已停用）

這些檔案原本由「各項表單」分頁透過 `HtmlWebViewForm` 開啟：

- `inspectionFormPrint.html`：各項查驗表格列印
- `measurementPhotoLayout.html`：測量查驗照片排版
- `coordElevTableGen.html`：座標／高程表格生成

新版 UI 的 `app/(tabs)/forms.tsx` 已不再引用它們，所以從 App 目錄移到這裡保存，不會被打包進 App。
`lib/htmlAssets.ts` 是這三份 HTML 的 base64 副本，同樣沒有被使用。

注意：`measurementPhotoLayout.html` 會從網路載入 Tailwind CDN 與 cdnjs 的 xlsx。若要重新啟用，請先改成內建的 CSS 與 `assets/html/sheetjs-0.20.3.txt`，否則工地沒有網路時會無法使用。
