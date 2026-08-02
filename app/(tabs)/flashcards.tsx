/**
 * flashcards.tsx
 * 結構工程技師｜閃卡複習系統（App 分頁版）
 *
 * 放置位置：app/(tabs)/flashcards.tsx
 * （資料夾內任何 .tsx 檔會被 Expo Router 自動視為路由，因此本檔案採單檔內聯設計，
 *   不從 components/ 資料夾匯入任何自訂元件，避免 Metro bundler 解析問題。）
 *
 * 使用前請確認以下套件已安裝：
 *   已有（多半你專案裡已裝過）：
 *     @react-native-async-storage/async-storage
 *     react-native-safe-area-context
 *     @expo/vector-icons（Expo 專案預設內建）
 *   需要新安裝（用於匯出／匯入備份 JSON）：
 *     npx expo install expo-file-system expo-sharing expo-document-picker
 *
 * 如果你的 app/(tabs)/_layout.tsx 是用 <Tabs.Screen name="..."> 手動註冊分頁，
 * 記得加一行，例如：
 *   <Tabs.Screen name="flashcards" options={{ title: '閃卡複習', tabBarIcon: ({color,size}) => <Ionicons name="school-outline" size={size} color={color} /> }} />
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  Pressable,
  TextInput,
  Modal,
  Alert,
  Animated,
  PanResponder,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as DocumentPicker from "expo-document-picker";
import { Ionicons } from "@expo/vector-icons";

/* ============================================================================
   1. TYPES
   ============================================================================ */
type Status = "new" | "learning" | "mastered";
type ViewMode = "study" | "manage" | "categories" | "stats";

interface Category {
  id: string;
  name: string;
  short: string;
  color: string;
}

interface FlashcardItem {
  id: string;
  categoryId: string;
  front: string;
  back: string;
  tags: string[];
  status: Status;
  starred: boolean;
  reviewCount: number;
  createdAt: number;
  lastReviewed?: number;
}

/* ============================================================================
   2. CONSTANTS / DESIGN TOKENS
   ============================================================================ */
const STORAGE_KEY = "structural_exam_flashcards_v1";

const COLORS = {
  bg: "#0b2036",
  surface: "#123350",
  surface2: "#17405f",
  surface3: "#1d4a6c",
  border: "#2c5578",
  borderSoft: "#1e4463",
  line: "#5fa8d3",
  text: "#eaf2f8",
  textMuted: "#8fabc2",
  textFaint: "#5f7f99",
  mark: "#e2603f",
  markSoft: "rgba(226,96,63,0.16)",
  go: "#4fa98a",
  goSoft: "rgba(79,169,138,0.16)",
  star: "#e8b23d",
  starSoft: "rgba(232,178,61,0.16)",
  darkText: "#0b2036",
};

// 全部通過 WCAG AA（深色文字置於色塊上 ≥ 4.5:1）
const SWATCHES = [
  "#5b8ec9",
  "#3fb0a6",
  "#c98a4b",
  "#7d93b0",
  "#ad8760",
  "#d85f70",
  "#8d7dc9",
  "#5fa8d3",
  "#e8934a",
  "#4fa98a",
];

const TAB_LABELS: Record<ViewMode, string> = {
  study: "複習模式",
  manage: "卡片管理",
  categories: "科目設定",
  stats: "學習統計",
};

const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

/* ============================================================================
   3. HELPERS
   ============================================================================ */
function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function statusLabel(status: Status): string {
  if (status === "mastered") return "已熟記";
  if (status === "learning") return "還不熟";
  return "未學習";
}
function statusColor(status: Status): string {
  if (status === "mastered") return COLORS.go;
  if (status === "learning") return COLORS.star;
  return COLORS.textMuted;
}

// 簡易 LaTeX -> 可讀純文字轉換（RN 無法像網頁版用 KaTeX 渲染公式，
// 這裡把常見符號／上下標轉成可讀的 unicode，其餘保留原始純文字）
const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ",
  epsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", nu: "ν",
  pi: "π", rho: "ρ", sigma: "σ", Sigma: "Σ", tau: "τ",
  phi: "φ", omega: "ω", Omega: "Ω", sum: "∑", infty: "∞",
  times: "×", cdot: "·", leq: "≤", geq: "≥", neq: "≠",
  approx: "≈", pm: "±", sqrt: "√", sim: "~", circ: "°",
  angle: "∠", perp: "⊥", parallel: "∥", ldots: "…",
};
const SUP_MAP: Record<string, string> = { "0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹","+":"⁺","-":"⁻","n":"ⁿ" };
const SUB_MAP: Record<string, string> = { "0":"₀","1":"₁","2":"₂","3":"₃","4":"₄","5":"₅","6":"₆","7":"₇","8":"₈","9":"₉" };

function isAllMappable(s: string, map: Record<string, string>): boolean {
  return s.length > 0 && s.split("").every((ch) => map[ch] !== undefined);
}
function toMapped(s: string, map: Record<string, string>): string {
  return s.split("").map((ch) => map[ch] ?? ch).join("");
}

export function formatMathText(input: string): string {
  if (!input) return "";
  let out = input;
  out = out.replace(/\\text\{([^}]*)\}/g, "$1");
  out = out.replace(/\\d?frac\{([^}]*)\}\{([^}]*)\}/g, "($1)/($2)");
  out = out.replace(/\\sqrt\{([^}]*)\}/g, "√($1)");
  out = out.replace(/\\([A-Za-z]+)/g, (m, name) => GREEK[name] ?? m);
  out = out.replace(/\^\{([^}]*)\}/g, (_m, g) => (isAllMappable(g, SUP_MAP) ? toMapped(g, SUP_MAP) : "^" + g));
  out = out.replace(/\^([0-9A-Za-z])/g, (_m, g) => (isAllMappable(g, SUP_MAP) ? toMapped(g, SUP_MAP) : "^" + g));
  out = out.replace(/_\{([^}]*)\}/g, (_m, g) => (isAllMappable(g, SUB_MAP) ? toMapped(g, SUB_MAP) : "_" + g));
  out = out.replace(/_([0-9A-Za-z])/g, (_m, g) => (isAllMappable(g, SUB_MAP) ? toMapped(g, SUB_MAP) : "_" + g));
  out = out.replace(/\\[,;:!]/g, " ");
  out = out.replace(/\\ /g, " ");
  out = out.replace(/\$\$?/g, "");
  out = out.replace(/[ \t]+/g, " ").trim();
  return out;
}

