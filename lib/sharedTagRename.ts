import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSharedTags, SHARED_TAG_COLORS_KEY, SHARED_TAGS_KEY } from './siteTags';
import { moveTagColor, parseTagRenames, renameTagIn, SHARED_TAG_RENAMES_KEY, withTagRename } from './tagRenames';
import { TODO_DEFAULT_SETTINGS_KEY, TODO_STORAGE_KEY } from './todoStorage';
import { renameVoiceLogTag } from './voiceLogStorage';

type Listener = (from: string, to: string) => void;
const listeners = new Set<Listener>();
let queue: Promise<void> = Promise.resolve();

/** 「AI 語音備忘錄」或「AI 待辦事項」開著時，標籤改名後要一起更新畫面上的資料 */
export function onSharedTagRenamed(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function renameTodoTags(data: string | null, from: string, to: string) {
  if (!data) return null;
  let todos: unknown;
  try {
    todos = JSON.parse(data);
  } catch {
    return null;
  }
  if (!Array.isArray(todos)) return null;
  let changed = false;
  const next = todos.map((todo) => {
    if (!todo || typeof todo !== 'object') return todo;
    const item = todo as { tags?: unknown; category?: unknown };
    let updated = item;
    if (Array.isArray(item.tags) && item.tags.includes(from)) {
      updated = { ...updated, tags: renameTagIn(item.tags.filter((tag): tag is string => typeof tag === 'string'), from, to) };
    }
    if (item.category === from) updated = { ...updated, category: to };
    if (updated !== item) changed = true;
    return updated;
  });
  return changed ? JSON.stringify(next) : null;
}

/**
 * 共用標籤改名：標籤清單、顏色、已經貼上這個標籤的備忘錄和待辦都換成新名稱。
 * 名稱要先用 sharedTagNameProblem 檢查過。
 */
export function renameSharedTag(from: string, to: string) {
  const task = queue.then(async () => {
    const [tagData, colorData, renameData, todoData, defaultData] = await Promise.all([
      AsyncStorage.getItem(SHARED_TAGS_KEY),
      AsyncStorage.getItem(SHARED_TAG_COLORS_KEY),
      AsyncStorage.getItem(SHARED_TAG_RENAMES_KEY),
      AsyncStorage.getItem(TODO_STORAGE_KEY),
      AsyncStorage.getItem(TODO_DEFAULT_SETTINGS_KEY),
    ]);
    const { tags, colors } = parseSharedTags(tagData, colorData);
    await AsyncStorage.setItem(SHARED_TAGS_KEY, JSON.stringify(renameTagIn(tags, from, to)));
    await AsyncStorage.setItem(SHARED_TAG_COLORS_KEY, JSON.stringify(moveTagColor(colors, from, to)));
    await AsyncStorage.setItem(SHARED_TAG_RENAMES_KEY, JSON.stringify(withTagRename(parseTagRenames(renameData), from, to)));
    await renameVoiceLogTag(from, to);
    const todos = renameTodoTags(todoData, from, to);
    if (todos) await AsyncStorage.setItem(TODO_STORAGE_KEY, todos);
    // 待辦的預設標籤
    const defaults = renameTodoTags(defaultData && '[' + defaultData + ']', from, to);
    if (defaults) await AsyncStorage.setItem(TODO_DEFAULT_SETTINGS_KEY, JSON.stringify(JSON.parse(defaults)[0]));
  });
  queue = task.catch(() => undefined);
  return task.then(() => {
    for (const listener of listeners) listener(from, to);
  });
}
