export interface ChatMessage {
  isUser: boolean;
  text: string;
  timestamp: number;
}

const STORAGE_KEY = 'vision_chat_history_v1';
const MAX_MESSAGES = 200;

export function getChatHistory(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as Array<{ u?: boolean; t?: string; ts?: number }>;
    if (!Array.isArray(arr)) return [];
    return arr
      .map((m) => ({
        isUser: Boolean(m.u),
        text: String(m.t ?? '').trim(),
        timestamp: Number(m.ts ?? 0),
      }))
      .filter((m) => m.text.length > 0);
  } catch {
    return [];
  }
}

export function saveChatHistory(messages: ChatMessage[]): void {
  try {
    const capped = messages.slice(-MAX_MESSAGES).map((m) => ({
      u: m.isUser,
      t: m.text,
      ts: m.timestamp,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatChatForCopy(): string {
  return getChatHistory()
    .map((m) => {
      const who = m.isUser ? 'YOU' : 'VISION';
      let time = '';
      if (m.timestamp > 0) {
        const d = new Date(m.timestamp);
        time = `[${d.toTimeString().slice(0, 8)}] `;
      }
      return `${time}${who}: ${m.text}`;
    })
    .join('\n');
}

export function clearChatHistoryStorage(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
