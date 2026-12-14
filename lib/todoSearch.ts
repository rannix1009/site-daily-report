/** To-do search: every space-separated word must appear in the text, note, floor, tags, options or due date. */
type SearchableTodo = {
  text?: string;
  note?: string;
  floor?: string;
  tags?: string[];
  customValues?: Record<string, string>;
  dueDate?: string | null;
};

const normalize = (value: string) => value.normalize('NFKC').toLowerCase();

export function searchTerms(query: string) {
  return normalize(query).split(/\s+/).filter(Boolean);
}

export function todoMatchesQuery(todo: SearchableTodo, terms: readonly string[]) {
  if (!terms.length) return true;
  const haystack = normalize([
    todo.text, todo.note, todo.floor, ...(todo.tags ?? []), ...Object.values(todo.customValues ?? {}), todo.dueDate,
  ].filter((part): part is string => typeof part === 'string').join('\n'));
  return terms.every(term => haystack.includes(term));
}
