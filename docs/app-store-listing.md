# 工地管理：App Store 上架資料

這份文件對照 App Store Connect（appstoreconnect.apple.com）裡要填的欄位。

- 灰色框裡的文字可以直接複製貼上。
- 「要你自己填」的地方，請換成你自己的資料。
- 隱私和年齡分級的答案，是照 App 目前實際做的事情整理的。之後如果功能改了（例如加了雲端同步、帳號登入、廣告），要回來更新。
- 台灣目標方案為月訂 NT$150、年訂 NT$1,290。兩項同群組，符合 Apple 資格者可免費試用兩週，每群組限一次。實際商品、價位與試用狀態以 App Store Connect 為準。訂閱的設定在第二節。

---

## 一、App 資訊

位置：左邊選單「一般資訊」→「App 資訊」。

### 名稱（最多 30 個字）
Apple ID 為 6803694520，後台 App 選單目前顯示 site-daily-report。送審前確認「工地管理」名稱已儲存。如名稱已被使用，可改用下列備用名稱。

```
工地管理－施工日報與現場回報
```

### 副標題（最多 30 個字）

```
施工日報、相機回報、AI 語音紀錄
```

### 類別
- 主要類別：**商務**
- 次要類別：**生產力工具**

### 內容版權
- 問「你的 App 是否包含、顯示或存取第三方內容？」→ 選 **是**。App 會顯示挪威氣象局（MET Norway）的天氣資料。
- 接著問「你是否擁有必要的權利？」→ 選 **是**。挪威氣象局的資料採用 CC BY 4.0 授權，App 已經在天氣卡片上標示來源。

### 年齡分級
點「編輯」，照第四節回答。

### 主要語言
後台目前為英文（美國）。送審前請新增並核對繁體中文本地化，若要以繁體中文為主要語言，另在 App 資訊確認。

---

## 二、定價與供應狀況

位置：左邊選單「定價與供應狀況」。

- 價格：**免費**（USD 0）。下載免費，專業版用訂閱收費（下面的「訂閱」）。
- 供應地區：建議**先只勾「台灣」**。如果勾了歐盟國家，Apple 會要求在 App Store 公開你的地址和電話。

### 收款前要先完成（不然訂閱不能賣）
位置：App Store Connect 首頁 →「商務」（Business）。
1. **付費 App 協議**（Paid Apps Agreement）：按「檢視並同意條款」。
2. **稅務表格**（Tax Forms）：填美國稅務問卷 W-8BEN（台灣個人開發者通常填這份，照問卷回答即可）。
3. **銀行帳戶**（Bank Account）：填收款的台灣銀行帳戶。帳戶英文名稱要和存摺上的一樣。
4. 狀態變成「有效」（Active）後才能賣訂閱。
5. 建議另外申請 **小型企業計畫**（App Store Small Business Program）：developer.apple.com/app-store/small-business-program/ 。一年收入 100 萬美元以下，Apple 抽成會比較低。

### 訂閱（App 內購買項目）
位置：左邊選單「營利」→「訂閱項目」（Subscriptions）。

**1. 沿用現有訂閱群組**（22729509），名稱為

```
工地管理 專業版
```

群組的「App Store 在地化」→ 繁體中文，顯示名稱填「工地管理 專業版」。

**2. 已有兩項訂閱，狀態為「準備提交」。月訂 6849762877、年訂 6849763317 的產品 ID 與台灣初始價格均已核對，不要重建。** 現有等級為月訂 1、年訂 2，若兩方案權益相同，請核對是否要改成相同等級。

| | 參考名稱（只有你看得到） | 產品 ID | 訂閱期間 | 價格（台灣） |
|---|---|---|---|---|
| 月訂 | Pro Monthly | `com.curtainwall.sitedailyreport2026.pro.monthly` | 1 個月 | NT$150 |
| 年訂 | Pro Yearly | `com.curtainwall.sitedailyreport2026.pro.yearly` | 1 年 | NT$1,290 |

**3. 送審前核對現有訂閱項目**
- 保留台灣 NT$150（年訂 NT$1,290）與其他地區的既有價格。
- App 的發行範圍與訂閱的供應地區應分別核對。只修改台灣試賣優惠時，請勿移除其他地區的訂閱供應。
- App Store 在地化（繁體中文）：

月訂：
```
顯示名稱：專業版（月訂）
描述：不限模板與照片，AI 每週最多 150 次，另有月用量限制
```

