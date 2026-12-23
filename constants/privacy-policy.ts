/**
 * The privacy policy, shown in the app (app/privacy.tsx) and served as a web
 * page for App Store Connect (app/privacy-policy+api.ts). Keep it true to what
 * the app actually does: update it whenever data handling changes, and raise
 * AI_CONSENT_VERSION in lib/aiConsent.ts if what goes to AI changes.
 *
 * This file must stay free of React Native imports: the server uses it too.
 */

export const PRIVACY_APP_NAME = '工地管理';
export const PRIVACY_POLICY_EFFECTIVE_DATE = '2026 年 12 月 23 日';

/** Fill in before submitting to the App Store. Leave empty to show the fallback line. */
export const PRIVACY_CONTACT_EMAIL = 'rannix1009@icloud.com';

export function privacyContactText(): string {
  return PRIVACY_CONTACT_EMAIL
    ? `如對本政策或你的資料有任何問題，請寄信至 ${PRIVACY_CONTACT_EMAIL}。`
    : '如對本政策或你的資料有任何問題，請透過 App Store 頁面上的「App 支援」連結聯絡開發者。';
}

export type PrivacyPolicySection = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  /** Paragraphs shown after the bullet list. */
  closing?: string[];
};

export const PRIVACY_POLICY_INTRO =
  `「${PRIVACY_APP_NAME}」是一款工地日報與現場紀錄工具。本政策說明 App 會使用哪些資料、資料存放在哪裡，以及哪些情況下資料會離開你的手機。`;

