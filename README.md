# Welcome to your Expo app 👋

## AI Proxy 設定

本專案的文字分析與語音辨識統一透過 Expo Router API Routes 呼叫 OpenAI。App 本身不再保存或傳送 OpenAI API Key。

### 本機開發（含 Expo Go）

1. 複製 `.env.example` 為 `.env`。
2. 在 `.env` 設定一組全新的 `OPENAI_API_KEY`。舊版曾放在前端的金鑰必須先到 OpenAI 控制台撤銷，請勿重複使用。
3. 執行 `npm start`，讓 Expo 開發伺服器同時提供 App 與 `/api/ai/*` 路由。
4. 使用 `GET /api/ai/health` 可確認伺服器是否已讀到金鑰；回應只包含設定狀態，不會暴露金鑰。

可選的 `AI_PROXY_ACCESS_TOKEN` 與 `EXPO_PUBLIC_AI_PROXY_TOKEN` 必須設定成相同值。由於 `EXPO_PUBLIC_*` 內容可從 App bundle 讀取，這只能降低隨意濫用，不能取代登入驗證、App Attest 或正式的限流機制。

### 正式環境

1. 在 EAS 的 production 環境設定伺服器端 `OPENAI_API_KEY`（會提示你貼上金鑰；EAS Hosting 不支援 `secret`，請用 `sensitive`）：
   `eas env:set production --name OPENAI_API_KEY --visibility sensitive`
2. 匯出網頁與 server bundle：`npx expo export --platform web`
3. 部署：`eas deploy --prod --environment production`。第一次會請你選子網域，正式網址會是 `https://<子網域>.expo.app`。
4. 把該網址設為原生 App 的 AI 服務網址，之後再建置 App：
   `eas env:set production --name EXPO_PUBLIC_AI_PROXY_URL --value https://<子網域>.expo.app --visibility plaintext`
5. `eas.json` 的每個 build profile 都指定了同名的 EAS 環境，`eas build --profile production` 會自動帶入上面的變數。

伺服器端變數是在部署時一起上傳的，修改後要重新執行步驟 2、3。

### 用量限制與費用上限

- 轉送伺服器預設每台裝置每分鐘 20 次、每天 300 次；每個 IP 每分鐘 60 次、每天 1500 次。可用 `.env.example` 列出的 `AI_LIMIT_*` 變數調整，設為 0 代表關閉。
- 沒有設定 Upstash 時，計數只存在單一伺服器實例的記憶體，只能擋掉短時間大量請求。要讓限制在所有實例生效，並使用全站每日上限 `AI_LIMIT_GLOBAL_PER_DAY`，請建立免費的 Upstash Redis，並設定 `UPSTASH_REDIS_REST_URL` 與 `UPSTASH_REDIS_REST_TOKEN`。
- 真正的費用上限要在 OpenAI 後台設定：使用預付額度並關閉自動加值，並為這個專案設定預算提醒。

### 隱私權政策

- App 內：設定 › 資料與隱私 › 隱私權政策（`app/privacy.tsx`）。
- 公開網頁（填入 App Store Connect）：`https://<子網域>.expo.app/privacy-policy`。
- 兩者共用 `constants/privacy-policy.ts` 的文字。聯絡信箱是 `PRIVACY_CONTACT_EMAIL`。
- 支援網址（App Store Connect 必填）：`https://<子網域>.expo.app/support`，內容在 `constants/support.ts`。
- 第一次使用 AI 功能前，App 會先跳出資料傳送說明並請使用者同意（`lib/aiConsent.ts`）；使用者可在設定中撤回。

目前提供的端點：

- `POST /api/ai/chat`：文字、結構化資料與圖片分析。
- `POST /api/ai/transcribe`：音訊轉文字。
- `GET /api/ai/health`：Proxy 健康檢查。
- `GET /privacy-policy`：隱私權政策網頁。
- `GET /support`：支援與常見問題網頁。

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
