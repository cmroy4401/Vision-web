import { getAllNotes } from './notesStore';

export interface ScheduledAlert {
  id: string;
  kind: 'timer' | 'alarm';
  label: string;
  fireAtMs: number;
  displayTime: string;
}

const STORAGE_KEY = 'vision_scheduled_alerts_v1';
const activeHandles = new Map<string, number>();

function loadAlerts(): ScheduledAlert[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScheduledAlert[];
    return Array.isArray(parsed) ? parsed.filter((a) => a && typeof a.id === 'string' && typeof a.fireAtMs === 'number') : [];
  } catch {
    return [];
  }
}

function saveAlerts(alerts: ScheduledAlert[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(alerts));
  } catch {
    // Ignore storage quota errors
  }
}

function removeAlertRecord(id: string): void {
  const handle = activeHandles.get(id);
  if (handle !== undefined) {
    window.clearTimeout(handle);
    activeHandles.delete(id);
  }
  saveAlerts(loadAlerts().filter((a) => a.id !== id));
}

function armTimeout(alert: ScheduledAlert, onTrigger?: (msg: string) => void): void {
  const existing = activeHandles.get(alert.id);
  if (existing !== undefined) window.clearTimeout(existing);

  const delayMs = Math.max(0, alert.fireAtMs - Date.now());
  const handle = window.setTimeout(() => {
    activeHandles.delete(alert.id);
    removeAlertRecord(alert.id);
    if (alert.kind === 'alarm') {
      playChime(880, 400);
      setTimeout(() => playChime(880, 400), 500);
      onTrigger?.(`Alarm: ${alert.label} (${alert.displayTime})`);
    } else {
      playChime(784, 300);
      setTimeout(() => playChime(1046, 360), 340);
      onTrigger?.(`Timer done: ${alert.label}`);
    }
  }, Math.min(delayMs, 2_147_483_647));
  activeHandles.set(alert.id, handle);
}

export function listActiveAlerts(): ScheduledAlert[] {
  const now = Date.now();
  return loadAlerts()
    .filter((a) => a.fireAtMs > now)
    .sort((a, b) => a.fireAtMs - b.fireAtMs);
}

export function cancelAlert(id: string): boolean {
  const list = loadAlerts();
  if (!list.some((a) => a.id === id)) return false;
  removeAlertRecord(id);
  return true;
}

export function restoreScheduledAlerts(onTrigger?: (msg: string) => void): void {
  const now = Date.now();
  const stored = loadAlerts();
  const remaining: ScheduledAlert[] = [];
  for (const alert of stored) {
    if (alert.fireAtMs > now) {
      remaining.push(alert);
      armTimeout(alert, onTrigger);
    } else if (now - alert.fireAtMs <= 120_000) {
      onTrigger?.(
        alert.kind === 'alarm'
          ? `Missed alarm: ${alert.label} (${alert.displayTime})`
          : `Timer finished: ${alert.label}`
      );
    }
  }
  saveAlerts(remaining);
}

export function playChime(freq = 660, durationMs = 220): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
    setTimeout(() => ctx.close().catch(() => {}), durationMs + 100);
  } catch {
    // Audio unavailable
  }
}

export async function getBatteryInfo(): Promise<{
  battery_percent: number | null;
  charging: boolean | null;
  note?: string;
}> {
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  if (typeof nav.getBattery !== 'function') {
    return {
      battery_percent: null,
      charging: null,
      note: 'Battery API not supported in this browser.',
    };
  }
  try {
    const b = await nav.getBattery();
    return {
      battery_percent: Math.round(b.level * 100),
      charging: b.charging,
    };
  } catch {
    return { battery_percent: null, charging: null, note: 'Could not read battery status.' };
  }
}

