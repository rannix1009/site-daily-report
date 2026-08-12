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

1. 在 EAS 專案環境變數中設定伺服器端 `OPENAI_API_KEY`；不要加上 `EXPO_PUBLIC_` 前綴。
2. 執行 `npm run server:export` 驗證 server bundle。
3. 以 `npx eas-cli@latest deploy --prod` 部署至 EAS Hosting。
4. 將原生 App 建置環境的 `EXPO_PUBLIC_AI_PROXY_URL` 設為部署後的 HTTPS 網址，再重新建置或發布 App 更新。

目前提供的端點：

- `POST /api/ai/chat`：文字、結構化資料與圖片分析。
- `POST /api/ai/transcribe`：音訊轉文字。
- `GET /api/ai/health`：Proxy 健康檢查。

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
