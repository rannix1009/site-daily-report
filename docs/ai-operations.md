# 工地管理的 AI 用量與週月報

## 版本更新順序

1. 先在測試環境部署包含 `app/api/ai/` 的伺服器。新版語音端點接受舊 App 的 `whisper-1` 與 `language`，以及新版的 `gpt-transcribe` 與 `languages[]`，向 OpenAI 統一用 GPT-Transcribe。舊伺服器可能拒絕新版 App 的語音請求。
2. 用測試錄音驗證轉寫，用不含個資的測試日報確認文字回應帶有 `X-Site-Usage`，再以舊版 App 確認相容。實際呼叫會產生 API 用量。
3. 確認伺服器無誤後，再發布相容的手機更新。手機第一次使用新版 AI 時會重新詢問同意，包含週月報讀取整篇備忘錄、待辦及備註的用途。回退時先回退 App，保持語音端點相容。

## 台灣訂閱方案（月訂 NT$150、年訂 NT$1,290，符合資格可試用兩週）

方案額度集中在 `constants/pro-plan.ts`。試算匯率為 US$1 換 NT$34，未計平台抽成、稅金、主機、儲存與其他費用。App 仍向 StoreKit 讀取實際價格。修改文件或程式不會調整商店售價。

| 免費依裝置、付費依訂閱跨工地合計 | 免費版 | 專業版 |
| --- | ---: | ---: |
| 每日文字與圖片請求上限 | 3 | 100 |
| 每週文字與圖片請求上限 | 15 | 150 |
| 其中可自動加強的次數 | 0 | 12 |
| 每月文字與圖片預估費用門檻 | US$0.05 | US$1 |
| 每月語音轉文字 | 10 分鐘 | 120 分鐘 |

每筆成功的文字或圖片請求計 1 次，包含表單逐頁及週月報逐批。每週一和每月 1 日依台灣時間獨立重算，跨月不重設當週額度。語音轉文字另計，後續整理或翻譯使用文字次數。本機沿用已記錄的次數與秒數。伺服器首次啟用時從零開始計算，不追溯本月先前消費。若在月中切換，請先從預算扣除本月已發生成本，下月恢復正常金額。

- 一般工作含備忘錄、待辦、短句翻譯、週月報，使用 GPT-6 Luna。語音一律使用 GPT-Transcribe。裝置本機搜尋、選單捷徑及計算不耗雲端 AI 額度。
- 「貼上日報，辨識卡片」（模板辨識，feature `template`）和表單範本編輯器的「AI 辨識這一頁」（表單辨識，feature `form`）不分方案一律使用 GPT-6.1 Terra，算 1 次 AI、計入每月費用門檻，但不扣每週加強次數；提示超過 16,000 個 UTF-16 單位時改用 Luna。
- 專業版的日報填寫與至少 80 字的翻譯，可使用 GPT-6.1 Terra。整份提示超過 16,000 個 UTF-16 單位、未提供訂閱憑證或加強次數用完，會用 Luna。只在供應商明確回覆模型不存在時自動改用 Luna 一次。沒有 Sol 或 Astra 的路徑。
- 每次最多一張圖片、合計 110,000 個 UTF-16 文字單位。Terra 回覆最多 8,192 tokens，Luna 最多 16,384，若伺服器設定更低則採較低值。公開標準費率以成功回應為準，超過費用門檻後暫停後續請求，最後一筆、同時進行的請求、未能計價和失聯的回應可能讓帳單超出，無法當作扣款保證。