/* ============================================================================
   4. DEFAULT DATA（六大科目＋每科一張範例卡，可直接刪除）
   ============================================================================ */
function defaultData(): { categories: Category[]; cards: FlashcardItem[] } {
  const categories: Category[] = [
    { id: "cat_mat", name: "材料力學", short: "材料力學", color: "#5b8ec9" },
    { id: "cat_struct", name: "結構學", short: "結構學", color: "#3fb0a6" },
    { id: "cat_rc", name: "鋼筋混凝土設計與預力混凝土設計", short: "RC/PC設計", color: "#c98a4b" },
    { id: "cat_steel", name: "鋼結構設計", short: "鋼結構", color: "#7d93b0" },
    { id: "cat_soil", name: "土壤力學與基礎設計", short: "土壤/基礎", color: "#ad8760" },
    { id: "cat_seismic", name: "結構動力分析與耐震設計", short: "動力/耐震", color: "#d85f70" },
  ];
  const now = Date.now();
  function card(categoryId: string, front: string, back: string, tags: string[]): FlashcardItem {
    return { id: uid("c"), categoryId, front, back, tags, status: "new", starred: false, reviewCount: 0, createdAt: now };
  }
  const cards: FlashcardItem[] = [
    card("cat_mat", "何謂材料的「降伏強度」(Yield Strength)？", "材料在應力-應變曲線上，開始產生永久（塑性）變形時所對應的應力值。超過此點後，材料卸載後無法恢復原狀，常用符號 $f_y$ 表示。例如 SD420 鋼筋 $f_y = 420\\,\\text{MPa}$。", ["範例", "材料性質"]),
    card("cat_struct", "何謂「靜不定結構」？其靜不定度如何判別？", "僅用靜力平衡方程式（$\\sum F_x=0,\\ \\sum F_y=0,\\ \\sum M=0$）無法求解全部支承反力或內力的結構，稱為靜不定結構。靜不定度 = 未知反力（含內力）數 − 可用平衡方程式數。", ["範例", "基本觀念"]),
    card("cat_rc", "混凝土抗壓強度設計值一般以何符號表示？常用強度範圍為何？", "以 $f_c'$（28 天圓柱試體抗壓強度）表示。台灣一般建築常用 $f_c' = 210\\sim280\\ \\text{kgf/cm}^2$（約 21~28 MPa），耐震設計常提高至 280 以上。", ["範例", "材料強度"]),
    card("cat_steel", "鋼結構設計中「側向扭轉挫屈」(LTB) 發生的條件為何？", "當梁受彎矩作用、受壓翼板缺乏足夠側向支撐時，梁可能同時發生側向位移與扭轉的挫屈破壞模式，稱為側向扭轉挫屈，常發生於未受側撐的長跨梁。", ["範例", "挫屈"]),
    card("cat_soil", "何謂「有效應力」(Effective Stress) 原理？", "由 Terzaghi 提出：$\\sigma' = \\sigma - u$，其中 $\\sigma$ 為總應力、$u$ 為孔隙水壓、$\\sigma'$ 為有效應力，是控制土壤強度與變形行為的關鍵應力。", ["範例", "土壤力學"]),
    card("cat_seismic", "「反應譜」(Response Spectrum) 的定義為何？", "描述單自由度系統在特定地震歷時作用下，其最大反應（位移、速度或加速度）隨系統自然週期變化的關係曲線，是耐震設計評估地震力的重要工具。", ["範例", "耐震設計"]),
  ];
  return { categories, cards };
}

/* ============================================================================
   5. SMALL INLINE UI PIECES
   ============================================================================ */
