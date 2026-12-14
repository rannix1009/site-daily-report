export function readMaterialJson<T>(
  raw: string | null,
  valid: (value: unknown) => value is T,
  recover: () => void,
): T | undefined {
  if (raw === null) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (valid(value)) return value;
  } catch {
    // Keep the original value in the recovery backup.
  }
  recover();
  return undefined;
}

export function isMaterialRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function readCustomMaterialNames(items: unknown[], recover: () => void) {
  const seen = new Set<string>();
  const result: { id: string; label: string }[] = [];
  for (const item of items) {
    if (!isMaterialRecord(item) || typeof item.id !== 'string' || !/^custom-[a-z0-9-]+$/.test(item.id) ||
        typeof item.label !== 'string' || !item.label.trim() || seen.has(item.id)) {
      recover();
      continue;
    }
    seen.add(item.id);
    result.push({ id: item.id, label: item.label.trim() });
  }
  return result;
}