使用 [OpenAI 公開費率](https://developers.openai.com/api/docs/pricing) 及 [語音費率](https://developers.openai.com/api/docs/models/gpt-transcribe) 試算。若每月 Luna 240 筆，每筆輸入 2,000、輸出 400 tokens，Terra 40 筆，每筆輸入 3,000、輸出 600 tokens，再加 60 分鐘語音，忽略快取折扣時合計約 NT$20.60。專業版達到兩項月門檻約 NT$52.36。免費版約 NT$3.23。年訂 NT$1,290 平均月收 NT$107.50，仍須另計試用及免費用戶成本。

## 訂閱驗證與全站預算

新版本部署前，先在 EAS Hosting 的測試環境設定下列伺服器變數，確認通過後再配置 production。金鑰用 sensitive 文字值。不可放入 EXPO_PUBLIC、提交至版本庫或寫進 log。參考 .env.example。

| 設定 | 來源或用途 |
|---|---|
| APPLE_IAP_ISSUER_ID、APPLE_IAP_KEY_ID、APPLE_IAP_PRIVATE_KEY | App Store Connect「使用者與存取權 → 整合 → App 內購買」的發行者 ID、金鑰 ID、.p8 完整 PEM。單行輸入可用字面上的反斜線加 n 代表換行 |
| APPLE_IAP_ALLOW_SANDBOX | 預設 false。TestFlight 和 App Review 的後端需允許 Apple 簽署的 Sandbox 交易時設 true。僅開放於必要環境和期間。測試訂閱與正式訂閱分開計數，但共用該環境的 AI 全站預算 |
| UPSTASH_REDIS_REST_URL、UPSTASH_REDIS_REST_TOKEN | 同一個 Redis 資料庫的 HTTPS REST 網址與讀寫權杖，允許 EVAL、雜湊與到期操作。測試與正式資料庫分開。關閉驅逐，避免額度紀錄被提前清空 |
| AI_MONTHLY_BUDGET_USD | 每月 US$30，設 0 即暫停 AI。調整後重新部署伺服器。原有 AI_LIMIT_GLOBAL_PER_DAY 是另一道請求數限制 |

1. 同意版本 4 生效後，專業版 AI 請求透過 X-Site-Transaction 將當前 StoreKit 簽署交易送到轉送伺服器。禁止記錄此標頭。伺服器使用 Apple 官方函式庫與 Apple Root CA G3 驗證簽章，依簽署日檢查憑證鏈，不另外查詢 OCSP。每次另向 Apple 取得最新訂閱狀態，僅允許符合 App、商品、環境、交易與到期時間的有效訂閱或有效寬限期。服務異常暫停該次付費 AI。確認撤銷、過期或不符會拒絕，App 再向 StoreKit 更新。無交易的舊版與免費版一律套用免費額度。舊版付費使用者需更新。
2. 專業版由原始交易 ID 雜湊決定跨裝置共用的額度。手機上的數字只是本機估算。免費版裝置代碼可因重裝而重設。憑證只作當次驗證，沒有裝置綁定。若目前的憑證外洩，其他裝置可能共用該訂閱額度。避免在代理、錯誤報告或日誌中保留原始請求。
3. 正式環境未配置 Redis 或無法預留額度時回覆 503，不呼叫 AI。只有本機 development 在缺少 Redis 時可用單機計數，不執行全站預算。每筆文字或圖片暫留 US$0.20，語音暫留 US$0.54。可用餘額不足以預留時拒絕，成功時按回應結算，明確 4xx 退還，無法計價、逾時及 5xx 保守計入預留金額。結算失敗可能佔用預算至月底。這是預估成本控制，實際單筆超額或計價改變仍可能超支。
4. 台灣每月 1 日零時切換月份。於 Hosting Logs 搜尋 SDR_AI_BUDGET_80_PERCENT（預設 US$24，當月一次）、SDR_AI_BUDGET_BLOCKED（首次無法預留）、SDR_AI_BUDGET_UNAVAILABLE、SDR_AI_BUDGET_SETTLEMENT_FAILED、SDR_AI_ALLOWANCE_SETTLEMENT_FAILED、SDR_APPLE_VERIFICATION_UNAVAILABLE。警示為紀錄，不自動寄信。
5. 發布前實測兩種商品與試用資格、取消續訂後到期前仍有效、退款、恢復購買、跨裝置共用、舊版免費限制。用測試 Redis 及測試帳戶確認 EAS runtime 支援 Apple 函式庫、預算上限、語音、圖片與拒絕 AI 同意的流程。確認網站與 App 政策同步後再上傳 TestFlight。若覆核尚未完成，不要部署至正式環境。

參考 [Apple 伺服器函式庫](https://github.com/apple/app-store-server-library-node)、[Apple 訂閱狀態](https://developer.apple.com/documentation/appstoreserverapi/get-all-subscription-statuses)、[Apple 根憑證](https://www.apple.com/certificateauthority/)。

## 在手機上查看

一般使用者只看得到「設定 → AI 剩餘次數」（次數和分鐘，沒有金額）。費用明細要先在「設定」最下方的版本文字連點 7 下開啟開發者工具（再點 7 下隱藏，只記在這台手機），再打開「設定 → 開發者 → AI 用量與成本」。依台灣日期統計這台裝置所有工地的今天、本月、上月。只會加入這個版本安裝後收到的成功回應。裝置換機、清除 App 資料或重新安裝都可能清除統計，資料備份不會複製成本或方案額度。

文字用量採 API 回覆的輸入、快取和輸出 token。語音依序採 API 秒數、API 時長、錄音器時長、以 128 kbps 換算的檔案長度，秒數向上取整。後兩者會列為估算。遇到無法計價的模型、方案、缺少文字用量或舊伺服器沒有統計標頭時，列出未計價次數。一次操作可能包含語音及文字兩種請求。

費率固定在 `lib/aiMeter.ts`，採 [OpenAI API Standard 價格](https://developers.openai.com/api/docs/pricing) 與 [GPT-Transcribe 價格](https://developers.openai.com/api/docs/models/gpt-transcribe)。每筆以十億分之一美元累加。調價時要同步修改費率和測試。歷史已記錄的金額不回算。重試、回傳中斷、折扣、稅金及其他費用可能造成差額，請以供應商帳單核對。這些統計只用來分析功能成本，功能名稱由用戶端標記，不能用於向個別客戶收款。

## 查詢伺服器上所有裝置的彙總

伺服器沿用現有的 `UPSTASH_REDIS_REST_URL` 和 `UPSTASH_REDIS_REST_TOKEN`。已設定時，每月以 `sdr:ai-usage:v1:YYYY-MM` 儲存各功能彙總，最後更新後保留 400 天。使用 [Upstash REST 交易](https://upstash.com/docs/redis/features/restapi) 寫入，會增加 Redis 指令數。請勿將 Redis 或 OpenAI 金鑰放進手機程式或 EXPO_PUBLIC 環境變數。

管理員在專案根目錄使用 Node 24 以上。請在本機環境提供同一個 Redis 網址，建議用 `UPSTASH_REDIS_REST_READ_ONLY_TOKEN` 查詢。若沒有唯讀權杖，工具可沿用伺服器權杖。工具只執行 HGETALL，不會呼叫 OpenAI。

```powershell
node scripts/ai-costs.mjs 2026-12
```

未設定 Redis 或月報表寫入失敗仍會回傳已取得的 AI 結果。可以匯出伺服器純文字紀錄，以每行一筆 `SDR_AI_USAGE {...}` 進行統計。紀錄只包括月份、功能代號、模型、寫入狀態及用量金額。舊版 App 沒有傳送功能代號，歸在「未分類（舊版）」。匯出紀錄是否完整取決於主機保留期限及匯出範圍。

```powershell
node scripts/ai-costs.mjs 2026-12 .\usage.log
```

Redis 和完整紀錄涵蓋相同的請求，請擇一使用，避免重複相加。所有裝置的彙總只提供給伺服器管理員。統計範圍以使用同一組 Redis 的後端為準，測試環境宜使用獨立資料庫。

## 週報與月報

只使用目前工地的正式日報、備忘錄、整篇備忘錄及相關待辦，包括期間結束前到期且未完成的舊項目。每批按日期排序，過長的項目分段保留。畫面顯示預計請求次數，額度不足時不開始。完成的請求會計入用量，中途取消或有批次出錯時不儲存部分報告。AI 會歸納要點，送出完整資料仍可能有摘要遺漏，分享前請核對關鍵項目。

統計沿用「出工與進度」規則。同一天同一模板以最後的正式日報計算，同日跨模板人數重疊採最後一份有出工資料的紀錄。出工與管理合計人日，另列分配人次、人工。進度取有填寫完成數量與總數的工項，按位置、名稱和單位分組，用最近累計扣除期初累計。缺乏期初紀錄時從零開始，數量有衝突時標註核對。文字描述中的數字不會當作結構化統計資料。
