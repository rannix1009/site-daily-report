import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { IosNavBackButton, IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';
import { DateStripCalendarModal } from '@/components/site/ReportDateStrip';
import { AppButton } from '@/components/ui/app-button';
import { AppSwitch } from '@/components/ui/app-switch';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';
import { dateParts, isTime } from '@/lib/daily-report/model';
import { SortableScrollView } from './sortable-scroll';

export function ReportPage({ title, subtitle, back, children, footer, notice, rightAction, pinned, sortable,
  stickyFooter = false, scrollable = true }: {
  title: string; subtitle?: string; back?: () => void; children: ReactNode; footer?: ReactNode; notice?: string;
  /** 右上角的按鈕。primary：黃底的主要按鈕（例如「儲存」），loading 時轉圈圈 */
  rightAction?: {
    title: string; icon: ComponentProps<typeof Ionicons>['name']; onPress: () => void; disabled?: boolean;
    primary?: boolean; loading?: boolean; accessibilityLabel?: string;
  };
  scrollable?: boolean; pinned?: ReactNode; sortable?: boolean; stickyFooter?: boolean;
}) {
  const bottom = useIosBottomInset(5);
  const Scroll = sortable ? SortableScrollView : AppKeyboardAwareScrollView;
  const footerStyle = [styles.footer, { paddingBottom: bottom }];
  return (
    <IosScreen>
      <IosNavBar title={title} subtitle={subtitle} showHome={!back}
        leftExtra={back && <IosNavBackButton onPress={back} />}
        right={rightAction && <Pressable accessibilityRole="button" accessibilityLabel={rightAction.accessibilityLabel ?? rightAction.title}
          accessibilityState={{ disabled: !!rightAction.disabled, busy: !!rightAction.loading }} disabled={rightAction.disabled}
          onPress={rightAction.onPress}
          style={({ pressed }) => [rightAction.primary ? styles.navPrimary : styles.navAction, (pressed || rightAction.disabled) && styles.dim]}>
          {rightAction.loading ? <ActivityIndicator size="small" color={rightAction.primary ? c.textOnPrimary : c.accent} />
            : <Ionicons name={rightAction.icon} size={16} color={rightAction.primary ? c.textOnPrimary : c.accent} />}
          <Text style={rightAction.primary ? styles.navPrimaryLabel : styles.navActionLabel} numberOfLines={1}
            maxFontSizeMultiplier={1.2}>{rightAction.title}</Text>
        </Pressable>}
      />
      {notice ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
      {pinned}
      {scrollable ? <Scroll bottomOffset={60} style={styles.scroll} contentContainerStyle={[styles.content, !footer && { paddingBottom: bottom }]}>
        {children}
      </Scroll> : children}
      {footer && (stickyFooter && Platform.OS !== 'web'
        ? <KeyboardStickyView offset={{ opened: bottom - 5 }} style={footerStyle}>{footer}</KeyboardStickyView>
        : <View style={footerStyle}>{footer}</View>)}
    </IosScreen>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <View style={styles.panel}>{children}</View>;
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.heading}>{children}</Text>;
}

/** 一組卡片上方的區塊標題（全 App 同一種樣子） */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.sectionTitle}>{children}</Text>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <Text style={styles.hint}>{children}</Text>;
}

export function ReportInput({ label, required, style, quickFill, ...props }: TextInputProps & {
  label: string; required?: boolean; quickFill?: () => void;
}) {
  const input = <View style={quickFill ? [styles.field, styles.grow] : styles.field}>
    <Text style={styles.label}>{label}{required && <Text style={styles.required}> ＊</Text>}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={c.textDim}
      style={[styles.input, props.multiline && styles.multiline, style]} {...props} />
  </View>;
  if (!quickFill) return input;
  return <View style={styles.rowEnd}>
    {input}
    <IconAction icon="flash" label={'快速填入' + label} onPress={quickFill} />
  </View>;
}

export function ReportDateInput({ label, value, onChange, required, extra }: {
  label: string; value: string; onChange: (text: string) => void; required?: boolean;
  /** 放在日曆按鈕後面的按鈕（例如「今天」） */
  extra?: ReactNode;
}) {
  const [calendar, setCalendar] = useState(false);
  return (
    <View style={styles.rowEnd}>
      <View style={styles.grow}>
        <ReportInput label={label} required={required} value={value} onChangeText={onChange} placeholder="西元 YYYY-MM-DD" autoCorrect={false} />
      </View>
      <IconAction icon="calendar-outline" label={'選擇' + label} onPress={() => setCalendar(true)} />
      {extra}
      {calendar && <DateStripCalendarModal visible selectedDate={dateParts(value) ? value : null}
        accentColor={c.accent} onClose={() => setCalendar(false)} onSelect={ date => { onChange(date); setCalendar(false); }} />}
    </View>
  );
}

