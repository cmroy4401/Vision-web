export interface NoteItem {
  title: string;
  content: string;
  updatedAt: number;
}

const STORAGE_KEY = 'vision_notes_store_v1';
const MAX_NOTES = 100;

export function getAllNotes(): NoteItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as Array<{ t?: string; c?: string; ts?: number }>;
    if (!Array.isArray(arr)) return [];
    return arr
      .map((n) => ({
        title: String(n.t ?? '').trim(),
        content: String(n.c ?? '').trim(),
        updatedAt: Number(n.ts ?? 0),
      }))
      .filter((n) => n.title.length > 0 || n.content.length > 0);
  } catch {
    return [];
  }
}

function persistNotes(notes: NoteItem[]): void {
  try {
    const packed = notes.slice(0, MAX_NOTES).map((n) => ({
      t: n.title,
      c: n.content,
      ts: n.updatedAt,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(packed));
  } catch {
    // Ignore
  }
}

export function saveNote(title: string, content: string): NoteItem {
  const existing = getAllNotes();
  const cleanTitle = title.trim() || `Note ${existing.length + 1}`;
  const cleanContent = content.trim();
  const item: NoteItem = {
    title: cleanTitle,
    content: cleanContent,
    updatedAt: Date.now(),
  };
  const next = [item, ...existing.filter((n) => n.title.toLowerCase() !== cleanTitle.toLowerCase())];
  persistNotes(next);
  return item;
}

export function deleteNote(titleOrIndex: string): boolean {
  const q = titleOrIndex.trim();
  if (!q) return false;
  const list = getAllNotes();
  const asNum = /^\d+$/.test(q) ? parseInt(q, 10) - 1 : -1;
  let next: NoteItem[];
  if (asNum >= 0 && asNum < list.length) {
    next = list.filter((_, i) => i !== asNum);
  } else {
    const ql = q.toLowerCase();
    const exactIdx = list.findIndex((n) => n.title.toLowerCase() === ql);
    if (exactIdx >= 0) {
      next = list.filter((_, i) => i !== exactIdx);
    } else {
      const partialMatches = list
        .map((n, i) => ({ n, i }))
        .filter(({ n }) => n.title.toLowerCase().includes(ql));
      if (partialMatches.length !== 1) return false;
      const targetIdx = partialMatches[0].i;
      next = list.filter((_, i) => i !== targetIdx);
    }
  }
  if (next.length === list.length) return false;
  persistNotes(next);
  return true;
}
