import { isSensitiveTextInput } from './blockedApps';

export interface MemoryEntry {
  key: string;
  value: string;
  timestamp: number;
  useCount: number;
  lastUsed: number;
  category: MemoryCategory;
}

export type MemoryCategory = 'preference' | 'instruction' | 'project' | 'fact' | 'routine';

const STORAGE_KEY = 'vision_persistent_memory_v1';
const MAX_ENTRIES = 500;
const PROMPT_MEMORY_LIMIT = 20;
const EMBEDDING_DIMS = 96;

const VALID_CATEGORIES = new Set<MemoryCategory>([
  'preference',
  'instruction',
  'project',
  'fact',
  'routine',
]);

const KEY_BOILERPLATE_TOKENS = new Set([
  'favourite',
  'favorite',
  'preferred',
  'prefer',
  'user',
  'my',
  'custom',
  'rule',
  'app',
  'setting',
]);

const SECRET_KEY_HINTS = [
  'password',
  'passcode',
  'pin',
  'cvv',
  'cvc',
  'otp',
  'secret',
  'api_key',
  'apikey',
  'private key',
  'bank account',
  'atm pin',
];

function hashCode(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return h & 0x7fffffff;
}

function normalizeCategory(raw: string): MemoryCategory | '' {
  const cleaned = raw.trim().toLowerCase() as MemoryCategory;
  return VALID_CATEGORIES.has(cleaned) ? cleaned : '';
}

export function inferCategory(key: string, value: string): MemoryCategory {
  const combined = `${key.toLowerCase()} ${value.toLowerCase()}`;
  if (
    combined.includes('rule') ||
    combined.includes('always') ||
    combined.includes('hamesha') ||
    combined.includes('never') ||
    combined.includes('kabhi mat') ||
    combined.includes('instruction')
  ) {
    return 'instruction';
  }
  if (
    combined.includes('routine') ||
    combined.includes('morning') ||
    combined.includes('trading mode') ||
    combined.includes('sleep mode')
  ) {
    return 'routine';
  }
  if (
    combined.includes('project') ||
    combined.includes('repo') ||
    combined.includes('github') ||
    combined.includes('website') ||
    combined.includes('app build')
  ) {
    return 'project';
  }
  if (
    combined.includes('prefer') ||
    combined.includes('pasand') ||
    combined.includes('favorite') ||
    combined.includes('favourite') ||
    combined.includes('voice') ||
    combined.includes('language')
  ) {
    return 'preference';
  }
  return 'fact';
}

export function isSensitiveMemory(key: string, value: string): boolean {
  const lowerKey = key.toLowerCase();
  if (SECRET_KEY_HINTS.some((hint) => lowerKey.includes(hint))) return true;
  return isSensitiveTextInput(false, key, value);
}

function extractTopicTokens(rawKey: string): Set<string> {
  return new Set(
    rawKey
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2 && !KEY_BOILERPLATE_TOKENS.has(t))
  );
}

function embedTextVector(text: string): Float64Array {
  const vec = new Float64Array(EMBEDDING_DIMS);
  const tokens = text.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  for (const tok of tokens) {
    vec[hashCode(tok) % EMBEDDING_DIMS] += 2;
    if (tok.length >= 3) {
      for (let i = 0; i <= tok.length - 3; i++) {
        vec[hashCode(tok.slice(i, i + 3)) % EMBEDDING_DIMS] += 1;
      }
    }
  }
  return vec;
}

export function computeVectorSimilarity(textA: string, textB: string): number {
  const a = textA.toLowerCase().trim();
  const b = textB.toLowerCase().trim();
  if (!a || !b) return 0;
  const va = embedTextVector(a);
  const vb = embedTextVector(b);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < EMBEDDING_DIMS; i++) {
    dot += va[i] * vb[i];
    normA += va[i] * va[i];
    normB += vb[i] * vb[i];
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function findExactOrConflictingIndex(
  entries: MemoryEntry[],
  cleanKey: string,
  cleanValue: string,
  category: MemoryCategory
): number {
  const exact = entries.findIndex((e) => e.key.toLowerCase() === cleanKey.toLowerCase());
  if (exact >= 0) return exact;

  const newTokens = extractTopicTokens(cleanKey);
  if (newTokens.size === 0) return -1;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.category !== category && category !== 'preference') continue;
    const existingTokens = extractTopicTokens(e.key);
    if (existingTokens.size === 0) continue;
    let overlap = 0;
    for (const t of newTokens) {
      if (existingTokens.has(t)) overlap++;
    }
    const union = newTokens.size + existingTokens.size - overlap;
    if (union > 0 && overlap / union >= 0.65) return i;
    if (e.category === category && computeVectorSimilarity(cleanKey, e.key) >= 0.8 && overlap >= 1) return i;
    if (cleanValue.toLowerCase() === e.value.toLowerCase() && overlap >= 1) return i;
  }
  return -1;
}