年訂：
```
顯示名稱：專業版（年訂）
描述：不限模板與照片，AI 每週最多 150 次，另有月用量限制
```

- 審核資訊 → 截圖：App 裡「設定 › 專業版」頁面的截圖（要等 1.0.17 裝到手機上才截得到；截圖時用 TestFlight 版本）。
- 審核備註：
```
Open Settings (gear icon on the home screen) > 專業版 to see the subscription screen. Tapping 出工與進度, 材料管控 or 自訂表單 on the home screen also shows it.
```

**4. 免費試用** 在各商品的「檢視全部訂閱定價」→「試賣優惠」查看。2026 年 12 月 23 日首次查核時，兩項商品在 175 個地區均為首週免費。以下為台灣目標，調整時只選台灣，保留其他地區原優惠。
- 地區：台灣
- 類型：**免費試用**（Free）
- 期間：**2 週**

**5. 第一次的訂閱要跟著新版本一起送審**：在版本頁（第三節）往下找到「App 內購買項目和訂閱項目」，按「＋」把 2 個訂閱都加進去，再送審。

---

## 三、版本頁（送審的主要頁面）

位置：左邊選單「iOS App」底下的版本。

**版本號要和上傳的版本一樣，是 `1.0.17`。** 如果頁面上顯示的是「1.0」或「1.0.16」，請先改成 1.0.17，否則選不到這次上傳的版本。（加了訂閱功能，所以要用新的 1.0.17 版送審，1.0.16 不用送。）

### 宣傳文字（最多 170 個字，之後可以隨時改，不用重新送審）

```
工地現場用的日報與紀錄工具。自訂模板填施工日報、拍照自動加浮水印、用說的記備忘錄和待辦，一鍵整理成 LINE 文字。不用註冊，工地紀錄儲存在手機，連線功能另依隱私權政策處理。
```

### 描述（最多 4000 個字）

```
「工地管理」可切換不同工地、自訂首頁常用功能，離線搜尋工地紀錄。這是為營造工地現場人員設計的日報與紀錄工具。每天要回報的施工日報、現場照片、待辦和備忘錄，都集中在同一個 App。不用註冊帳號，打開就能用。

【每日回報】
・施工日報：用自訂模板填日報，人數用＋－快速調整，常用文字用閃電按鈕點選，下方即時預覽，一鍵複製或分享到 LINE。也可以沿用上一份日報。
・相機回報：現場拍照，自動加上專案名稱、棟別、樓層、工項、日期時間等浮水印。
・快速輸入：把常用的樓層、工項、專案名稱做成選項，點一點就組成回報文字，一鍵傳到 LINE。
・出工與進度（專業版）：從日報自動統計每月出工人日、完成數量與估驗。

【現場紀錄】
・首頁 AI 總機：說一句話，就帶你到對應的功能並填好內容。
・AI 語音備忘錄：用說的記下巡視狀況，自動轉成文字整理好。
・AI 待辦事項：用語音建立待辦，到期提醒，快速搜尋。
・工地影像資料庫：整理工地相簿，以圖搜圖找出相似照片，挑選照片排版成 A4 PDF。
・AI 週報／月報：自動彙整日報、備忘錄與待辦。

【材料與圖面】
・材料管控（專業版）：在圖面上打點，追蹤預埋件等材料的進度與缺失。
・高畫質圖片擷取：框選圖面局部，加上標註後分享。
・自訂表單（專業版）：匯入自己的表單（PDF、Word 或拍紙本），填好輸出 PDF 或列印。
・PDF 工具：合併、分割、刪頁、標註。

【現場工具】
・現場翻譯：泰文、越南文、印尼文、菲律賓文、英文雙向翻譯，方便和外籍移工溝通。
・點擊計數器：點一下加一，數車次、片數。
・水平儀、指北針。
・工地當地天氣預報。

【免費版與專業版】
・免費版：施工日報 1 個模板、全部日報均可查看、複製與分享，可編輯最近 30 天的日報；影像資料庫 200 張照片、每月 3 份 PDF；AI 每天 3 次，每週最多 15 次，語音轉文字每月 10 分鐘。
・專業版：模板、日報、照片、PDF 不限；AI 每天最多 100 次，每週最多 150 次，含 12 次自動加強，語音轉文字每月 120 分鐘；可以使用出工與進度、材料管控、自訂表單。
・文字與圖片依處理量折算，每月免費版等值 US$0.05，專業版等值 US$1。每次成功請求計 1 次，週月報按批次、表單按頁計算，先達日、週次數或月用量上限即暫停，不另收費。加強次數用完改用一般處理。台灣時間每日、每週一、每月 1 日凌晨 0 點重算。
・專業版月訂 NT$150、年訂 NT$1,290，符合 Apple 資格者可免費試用 14 天，同一訂閱群組限一次。跨裝置共用專業版 AI 額度。
・訂閱會自動續訂，除非在目前期間結束前至少 24 小時取消。付款會從你的 Apple 帳號扣款，可以到 iPhone「設定 › 你的名字 › 訂閱」管理或取消。

【資料與隱私】
・不需要帳號。工地紀錄儲存在手機，連線功能另依隱私權政策處理，可以隨時匯出備份檔，換手機時還原。
・AI 功能只有在你同意後，才會把該次需要的文字、錄音或圖片傳給 OpenAI 處理；可以隨時在設定中關閉。
・沒有廣告，不追蹤你。

使用條款（EULA）：https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
隱私權政策：https://site-daily-report.expo.app/privacy-policy
天氣資料來源：挪威氣象局（MET Norway），CC BY 4.0。
```

