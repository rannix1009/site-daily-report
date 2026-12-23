/**
 * Support page content (app/support+api.ts), the "Support URL" for App Store
 * Connect. No React Native imports: the server uses it.
 */
import { CHAT_ALLOWANCE_TEXT } from './pro-plan';
import { PRIVACY_APP_NAME, PRIVACY_CONTACT_EMAIL } from './privacy-policy';

export const SUPPORT_EMAIL = PRIVACY_CONTACT_EMAIL;

export const SUPPORT_INTRO =
  `「${PRIVACY_APP_NAME}」是工地日報與現場紀錄工具。使用上遇到問題、發現錯誤或有功能建議，歡迎來信，我們會盡快回覆。`;

export type SupportQuestion = { question: string; answer: string[] };

export const SUPPORT_FAQ: SupportQuestion[] = [
  {
    question: '我的資料存在哪裡？會不會不見？',
    answer: [
      'App 不需要帳號，工地紀錄儲存在你的手機。刪除 App 會一併刪除本機資料，我們無法替你找回。連線服務與用量紀錄請見隱私權政策。',
      '請定期到「設定 › 資料備份」按「匯出備份檔」，存到「檔案」、iCloud 雲碟或電腦。',
    ],
  },
  {
    question: '換手機時怎麼搬資料？',
    answer: [
      '在舊手機到「設定 › 資料備份 › 匯出備份檔」，把備份檔存到 iCloud 雲碟，或用 AirDrop 傳到新手機。',
      '在新手機安裝 App 後，到「設定 › 資料備份 › 從備份檔還原」選擇這個檔案。還原會取代新手機上的 App 資料。',
      '只存在 iPhone 相簿裡的照片不在備份內，請用 iCloud 照片或其他方式搬移。',
    ],
  },
  {
    question: 'AI 功能會傳送哪些資料？',
    answer: [
      '只有在你使用 AI 功能並同意後，才會把該次需要的文字、錄音或圖片傳給 OpenAI 處理。詳細內容請見隱私權政策。',
      '可以隨時到「設定 › 資料與隱私」關閉「允許 AI 功能傳送資料」。',
    ],
  },
  {
    question: '免費版和專業版有什麼不同？',
    answer: [
      '免費版：施工日報 1 個模板、可查看全部日報並編輯最近 30 天；影像資料庫最多 200 張照片、每月 3 份 PDF；AI 每天 3 次、每週最多 15 次，語音轉文字每月 10 分鐘。',
      '專業版：模板、日報、照片、PDF 都不限；AI 每天最多 100 次、每週最多 150 次，含 12 次自動加強，語音轉文字每月 120 分鐘；另外可以使用「出工與進度統計」「材料管控」「自訂表單」。',
      CHAT_ALLOWANCE_TEXT,
      '可以在「設定 › 專業版」查看 Apple 提供的價格和試用資格。同一訂閱跨裝置共用 AI 額度。手機顯示本機估算，其他裝置使用後可能提早達到上限。',
    ],
  },
  {
    question: '怎麼取消訂閱？換手機後專業版不見了怎麼辦？',
    answer: [
      '取消或更換方案：到 iPhone「設定 ›（你的名字）› 訂閱」。取消後可以用到這次訂閱期間結束。',
      '換手機或重新安裝：用同一個 Apple 帳號登入，到「設定 › 專業版」按「恢復購買」。',
      '付款與退款都由 Apple 處理，退款請到 reportaproblem.apple.com 申請。',
    ],
  },
  {
    question: 'AI 顯示「使用太頻繁」或「今天的使用次數已達上限」',
    answer: ['如顯示「使用太頻繁」，請等一分鐘再試。日、週、月額度分別在台灣時間每天、週一、每月 1 日凌晨 0 點恢復。可在「設定 › 專業版」查看剩餘額度。'],
  },
  {
    question: '語音輸入沒有反應',
    answer: [
      '請到 iPhone「設定 › 隱私權與安全性 › 麥克風」確認已允許「工地管理」。',
      '語音輸入會使用 AI 轉成文字，第一次使用時需要先同意資料傳送，並且需要網路連線。',
    ],
  },
  {
    question: '首頁天氣沒有顯示',
    answer: ['天氣需要網路，並允許「使用 App 期間」取得位置。可到 iPhone「設定 › 工地管理 › 位置」調整。'],
  },
];
