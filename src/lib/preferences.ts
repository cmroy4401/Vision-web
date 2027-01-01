import { ALL_VOICES, DEFAULT_VOICE, MAX_CLOUD_RULES_CHARS } from './constants';

export interface VisionPrefsState {
  githubToken: string;
  mcpServerUrl: string;
  cloudRulesUrl: string;
  cloudRulesCache: string;
  voice: string;
  wakeWordEnabled: boolean;
  isDarkTheme: boolean;
  deepThinkingEnabled: boolean;
  floatingOrbEnabled: boolean;
  userName: string;
  language: string;
}

const STORAGE_KEY = 'vision_settings_v1';
const GITHUB_SESSION_KEY = 'vision_github_pat_session';

const DEFAULT_PREFS: VisionPrefsState = {
  githubToken: '',
  mcpServerUrl: '',
  cloudRulesUrl: '',
  cloudRulesCache: '',
  voice: DEFAULT_VOICE,
  wakeWordEnabled: false,
  isDarkTheme: true,
  deepThinkingEnabled: true,
  floatingOrbEnabled: false,
  userName: '',
  language: 'auto',
};

function readSessionGithubToken(): string {
  try {
    return sessionStorage.getItem(GITHUB_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function writeSessionGithubToken(token: string): void {
  try {
    if (token) sessionStorage.setItem(GITHUB_SESSION_KEY, token);
    else sessionStorage.removeItem(GITHUB_SESSION_KEY);
  } catch {
    // Ignore storage failures
  }
}

export function loadPrefs(): VisionPrefsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS, githubToken: readSessionGithubToken() };
    const parsed = JSON.parse(raw) as Partial<VisionPrefsState>;
    const legacyToken = String(parsed.githubToken ?? '').trim();
    const sessionToken = readSessionGithubToken() || legacyToken;
    if (legacyToken) {
      // Migrate legacy plaintext localStorage token into sessionStorage and strip it from localStorage
      writeSessionGithubToken(sessionToken);
      const { githubToken: _drop, ...rest } = parsed;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
    }
    const voice = ALL_VOICES.includes(parsed.voice as (typeof ALL_VOICES)[number])
      ? String(parsed.voice)
      : DEFAULT_VOICE;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      githubToken: sessionToken,
      voice,
      cloudRulesCache: String(parsed.cloudRulesCache ?? '').slice(0, MAX_CLOUD_RULES_CHARS),
    };
  } catch {
    return { ...DEFAULT_PREFS, githubToken: readSessionGithubToken() };
  }
}

export function savePrefs(next: VisionPrefsState): void {
  writeSessionGithubToken(next.githubToken.trim());
  try {
    const { githubToken: _omit, ...persistable } = next;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // Ignore
  }
}

export function maskSecret(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return 'not set';
  if (cleaned.length <= 4) return '........';
  return '........' + cleaned.slice(-4);
}

export function formatUrlDisplay(raw: string): string {
  const cleaned = raw.split('|')[0]?.trim() || '';
  if (!cleaned) return 'not set';
  return cleaned.replace(/^https?:\/\//i, '').slice(0, 22);
}
