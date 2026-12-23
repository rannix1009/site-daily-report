import { StyleSheet } from 'react-native';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';

export const s = StyleSheet.create({
  modal: { flex: 1, backgroundColor: c.bg },
  // 跟「標籤管理」等全螢幕視窗一樣：左邊 20 號粗體標題、右邊灰色圓形關閉鍵
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  list: { gap: 12, padding: 16, paddingBottom: 42 },
  search: { gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  flex: { flex: 1, minWidth: 0 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, backgroundColor: c.card,
    borderRadius: c.radius.lg, paddingHorizontal: 12 },
  close: AppStyles.sheetCloseButton,
  sheetTitle: { color: c.text, fontSize: 20, fontWeight: '700' },
  icon: { width: c.control.minimumHitSize, height: c.control.minimumHitSize, alignItems: 'center', justifyContent: 'center' },
  card: { padding: 14, backgroundColor: c.card, borderRadius: c.radius.lg, gap: 8 },
  outline: { borderWidth: 1, borderColor: c.accent },
  heading: { ...c.typography.title3, color: c.text },
  title: { ...c.typography.headline, color: c.text },
  gold: { ...c.typography.callout, color: c.accent, fontWeight: '600' },
  body: { ...c.typography.body, color: c.text, lineHeight: 26 },
  hint: { ...c.typography.subheadline, color: c.textMuted },
  error: { ...c.typography.subheadline, color: c.danger },
  input: { minHeight: c.control.fieldHeight, backgroundColor: c.card, borderWidth: 1, borderColor: c.border,
    borderRadius: c.radius.md, paddingHorizontal: 12, color: c.text, fontSize: 17 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  section: { gap: 8, marginTop: 4 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  // 切換工地的過場：跟重新載入畫面同一個深色底，蓋住整個視窗
  cover: { ...StyleSheet.absoluteFillObject, zIndex: 10, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingHorizontal: 32 },
  // 自訂常用功能：方塊和首頁一樣（components/home/favorite-grid.tsx），這裡只有標題和說明
  sectionLabel: { ...AppStyles.sectionTitle, marginTop: 4 },
  gap: { marginTop: 8 },
  featureSub: { ...c.typography.footnote, color: c.textMuted },
  empty: { ...c.typography.subheadline, color: c.textMuted, padding: 14, borderRadius: c.radius.lg, borderWidth: 1,
    borderStyle: 'dashed', borderColor: c.border, marginBottom: 8 },
  footer: { padding: 12, gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  pressed: { opacity: 0.72 },
});