function Chip({
  label,
  color,
  active,
  onPress,
}: {
  label: string;
  color?: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      {color ? <View style={[styles.chipDot, { backgroundColor: color }]} /> : null}
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function StatusBadge({ status }: { status: Status }) {
  return (
    <View style={[styles.statusBadge, { borderColor: statusColor(status) }]}>
      <Text style={[styles.statusBadgeText, { color: statusColor(status) }]}>{statusLabel(status)}</Text>
    </View>
  );
}

function CornerBrackets() {
  return (
    <>
      <View style={[styles.corner, styles.cornerTL]} />
      <View style={[styles.corner, styles.cornerTR]} />
      <View style={[styles.corner, styles.cornerBL]} />
      <View style={[styles.corner, styles.cornerBR]} />
    </>
  );
}

/* ============================================================================
   6. MAIN SCREEN
   ============================================================================ */
export default function FlashcardsScreen() {
  const insets = useSafeAreaInsets();

  const [loaded, setLoaded] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [cards, setCards] = useState<FlashcardItem[]>([]);

  const [view, setView] = useState<ViewMode>("study");

  // ---- study filters / deck ----
  const [filterCatIds, setFilterCatIds] = useState<string[]>([]);
  const [filterStatus, setFilterStatus] = useState<"all" | Status>("all");
  const [filterStar, setFilterStar] = useState(false);
  const [shuffled, setShuffled] = useState(false);
  const [deck, setDeck] = useState<string[]>([]);
  const [deckIndex, setDeckIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const flipAnim = useRef(new Animated.Value(0)).current;

  // ---- manage filters ----
  const [manageSearch, setManageSearch] = useState("");
  const [manageStatus, setManageStatus] = useState<"all" | Status>("all");

  // ---- card modal ----
  const [cardModalVisible, setCardModalVisible] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [formCategoryId, setFormCategoryId] = useState("");
  const [formFront, setFormFront] = useState("");
  const [formBack, setFormBack] = useState("");
  const [formTags, setFormTags] = useState("");

  // ---- category modal ----
  const [catModalVisible, setCatModalVisible] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catFormName, setCatFormName] = useState("");
  const [catFormShort, setCatFormShort] = useState("");
  const [catFormColor, setCatFormColor] = useState(SWATCHES[0]);

  /* -------------------- load / persist (loaded-guard pattern) -------------------- */
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const cats: Category[] = Array.isArray(parsed.categories) ? parsed.categories : defaultData().categories;
          const crds: FlashcardItem[] = Array.isArray(parsed.cards) ? parsed.cards : defaultData().cards;
          setCategories(cats);
          setCards(crds);
          setFilterCatIds(cats.map((c) => c.id));
        } else {
          const d = defaultData();
          setCategories(d.categories);
          setCards(d.cards);
          setFilterCatIds(d.categories.map((c) => c.id));
        }
      } catch (e) {
        const d = defaultData();
        setCategories(d.categories);
        setCards(d.cards);
        setFilterCatIds(d.categories.map((c) => c.id));
        setStorageOk(false);
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return; // 尚未完成初次載入前，絕不寫回，避免覆蓋舊資料
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ categories, cards }))
      .then(() => setStorageOk(true))
      .catch(() => setStorageOk(false));
  }, [categories, cards, loaded]);

  /* -------------------- deck building -------------------- */
  useEffect(() => {
    const filtered = cards.filter((c) => {
      if (filterCatIds.length > 0 && !filterCatIds.includes(c.categoryId)) return false;
      if (filterStatus !== "all" && c.status !== filterStatus) return false;
      if (filterStar && !c.starred) return false;
      return true;
    });
    let ids = filtered.map((c) => c.id);
    if (shuffled) {
      ids = [...ids];
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
    }
    setDeck(ids);
    setDeckIndex(0);
    setFlipped(false);
    flipAnim.setValue(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, categories, filterCatIds, filterStatus, filterStar, shuffled]);

  const currentCardId = deck[deckIndex];
  const currentCard = useMemo(() => cards.find((c) => c.id === currentCardId) || null, [cards, currentCardId]);
  const masteredCount = useMemo(() => cards.filter((c) => c.status === "mastered").length, [cards]);

  function getCategory(id: string): Category | undefined {
    return categories.find((c) => c.id === id);
  }

  /* -------------------- study interactions -------------------- */
  function handleFlip() {
    if (!currentCard) return;
    Animated.timing(flipAnim, { toValue: flipped ? 0 : 1, duration: 260, useNativeDriver: true }).start();
    setFlipped((f) => !f);
  }
  function goPrev() {
    setDeckIndex((i) => {
      if (i <= 0) return i;
      setFlipped(false);
      flipAnim.setValue(0);
      return i - 1;
    });
  }
  function goNext() {
    setDeckIndex((i) => {
      if (i >= deck.length - 1) return i;
      setFlipped(false);
      flipAnim.setValue(0);
      return i + 1;
    });
  }
  function markStatus(id: string, status: Status) {
    setCards((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status, reviewCount: (c.reviewCount || 0) + 1, lastReviewed: Date.now() } : c))
    );
    setTimeout(goNext, 260);
  }
  function toggleStar(id: string) {
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, starred: !c.starred } : c)));
  }
  function toggleFilterCat(id: string) {
    setFilterCatIds((prev) => {
      const has = prev.includes(id);
      let next = has ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length === 0) next = categories.map((c) => c.id);
      return next;
    });
  }

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dx < -48) goNext();
        else if (gesture.dx > 48) goPrev();
      },
    })
  ).current;

  /* -------------------- card CRUD -------------------- */
  function openAddCard() {
    if (categories.length === 0) {
      Alert.alert("請先新增科目", "請先到「科目設定」新增至少一個科目，才能建立卡片。");
      return;
    }
    setEditingCardId(null);
    setFormCategoryId(categories[0].id);
    setFormFront("");
    setFormBack("");
    setFormTags("");
    setCardModalVisible(true);
  }
  function openEditCard(card: FlashcardItem) {
    setEditingCardId(card.id);
    setFormCategoryId(card.categoryId);
    setFormFront(card.front);
    setFormBack(card.back);
    setFormTags((card.tags || []).join(", "));
    setCardModalVisible(true);
  }
  function saveCardForm() {
    const front = formFront.trim();
    const back = formBack.trim();
    if (!formCategoryId) {
      Alert.alert("請先選擇科目");
      return;
    }
    if (!front || !back) {
      Alert.alert("欄位未填寫", "請填寫正面與背面內容。");
      return;
    }
    const tags = formTags.split(",").map((t) => t.trim()).filter(Boolean);
    if (editingCardId) {
      setCards((prev) => prev.map((c) => (c.id === editingCardId ? { ...c, categoryId: formCategoryId, front, back, tags } : c)));
    } else {
      setCards((prev) => [
        ...prev,
        { id: uid("c"), categoryId: formCategoryId, front, back, tags, status: "new", starred: false, reviewCount: 0, createdAt: Date.now() },
      ]);
    }
    setCardModalVisible(false);
  }
  function deleteCard(id: string) {
    Alert.alert("刪除卡片", "確定要刪除這張卡片嗎？此動作無法復原。", [
      { text: "取消", style: "cancel" },
      { text: "刪除", style: "destructive", onPress: () => setCards((prev) => prev.filter((c) => c.id !== id)) },
    ]);
  }

  /* -------------------- category CRUD -------------------- */
  function openAddCategory() {
    setEditingCatId(null);
    setCatFormName("");
    setCatFormShort("");
    setCatFormColor(SWATCHES[categories.length % SWATCHES.length]);
    setCatModalVisible(true);
  }
  function openEditCategory(cat: Category) {
    setEditingCatId(cat.id);
    setCatFormName(cat.name);
    setCatFormShort(cat.short);
    setCatFormColor(cat.color);
    setCatModalVisible(true);
  }
  function saveCategoryForm() {
    const name = catFormName.trim();
    if (!name) {
      Alert.alert("請輸入科目名稱");
      return;
    }
    const short = catFormShort.trim() || (name.length > 4 ? name.slice(0, 4) : name);
    if (editingCatId) {
      setCategories((prev) => prev.map((c) => (c.id === editingCatId ? { ...c, name, short, color: catFormColor } : c)));
    } else {
      const id = uid("cat");
      setCategories((prev) => [...prev, { id, name, short, color: catFormColor }]);
      setFilterCatIds((prev) => [...prev, id]);
    }
    setCatModalVisible(false);
  }
  function deleteCategory(cat: Category) {
    const count = cards.filter((c) => c.categoryId === cat.id).length;
    const msg = count > 0 ? `此科目底下有 ${count} 張卡片，刪除科目將一併刪除這些卡片，確定要刪除嗎？` : "確定要刪除此科目嗎？";
    Alert.alert("刪除科目", msg, [
      { text: "取消", style: "cancel" },
      {
        text: "刪除",
        style: "destructive",
        onPress: () => {
          setCategories((prev) => prev.filter((c) => c.id !== cat.id));
          setCards((prev) => prev.filter((c) => c.categoryId !== cat.id));
          setFilterCatIds((prev) => prev.filter((id) => id !== cat.id));
        },
      },
    ]);
  }

  /* -------------------- export / import -------------------- */
  async function handleExport() {
    try {
      const payload = { categories, cards, exportedAt: new Date().toISOString() };
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const path = `${FileSystem.cacheDirectory}結構技師閃卡備份_${stamp}.json`;
      await FileSystem.writeAsStringAsync(path, JSON.stringify(payload, null, 2));
      const available = await Sharing.isAvailableAsync();
      if (available) {
        await Sharing.shareAsync(path, { mimeType: "application/json", dialogTitle: "匯出閃卡備份" });
      } else {
        Alert.alert("無法分享", "這台裝置目前不支援分享功能。");
      }
    } catch (e) {
      Alert.alert("匯出失敗", "寫入備份檔時發生錯誤，請稍後再試。");
    }
  }

  async function handleImport() {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
      if (result.canceled || !result.assets || !result.assets[0]) return;
      const content = await FileSystem.readAsStringAsync(result.assets[0].uri);
      const parsed = JSON.parse(content);
      if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.cards)) {
        Alert.alert("檔案格式不正確", "這不是有效的備份檔（缺少 categories 或 cards 欄位）。");
        return;
      }
      Alert.alert(
        "匯入備份",
        "即將將檔案中的資料「合併」至現有題庫中（自動略過已存在的科目與卡片），是否繼續？",
        [
          { text: "取消", style: "cancel" },
          {
            text: "合併匯入",
            onPress: () => {
              let addedCats = 0;
              let addedCards = 0;
              setCategories((prev) => {
                const next = [...prev];
                (parsed.categories as Category[]).forEach((nc) => {
                  if (!next.find((c) => c.id === nc.id)) {
                    next.push(nc);
                    addedCats++;
                  }
                });
                return next;
              });
              setCards((prev) => {
                const next = [...prev];
                (parsed.cards as FlashcardItem[]).forEach((nc) => {
                  if (!next.find((c) => c.id === nc.id)) {
                    next.push(nc);
                    addedCards++;
                  }
                });
                return next;
              });
              setTimeout(() => Alert.alert("匯入完成", `新增了 ${addedCats} 個科目與 ${addedCards} 張卡片。`), 300);
            },
          },
        ]
      );
    } catch (e) {
      Alert.alert("匯入失敗", "無法讀取或解析檔案，請確認是先前匯出的 JSON 備份檔。");
    }
  }

  function handleClearAll() {
    Alert.alert("清空所有資料", "確定要清空所有科目與卡片嗎？此動作無法復原，建議先匯出備份。", [
      { text: "取消", style: "cancel" },
      {
        text: "清空",
        style: "destructive",
        onPress: () => {
          Alert.alert("再次確認", "真的要清空全部資料嗎？", [
            { text: "取消", style: "cancel" },
            {
              text: "確定清空",
              style: "destructive",
              onPress: () => {
                setCategories([]);
                setCards([]);
                setFilterCatIds([]);
              },
            },
          ]);
        },
      },
    ]);
  }

  /* ============================================================================
     RENDER: STUDY VIEW
     ============================================================================ */
  function renderStudyView() {
    const allActive = filterCatIds.length === categories.length;
    const frontRotate = flipAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });
    const backRotate = flipAnim.interpolate({ inputRange: [0, 1], outputRange: ["180deg", "360deg"] });

    return (
      <View style={{ flex: 1 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterBarScroll} contentContainerStyle={styles.filterBarContent}>
          <Chip label="全部科目" active={allActive} onPress={() => setFilterCatIds(categories.map((c) => c.id))} />
          {categories.map((c) => (
            <Chip key={c.id} label={c.short || c.name} color={c.color} active={filterCatIds.includes(c.id)} onPress={() => toggleFilterCat(c.id)} />
          ))}
          <Chip label="全部狀態" active={filterStatus === "all"} onPress={() => setFilterStatus("all")} />
          <Chip label="未學習" active={filterStatus === "new"} onPress={() => setFilterStatus("new")} />
          <Chip label="還不熟" active={filterStatus === "learning"} onPress={() => setFilterStatus("learning")} />
          <Chip label="已熟記" active={filterStatus === "mastered"} onPress={() => setFilterStatus("mastered")} />
          <Chip label="★ 只看星號" active={filterStar} onPress={() => setFilterStar((s) => !s)} />
        </ScrollView>

        {deck.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>目前篩選條件下沒有符合的卡片。</Text>
            <TouchableOpacity style={[styles.btn, styles.btnPrimary, { marginTop: 14 }]} onPress={openAddCard}>
              <Text style={styles.btnPrimaryText}>新增第一張卡片</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.deckProgressRow}>
              <Text style={styles.deckProgressText}>
                {deckIndex + 1} / {deck.length}
              </Text>
              {filterStar ? <Text style={styles.deckProgressText}>已篩選：★星號卡片</Text> : <View />}
            </View>

            <View style={styles.cardStage} {...panResponder.panHandlers}>
              <Pressable onPress={handleFlip} style={styles.cardOuter}>
                <CornerBrackets />
                <Animated.View
                  pointerEvents={flipped ? "none" : "auto"}
                  style={[styles.cardFace, { transform: [{ perspective: 1200 }, { rotateY: frontRotate }] }]}
                >
                  {currentCard && (
                    <>
                      <View style={styles.cardTopbar}>
                        <View style={[styles.catBadge, { backgroundColor: getCategory(currentCard.categoryId)?.color || COLORS.textFaint }]}>
                          <Text style={styles.catBadgeText} numberOfLines={1}>
                            {getCategory(currentCard.categoryId)?.name || "未分類"}
                          </Text>
                        </View>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          {currentCard.starred && <Ionicons name="star" size={14} color={COLORS.star} />}
                          <StatusBadge status={currentCard.status} />
                        </View>
                      </View>
                      <ScrollView style={styles.cardBodyScroll}>
                        <Text style={styles.cardBodyText}>{formatMathText(currentCard.front)}</Text>
                      </ScrollView>
                      <Text style={styles.cardHint}>點擊卡片或左右滑動查看解答／換卡</Text>
                    </>
                  )}
                </Animated.View>

                <Animated.View
                  pointerEvents={flipped ? "auto" : "none"}
                  style={[styles.cardFace, { transform: [{ perspective: 1200 }, { rotateY: backRotate }] }]}
                >
                  {currentCard && (
                    <>
                      <View style={styles.cardTopbar}>
                        <View style={[styles.catBadge, { backgroundColor: getCategory(currentCard.categoryId)?.color || COLORS.textFaint }]}>
                          <Text style={styles.catBadgeText} numberOfLines={1}>
                            {getCategory(currentCard.categoryId)?.name || "未分類"}
                          </Text>
                        </View>
                      </View>
                      <ScrollView style={styles.cardBodyScroll}>
                        <Text style={styles.cardBodyText}>{formatMathText(currentCard.back)}</Text>
                        {currentCard.tags.length > 0 && (
                          <View style={styles.tagRow}>
                            {currentCard.tags.map((t) => (
                              <View key={t} style={styles.tagChip}>
                                <Text style={styles.tagChipText}>#{t}</Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </ScrollView>
                      <Text style={styles.cardHint}>再次點擊翻回題目</Text>
                    </>
                  )}
                </Animated.View>
              </Pressable>
            </View>

            {flipped && currentCard && (
              <View style={styles.reviewRow}>
                <TouchableOpacity style={[styles.btn, styles.btnWarn]} onPress={() => markStatus(currentCard.id, "learning")}>
                  <Text style={styles.btnWarnText}>還不熟</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.btnSuccess]} onPress={() => markStatus(currentCard.id, "mastered")}>
                  <Text style={styles.btnSuccessText}>已熟記</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.controlRow}>
              <TouchableOpacity style={styles.btn} onPress={goPrev} disabled={deckIndex === 0}>
                <Text style={[styles.btnText, deckIndex === 0 && styles.btnTextDisabled]}>← 上一張</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={handleFlip}>
                <Text style={styles.btnPrimaryText}>翻面</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btn} onPress={goNext} disabled={deckIndex >= deck.length - 1}>
                <Text style={[styles.btnText, deckIndex >= deck.length - 1 && styles.btnTextDisabled]}>下一張 →</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.controlRow}>
              <TouchableOpacity style={styles.btn} onPress={() => setShuffled((s) => !s)}>
                <Text style={styles.btnText}>{shuffled ? "🔀 隨機排序（開）" : "🔀 隨機排序"}</Text>
              </TouchableOpacity>
              {currentCard && (
                <TouchableOpacity style={[styles.btn, styles.btnWarnGhost]} onPress={() => toggleStar(currentCard.id)}>
                  <Text style={styles.btnWarnText}>{currentCard.starred ? "★ 取消星號" : "☆ 標記星號"}</Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        )}
      </View>
    );
  }

  /* ============================================================================
     RENDER: MANAGE VIEW
     ============================================================================ */
  function renderManageView() {
    const q = manageSearch.trim().toLowerCase();
    const filtered = cards
      .filter((c) => {
        if (manageStatus !== "all" && c.status !== manageStatus) return false;
        if (q) {
          const hay = (c.front + " " + c.back + " " + c.tags.join(" ")).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return (
      <View style={{ flex: 1 }}>
        <View style={styles.manageToolbar}>
          <TextInput
            style={styles.searchInput}
            placeholder="搜尋題目／解答／標籤…"
            placeholderTextColor={COLORS.textFaint}
            value={manageSearch}
            onChangeText={setManageSearch}
          />
          <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={openAddCard}>
            <Text style={styles.btnPrimaryText}>＋ 新增卡片</Text>
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
          <Chip label="全部狀態" active={manageStatus === "all"} onPress={() => setManageStatus("all")} />
          <Chip label="未學習" active={manageStatus === "new"} onPress={() => setManageStatus("new")} />
          <Chip label="還不熟" active={manageStatus === "learning"} onPress={() => setManageStatus("learning")} />
          <Chip label="已熟記" active={manageStatus === "mastered"} onPress={() => setManageStatus("mastered")} />
        </ScrollView>

        {cards.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>還沒有任何卡片，點右上「新增卡片」開始建立你的題庫。</Text>
          </View>
        ) : filtered.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>沒有符合搜尋／篩選條件的卡片。</Text>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ paddingBottom: 40 }}
            renderItem={({ item }) => {
              const cat = getCategory(item.categoryId);
              return (
                <View style={styles.cardRow}>
                  <View style={[styles.cardRowDot, { backgroundColor: cat?.color || COLORS.textFaint }]} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.cardRowFront} numberOfLines={2}>
                      {item.front}
                    </Text>
                    <View style={styles.cardRowMeta}>
                      <Text style={styles.cardRowMetaText}>{cat?.short || cat?.name || "未分類"}</Text>
                      <Text style={styles.cardRowMetaText}>{statusLabel(item.status)}</Text>
                      {item.starred && <Ionicons name="star" size={11} color={COLORS.star} />}
                    </View>
                  </View>
                  <View style={styles.cardRowActions}>
                    <TouchableOpacity style={[styles.btn, styles.btnSm]} onPress={() => openEditCard(item)}>
                      <Text style={styles.btnSmText}>編輯</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.btn, styles.btnSm, styles.btnDanger]} onPress={() => deleteCard(item.id)}>
                      <Text style={styles.btnDangerText}>刪除</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }}
          />
        )}
      </View>
    );
  }

  /* ============================================================================
     RENDER: CATEGORIES VIEW
     ============================================================================ */
  function renderCategoriesView() {
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={styles.manageToolbar}>
          <View style={{ flex: 1 }} />
          <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={openAddCategory}>
            <Text style={styles.btnPrimaryText}>＋ 新增科目</Text>
          </TouchableOpacity>
        </View>
        {categories.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>還沒有任何科目，先新增一個吧。</Text>
          </View>
        ) : (
          categories.map((c) => {
            const count = cards.filter((x) => x.categoryId === c.id).length;
            return (
              <View key={c.id} style={styles.catRow}>
                <View style={[styles.catSwatch, { backgroundColor: c.color }]} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.catRowName} numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Text style={styles.catRowCount}>{count} 張卡片</Text>
                </View>
                <View style={styles.cardRowActions}>
                  <TouchableOpacity style={[styles.btn, styles.btnSm]} onPress={() => openEditCategory(c)}>
                    <Text style={styles.btnSmText}>編輯</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.btn, styles.btnSm, styles.btnDanger]} onPress={() => deleteCategory(c)}>
                    <Text style={styles.btnDangerText}>刪除</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    );
  }

  /* ============================================================================
     RENDER: STATS VIEW
     ============================================================================ */
  function renderStatsView() {
    const total = cards.length;
    const mastered = cards.filter((c) => c.status === "mastered").length;
    const learning = cards.filter((c) => c.status === "learning").length;
    const fresh = total - mastered - learning;
    const pct = total ? Math.round((mastered / total) * 100) : 0;

    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{total}</Text>
            <Text style={styles.statLabel}>卡片總數</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={[styles.statNumber, { color: COLORS.go }]}>{mastered}</Text>
            <Text style={styles.statLabel}>已熟記</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={[styles.statNumber, { color: COLORS.star }]}>{learning}</Text>
            <Text style={styles.statLabel}>還不熟</Text>
          </View>
        </View>
        <View style={[styles.statCard, { marginBottom: 20 }]}>
          <View style={styles.barTrack}>
            <View style={{ width: `${total ? (mastered / total) * 100 : 0}%`, backgroundColor: COLORS.go, height: "100%" }} />
            <View style={{ width: `${total ? (learning / total) * 100 : 0}%`, backgroundColor: COLORS.star, height: "100%" }} />
          </View>
          <Text style={[styles.statLabel, { marginTop: 8 }]}>
            整體熟記率 {pct}%（未學習 {fresh} 張）
          </Text>
        </View>

        <Text style={styles.sectionTitle}>各科目熟記進度</Text>
        {categories.length === 0 ? (
          <Text style={styles.emptyStateText}>尚未設定科目。</Text>
        ) : (
          categories.map((cat) => {
            const cCards = cards.filter((c) => c.categoryId === cat.id);
            const cMastered = cCards.filter((c) => c.status === "mastered").length;
            const cTotal = cCards.length;
            const cPct = cTotal ? Math.round((cMastered / cTotal) * 100) : 0;
            return (
              <View key={cat.id} style={{ marginBottom: 14 }}>
                <View style={styles.catBarLabelRow}>
                  <Text style={styles.catBarLabelName} numberOfLines={1}>
                    {cat.name}
                  </Text>
                  <Text style={styles.catBarLabelMeta}>
                    {cMastered}/{cTotal} · {cPct}%
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={{ width: `${cPct}%`, backgroundColor: cat.color, height: "100%" }} />
                </View>
              </View>
            );
          })
        )}

        <Text style={styles.sectionTitle}>資料管理</Text>
        <View style={styles.dangerZone}>
          <Text style={styles.dangerZoneText}>清空所有科目與卡片資料（此動作無法復原，建議先匯出備份）。</Text>
          <TouchableOpacity style={[styles.btn, styles.btnSm, styles.btnDanger, { alignSelf: "flex-start" }]} onPress={handleClearAll}>
            <Text style={styles.btnDangerText}>清空所有資料</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  /* ============================================================================
     RENDER: ROOT
     ============================================================================ */
  return (
    <View style={styles.screen}>
      <View style={[styles.header, { marginTop: insets.top + 12 }]}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={styles.headerTitle}>結構工程技師閃卡複習系統</Text>
          <Text style={styles.headerSubtitle}>SHEET — 國家考試自訂題庫．六大專業科目</Text>
        </View>
        <View style={styles.headerRight}>
          <View style={styles.storageRow}>
            <View style={[styles.storageDot, { backgroundColor: storageOk ? COLORS.go : COLORS.star }]} />
            <Text style={styles.storageText}>{storageOk ? "已自動儲存於本機" : "儲存狀態異常"}</Text>
          </View>
          <Text style={styles.statsMiniText}>
            已熟記 <Text style={styles.statsMiniStrong}>{masteredCount}</Text> / {cards.length}
          </Text>
          <View style={styles.headerButtons}>
            <TouchableOpacity style={styles.iconBtn} onPress={handleExport}>
              <Ionicons name="download-outline" size={13} color={COLORS.text} />
              <Text style={styles.iconBtnText}>匯出</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconBtn} onPress={handleImport}>
              <Ionicons name="cloud-upload-outline" size={13} color={COLORS.text} />
              <Text style={styles.iconBtnText}>匯入</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <View style={styles.tabRow}>
        {(Object.keys(TAB_LABELS) as ViewMode[]).map((v) => (
          <TouchableOpacity key={v} onPress={() => setView(v)} style={[styles.tabBtn, view === v && styles.tabBtnActive]}>
            <Text style={[styles.tabText, view === v && styles.tabTextActive]}>{TAB_LABELS[v]}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.body}>
        {!loaded ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>載入中…</Text>
          </View>
        ) : (
          <>
            {view === "study" && renderStudyView()}
            {view === "manage" && renderManageView()}
            {view === "categories" && renderCategoriesView()}
            {view === "stats" && renderStatsView()}
          </>
        )}
      </View>

      {/* ===== CARD MODAL ===== */}
      <Modal visible={cardModalVisible} transparent animationType="fade" onRequestClose={() => setCardModalVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setCardModalVisible(false)} />
          <ScrollView contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled">
            <View style={styles.modal}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalHeaderText}>{editingCardId ? "編輯卡片" : "新增卡片"}</Text>
                <TouchableOpacity onPress={() => setCardModalVisible(false)}>
                  <Ionicons name="close" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>

              <Text style={styles.formLabel}>科目</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                {categories.map((c) => (
                  <Chip key={c.id} label={c.name} color={c.color} active={formCategoryId === c.id} onPress={() => setFormCategoryId(c.id)} />
                ))}
              </ScrollView>

              <Text style={styles.formLabel}>正面（題目／名詞／公式）</Text>
              <TextInput
                style={styles.formTextarea}
                multiline
                value={formFront}
                onChangeText={setFormFront}
                placeholder="例如：何謂降伏強度？"
                placeholderTextColor={COLORS.textFaint}
              />

              <Text style={styles.formLabel}>背面（解答／說明）</Text>
              <TextInput
                style={styles.formTextarea}
                multiline
                value={formBack}
                onChangeText={setFormBack}
                placeholder="例如：材料開始產生永久變形時的應力值…"
                placeholderTextColor={COLORS.textFaint}
              />
              <Text style={styles.formHint}>支援簡易公式符號：例如 $f_y=420\text{`{`}MPa{`}`}$ 或 \sigma、^2、_y 等會自動轉為可讀符號</Text>

              <Text style={styles.formLabel}>標籤（以逗號分隔，選填）</Text>
              <TextInput
                style={styles.formInput}
                value={formTags}
                onChangeText={setFormTags}
                placeholder="例如：基本觀念, 常考"
                placeholderTextColor={COLORS.textFaint}
              />

              <View style={styles.modalFooter}>
                <TouchableOpacity style={styles.btn} onPress={() => setCardModalVisible(false)}>
                  <Text style={styles.btnText}>取消</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={saveCardForm}>
                  <Text style={styles.btnPrimaryText}>儲存卡片</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* ===== CATEGORY MODAL ===== */}
      <Modal visible={catModalVisible} transparent animationType="fade" onRequestClose={() => setCatModalVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setCatModalVisible(false)} />
          <ScrollView contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled">
            <View style={styles.modal}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalHeaderText}>{editingCatId ? "編輯科目" : "新增科目"}</Text>
                <TouchableOpacity onPress={() => setCatModalVisible(false)}>
                  <Ionicons name="close" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>

              <Text style={styles.formLabel}>科目全名</Text>
              <TextInput
                style={styles.formInput}
                value={catFormName}
                onChangeText={setCatFormName}
                placeholder="例如：材料力學"
                placeholderTextColor={COLORS.textFaint}
              />

              <Text style={styles.formLabel}>簡稱（顯示於標籤，選填）</Text>
              <TextInput
                style={styles.formInput}
                value={catFormShort}
                onChangeText={setCatFormShort}
                placeholder="留空則自動取前 4 字"
                placeholderTextColor={COLORS.textFaint}
              />

              <Text style={styles.formLabel}>顏色</Text>
              <View style={styles.swatchPicker}>
                {SWATCHES.map((hex) => (
                  <TouchableOpacity
                    key={hex}
                    onPress={() => setCatFormColor(hex)}
                    style={[styles.swatch, { backgroundColor: hex }, catFormColor === hex && styles.swatchSelected]}
                  />
                ))}
              </View>

              <View style={styles.modalFooter}>
                <TouchableOpacity style={styles.btn} onPress={() => setCatModalVisible(false)}>
                  <Text style={styles.btnText}>取消</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={saveCategoryForm}>
                  <Text style={styles.btnPrimaryText}>儲存科目</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