export const PRIVACY_POLICY_SECTIONS: PrivacyPolicySection[] = [
  {
    heading: '一、不需要帳號，工地紀錄儲存在你的手機',
    paragraphs: [
      'App 不需要註冊或登入，也沒有雲端同步。你建立的日報、待辦、材料紀錄、表單、照片、語音紀錄與設定，都只存放在這支手機的 App 儲存空間。',
      '刪除 App 會一併刪除這些資料。我們無法替你找回或復原。',
    ],
  },
  {
    heading: '二、App 會使用的手機權限',
    bullets: [
      '相機：拍攝工地照片。',
      '相片：加入你選取的照片、在你指定的相簿中比對相似照片，以及把照片存回相簿。相似照片比對在手機上完成，不會上傳。',
      '麥克風：錄製語音紀錄與語音輸入。錄音只有在你使用 AI 語音辨識時才會傳送（見第三節）。',
      '位置（僅在使用期間）：顯示當地天氣與指南針。',
      '通知：你設定的本機提醒。通知在手機上排程，不經過任何伺服器。',
    ],
    closing: ['每項權限都可以拒絕，或之後到 iPhone「設定」中關閉；其他功能仍可正常使用。'],
  },
  {
    heading: '三、AI 功能會把資料傳送給 OpenAI',
    paragraphs: [
      '只有在你主動使用 AI 功能，並先在 App 內同意後，資料才會傳送。傳送的內容只限該次功能需要的資料：',
    ],
    bullets: [
      '你輸入或說出的文字、專有名詞、工地選項與材料編號。',
      '產生週報或月報時，包含所選期間的正式日報、備忘錄（含整篇）、待辦及備註，也包含到期未完成的舊待辦。',
      '語音辨識時的錄音檔。',
      '你選擇交給 AI 辨識的照片、圖面或 PDF 頁面影像。',
    ],
    closing: [
      '這些資料會經由我們架設在 Expo（EAS Hosting）上的轉送伺服器，送到 OpenAI 的 API 處理，結果再傳回你的手機。轉送伺服器不會保存你傳送的內容。',
      '依 OpenAI 公布的 API 資料政策，透過 API 傳送的資料預設不會用來訓練模型，並可能為了偵測濫用保留最長 30 天；實際以 OpenAI 官方網站的最新政策為準。',
      '你可以隨時到 App 的「設定」撤回同意；撤回後 AI 功能不會再傳送任何資料。',
    ],
  },
  {
    heading: '四、其他會連線的服務',
    bullets: [
      '天氣：把四捨五入到約 1 公里精度的經緯度傳給挪威氣象局（MET Norway）以取得天氣預報。',
      '地名：iPhone 內建的定位服務（Apple）會把座標轉成地名顯示在天氣卡片上。',
      'App 更新：App 會向 Expo 的更新伺服器查詢是否有新版本，只會送出 App 版本與平台等技術資訊。',
      '錯誤回報：App 出錯或當掉時，會把錯誤訊息、發生錯誤的畫面名稱、App 版本與手機系統版本傳到我們的轉送伺服器，讓開發者修正問題；不包含你的日報、待辦、照片或錄音等內容。你可以在「設定 → 錯誤回報」關閉自動傳送。',
      '部分表單頁面會從公開的程式庫網站（CDN）下載排版與試算表元件。',
      '轉送伺服器與上述服務都會看到你的網路 IP 位址，這是網路連線本身的需要。',
    ],
  },
  {
    heading: '五、用量限制紀錄',
    paragraphs: [
      '為了核對 AI 服務成本，伺服器會記錄月份、功能、模型、用量和預估費用。這些紀錄不包含輸入、回覆、裝置代碼或工地名稱。啟用月統計時，彙總資料會在最後更新 400 天後清除。',
      '為了防止濫用，伺服器用隨機裝置代碼及 IP 位址限制請求頻率，短期計數最長保留到隔天。免費版依裝置代碼、專業版依 Apple 原始交易識別碼的雜湊值，記錄日、週、月 AI 次數、加強次數、文字與圖片費用及語音秒數。同一訂閱在不同裝置共用額度，因此這些計數可連結到裝置或訂閱。計數存放於 Upstash Redis，於各期結束後 5 分鐘到期，不含工地內容。全站每月預算只記錄合計金額及警示狀態。',
    ],
  },
  {
    heading: '六、專業版訂閱與付款',
    paragraphs: [
      '專業版是透過 Apple 的 App 內購買訂閱。付款、續訂、退款與帳單資料都由 Apple 處理，我們不會收到你的姓名、付款方式或 Apple 帳號資料。',
      'App 在手機上向 Apple 查詢並儲存方案與到期日。你同意並使用專業版 AI 時，App 會把 Apple 簽署的交易憑證（含交易識別碼、商品、購買與到期時間等）送至我們的伺服器。伺服器向 Apple 查驗訂閱、退款及撤銷狀態，以確認可用額度。交易憑證不會交給 OpenAI，伺服器不另存憑證原文。',
      '使用 AI 時會傳送加強處理需求，翻譯時也會傳送原文字數。伺服器依第五節計數。PDF 份數只在手機計算，方案用量不會放進備份檔。',
      '你可以隨時到 iPhone「設定」›（你的名字）›「訂閱」管理或取消訂閱。',
    ],
  },
  {
    heading: '七、我們不做的事',
    bullets: [
      '不放廣告。AI 用量統計用於管理服務成本與額度。',
      '不跨 App 或網站追蹤你。',
      '不出售、出租或分享你的資料作行銷用途。',
    ],
  },
  {
    heading: '八、分享與匯出',
    paragraphs: [
      '當你把日報、照片或檔案分享到 LINE、郵件或其他 App 時，資料會依你選擇的對象送出，並受該服務的隱私政策規範。',
    ],
  },
  {
    heading: '九、兒童',
    paragraphs: ['本 App 是工作用工具，並非為 13 歲以下兒童設計，我們也不會刻意收集兒童的資料。'],
  },
  {
    heading: '十、政策更新',
    paragraphs: [
      '資料的使用方式改變時，我們會更新本政策與生效日期。若 AI 傳送的資料或對象有變，App 會在下次使用 AI 前重新請你同意。',
    ],
  },
];

/** The short version shown in the consent dialog before the first AI request. */
export const AI_CONSENT_SUMMARY = {
  title: '使用 AI 前，請確認資料傳送方式',
  intro: '你即將使用 AI 功能。為了完成這次處理，App 需要把下列資料傳送給第三方 AI 服務 OpenAI：',
  sentItems: [
    '輸入的文字、專有名詞、工地選項與材料編號',
    '週月報會讀取正式日報、備忘錄（含整篇）、待辦與備註，含到期未完成的舊待辦',
    '語音辨識時的錄音檔',
    '你選擇交給 AI 辨識的照片、圖面或 PDF 頁面',
  ],
  notes: [
    '資料經由我們的轉送伺服器送到 OpenAI，伺服器不保存內容。',
    '依 OpenAI 的 API 政策，資料預設不用於訓練模型，可能為防濫用保留最長 30 天。',
    '伺服器依裝置或訂閱計算用量及費用。使用專業版 AI 時會把 Apple 交易憑證送至我們的伺服器向 Apple 查驗，憑證不會傳給 OpenAI。',
    '可隨時到「設定」撤回同意。',
  ],
  acceptLabel: '同意並使用 AI',
  declineLabel: '不同意',
} as const;