### 關鍵字（最多 100 個位元組，一個中文字算 3 個）
App 名稱和副標題裡的字，Apple 已經會拿來搜尋，所以這裡不重複。用半形逗號分開，逗號後面不要空格。

```
營造,工程,監造,工務,浮水印,出工,點工,估驗,材料,待辦,備忘錄,PDF,翻譯
```

### 支援網址

```
https://site-daily-report.expo.app/support
```

### 行銷網址
可以不填，留空。

### 版權（要你自己填）
格式是「年份 + 你的名字」，名字用 Apple 開發者帳號上的名字，例如：

```
2026 你的名字
```

### 截圖
- 至少 1 張、最多 10 張。建議放 5 張：
  1. 首頁
  2. 施工日報填寫頁（有下方預覽）
  3. 相機回報（有浮水印的照片）
  4. 工地影像資料庫
  5. AI 語音備忘錄或 AI 待辦事項
- 用 iPhone 直接截圖就可以。如果尺寸不符合，網站會顯示錯誤，到時候告訴我，我幫你做成正確的尺寸。
- 截圖裡不要有真實的個人資料，例如工人姓名、電話。可以先建一份示範資料再截圖。
- App 只支援 iPhone，所以不用準備 iPad 截圖。

### 建置版本
按「新增建置版本」，選 **1.0.17** 的那一個（括號裡的建置編號，打包完成後我會告訴你）。要等 Apple 處理完成（會寄 email），才選得到。

### App 審核資訊
- **需要登入：不要勾**（App 不需要帳號）。
- **聯絡資訊（要你自己填）**：名字、姓氏、電話、email。只有 Apple 審核人員看得到，不會公開。
- **備註**：複製下面的英文。審核人員大多用英文，中文翻譯放在後面給你參考，不用貼上。

