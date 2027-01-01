import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import { toLiveFunctionDeclarations, VISION_VOICE_NAMES } from './tools.ts';

type ClientMessage = {
  type?: string;
  voice?: string;
  systemInstruction?: string;
  deepThinking?: boolean;
  audio?: string;
  text?: string;
  responses?: Array<{ id: string; name: string; result: Record<string, unknown> }>;
};

export function attachLiveWebSocket(server: http.Server, getLiveAi: () => GoogleGenAI): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: '/ws/live',
    maxPayload: 2 * 1024 * 1024, // 2 MB cap per audio/setup frame
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let setupId = 0;
    let closed = false;
    let pendingReady = false;
    let pendingMessages: ClientMessage[] = [];

    const sendJson = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeActiveSession = () => {
      const prev = liveSession;
      liveSession = null;
      pendingReady = false;
      pendingMessages = [];
      if (prev) {
        try {
          prev.close();
        } catch {
          // Ignore close errors
        }
      }
    };

    const forwardToLive = (msg: ClientMessage, session: NonNullable<typeof liveSession>) => {
      if (msg.type === 'audio' && msg.audio) {
        session.sendRealtimeInput({
          audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.type === 'text' && msg.text) {
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text }] }],
          turnComplete: true,
        });
      } else if (msg.type === 'toolResponse' && Array.isArray(msg.responses)) {
        session.sendToolResponse({
          functionResponses: msg.responses.map((r) => ({
            id: r.id,
            name: r.name,
            response: { result: r.result },
          })),
        });
      }
    };

    clientWs.on('message', async (raw) => {
      if (closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as ClientMessage;

        if (msg.type === 'setup') {
          if (!process.env.GEMINI_API_KEY?.trim()) {
            sendJson({
              type: 'error',
              message: 'Gemini API key is not configured. Check Settings > Secrets.',
            });
            clientWs.close();
            return;
          }

          closeActiveSession();
          const currentSetupId = ++setupId;
          const voiceName = VISION_VOICE_NAMES.has(msg.voice || '') ? String(msg.voice) : 'Kore';
          const enableDeepThinking = Boolean(msg.deepThinking);
          const liveAi = getLiveAi();

          const session = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
              thinkingConfig: {
                thinkingLevel: enableDeepThinking ? ThinkingLevel.HIGH : ThinkingLevel.MINIMAL,
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: toLiveFunctionDeclarations(enableDeepThinking) }],
              systemInstruction:
                msg.systemInstruction || 'You are Vision, a warm, sharp, intelligent AI assistant.',
            },
            callbacks: {
              onopen: () => {
                if (closed || currentSetupId !== setupId) return;
                if (liveSession) {
                  sendJson({ type: 'ready' });
                } else {
                  pendingReady = true;
                }
              },
              onmessage: (message: LiveServerMessage) => {
                if (closed || currentSetupId !== setupId) return;
                const sc = message.serverContent;
                if (sc?.interactionStatus === InteractionStatus.IN_PROGRESS) {
                  sendJson({ type: 'status', status: 'IN_PROGRESS' });
                } else if (sc?.interactionStatus === InteractionStatus.IDLE) {
                  sendJson({ type: 'status', status: 'IDLE' });
                }
                if (sc?.interrupted) {
                  sendJson({ type: 'interrupted' });
                }
                if (sc?.inputTranscription?.text) {
                  sendJson({ type: 'inputTranscript', text: sc.inputTranscription.text });
                }
                if (sc?.outputTranscription?.text) {
                  sendJson({ type: 'outputTranscript', text: sc.outputTranscription.text });
                }
                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/pcm')) {
                    sendJson({ type: 'audio', data: part.inlineData.data });
                  }
                }
                if (sc?.turnComplete) {
                  sendJson({ type: 'turnComplete' });
                }
                if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
                  sendJson({
                    type: 'toolCalls',
                    calls: message.toolCall.functionCalls.map((fc) => ({
                      id: fc.id || '',
                      name: fc.name || '',
                      args: fc.args || {},
                    })),
                  });
                }
              },
              onerror: (e: { message?: string }) => {
                if (closed || currentSetupId !== setupId) return;
                sendJson({ type: 'error', message: e?.message || 'Live session error' });
              },
              onclose: () => {
                if (closed || currentSetupId !== setupId) return;
                sendJson({ type: 'closed' });
              },
            },
          });

          // Client closed or initiated another setup while connect() was awaiting
          if (closed || currentSetupId !== setupId) {
            try {
              session.close();
            } catch {
              // Ignore
            }
            return;
          }

          liveSession = session;
          if (pendingReady) {
            pendingReady = false;
            sendJson({ type: 'ready' });
          }
          if (pendingMessages.length > 0) {
            const queued = pendingMessages;
            pendingMessages = [];
            for (const qm of queued) forwardToLive(qm, session);
          }
          return;
        }

        if (!liveSession) {
          if (setupId > 0 && pendingMessages.length < 16) {
            pendingMessages.push(msg);
          }
          return;
        }

        forwardToLive(msg, liveSession);
      } catch (err) {
        sendJson({ type: 'error', message: err instanceof Error ? err.message : 'Live socket error' });
      }
    });

    clientWs.on('close', () => {
      closed = true;
      setupId++;
      closeActiveSession();
    });
  });

  return wss;
}