function persist(entries: MemoryEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAllMemories(): MemoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as Array<Record<string, unknown>>;
    if (!Array.isArray(arr)) return [];
    const out: MemoryEntry[] = [];
    for (const obj of arr) {
      const k = String(obj.key ?? '').trim();
      const v = String(obj.value ?? '').trim();
      if (!k || !v || isSensitiveMemory(k, v)) continue;
      const ts = Number(obj.timestamp ?? 0);
      const cat = normalizeCategory(String(obj.category ?? '')) || inferCategory(k, v);
      out.push({
        key: k,
        value: v,
        timestamp: ts,
        useCount: Math.max(1, Number(obj.useCount ?? 1)),
        lastUsed: Number(obj.lastUsed ?? ts),
        category: cat,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function saveMemory(key: string, value: string, category = ''): boolean {
  const cleanKey = key.trim();
  const cleanValue = value.trim();
  if (!cleanKey || !cleanValue || isSensitiveMemory(cleanKey, cleanValue)) return false;

  const resolvedCategory = normalizeCategory(category) || inferCategory(cleanKey, cleanValue);
  const now = Date.now();
  const entries = getAllMemories();
  const existingIdx = findExactOrConflictingIndex(entries, cleanKey, cleanValue, resolvedCategory);

  if (existingIdx >= 0) {
    const [prev] = entries.splice(existingIdx, 1);
    entries.unshift({
      key: cleanKey,
      value: cleanValue,
      timestamp: prev.timestamp,
      useCount: prev.useCount + 1,
      lastUsed: now,
      category: resolvedCategory,
    });
  } else {
    if (entries.length >= MAX_ENTRIES) {
      let evictIdx = 0;
      for (let i = 1; i < entries.length; i++) {
        if (
          entries[i].useCount < entries[evictIdx].useCount ||
          (entries[i].useCount === entries[evictIdx].useCount &&
            entries[i].lastUsed < entries[evictIdx].lastUsed)
        ) {
          evictIdx = i;
        }
      }
      entries.splice(evictIdx, 1);
    }
    entries.unshift({
      key: cleanKey,
      value: cleanValue,
      timestamp: now,
      useCount: 1,
      lastUsed: now,
      category: resolvedCategory,
    });
  }

  persist(entries);
  return true;
}

export function deleteMemory(keyOrIndex: string): boolean {
  const q = keyOrIndex.trim();
  if (!q) return false;
  const entries = getAllMemories();
  const asNum = /^\d+$/.test(q) ? parseInt(q, 10) - 1 : -1;
  let next: MemoryEntry[];
  if (asNum >= 0 && asNum < entries.length) {
    next = entries.filter((_, i) => i !== asNum);
  } else {
    const ql = q.toLowerCase();
    const exactIdx = entries.findIndex((e) => e.key.toLowerCase() === ql);
    if (exactIdx >= 0) {
      next = entries.filter((_, i) => i !== exactIdx);
    } else {
      const partialMatches = entries
        .map((e, i) => ({ e, i }))
        .filter(({ e }) => e.key.toLowerCase().includes(ql));
      if (partialMatches.length !== 1) return false;
      const targetIdx = partialMatches[0].i;
      next = entries.filter((_, i) => i !== targetIdx);
    }
  }
  if (next.length === entries.length) return false;
  persist(next);
  return true;
}

export function clearMemories(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function formatMemoriesForPrompt(queryHint = ''): string {
  const entries = getAllMemories();
  if (entries.length === 0) return '';

  const queryTokens = Array.from(
    new Set(
      queryHint
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3)
    )
  );

  const scored = entries
    .map((entry) => {
      const hay = `${entry.key} ${entry.value} ${entry.category}`.toLowerCase();
      const overlapScore = queryTokens.filter((tok) => hay.includes(tok)).length * 45;
      const vectorScore = queryHint.trim() ? Math.floor(computeVectorSimilarity(queryHint, hay) * 120) : 0;
      const categoryBoost =
        entry.category === 'instruction'
          ? 30
          : entry.category === 'preference'
            ? 20
            : entry.category === 'project'
              ? 15
              : 0;
      return {
        entry,
        score: overlapScore + vectorScore + categoryBoost + Math.min(entry.useCount, 25),
      };
    })
    .sort((a, b) => b.score - a.score || b.entry.lastUsed - a.entry.lastUsed)
    .slice(0, PROMPT_MEMORY_LIMIT)
    .map((x) => x.entry);

  return [
    'Saved user memory (retrieved by semantic relevance & priority):',
    ...scored.map((e) => `- [${e.category}] ${e.key}: ${e.value}`),
  ].join('\n');
}