```
Thank you for reviewing 工地管理 (Site Manager).

ABOUT THE APP
A daily-report and field-record tool for construction site staff in Taiwan. The interface is in Traditional Chinese only.

NO ACCOUNT NEEDED
There is no sign-up or login. Reports, photos, memos, to-dos and settings are stored locally. Online processing is described below. Users can export and restore a backup file in Settings.

HOW TO TRY THE MAIN FEATURES (all on the home screen)
1. 施工日報 (Daily Report): tap it, tap a template under 今天 (Today), fill in the form; a live preview appears at the bottom. Tap 預覽及儲存 (Preview and Save) to copy or share the text.
2. 相機回報 (Camera Report): take a photo; a watermark with project, floor and date is added.
3. 工地影像資料庫 (Photo Library): add photos, long-press a photo to find similar photos (on-device only), or use + > 建立 PDF to make an A4 PDF.
4. AI features, e.g. 現場翻譯 (Translation) or AI 語音備忘錄 (Voice Memo).

SUBSCRIPTION (auto-renewable, "專業版" = Pro)
The app is free with limits (1 report template, all reports readable and shareable, editing for the last 30 days, 200 photos, 3 photo PDFs per month, 3 AI requests per day and 15 per week, 10 minutes of transcription per month). Monthly text and image processing stops at an estimated US$0.05 for Free or US$1 for Pro. There are no overage charges. Pro removes the template, editing, photo and PDF limits, includes up to 100 AI requests per day and 150 per week (including up to 12 enhanced requests weekly), 120 minutes of transcription per month and unlocks 出工與進度, 材料管控 and 自訂表單.
Plans: monthly and yearly, with a 14-day free trial for eligible subscribers (once per group).
Subscription screen: Settings (gear icon on the home screen) > 專業版, or tap any Pro feature on the home screen. It shows the price, period, auto-renewal terms, links to the Terms of Use (Apple standard EULA) and the privacy policy, and a 恢復購買 (Restore Purchases) button.
Purchases are handled entirely by Apple (StoreKit). After AI consent, Pro AI requests send a signed StoreKit transaction to our server. It checks current subscription status with Apple. The transaction is never forwarded to OpenAI. A hashed original transaction ID links quota counters across devices. The server also limits requests by IP and random device ID, and records aggregate AI costs. Crash reporting can be disabled in Settings.
To inspect on-device cost estimates, tap the version label seven times in Settings and open 開發者 > AI 用量與成本. This does not change access or unlock Pro.

AI FEATURES AND USER CONSENT
Before the first AI request, the app shows a consent screen explaining that the text, audio or images needed for that request are sent to OpenAI through our own proxy server. No AI input or signed transaction is sent before consent. Withdrawing consent in Settings stops future AI requests. The proxy does not store the content. The privacy policy (in the app under Settings, and at https://site-daily-report.expo.app/privacy-policy) describes this in full.

PERMISSIONS
Camera: site photos. Photos: add photos, find similar photos in an album the user picks (processed on device), save photos. Microphone: voice memos and voice input. Location (only while in use): local weather and compass. Notifications: local reminders scheduled on the device.

OTHER
No ads, no tracking, no third-party analytics. Error reports (error message, screen name, app and OS version, no user content) can be turned off in Settings. Weather data: MET Norway (CC BY 4.0).
```

中文意思（給你參考，不用貼上）：
感謝審核。這是給台灣工地人員用的日報與現場紀錄工具，介面只有繁體中文。不需要註冊或登入，工地紀錄保存在手機，線上功能與訂閱驗證依隱私權政策處理，可以在設定匯出、還原備份。接著說明怎麼試用施工日報、相機回報、工地影像資料庫和 AI 功能。訂閱：說明免費版的上限、專業版多了什麼、有月訂和年訂與 14 天試用、訂閱畫面在哪裡（設定 › 專業版），畫面上有價格、自動續訂說明、使用條款和隱私權政策連結、恢復購買按鈕；付款全部由 Apple 處理。第一次使用 AI 前，App 會先說明資料會經由我們的伺服器傳給 OpenAI，使用者同意才會傳送，也可以隨時在設定撤回。伺服器不保存內容，隱私權政策有完整說明。最後說明每個權限的用途，以及沒有廣告、不追蹤、錯誤回報可以關閉、天氣資料的來源。

### 版本發行
選 **「手動發行此版本」**。審核通過後，由你決定什麼時候按「發行」。

### 出口合規（加密）
App 已經設定成「沒有使用需要申報的加密」，送審時不會再問。如果還是被問到，選 **「無」或「否」**（沒有使用非豁免的加密）。

---

## 四、年齡分級問卷

位置：「App 資訊」→「年齡分級」→「編輯」。

照下面回答，結果應該是 **4+**。

| 分組 | 題目 | 回答 |
|---|---|---|
| App 內控制（In-App Controls） | 家長監護控制（Parental Controls） | 否 |
| | 年齡驗證（Age Assurance） | 否 |
| 功能（Capabilities） | 不受限制的網頁存取（Unrestricted Web Access） | 否 |
| | 使用者產生的內容（User-Generated Content） | 否 |
| | 社群媒體（Social Media） | 否 |
| | 傳訊與聊天（Messaging and Chat） | 否 |
| | 分享位置（Shared Location） | 否 |
| | 廣告（Advertising） | 否 |
| 成熟主題（Mature Themes） | 粗話、恐怖、菸酒藥物、交友與感情 | 全部「無」 |
| 醫療或健康（Medical or Wellness） | 醫療或治療資訊、健康主題 | 全部「無」或「否」 |
| 性或裸露（Sexuality or Nudity） | 全部 | 全部「無」 |
| 暴力（Violence） | 全部 | 全部「無」 |
| 機率型活動（Chance-Based Activities） | 賭博、模擬賭博、競賽、轉蛋（Loot Boxes） | 全部「無」或「否」 |
| 其他 | 專為兒童設計（Made for Kids） | **不要勾** |