/* ============================================================================
   7. STYLES
   ============================================================================ */
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    marginHorizontal: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderBottomWidth: 3,
    borderBottomColor: COLORS.line,
    borderRadius: 6,
    backgroundColor: COLORS.surface,
    padding: 14,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  headerTitle: { fontFamily: MONO, fontWeight: "700", fontSize: 14, color: COLORS.text, letterSpacing: 0.4 },
  headerSubtitle: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  headerRight: { alignItems: "flex-end", gap: 4 },
  storageRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  storageDot: { width: 7, height: 7, borderRadius: 4 },
  storageText: { fontFamily: MONO, fontSize: 10, color: COLORS.textMuted },
  statsMiniText: { fontFamily: MONO, fontSize: 11, color: COLORS.textMuted },
  statsMiniStrong: { color: COLORS.go, fontWeight: "700" },
  headerButtons: { flexDirection: "row", gap: 6, marginTop: 4 },
  iconBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface2,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  iconBtnText: { fontFamily: MONO, fontSize: 11, color: COLORS.text },

  tabRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  tabBtn: { paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabBtnActive: { borderBottomColor: COLORS.mark },
  tabText: { fontFamily: MONO, fontSize: 12, color: COLORS.textMuted },
  tabTextActive: { color: COLORS.text },

  body: { flex: 1, paddingHorizontal: 16, paddingTop: 14 },

  filterBarScroll: { marginBottom: 14 },
  filterBarContent: { gap: 8, paddingRight: 8, alignItems: "center" },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginRight: 8,
  },
  chipActive: { borderColor: COLORS.line, backgroundColor: COLORS.surface2 },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipText: { fontSize: 12.5, color: COLORS.textMuted },
  chipTextActive: { color: COLORS.text },

  emptyState: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.border,
    borderRadius: 6,
    padding: 32,
    alignItems: "center",
  },
  emptyStateText: { color: COLORS.textMuted, fontSize: 13.5, textAlign: "center" },

  deckProgressRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  deckProgressText: { fontFamily: MONO, fontSize: 12, color: COLORS.textMuted },

  cardStage: { alignItems: "center", marginBottom: 16 },
  cardOuter: {
    width: "100%",
    minHeight: 280,
    position: "relative",
  },
  cardFace: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    padding: 22,
    backfaceVisibility: "hidden",
  },
  corner: { position: "absolute", width: 15, height: 15, zIndex: 2 },
  cornerTL: { top: 8, left: 8, borderTopWidth: 2, borderLeftWidth: 2, borderColor: COLORS.line },
  cornerTR: { top: 8, right: 8, borderTopWidth: 2, borderRightWidth: 2, borderColor: COLORS.line },
  cornerBL: { bottom: 8, left: 8, borderBottomWidth: 2, borderLeftWidth: 2, borderColor: COLORS.line },
  cornerBR: { bottom: 8, right: 8, borderBottomWidth: 2, borderRightWidth: 2, borderColor: COLORS.line },

  cardTopbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  catBadge: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 999, maxWidth: "60%" },
  catBadgeText: { fontFamily: MONO, fontSize: 11, fontWeight: "700", color: COLORS.darkText },
  statusBadge: { borderWidth: 1, borderRadius: 999, paddingVertical: 3, paddingHorizontal: 8 },
  statusBadgeText: { fontFamily: MONO, fontSize: 10.5 },

  cardBodyScroll: { flex: 1 },
  cardBodyText: { fontSize: 16, lineHeight: 26, color: COLORS.text },
  cardHint: { fontFamily: MONO, fontSize: 10.5, color: COLORS.textFaint, textAlign: "center", marginTop: 12 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  tagChip: { borderWidth: 1, borderColor: COLORS.borderSoft, borderRadius: 4, paddingVertical: 2, paddingHorizontal: 6 },
  tagChipText: { fontFamily: MONO, fontSize: 10.5, color: COLORS.textMuted },

  reviewRow: { flexDirection: "row", justifyContent: "center", gap: 10, marginBottom: 10 },
  controlRow: { flexDirection: "row", justifyContent: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" },

  btn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface2,
    borderRadius: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  btnText: { fontFamily: MONO, fontSize: 13, color: COLORS.text },
  btnTextDisabled: { color: COLORS.textFaint },
  btnPrimary: { backgroundColor: COLORS.line, borderColor: COLORS.line },
  btnPrimaryText: { fontFamily: MONO, fontSize: 13, fontWeight: "700", color: COLORS.darkText },
  btnSuccess: { borderColor: COLORS.go, backgroundColor: COLORS.goSoft },
  btnSuccessText: { fontFamily: MONO, fontSize: 13, color: COLORS.go, fontWeight: "600" },
  btnWarn: { borderColor: COLORS.star, backgroundColor: COLORS.starSoft },
  btnWarnGhost: { borderColor: COLORS.star },
  btnWarnText: { fontFamily: MONO, fontSize: 13, color: COLORS.star, fontWeight: "600" },
  btnDanger: { borderColor: COLORS.mark },
  btnDangerText: { fontFamily: MONO, fontSize: 12, color: COLORS.mark, fontWeight: "600" },
  btnSm: { paddingVertical: 6, paddingHorizontal: 10 },
  btnSmText: { fontFamily: MONO, fontSize: 12, color: COLORS.text },

  manageToolbar: { flexDirection: "row", gap: 8, marginBottom: 12, alignItems: "center" },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    color: COLORS.text,
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    fontSize: 13,
  },

  cardRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    padding: 12,
    marginBottom: 8,
  },
  cardRowDot: { width: 9, height: 9, borderRadius: 5, marginTop: 6 },
  cardRowFront: { fontSize: 13.5, color: COLORS.text },
  cardRowMeta: { flexDirection: "row", gap: 8, alignItems: "center", marginTop: 4, flexWrap: "wrap" },
  cardRowMetaText: { fontFamily: MONO, fontSize: 10.5, color: COLORS.textMuted },
  cardRowActions: { flexDirection: "row", gap: 6 },

  catRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    padding: 14,
    marginBottom: 8,
  },
  catSwatch: { width: 16, height: 16, borderRadius: 4 },
  catRowName: { fontSize: 14, color: COLORS.text },
  catRowCount: { fontFamily: MONO, fontSize: 11, color: COLORS.textMuted, marginTop: 2 },

  statsGrid: { flexDirection: "row", gap: 10, marginBottom: 10 },
  statCard: { flex: 1, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 6, padding: 14, alignItems: "center" },
  statNumber: { fontFamily: MONO, fontSize: 22, fontWeight: "700", color: COLORS.text },
  statLabel: { fontSize: 11.5, color: COLORS.textMuted, marginTop: 4, textAlign: "center" },
  barTrack: { backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.borderSoft, borderRadius: 999, height: 8, overflow: "hidden", flexDirection: "row" },
  sectionTitle: { fontFamily: MONO, fontSize: 11.5, letterSpacing: 0.5, color: COLORS.textMuted, marginTop: 20, marginBottom: 10, textTransform: "uppercase" },
  catBarLabelRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 5 },
  catBarLabelName: { fontSize: 12.5, color: COLORS.text, flex: 1, marginRight: 8 },
  catBarLabelMeta: { fontFamily: MONO, fontSize: 11, color: COLORS.textMuted },
  dangerZone: { borderWidth: 1, borderStyle: "dashed", borderColor: COLORS.mark, borderRadius: 6, padding: 14, marginTop: 4 },
  dangerZoneText: { fontSize: 12.5, color: COLORS.textMuted, marginBottom: 10 },

  modalBackdrop: { flex: 1, backgroundColor: "rgba(4,14,24,0.65)" },
  modalScrollContent: { flexGrow: 1, justifyContent: "center", padding: 20 },
  modal: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderTopWidth: 3,
    borderTopColor: COLORS.line,
    borderRadius: 8,
    padding: 18,
  },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  modalHeaderText: { fontFamily: MONO, fontSize: 13, color: COLORS.text, letterSpacing: 0.3 },
  modalFooter: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 6 },

  formLabel: { fontFamily: MONO, fontSize: 11.5, color: COLORS.textMuted, marginBottom: 5 },
  formInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    color: COLORS.text,
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    fontSize: 13.5,
    marginBottom: 12,
  },
  formTextarea: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    color: COLORS.text,
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    fontSize: 13.5,
    minHeight: 80,
    textAlignVertical: "top",
    marginBottom: 6,
  },
  formHint: { fontSize: 10.5, color: COLORS.textFaint, marginBottom: 12 },

  swatchPicker: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 6 },
  swatch: { width: 28, height: 28, borderRadius: 6, borderWidth: 2, borderColor: "transparent" },
  swatchSelected: { borderColor: COLORS.text },
});
