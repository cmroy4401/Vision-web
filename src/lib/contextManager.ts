import type { ChatMessage } from './chatHistoryStore';

export interface ActiveTaskSnapshot {
  goal: string;
  lastTool: string;
  lastOk: boolean;
  lastError: string;
  stepCount: number;
  updatedAtMs: number;
}

const STORAGE_KEY = 'vision_conversation_context_v1';
const TASK_STALE_MS = 10 * 60 * 1000;
export const DEFAULT_RECENT_VOICE_TURNS = 10;

export function updateActiveTask(
  goal: string,
  lastTool: string,
  lastOk: boolean,
  lastError = '',
  stepCount = 0
): void {
  const snap: ActiveTaskSnapshot = {
    goal: goal.trim().slice(0, 240),
    lastTool: lastTool.trim(),
    lastOk,
    lastError: lastError.trim().slice(0, 180),
    stepCount,
    updatedAtMs: Date.now(),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // Ignore
  }
}

export function clearActiveTask(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function getActiveTask(nowMs = Date.now()): ActiveTaskSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveTaskSnapshot;
    if (!parsed?.lastTool?.trim()) return null;
    if (nowMs - Number(parsed.updatedAtMs || 0) > TASK_STALE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function formatRecentHistory(
  messages: ChatMessage[],
  maxRecent = DEFAULT_RECENT_VOICE_TURNS,
  maxCharsPerTurn = 450
): string {
  const valid = messages.filter((m) => m.text.trim().length > 0);
  if (valid.length === 0) return '';

  const olderCount = Math.max(0, valid.length - maxRecent);
  let olderSummary = '';
  if (olderCount > 0) {
    olderSummary = valid
      .slice(0, olderCount)
      .slice(-6)
      .map((m) => `${m.isUser ? 'U' : 'V'}: ${m.text.replace(/\n/g, ' ').trim().slice(0, 90)}`)
      .join(' | ')
      .slice(0, 550);
  }

  const recent = valid.slice(-maxRecent);
  const lines: string[] = [];
  if (olderSummary) {
    lines.push(`Earlier session summary (${olderCount} older messages): ${olderSummary}`);
  }
  lines.push('Recent conversation turns (latest last — continue seamlessly from here):');
  for (const m of recent) {
    const speaker = m.isUser ? 'User' : 'Vision';
    const clean = m.text.replace(/\s+/g, ' ').trim().slice(0, maxCharsPerTurn);
    lines.push(`- ${speaker}: ${clean}`);
  }
  return lines.join('\n').trim();
}

export function buildRecoveryContext(isReconnect: boolean): string {
  const snap = getActiveTask();
  if (!snap || !snap.lastTool) return '';
  const lines: string[] = [];
  if (isReconnect) {
    lines.push('SESSION RECONNECTED MID-CONVERSATION:');
    lines.push('- Do NOT greet from scratch or repeat actions already completed before reconnect.');
  } else {
    lines.push('RECENT ACTIVE TASK CONTEXT:');
  }
  if (snap.goal) lines.push(`- Last user request: ${snap.goal}`);
  lines.push(
    `- Last executed tool: ${snap.lastTool} (steps_used=${snap.stepCount}, ok=${snap.lastOk}${
      snap.lastError ? `, error=${snap.lastError}` : ''
    })`
  );
  return lines.join('\n');
}