export function computeNextAlarmTimestamp(hour: number, minute: number, nowMs = Date.now()): {
  h: number;
  m: number;
  fireAtMs: number;
  displayTime: string;
} {
  const h = Math.max(0, Math.min(23, Math.round(hour)));
  const m = Math.max(0, Math.min(59, Math.round(minute)));
  const now = new Date(nowMs);
  const target = new Date(nowMs);
  target.setHours(h, m, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return {
    h,
    m,
    fireAtMs: target.getTime(),
    displayTime: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
  };
}

export function scheduleTimer(seconds: number, label = 'Vision Timer', onTrigger?: (msg: string) => void): {
  ok: boolean;
  id: string;
  seconds: number;
  label: string;
} {
  const safeSec = Math.max(1, Math.min(86400, Math.round(seconds)));
  const alert: ScheduledAlert = {
    id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'timer',
    label: label.trim() || 'Vision Timer',
    fireAtMs: Date.now() + safeSec * 1000,
    displayTime: `${safeSec}s`,
  };
  saveAlerts([...loadAlerts(), alert]);
  armTimeout(alert, onTrigger);
  return { ok: true, id: alert.id, seconds: safeSec, label: alert.label };
}

export function scheduleAlarm(hour: number, minute: number, label = 'Vision Alarm', onTrigger?: (msg: string) => void): {
  ok: boolean;
  id: string;
  time: string;
  label: string;
} {
  const next = computeNextAlarmTimestamp(hour, minute);
  const alert: ScheduledAlert = {
    id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: 'alarm',
    label: label.trim() || 'Vision Alarm',
    fireAtMs: next.fireAtMs,
    displayTime: next.displayTime,
  };
  saveAlerts([...loadAlerts(), alert]);
  armTimeout(alert, onTrigger);
  return { ok: true, id: alert.id, time: next.displayTime, label: alert.label };
}

export async function tryHandleOfflineCommand(
  rawInput: string,
  onAlarmNotify?: (msg: string) => void
): Promise<{ handled: boolean; reply: string }> {
  const lower = rawInput.trim().toLowerCase();
  if (!lower) return { handled: false, reply: '' };

  if (/\b(cancel|stop|clear|hatado|band)\b/.test(lower) && /\b(timer|timers|alarm|alarms)\b/.test(lower)) {
    const active = listActiveAlerts();
    if (active.length === 0) {
      return { handled: true, reply: 'Abhi koi active timer ya alarm nahi hai.' };
    }
    const wantAlarm = /\balarm/.test(lower) && !/\btimer/.test(lower);
    const wantTimer = /\btimer/.test(lower) && !/\balarm/.test(lower);
    const targets = active.filter((a) => (wantAlarm ? a.kind === 'alarm' : wantTimer ? a.kind === 'timer' : true));
    for (const t of targets) cancelAlert(t.id);
    if (targets.length === 0) {
      return { handled: true, reply: 'Matching timer ya alarm nahi mila.' };
    }
    return { handled: true, reply: `${targets.length} active alert cancel kar diya hai.` };
  }

  if (/\b(battery|charge|charging)\b/.test(lower)) {
    const info = await getBatteryInfo();
    if (info.battery_percent === null) {
      return { handled: true, reply: info.note || 'Battery info available nahi hai.' };
    }
    const chg = info.charging ? 'charging par hai' : 'charging par nahi hai';
    return { handled: true, reply: `Battery ${info.battery_percent}% hai (${chg}).` };
  }

  if (lower.includes('timer')) {
    const match = lower.match(/(\d+)\s*(h|hr|hour|hours|ghanta|m|min|minute|minutes|s|sec|second|seconds)?/);
    const val = match ? parseInt(match[1], 10) : 0;
    if (val > 0) {
      const unit = match?.[2] || 'minute';
      const sec = unit.startsWith('h') || unit.startsWith('gh')
        ? val * 3600
        : unit.startsWith('s')
          ? val
          : val * 60;
      scheduleTimer(sec, 'Vision Timer', onAlarmNotify);
      return { handled: true, reply: `${val} ${unit} ka timer set kar diya hai.` };
    }
  }

  if (lower.includes('alarm')) {
    const match = lower.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
    if (match) {
      let h = parseInt(match[1], 10);
      const min = Math.min(59, parseInt(match[2] || '0', 10));
      const ampm = match[3] || '';
      if (ampm === 'pm' && h >= 1 && h <= 11) h += 12;
      if (ampm === 'am' && h === 12) h = 0;
      if (h >= 0 && h <= 23) {
        const res = scheduleAlarm(h, min, 'Vision Alarm', onAlarmNotify);
        return { handled: true, reply: `Alarm ${res.time} ke liye set kar diya hai.` };
      }
    }
  }

  if (/\b(note|notes)\b/.test(lower) && /\b(list|read|show|padho|dikhao|batao)\b/.test(lower)) {
    const notes = getAllNotes();
    if (notes.length === 0) return { handled: true, reply: 'Abhi koi saved note nahi hai.' };
    return {
      handled: true,
      reply: `${notes.length} notes saved hain. Latest note: ${notes[0].title}.`,
    };
  }

  return { handled: false, reply: '' };
}
