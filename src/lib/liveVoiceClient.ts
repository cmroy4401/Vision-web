export type OrbState = 'STANDBY' | 'LISTENING' | 'THINKING' | 'SPEAKING';

export interface LiveVoiceCallbacks {
  onStateChange: (state: OrbState) => void;
  onAudioLevel: (level: number) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onToolCall: (call: { id: string; name: string; args: Record<string, unknown> }) => Promise<Record<string, unknown>>;
  onError: (message: string) => void;
  onFinished: () => void;
}

export function resampleTo16k(samples: Float32Array, inputSampleRate: number): Float32Array {
  const targetRate = 16000;
  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= 0 || inputSampleRate === targetRate) {
    return samples;
  }
  const ratio = inputSampleRate / targetRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[idx + 1] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function pcmFloatToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sq = 0;
  for (let i = 0; i < samples.length; i++) sq += samples[i] * samples[i];
  return Math.min(1, Math.sqrt(sq / samples.length) * 4.5);
}

const WORKLET_CODE = `
class VisionMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(2048);
    this._idx = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (input) {
      for (let i = 0; i < input.length; i++) {
        this._buf[this._idx++] = input[i];
        if (this._idx >= this._buf.length) {
          this.port.postMessage(this._buf.slice(0));
          this._idx = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('vision-mic-processor', VisionMicProcessor);
`;

export class LiveVoiceSession {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletUrl: string | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private nextStartTime = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private closed = false;
  private isSpeaking = false;

  constructor(private readonly callbacks: LiveVoiceCallbacks) {}

  async start(opts: { voice: string; systemInstruction: string; deepThinking: boolean }): Promise<void> {
    this.closed = false;
    this.callbacks.onStateChange('THINKING');

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      this.callbacks.onError('mic permission needed');
      this.stop();
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.inputCtx = new AudioCtx({ sampleRate: 16000 });
    this.outputCtx = new AudioCtx({ sampleRate: 24000 });
    await this.inputCtx.resume().catch(() => {});
    await this.outputCtx.resume().catch(() => {});
    this.nextStartTime = this.outputCtx.currentTime;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/live`;
    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      this.ws?.send(
        JSON.stringify({
          type: 'setup',
          voice: opts.voice,
          systemInstruction: opts.systemInstruction,
          deepThinking: opts.deepThinking,
        })
      );
    };

    this.ws.onmessage = async (event) => {
      if (this.closed) return;
      try {
        const msg = JSON.parse(String(event.data)) as {
          type: string;
          data?: string;
          text?: string;
          status?: string;
          message?: string;
          calls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
        };

        switch (msg.type) {
          case 'ready':
            this.callbacks.onStateChange('LISTENING');
            await this.startMicStreaming();
            break;
          case 'audio':
            if (msg.data) this.enqueueAudio(msg.data);
            break;
          case 'interrupted':
            this.interruptPlayback();
            this.callbacks.onStateChange('LISTENING');
            break;
          case 'inputTranscript':
            if (msg.text) this.callbacks.onInputTranscript(msg.text);
            break;
          case 'outputTranscript':
            if (msg.text) this.callbacks.onOutputTranscript(msg.text);
            break;
          case 'status':
            if (msg.status === 'IN_PROGRESS' && !this.isSpeaking) {
              this.callbacks.onStateChange('THINKING');
            } else if (msg.status === 'IDLE' && !this.isSpeaking) {
              this.callbacks.onStateChange('LISTENING');
            }
            break;
          case 'turnComplete':
            if (!this.isSpeaking) this.callbacks.onStateChange('LISTENING');
            break;
          case 'toolCalls':
            if (Array.isArray(msg.calls) && msg.calls.length > 0) {
              this.callbacks.onStateChange('THINKING');
              const responses: Array<{ id: string; name: string; result: Record<string, unknown> }> = [];
              for (const call of msg.calls) {
                const result = await this.callbacks.onToolCall(call);
                responses.push({ id: call.id, name: call.name, result });
              }
              if (!this.closed && this.ws && this.ws.readyState === WebSocket.OPEN) {
                this.ws.send(JSON.stringify({ type: 'toolResponse', responses }));
              }
            }
            break;
          case 'error':
            this.callbacks.onError(msg.message || 'live session error');
            this.stop();
            break;
          case 'closed':
            this.stop();
            break;
        }
      } catch {
        // Ignore malformed frame
      }
    };

    this.ws.onerror = () => {
      if (!this.closed) {
        this.callbacks.onError('connection failed');
        this.stop();
      }
    };

    this.ws.onclose = () => {
      if (!this.closed) this.stop();
    };
  }

  private sendSamples(rawSamples: Float32Array): void {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.inputCtx) return;
    const samples = resampleTo16k(rawSamples, this.inputCtx.sampleRate);
    if (!this.isSpeaking) {
      this.callbacks.onAudioLevel(computeRms(samples));
    }
    const b64 = pcmFloatToBase64(samples);
    this.ws.send(JSON.stringify({ type: 'audio', audio: b64 }));
  }

  private async startMicStreaming(): Promise<void> {
    if (!this.inputCtx || !this.stream || !this.ws || this.closed) return;
    this.sourceNode = this.inputCtx.createMediaStreamSource(this.stream);

    // Prefer modern AudioWorklet when available
    if (this.inputCtx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
        this.workletUrl = URL.createObjectURL(blob);
        await this.inputCtx.audioWorklet.addModule(this.workletUrl);
        if (this.closed || !this.inputCtx || !this.sourceNode) return;
        this.workletNode = new AudioWorkletNode(this.inputCtx, 'vision-mic-processor');
        this.workletNode.port.onmessage = (e: MessageEvent<Float32Array>) => {
          if (e.data) this.sendSamples(e.data);
        };
        this.sourceNode.connect(this.workletNode);
        this.workletNode.connect(this.inputCtx.destination);
        return;
      } catch {
        // Fallback to ScriptProcessorNode below
      }
    }

    if (!this.inputCtx || !this.sourceNode || this.closed) return;
    this.processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
    this.sourceNode.connect(this.processor);
    this.processor.connect(this.inputCtx.destination);

    this.processor.onaudioprocess = (e) => {
      this.sendSamples(e.inputBuffer.getChannelData(0));
    };
  }

  private enqueueAudio(base64: string): void {
    if (!this.outputCtx) return;
    const samples = base64ToFloat32Pcm(base64);
    const buffer = this.outputCtx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now) this.nextStartTime = now;

    this.isSpeaking = true;
    this.callbacks.onStateChange('SPEAKING');
    this.callbacks.onAudioLevel(computeRms(samples));

    src.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== src);
      if (this.activeSources.length === 0 && !this.closed) {
        this.isSpeaking = false;
        this.callbacks.onAudioLevel(0);
        this.callbacks.onStateChange('LISTENING');
      }
    };

    this.activeSources.push(src);
    src.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;
  }

  private interruptPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore
      }
    }
    this.activeSources = [];
    this.isSpeaking = false;
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    this.interruptPlayback();
    try {
      this.workletNode?.disconnect();
    } catch {
      // Ignore
    }
    this.workletNode = null;
    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }
    try {
      this.processor?.disconnect();
    } catch {
      // Ignore
    }
    try {
      this.sourceNode?.disconnect();
    } catch {
      // Ignore
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.inputCtx?.close().catch(() => {});
    this.outputCtx?.close().catch(() => {});
    try {
      this.ws?.close();
    } catch {
      // Ignore
    }
    this.ws = null;
    this.callbacks.onAudioLevel(0);
    this.callbacks.onStateChange('STANDBY');
    this.callbacks.onFinished();
  }
}
