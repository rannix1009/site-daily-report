import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn, useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from '@/components/ui/app-button';
import { AppFeatureCard } from '@/components/ui/app-feature-card';
import { AppTheme as c } from '@/constants/app-theme';
import { PRO_ONLY_FEATURES } from '@/constants/pro-plan';
import { useAppWindowDimensions } from '@/hooks/use-app-window-dimensions';
import { useIsPro } from '@/lib/subscription';
import { reloadApp } from '@/lib/appReload';
import { flushBeforeTransfer } from '@/lib/coalescedStorage';
import { syncTodoReminders } from '@/lib/todoReminders';
import { favoriteColumns } from '@/lib/favoriteGrid';
import { favoriteIds, type ProjectChange, type Projects } from '@/lib/projects';
import { AddableGrid, FavoriteGrid } from './favorite-grid';
import storage, { changeProject, projects, currentSite } from '@/lib/projectStorage';
import { SiteSearch } from './site-search';
import { s } from './workspace-styles';

const FAVORITES = 'site-daily-report.home-favorites.v1';
const DEFAULTS = ['daily_report', 'explore', 'todo', 'voice_log'];
type Feature = { id: string; route: string; title: string; subtitle: string; icon: string };
type Group = { title: string; items: Feature[] };
const TITLES = { sites: '管理工地', favorites: '自訂常用功能', search: '全 App 搜尋' };
const SWITCH_FADE_MS = 220;

/** 切換工地時先淡入這一頁（深色底、工地名稱、轉圈），再交給重新載入畫面，不會白屏閃一下 */
function SwitchingCover({ name }: { name: string }) {
  return <Animated.View entering={FadeIn.duration(SWITCH_FADE_MS)} style={s.cover}
    accessibilityLiveRegion="polite" accessibilityLabel={`正在切換到${name}`}>
    <Ionicons name="business-outline" color={c.accent} size={34} />
    <Text style={s.hint}>正在切換到</Text>
    <Text style={s.heading} numberOfLines={2}>{name}</Text>
    <ActivityIndicator size="large" color={c.accent} style={{ marginTop: 8 }} />
  </Animated.View>;
}

function ProjectManager({ data, changed, switching }: {
  data: Projects; changed: (next: Projects) => void; switching: (name: string | null) => void;
}) {
  const [editing, setEditing] = useState<string>();
  const [name, setName] = useState('');
  const [target, setTarget] = useState<ProjectChange>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const run = async (change: ProjectChange) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError('');
    try {
      await flushBeforeTransfer();
      const next = await changeProject(change);
      if (change.type === 'switch') {
        switching(data.sites.find(site => site.id === change.id)?.name ?? '');
        // 等過場畫面淡入完成再重新載入，畫面才會順順地接上
        await new Promise(resolve => setTimeout(resolve, SWITCH_FADE_MS + 60));
        await reloadApp();
        return;
      }
      changed(next);
      if (change.type === 'archive' || change.type === 'restore') void syncTodoReminders();
      setTarget(undefined); setEditing(undefined); setName('');
      if (change.type === 'add') setTarget({ type: 'switch', id: change.id });
    } catch (e) {
      switching(null);
      setError(e instanceof Error ? e.message : '無法儲存，請重試。');
    } finally { setBusy(false); lock.current = false; }
  };
  const selected = data.sites.find(site => site.id === target?.id);
  if (target && selected) return <View style={s.list}>
    <Text style={s.heading}>{target.type === 'switch' ? '切換到' : '封存'}「{selected.name}」？</Text>
    <Text style={s.body}>{target.type === 'switch'
      ? 'App 會重新載入。請先儲存編輯中的內容，並等候匯入或錄音結束。'
      : '日報、照片等資料會保留，待辦提醒暫停。需要時可解除封存。'}</Text>
    {!!error && <Text style={s.error}>{error}</Text>}
    <AppButton title={target.type === 'switch' ? '切換工地' : '確認封存'} onPress={() => void run(target)} loading={busy} />
    <AppButton title="取消" variant="secondary" disabled={busy} onPress={() => { setTarget(undefined); setError(''); }} />
  </View>;
  return <ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
    <Text style={s.hint}>日報、待辦、備忘錄、材料、影像與表單各自保存。原有紀錄留在第一個工地。訂閱與 AI 額度共用。</Text>
    {editing !== undefined ? <>
      <Text style={s.title}>{editing ? '修改工地名稱' : '新增工地'}</Text>
      <TextInput style={s.input} autoFocus value={name} accessibilityLabel="工地名稱" maxLength={60}
        placeholder="例如 台北雙星 C 棟" placeholderTextColor={c.textDim} onChangeText={setName} />
      {!!editing && <Text style={s.hint}>只修改工地清單名稱，已填內容與自訂浮水印保留原名。</Text>}
      <AppButton title={editing ? '儲存名稱' : '建立工地'} disabled={!name.trim()} loading={busy} onPress={() =>
        void run(editing ? { type: 'rename', id: editing, name } : { type: 'add', name,
          id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) })} />
      <AppButton title="取消" variant="secondary" disabled={busy} onPress={() => { setEditing(undefined); setError(''); }} />
    </> : <AppButton title="新增工地" icon={<Ionicons name="add" size={21} color={c.textOnPrimary} />}
      onPress={() => { setEditing(''); setName(''); setError(''); }} />}
    {!!error && <Text style={s.error}>{error}</Text>}
    {editing === undefined && [...data.sites].sort((a,b) => Number(a.archived) - Number(b.archived)).map(site => {
      const active = site.id === data.active;
      return <View key={site.id} style={[s.card, active && s.outline]}>
        <View style={s.row}>
          <Ionicons name="business-outline" color={active ? c.accent : c.textMuted} size={20} />
          <Text style={[s.title,s.flex]}>{site.name}</Text>
          {(active || site.archived) && <Text style={s.gold}>{active ? '使用中' : '已封存'}</Text>}
        </View>
        <View style={s.rowWrap}>
          {!active && <AppButton size="compact" title={site.archived ? '解除封存' : '切換'} disabled={busy}
            onPress={() => site.archived ? void run({ type: 'restore', id: site.id }) : setTarget({ type: 'switch', id: site.id })} />}
          <AppButton title="改名" variant="secondary" size="compact" disabled={busy}
            onPress={() => { setName(site.name); setEditing(site.id); setError(''); }} />
          {!active && !site.archived && <AppButton size="compact" title="封存" variant="plain" disabled={busy}
            onPress={() => setTarget({ type: 'archive', id: site.id })} />}
        </View>
      </View>;
    })}
  </ScrollView>;
}