為什麼這樣回答：
- **傳訊與聊天選「否」**：AI 總機和現場翻譯是使用者跟 AI 互動，不是跟別人聊天。
- **使用者產生的內容選「否」**：App 不提供公開發布工地紀錄的功能。
- **分享位置選「否」**：位置只用來查天氣和顯示指北針，不會即時分享給別人。
- 隱私權政策寫了「不是為 13 歲以下兒童設計」。4+ 只代表內容不限年齡，跟「專為兒童設計」不一樣，所以兩者不衝突。

---

## 五、App 隱私問卷

位置：左邊選單「App 隱私」。

**隱私權政策網址：**

```
https://site-daily-report.expo.app/privacy-policy
```

第一題「你或你的第三方合作夥伴是否從這個 App 收集資料？」→ 選 **是，我們會從這個 App 收集資料**。

下表適用於含伺服器訂閱驗證的新版。以 [Apple 問卷定義](https://developer.apple.com/app-store/app-privacy-details/) 及實際正式版設定逐項填寫。在完成確認前先保留草稿。無廣告、無跨服務廣告追蹤，追蹤選否。

| 資料類型 | 用途與保留方式 | 與身分連結的判斷 |
|---|---|---|
| 識別碼／裝置 ID | App 功能，隨機裝置代碼與 IP 限流，免費額度依裝置計數 | 可連結裝置，選是 |
| 購買項目／購買記錄 | App 功能，專業版向 Apple 核對交易與退款，以原始交易識別碼雜湊計數 | 可連結訂閱，選是。開發者不取得信用卡資料 |
| 使用資料／產品互動 | App 功能，用量與額度。功能使用量也用於分析成本，勾選分析 | 個別計數可連結裝置或訂閱，選是。另有無識別碼彙總 |
| 識別碼／使用者 ID | App 功能，若將跨裝置的穩定訂閱代碼用作使用者層級識別碼，保守申報 | 此版跨裝置計數，建議勾選且填是 |
| 使用者內容／音訊、照片或影片、其他使用者內容 | 分項填 App 功能。文字、圖面、PDF 頁面與語音依同意傳給 OpenAI。若有使用者提供的訊息、姓名或聯絡資料也要檢查對應分類 | 核對各端點保留期、日誌及可識別內容。缺乏事前去識別證據時不要預填否 |
| 診斷／當機資料 | App 功能，伺服器紀錄畫面、錯誤和系統版本。若另收非當機錯誤，評估其他診斷資料 | 核對代管日誌能否透過 IP 或識別碼關聯 |
| 位置／大略位置 | App 功能，天氣服務接收約一公里精度位置 | 確認供應商是否保留超過即時處理及與 IP 的關聯，再決定收集和連結 |

送審前核對託管平台、OpenAI、天氣與其他 SDK 的實際留存。無登入不代表無關聯。資料僅在裝置處理或僅為即時服務而暫時傳輸時，依 Apple 定義判斷。勿將所有項目一律填「未連結」。

- 限流計數至隔天，個別日／週／月與全站預算計數到各期結束後 5 分鐘。無識別碼的功能月彙總最後更新 400 天後到期。
- 核對 App 內政策、網站與同意畫面版本，確認舊版同意失效，拒絕或撤回後不送出 AI 內容或交易憑證。

---

## 六、送審前確認清單

- [ ] 在 TestFlight 用 1.0.17 測試過，主要功能都正常，沒有閃退
- [ ] 在 TestFlight 試買過專業版（測試購買不會真的扣款）、試過「恢復購買」
- [ ] 商務：付費 App 協議、稅務表格、銀行帳戶都是「有效」
- [ ] App 資訊：名稱、副標題、類別、內容版權、年齡分級
- [ ] 定價：免費，地區：台灣
- [ ] 訂閱：群組、月訂和年訂（產品 ID 正確）、價格、繁中名稱和描述、14 天免費試用、審核截圖
- [ ] App 隱私：隱私權政策網址、逐項確認第五節的收集、關聯、用途及追蹤答案
- [ ] 版本頁：版本號 1.0.17、宣傳文字、描述、關鍵字、支援網址、版權、截圖
- [ ] 選好建置版本 1.0.17
- [ ] 版本頁的「App 內購買項目和訂閱項目」加進 2 個訂閱
- [ ] App 審核資訊：不需要登入、聯絡資訊、英文備註
- [ ] 版本發行：手動發行
- [ ] 按右上角「新增以供審核」→「提交審核」

審核通常 1～3 天。如果被退件，Apple 會寫原因，把內容貼給我，我幫你修改或回覆。
