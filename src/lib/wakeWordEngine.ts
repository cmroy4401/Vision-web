import { WAKE_PHRASES } from './constants';
import { getVoiceProfileState, MIN_VOICE_SAMPLES, verifySpeakerIfLocked } from './voiceProfile';

interface SpeechRecognitionResultEvent {
  resultIndex?: number;
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export class WakeWordEngine {
  private recognition: SpeechRecognitionInstance | null = null;
  private running = false;
  private verifying = false;
  private generation = 0;
  private onWake: (() => void) | null = null;
  private onRejected: (() => void) | null = null;
  private restartTimer: number | null = null;

  start(onWakeDetected: () => void, onVoiceRejected?: () => void): void {
    this.onWake = onWakeDetected;
    this.onRejected = onVoiceRejected || null;
    if (this.running || this.verifying) return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    const myGen = ++this.generation;
    this.running = true;
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (event) => {
        if (this.verifying || this.generation !== myGen) return;
        const startIdx = Math.max(0, Number(event.resultIndex ?? 0));
        for (let i = startIdx; i < event.results.length; i++) {
          const transcript = String(event.results[i]?.[0]?.transcript || '').toLowerCase();
          if (WAKE_PHRASES.some((p) => transcript.includes(p))) {
            const profile = getVoiceProfileState();
            if (profile.enabled && profile.sampleCount >= MIN_VOICE_SAMPLES) {
              this.verifying = true;
              this.stopRecognitionOnly();
              // Allow brief release window for mobile browsers to free SpeechRecognition mic
              this.restartTimer = window.setTimeout(() => {
                if (this.generation !== myGen) {
                  this.verifying = false;
                  return;
                }
                void verifySpeakerIfLocked().then((check) => {
                  if (this.generation !== myGen) {
                    this.verifying = false;
                    return;
                  }
                  this.verifying = false;
                  if (check.allowed) {
                    this.running = false;
                    this.onWake?.();
                  } else {
                    this.onRejected?.();
                    this.running = false;
                    if (this.onWake) this.start(this.onWake, this.onRejected || undefined);
                  }
                });
              }, 120);
              return;
            }
            this.stop();
            this.onWake?.();
            return;
          }
        }
      };
      rec.onerror = () => {
        // Ignore transient recognition errors and let onend manage restart
      };
      rec.onend = () => {
        if (this.running && !this.verifying && this.generation === myGen) {
          this.restartTimer = window.setTimeout(() => {
            if (this.running && !this.verifying && this.generation === myGen) {
              try {
                rec.start();
              } catch {
                // Already started or blocked
              }
            }
          }, 400);
        }
      };
      rec.start();
      this.recognition = rec;
    } catch {
      this.running = false;
    }
  }

  private stopRecognitionOnly(): void {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    try {
      this.recognition?.stop();
    } catch {
      // Ignore
    }
    this.recognition = null;
  }

  stop(): void {
    this.generation++;
    this.running = false;
    this.verifying = false;
    this.stopRecognitionOnly();
  }
}