export function ReportTimeInput({ label, value, onChange, extra }: {
  label: string; value: string; onChange: (time: string) => void;
  /** 放在輸入框後面的按鈕（例如「現在」） */
  extra?: ReactNode;
}) {
  return <View style={styles.field}>
    <View style={styles.rowEnd}>
      <View style={styles.grow}><ReportInput label={label} required value={value} placeholder="例如 08:30" autoCorrect={false}
        onChangeText={text => onChange(text.normalize('NFKC').trim())} /></View>
      {extra}
    </View>
    {!isTime(value) && <Hint>請輸入 24 小時制時間，例如 08:30。</Hint>}
  </View>;
}

export function Toggle({ label, value, change }: { label: string; value: boolean; change: (value: boolean) => void }) {
  return <View style={styles.toggle}>
    <Text style={[styles.label, styles.grow]}>{label}</Text>
    <AppSwitch accessibilityLabel={label} value={value} onValueChange={change} />
  </View>;
}

export function Choices<T extends string>({ label, items, active, select, multi = false, quickFill }: {
  label: string; items: readonly { id: T; label: string; icon?: ComponentProps<typeof Ionicons>['name'] }[];
  active: readonly string[]; select: (id: T) => void; multi?: boolean; quickFill?: () => void;
}) {
  return <View style={styles.field}>
    {quickFill ? <View style={styles.row}>
      <Text style={[styles.label, styles.grow]}>{label}</Text>
      <IconAction icon="flash" label={'快速填入' + label} onPress={quickFill} />
    </View> : <Text style={styles.label}>{label}</Text>}
    <View style={styles.actions} accessibilityRole={multi ? undefined : 'radiogroup'}>
      {items.map(item => {
        const checked = active.includes(item.id);
        const icon = item.icon ?? (checked ? 'checkmark' : undefined);
        return <Pressable key={item.id} accessibilityRole={multi ? 'checkbox' : 'radio'} aria-checked={checked}
          accessibilityLabel={item.icon ? item.label : undefined}
          onPress={() => select(item.id)} style={[styles.choice, checked && styles.selectedChoice]}>
          {icon && <Ionicons name={icon} size={item.icon ? 19 : 15} color={checked ? c.selectedText : c.accent} />}
          <Text style={[styles.choiceLabel, checked && styles.selectedChoiceLabel]}>{item.label}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

export function IconAction({ icon, label, onPress, disabled, danger, expanded }: {
  icon: ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void;
  disabled?: boolean; danger?: boolean; expanded?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, expanded }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.icon, (disabled || pressed) && styles.dim]}>
    <Ionicons name={icon} size={20} color={danger ? c.danger : c.accent} />
  </Pressable>;
}

export function Reorder({ label, index, length, move }: {
  label: string; index: number; length: number; move: (step: -1 | 1) => void;
}) {
  return <View style={styles.row}>
    <IconAction icon="arrow-up" label={'上移' + label} disabled={index === 0} onPress={() => move(-1)} />
    <IconAction icon="arrow-down" label={'下移' + label} disabled={index === length - 1} onPress={() => move(1)} />
  </View>;
}

export function MenuRow({ title, detail, press, right, accessibilityLabel, icon, tone = 'accent', last }: {
  title: string; detail?: string; press: () => void; right?: ReactNode; accessibilityLabel?: string;
  /** 左邊的小圓圖示 */
  icon?: ComponentProps<typeof Ionicons>['name'];
  /** 圖示和說明文字的顏色：accent 黃、success 綠（已完成）、muted 灰 */
  tone?: 'accent' | 'success' | 'muted';
  /** 一組裡的最後一列：不畫底線 */
  last?: boolean;
}) {
  const color = tone === 'success' ? c.success : tone === 'muted' ? c.textMuted : c.accent;
  return (
    <View style={[styles.menuRow, last && styles.menuRowLast]}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={press}
        style={({ pressed }) => [styles.menuButton, pressed && styles.dim]}>
        {icon && <View style={[styles.menuIcon, tone === 'success' && styles.menuIconSuccess, tone === 'muted' && styles.menuIconMuted]}>
          <Ionicons name={icon} size={19} color={color} />
        </View>}
        <View style={styles.grow}>
          <Text style={styles.label}>{title}</Text>
          {!!detail && <Text style={[styles.hint, tone === 'success' && { color: c.success }]}>{detail}</Text>}
        </View>
        {/* 右邊已經有「編輯」等按鈕時不再畫箭頭，名稱才不會被擠成兩行 */}
        {!right && <Ionicons name="chevron-forward" size={16} color={c.textMuted} />}
      </Pressable>
      {right}
    </View>
  );
}

export type Confirmation = { title: string; message?: string; action: string; confirm: () => void };
export type Confirm = (value: Confirmation) => void;

export function ConfirmationDialog({ value, close }: { value: Confirmation | null; close: () => void }) {
  return <Modal visible={!!value} transparent animationType="fade" onRequestClose={close}>
    <View style={styles.scrim}>
      {value && <View style={styles.dialog} accessibilityViewIsModal>
        <Heading>{value.title}</Heading>
        {value.message && <Hint>{value.message}</Hint>}
        <View style={styles.actions}>
          <AppButton title="取消" variant="secondary" onPress={close} />
          <AppButton title={value.action} variant="destructive" onPress={() => { close(); value.confirm(); }} />
        </View>
      </View>}
    </View>
  </Modal>;
}

export const styles = StyleSheet.create({
  navAction: {
    minHeight: c.control.minimumHitSize, maxWidth: 92, paddingHorizontal: c.spacing.xxs,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: c.spacing.xxs,
  },
  navActionLabel: { ...c.typography.footnote, fontWeight: '600', color: c.accent, flexShrink: 1 },
  navPrimary: {
    minHeight: 34, maxWidth: 92, marginRight: c.spacing.xxs, paddingHorizontal: 14, borderRadius: 999,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: c.primaryFill,
  },
  navPrimaryLabel: { fontSize: 15, fontWeight: '700', color: c.textOnPrimary, flexShrink: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: c.layout.screenPadding, paddingVertical: c.spacing.sm, gap: c.spacing.sm },
  footer: { paddingHorizontal: c.layout.screenPadding, paddingTop: c.spacing.xs, gap: c.spacing.xs,
    backgroundColor: c.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  panel: { gap: c.spacing.xs, padding: c.spacing.sm, borderRadius: c.radius.lg,
    backgroundColor: c.card, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  heading: { ...c.typography.headline, color: c.text },
  sectionTitle: { ...AppStyles.sectionTitle, marginTop: c.spacing.xxs },
  label: { ...c.typography.subheadline, fontWeight: '600', color: c.text },
  required: { color: c.warning },
  hint: { ...c.typography.footnote, color: c.textMuted },
  notice: { ...c.typography.footnote, color: c.warning, padding: c.spacing.sm, backgroundColor: c.warningSoft },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowEnd: { flexDirection: 'row', alignItems: 'flex-end', gap: c.spacing.xxs },
  grow: { flex: 1, minWidth: 0 },
  field: { gap: c.spacing.xxs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: c.spacing.xs },
  input: { ...c.typography.body, minHeight: 44, color: c.text, backgroundColor: c.inset,
    borderColor: c.controlBorder, borderWidth: StyleSheet.hairlineWidth, borderRadius: c.radius.sm,
    paddingHorizontal: c.spacing.sm, paddingVertical: c.spacing.xs },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: c.spacing.xs, minHeight: 44 },
  choice: { minHeight: 44, paddingHorizontal: c.spacing.sm, borderRadius: c.radius.md,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
    flexDirection: 'row', alignItems: 'center', gap: c.spacing.xxs },
  choiceLabel: { color: c.text, fontWeight: '600' },
  selectedChoice: AppStyles.chipSelected,
  selectedChoiceLabel: AppStyles.chipSelectedText,
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.38 },
  menuRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.borderSoft },
  menuRowLast: { borderBottomWidth: 0 },
  menuButton: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: c.spacing.xs, paddingVertical: 5 },
  menuIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentMuted },
  menuIconSuccess: { backgroundColor: c.successSoft },
  menuIconMuted: { backgroundColor: c.inset },
  scrim: { flex: 1, justifyContent: 'center', padding: c.spacing.lg, backgroundColor: c.overlay },
  dialog: { alignSelf: 'center', width: '100%', maxWidth: 420, padding: c.spacing.lg,
    gap: c.spacing.sm, backgroundColor: c.panel, borderRadius: c.radius.xl, borderWidth: 1, borderColor: c.border },
});
