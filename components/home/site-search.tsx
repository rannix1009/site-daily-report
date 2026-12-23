import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useState, useDeferredValue } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { AppTheme as c } from '@/constants/app-theme';
import { AppButton } from '@/components/ui/app-button';
import { projects, storageFor } from '@/lib/projectStorage';
import { createDailyReportStorage } from '@/lib/daily-report/storage';
import { webTemplateIndex } from '@/lib/pdfTemplateStorage';
import { indexSite, matchRecords, SEARCH_KEYS, SEARCH_LABELS, type SearchHit, type SearchType } from '@/lib/siteSearch';
import { flushJsonSoon } from '@/lib/coalescedStorage';
import { showToast } from '@/lib/toast';
import { s } from './workspace-styles';

export function SiteSearch({ open, pro, places, reminder }: {
  reminder: string;
  open: (route: string, params?: Record<string, string>) => void; pro: boolean;
  places: { title: string; subtitle: string; route: string }[];
}) {
  const [all, setAll] = useState(Boolean(reminder));
  const [type, setType] = useState<SearchType | undefined>(reminder ? 'todo' : undefined);
  const [query, setQuery] = useState(reminder ? reminder + ' 未完成' : '');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [detail, setDetail] = useState<SearchHit>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(true);
  const { sites, active } = projects();
  const term = useDeferredValue(query.trim());
  useEffect(() => {
    let live = true;
    setHits([]); setPending(true); setFailed(false);
    async function load() {
      await flushJsonSoon();
      const results: SearchHit[] = [];
      for (const site of sites) {
        if (!live) return;
        if (!all && site.id !== active) continue;
        const store = storageFor(site.id);
        const raw = new Map<string, unknown>();
        const keys = SEARCH_KEYS.filter(key => pro || !/^(?:customPdf|material|curtainWall)/.test(key));
        for (const [key, value] of await store.multiGet(keys)) {
          if (!value) continue;
          try { raw.set(key, JSON.parse(value)); } catch { if (live) setFailed(true); }
        }
        if (pro && Platform.OS === 'web') {
          try { raw.set('customPdfTemplates_v1', await webTemplateIndex(site.id)); } catch { if (live) setFailed(true); }
        }
        const reports = await createDailyReportStorage(store).loadReports(() => { if (live) setFailed(true); });
        results.push(...indexSite(site, raw, reports));
      }
      if (live) setHits(results.sort((a, b) => b.date.localeCompare(a.date)));
    }
    void load().catch(() => { if (live) setFailed(true); }).finally(() => { if (live) setPending(false); });
    return () => { live = false; };
  }, [active, all, pro, sites]);
  const matches = useMemo(() => {
    const filtered = matchRecords(hits, term, type);
    return reminder && type === 'todo' && term === reminder + ' 未完成'
      ? filtered.filter(hit => !hit.site.archived && hit.dueDate === reminder && !hit.completed) : filtered;
  }, [hits, reminder, term, type]);
  const types = useMemo(() => [...new Set(hits.map(r => r.kind))], [hits]);
  const features = !term || type ? [] : places.filter(p => (p.title + p.subtitle).toLowerCase().includes(term.toLowerCase()));
  if (detail) return <ScrollView contentContainerStyle={s.list}>
    <View style={s.row}><AppButton title="回到結果" size="compact" variant="secondary" onPress={() => setDetail(undefined)} /></View>
    <Text style={s.hint}>{[detail.site.name, SEARCH_LABELS[detail.kind], detail.date].filter(Boolean).join(' · ')}</Text>
    <Text style={s.heading} selectable>{detail.title}</Text>
    {!!detail.detail && <Text style={s.body} selectable>{detail.detail}</Text>}
    {detail.site.id === active ? <AppButton title={'開啟' + SEARCH_LABELS[detail.kind]}
      onPress={() => open('/' + detail.kind, detail.params)} /> :
      <Text style={s.hint}>這筆資料屬於「{detail.site.name}」。請從首頁切換工地後再編輯。</Text>}
    <AppButton title="複製文字" variant="secondary" onPress={() => {
      void Clipboard.setStringAsync(detail.detail || detail.title).then(() => showToast('已複製'))
        .catch(() => showToast('複製失敗，請再試一次', 'error'));
    }} />
  </ScrollView>;
  return <>
    <View style={s.search}>
      <View style={s.row}>
        <Ionicons name="search" color={c.accent} size={22} />
        <TextInput style={[s.input, s.flex]} placeholder="搜尋功能、樓層、標籤、工項…" placeholderTextColor={c.textDim}
          accessibilityLabel="搜尋工地資料" value={query} autoFocus={!reminder} clearButtonMode="while-editing" onChangeText={setQuery} returnKeyType="search" />
      </View>
      {sites.length > 1 && <View style={s.row}>
        {[false, true].map(value => <AppButton key={String(value)} selected={all === value} size="compact"
          title={value ? '所有工地（含封存）' : '目前工地'} onPress={() => { setAll(value); setType(undefined); }} />)}
      </View>}
      {!!types.length && <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.row}>
        {[undefined, ...types].map(t => <AppButton key={t ?? 'all'} title={t ? SEARCH_LABELS[t] : '全部'} size="compact"
          selected={t === type} onPress={() => setType(t)} />)}
      </ScrollView>}
      {failed && <Text style={s.error}>有部分紀錄無法讀取，結果可能不完整。</Text>}
      {!!term && !pending && <Text style={s.hint}>找到 {matches.length} 筆紀錄{features.length ? '、' + features.length + ' 個功能' : ''}</Text>}
    </View>
    <FlatList data={matches} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={s.list}
      keyExtractor={(hit, i) => [hit.site.id, hit.kind, hit.id, i].join('|')}
      ListHeaderComponent={features.length ? <View style={s.rowWrap}>{features.map(p => <AppButton key={p.route} title={p.title}
        size="compact" variant="secondary" onPress={() => open(p.route)} />)}</View> : null}
      ListEmptyComponent={pending ? <ActivityIndicator color={c.accent} /> : !features.length ?
        <Text style={s.hint}>{term ? '沒有符合的紀錄，試試更短的關鍵字。' : '例如「29F 查驗」或「2026/12」。可用空格組合關鍵字，搜尋只在裝置上進行。'}</Text> : null}
      renderItem={({ item }) => <Pressable style={s.card} accessibilityRole="button"
        onPress={() => { Keyboard.dismiss(); setDetail(item); }}>
        <View style={s.row}><Text style={s.gold}>{SEARCH_LABELS[item.kind]}</Text>
          <Text numberOfLines={1} style={[s.flex, s.hint]}>{item.site.name}{item.site.archived && ' · 已封存'}</Text>
          <Text style={s.hint}>{item.date}</Text></View>
        <Text style={s.title} numberOfLines={2}>{item.title}</Text>
        {!!item.detail && item.detail !== item.title && <Text style={s.hint} numberOfLines={2}>{item.detail}</Text>}
      </Pressable>} />
  </>;
}