/* 自訂常用功能：上面「放在首頁」排成和首頁一樣的方塊（手機兩欄、iPad 四欄，由左到右、由上到下），
   長按方塊拖到想要的位置；下面「其他功能」點一下加到首頁最後面。 */
function EditFavorites({ ids, items, saved }: { ids: string[]; items: Feature[]; saved: (ids: string[]) => void }) {
  const [list, setList] = useState(() => ids.filter(id => items.some(item => item.id === id)));
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  // 拖曳時畫面不捲動、靠近上下邊緣會自動捲
  const [dragging, setDragging] = useState(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({ onScroll: event => { scrollOffset.value = event.contentOffset.y; } });
  const { width } = useAppWindowDimensions();
  const columns = favoriteColumns(width);
  const chosen = list.map(id => items.find(item => item.id === id)).filter((item): item is Feature => !!item);
  const others = items.filter(item => !list.includes(item.id));
  return <View style={s.flex}>
    <Animated.ScrollView ref={scrollRef} contentContainerStyle={s.list} scrollEnabled={!dragging}
      onScroll={onScroll} scrollEventThrottle={16} onContentSizeChange={(_w, h) => { contentHeight.value = h; }}>
      <Text style={s.hint}>下面的排列就是首頁的樣子：由左到右、由上到下。其他功能仍可從「全部功能」開啟。</Text>
      <View style={s.row}>
        <Text style={[s.sectionLabel, s.flex]}>放在首頁（{chosen.length}）</Text>
        {chosen.length > 1 && <Text style={s.featureSub}>長按方塊拖曳排序</Text>}
      </View>
      {chosen.length ? <FavoriteGrid items={chosen} columns={columns} scrollRef={scrollRef} scrollOffset={scrollOffset}
        contentHeight={contentHeight} onChange={setList} onDragActiveChange={setDragging}
        onRemove={id => setList(current => current.filter(item => item !== id))} />
        : <Text style={s.empty}>首頁還沒有常用功能，從下面點一下加入。</Text>}
      {!!others.length && <Text style={[s.sectionLabel, s.gap]}>其他功能（點一下加到首頁）</Text>}
      {!!others.length && <AddableGrid items={others} columns={columns}
        onAdd={id => setList(current => current.includes(id) ? current : [...current, id])} />}
    </Animated.ScrollView>
    <View style={s.footer}>
      {error && <Text style={s.error}>儲存失敗，請再試一次。</Text>}
      <AppButton title="恢復預設" variant="plain" size="compact" onPress={() => setList(DEFAULTS)} />
      <AppButton title="儲存常用功能" loading={busy} onPress={() => {
        if (busy) return;
        setBusy(true);
        void storage.setItem(FAVORITES, JSON.stringify(list)).then(() => saved(list)).catch(() => { setError(true); setBusy(false); });
      }} />
    </View>
  </View>;
}

export function Workspace({ groups, children, blocked }: { groups: Group[]; children: ReactNode; blocked: boolean }) {
  const [page, setPage] = useState<keyof typeof TITLES>();
  const [data, setData] = useState(projects);
  const [ids, setIds] = useState(DEFAULTS);
  const [expanded, setExpanded] = useState(true);
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { due } = useLocalSearchParams<{ due?: string }>();
  const [reminder, setReminder] = useState('');
  useEffect(() => {
    if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return;
    setReminder(due);
    setPage('search');
    router.setParams({ due: '' });
  }, [due, router]);
  const pro = useIsPro();
  const { width } = useAppWindowDimensions();
  const basis = favoriteColumns(width) === 4 ? '23.5%' : '48%';
  const items = groups.flatMap(group => group.items);
  const site = data.sites.find(item => item.id === data.active) ?? currentSite();
  useFocusEffect(useCallback(() => { setData(projects()); }, []));
  useEffect(() => {
    let live = true;
    void storage.getItem(FAVORITES).then(raw => {
      if (live) {
        const loaded = favoriteIds(raw, groups.flatMap(g => g.items.map(i => i.id)), DEFAULTS);
        setIds(loaded); setExpanded(!raw || !loaded.length);
      }
    }).catch(() => {});
    return () => { live = false; };
  }, [groups]);
  const open = (route: string, params?: Record<string,string>) => {
    setPage(undefined);
    const defaults = route === '/todo' ? { todoId: '' } : route === '/voice_log' ? { memoId: '', journalId: '' }
      : route === '/material' ? { category: '', floor: '' } : {};
    router.push({ pathname: route, params: { ...defaults, ...params } } as Href);
  };
  const card = (item: Feature) => <AppFeatureCard key={item.id} title={item.title} subtitle={item.subtitle}
    icon={item.icon as ComponentProps<typeof AppFeatureCard>['icon']} tint={c.primaryFill}
    badge={!pro && item.id in PRO_ONLY_FEATURES ? '專業版' : undefined}
    onPress={() => open(item.route)} style={{ flexBasis: basis, maxWidth: basis }} />;
  return <>
    <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={'管理工地，' + site.name} disabled={blocked}
        style={[s.bar, s.flex]} onPress={() => { Keyboard.dismiss(); setPage('sites'); }}>
        <Ionicons name="business-outline" color={c.accent} size={20} />
        <Text numberOfLines={1} style={[s.title, s.flex]}>{site.name}</Text>
        <Ionicons name="chevron-down" color={c.textMuted} size={17} />
      </Pressable>
      <Pressable style={s.bar} accessibilityRole="button" onPress={() => { Keyboard.dismiss(); setReminder(''); setPage('search'); }}>
        <Ionicons name="search" size={19} color={c.accent} /><Text style={s.gold}>搜尋</Text>
      </Pressable>
    </View>
    {children}
    <View style={s.row}>
      <Text style={[s.heading,s.flex]}>常用功能</Text>
      <AppButton title="自訂" size="compact" variant="plain" onPress={() => setPage('favorites')}
        icon={<Ionicons name="options-outline" color={c.accent} size={19} />} />
    </View>
    {!!ids.length && <View style={s.grid}>{ids.map(id => items.find(i => i.id === id)).filter((i): i is Feature => !!i).map(card)}</View>}
    {ids.length < items.length && <Pressable style={s.bar} accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded(!expanded)}>
      <Ionicons name="grid-outline" color={c.accent} size={19} /><Text style={[s.title,s.flex]}>全部功能</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} color={c.textMuted} size={17} />
    </Pressable>}
    {expanded && groups.map(group => {
      const rest = group.items.filter(item => !ids.includes(item.id));
      return rest.length ? <View key={group.title} style={s.section}>
        <Text style={s.hint} accessibilityRole="header">{group.title}</Text>
        <View style={s.grid}>{rest.map(card)}</View>
      </View> : null;
    })}
    {page && <Modal visible animationType="slide" onRequestClose={() => { if (switchingTo === null) setPage(undefined); }}>
      {/* Modal 裡要有自己的手勢根節點，「自訂常用功能」的拖移排序才拖得動 */}
      <GestureHandlerRootView style={s.flex}>
      <KeyboardAvoidingView style={[s.modal, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 8) }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.header}>
          <Text accessibilityRole="header" style={[s.sheetTitle,s.flex]}>{TITLES[page]}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="關閉" onPress={() => setPage(undefined)} style={s.close} hitSlop={8}>
            <Ionicons name="close" size={20} color={c.textSecondary} />
          </Pressable>
        </View>
        {page === 'sites' ? <ProjectManager data={data} changed={setData} switching={setSwitchingTo} /> : page === 'search'
          ? <SiteSearch key={reminder} reminder={reminder} places={items} open={open} pro={pro} />
          : <EditFavorites items={items} ids={ids} saved={next => { setIds(next); setExpanded(!next.length); setPage(undefined); }} />}
      </KeyboardAvoidingView>
      {switchingTo !== null && <SwitchingCover name={switchingTo} />}
      </GestureHandlerRootView>
    </Modal>}
  </>;
}
