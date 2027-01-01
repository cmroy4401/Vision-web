import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityExplainerView } from './components/AccessibilityExplainerView';
import { EntryView } from './components/EntryView';
import { FloatingMiniOrb } from './components/FloatingMiniOrb';
import { HomeScreen } from './components/HomeScreen';
import { getPalette } from './components/SettingsComponents';
import { SettingsScreen } from './components/SettingsScreen';
import { VoicePickerScreen } from './components/VoicePickerScreen';
import { WorkspaceDashboardView } from './components/WorkspaceDashboardView';
import { prepareAttachmentFile, selectRelevantChunks, type AttachedFile } from './lib/attachments';
import {
  clearChatHistoryStorage,
  getChatHistory,
  saveChatHistory,
  type ChatMessage,
} from './lib/chatHistoryStore';
import { MAX_TEXT_TOOL_ROUNDS } from './lib/constants';
import { buildRecoveryContext, formatRecentHistory } from './lib/contextManager';
import { LiveVoiceSession, type OrbState } from './lib/liveVoiceClient';
import { formatMemoriesForPrompt } from './lib/memoryStore';
import { restoreScheduledAlerts, tryHandleOfflineCommand } from './lib/offlineCommands';
import { loadPrefs, savePrefs, type VisionPrefsState } from './lib/preferences';
import { buildSystemPrompt } from './lib/promptBuilder';
import { dispatchVisionTool, parseJsonResponse, type ToolContext } from './lib/toolDispatcher';
import { WakeWordEngine } from './lib/wakeWordEngine';

type Route =
  | 'HOME'
  | 'SETTINGS'
  | 'WORKSPACE'
  | 'GITHUB_TOKEN'
  | 'MCP_SERVER'
  | 'RULES_URL'
  | 'VOICE_PICKER'
  | 'ACCESSIBILITY_EXPLAINER';

interface ConfirmDialogState {
  title: string;
  detail: string;
  resolve: (approved: boolean) => void;
}

export function App() {
  const [prefs, setPrefs] = useState<VisionPrefsState>(() => loadPrefs());
  const [route, setRoute] = useState<Route>('HOME');
  const [workspaceReturnRoute, setWorkspaceReturnRoute] = useState<Route>('SETTINGS');

  const [orbState, setOrbState] = useState<OrbState>('STANDBY');
  const [audioLevel, setAudioLevel] = useState(0);
  const [transientError, setTransientError] = useState<string | null>(null);
  const [readyLink, setReadyLink] = useState<string | null>(null);

  const [bubbles, setBubbles] = useState<ChatMessage[]>(() => getChatHistory());
  const [activeAttachment, setActiveAttachment] = useState<AttachedFile | null>(null);
  const [attachmentStatus, setAttachmentStatus] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);

  const [previewModal, setPreviewModal] = useState<{ title: string; html: string } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const bubblesRef = useRef(bubbles);
  bubblesRef.current = bubbles;
  const activeAttachmentRef = useRef<AttachedFile | null>(activeAttachment);
  activeAttachmentRef.current = activeAttachment;
  const pendingRulesCacheRef = useRef<{ url: string; body: string } | null>(null);
  const activeGoalRef = useRef('');
  const liveSessionRef = useRef<LiveVoiceSession | null>(null);
  const startingLiveRef = useRef(false);
  const confirmQueueRef = useRef<ConfirmDialogState[]>([]);
  const wakeEngineRef = useRef<WakeWordEngine | null>(null);
  const errorTimerRef = useRef<number | null>(null);

  const palette = getPalette(prefs.isDarkTheme);

  const showError = useCallback((msg: string) => {
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    setTransientError(msg.toLowerCase());
    errorTimerRef.current = window.setTimeout(() => {
      setTransientError(null);
    }, 4500);
  }, []);

  // Restore persisted timers & alarms on startup and clear toast timer on unmount
  useEffect(() => {
    restoreScheduledAlerts(showError);
    return () => {
      if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    };
  }, [showError]);

  // Allow closing preview modal with Escape key
  useEffect(() => {
    if (!previewModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewModal]);

  const updatePrefs = useCallback((patch: Partial<VisionPrefsState>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const appendBubble = useCallback((isUser: boolean, chunk: string) => {
    const clean = chunk.trim();
    if (!clean) return;
    setBubbles((prev) => {
      const next = [...prev];
      if (next.length > 0 && next[next.length - 1].isUser === isUser) {
        const last = next[next.length - 1];
        const merged =
          last.text.endsWith(' ') || clean.startsWith('.') || clean.startsWith(',')
            ? `${last.text}${clean}`
            : `${last.text} ${clean}`;
        next[next.length - 1] = { ...last, text: merged.trim() };
      } else {
        next.push({ isUser, text: clean, timestamp: Date.now() });
      }
      const capped = next.slice(-200);
      saveChatHistory(capped);
      return capped;
    });
  }, []);

  const clearChat = useCallback(() => {
    clearChatHistoryStorage();
    setBubbles([]);
  }, []);

  const requestUserConfirmation = useCallback((title: string, detail: string) => {
    return new Promise<boolean>((resolve) => {
      const item: ConfirmDialogState = { title, detail, resolve };
      confirmQueueRef.current.push(item);
      if (confirmQueueRef.current.length === 1) {
        setConfirmDialog(item);
      }
    });
  }, []);

  const resolveCurrentConfirmation = useCallback((approved: boolean) => {
    const current = confirmQueueRef.current.shift();
    if (current) current.resolve(approved);
    const next = confirmQueueRef.current[0] || null;
    setConfirmDialog(next);
  }, []);

  const toolCtxRef = useRef<ToolContext>({
    getPrefs: () => prefsRef.current,
    updatePrefs,
    getActiveGoal: () => activeGoalRef.current,
    onPreviewProject: (title, html) => setPreviewModal({ title, html }),
    onNotify: (msg) => showError(msg),
    onLinkReady: (url) => setReadyLink(url),
    confirmAction: requestUserConfirmation,
  });
  toolCtxRef.current.updatePrefs = updatePrefs;
  toolCtxRef.current.onNotify = showError;
  toolCtxRef.current.confirmAction = requestUserConfirmation;

  const startOrStopLiveSession = useCallback(async () => {
    if (startingLiveRef.current) return;
    if (liveSessionRef.current) {
      liveSessionRef.current.stop();
      liveSessionRef.current = null;
      return;
    }

    wakeEngineRef.current?.stop();

    if (!navigator.onLine) {
      showError('internet offline — use chat for local commands');
      return;
    }

    startingLiveRef.current = true;

    const att = activeAttachmentRef.current;
    const systemInstruction = buildSystemPrompt({
      userName: prefsRef.current.userName,
      language: prefsRef.current.language,
      memoryContext: formatMemoriesForPrompt(''),
      cloudRules: prefsRef.current.cloudRulesCache,
      activeAttachmentSummary: att ? `${att.name} (${att.formattedSize}, ${att.mimeType})` : '',
      conversationHistoryContext: formatRecentHistory(bubblesRef.current),
      recoveryContext: buildRecoveryContext(false),
      isTextChat: false,
    });

    const session = new LiveVoiceSession({
      onStateChange: setOrbState,
      onAudioLevel: setAudioLevel,
      onInputTranscript: (text) => {
        activeGoalRef.current = text;
        appendBubble(true, text);
      },
      onOutputTranscript: (text) => appendBubble(false, text),
      onToolCall: async (call) => dispatchVisionTool(call.name, call.args, toolCtxRef.current),
      onError: showError,
      onFinished: () => {
        liveSessionRef.current = null;
        if (prefsRef.current.wakeWordEnabled) {
          wakeEngineRef.current?.start(
            () => {
              void startOrStopLiveSession();
            },
            () => showError('voice did not match enrolled voice lock')
          );
        }
      },
    });

    liveSessionRef.current = session;
    try {
      await session.start({
        voice: prefsRef.current.voice,
        systemInstruction,
        deepThinking: prefsRef.current.deepThinkingEnabled,
      });
    } finally {
      startingLiveRef.current = false;
    }
  }, [appendBubble, showError]);

  // Wake word listener synchronization (does not restart when attachments change)
  useEffect(() => {
    if (!wakeEngineRef.current) {
      wakeEngineRef.current = new WakeWordEngine();
    }
    if (prefs.wakeWordEnabled && !liveSessionRef.current) {
      wakeEngineRef.current.start(
        () => {
          void startOrStopLiveSession();
        },
        () => showError('voice did not match enrolled voice lock')
      );
    } else {
      wakeEngineRef.current.stop();
    }
    return () => {
      wakeEngineRef.current?.stop();
    };
  }, [prefs.wakeWordEnabled, startOrStopLiveSession, showError]);

  // Cleanup live voice session on unmount
  useEffect(() => {
    return () => {
      liveSessionRef.current?.stop();
    };
  }, []);

  const handleAttachFile = useCallback(
    async (file: File) => {
      setChatBusy(true);
      setAttachmentStatus('preparing file...');
      try {
        const prepared = await prepareAttachmentFile(file);
        setActiveAttachment(prepared);
        setAttachmentStatus(`${prepared.categoryLabel}: ${prepared.name} (${prepared.formattedSize}) — ${prepared.statusNote}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not attach file.';
        setAttachmentStatus(msg);
        showError(msg);
      } finally {
        setChatBusy(false);
      }
    },
    [showError]
  );

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      const att = activeAttachmentRef.current;
      if (!text && !att) return;
      if (chatBusy) return;

      const displayUser = att
        ? `[${att.categoryLabel}: ${att.name} (${att.formattedSize})]${text ? ` ${text}` : ''}`
        : text;
      activeGoalRef.current = text || att?.name || '';
      appendBubble(true, displayUser);
      setChatBusy(true);

      try {
        if (!navigator.onLine) {
          const offline = await tryHandleOfflineCommand(text, showError);
          appendBubble(
            false,
            offline.handled
              ? offline.reply
              : 'Internet band hai. Offline me battery, alarm, timer ya notes chalenge.'
          );
          if (offline.handled && att) {
            setActiveAttachment(null);
            setAttachmentStatus(null);
          }
          return;
        }

        const recentHistory = bubblesRef.current.slice(-8);
        const systemInstruction = buildSystemPrompt({
          userName: prefsRef.current.userName,
          language: prefsRef.current.language,
          memoryContext: formatMemoriesForPrompt(text),
          cloudRules: prefsRef.current.cloudRulesCache,
          activeAttachmentSummary: att ? `${att.name} (${att.formattedSize}, ${att.mimeType})` : '',
          conversationHistoryContext: formatRecentHistory(recentHistory, 8),
          recoveryContext: buildRecoveryContext(false),
          isTextChat: true,
        });

        const userContent: Array<Record<string, unknown>> = [];
        if (att?.base64Data) {
          const type = att.mimeType.startsWith('image/')
            ? 'image'
            : att.mimeType.startsWith('audio/')
              ? 'audio'
              : att.mimeType.startsWith('video/')
                ? 'video'
                : 'document';
          userContent.push({
            type,
            mime_type: att.mimeType,
            data: att.base64Data,
          });
        }

        let promptText = text || (att ? `Analyze this attached ${att.categoryLabel.toLowerCase()}: ${att.name}` : '');
        if (att?.localTextExtract) {
          const excerpt = selectRelevantChunks(att.localTextExtract, promptText);
          promptText = `[Attached ${att.categoryLabel}: ${att.name} (${att.formattedSize}, ${att.mimeType})]\nExtracted contents:\n${excerpt}\n\n${promptText}`;
        }
        userContent.push({ type: 'text', text: promptText });

        let inputSteps: Array<Record<string, unknown>> = [
          { type: 'user_input', content: userContent },
        ];

        for (let round = 0; round < MAX_TEXT_TOOL_ROUNDS; round++) {
          const resp = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction,
              input: inputSteps,
              deepThinking: prefsRef.current.deepThinkingEnabled,
              useTools: true,
            }),
          });
          const data = (await parseJsonResponse(resp)) as {
            ok?: boolean;
            status?: string;
            reply?: string;
            hint?: string;
            error?: string;
            steps?: Array<Record<string, unknown>>;
            calls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
          };

          if (!resp.ok || !data.ok) {
            appendBubble(false, data.hint || data.error || 'Could not send message.');
            return;
          }

          if (data.status === 'tool_calls' && Array.isArray(data.calls) && data.calls.length > 0) {
            const resultSteps: Array<Record<string, unknown>> = [];
            for (const call of data.calls) {
              const out = await dispatchVisionTool(call.name, call.arguments || {}, toolCtxRef.current);
              resultSteps.push({
                type: 'function_result',
                call_id: call.id,
                name: call.name,
                result: JSON.stringify(out),
              });
            }
            inputSteps = [...inputSteps, ...(data.steps || []), ...resultSteps];
            continue;
          }

          appendBubble(false, data.reply || 'Done.');
          // Auto-clear attachment once a message with it finishes successfully
          if (att) {
            setActiveAttachment(null);
            setAttachmentStatus(null);
          }
          return;
        }

        appendBubble(false, `Task stopped after ${MAX_TEXT_TOOL_ROUNDS} steps without a final answer.`);
      } catch (err) {
        appendBubble(false, err instanceof Error ? err.message : 'Error processing request.');
      } finally {
        setChatBusy(false);
      }
    },
    [appendBubble, chatBusy, showError]
  );

  const handleRunRoutine = useCallback(async (name: string) => {
    return dispatchVisionTool('run_routine', { name }, toolCtxRef.current);
  }, []);

  return (
    <div className="h-full w-full relative overflow-hidden">
      {route === 'HOME' && (
        <HomeScreen
          orbState={orbState}
          audioLevel={audioLevel}
          transientError={transientError}
          readyLink={readyLink}
          palette={palette}
          bubbles={bubbles}
          activeAttachment={activeAttachment}
          attachmentStatus={attachmentStatus}
          chatBusy={chatBusy}
          onOrbTap={() => void startOrStopLiveSession()}
          onDismissLink={() => setReadyLink(null)}
          onOpenSettings={() => setRoute('SETTINGS')}
          onOpenDashboard={() => {
            setWorkspaceReturnRoute('HOME');
            setRoute('WORKSPACE');
          }}
          onAttachFile={handleAttachFile}
          onClearAttachment={() => {
            setActiveAttachment(null);
            setAttachmentStatus(null);
          }}
          onSendMessage={handleSendMessage}
          onClearChat={clearChat}
        />
      )}

      {route === 'SETTINGS' && (
        <SettingsScreen
          prefs={prefs}
          chatCount={bubbles.length}
          palette={palette}
          onUpdatePrefs={updatePrefs}
          onClearChat={clearChat}
          onBack={() => setRoute('HOME')}
          onOpenGithubToken={() => setRoute('GITHUB_TOKEN')}
          onOpenMcpServer={() => setRoute('MCP_SERVER')}
          onOpenRulesUrl={() => {
            pendingRulesCacheRef.current = null;
            setRoute('RULES_URL');
          }}
          onOpenVoicePicker={() => setRoute('VOICE_PICKER')}
          onOpenPhoneControlExplainer={() => setRoute('ACCESSIBILITY_EXPLAINER')}
          onOpenWorkspace={() => {
            setWorkspaceReturnRoute('SETTINGS');
            setRoute('WORKSPACE');
          }}
        />
      )}

      {route === 'WORKSPACE' && (
        <WorkspaceDashboardView
          palette={palette}
          onBack={() => setRoute(workspaceReturnRoute)}
          onRunRoutine={handleRunRoutine}
          onPreviewProject={(title, html) => setPreviewModal({ title, html })}
        />
      )}

      {route === 'GITHUB_TOKEN' && (
        <EntryView
          title="github token"
          subtitle="kept for this browser tab session only."
          placeholder="paste github pat (repo scope)"
          initialValue={prefs.githubToken}
          maskInput={true}
          palette={palette}
          onTest={async (token) => {
            const resp = await fetch('/api/github/test', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-GitHub-Token': token },
              body: JSON.stringify({}),
            });
            const data = (await parseJsonResponse(resp)) as { ok?: boolean; login?: string };
            return data.ok && data.login ? `ok (@${data.login})` : 'failed';
          }}
          onSave={(token) => {
            updatePrefs({ githubToken: token });
            setRoute('SETTINGS');
          }}
          onClear={() => updatePrefs({ githubToken: '' })}
          onCancel={() => setRoute('SETTINGS')}
        />
      )}

      {route === 'MCP_SERVER' && (
        <EntryView
          title="mcp server"
          subtitle="enter https://host/mcp or url|bearer_token"
          placeholder="https://your-server/mcp"
          initialValue={prefs.mcpServerUrl}
          maskInput={false}
          palette={palette}
          onTest={async (rawConfig) => {
            const resp = await fetch('/api/mcp/test', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ rawConfig }),
            });
            const data = (await parseJsonResponse(resp)) as { status?: string; hint?: string };
            return data.status || data.hint || 'failed';
          }}
          onSave={(rawConfig) => {
            updatePrefs({ mcpServerUrl: rawConfig });
            setRoute('SETTINGS');
          }}
          onClear={() => updatePrefs({ mcpServerUrl: '' })}
          onCancel={() => setRoute('SETTINGS')}
        />
      )}

      {route === 'RULES_URL' && (
        <EntryView
          title="rules url"
          subtitle="raw gist/markdown url synced live into vision's rules."
          placeholder="https://gist.githubusercontent.com/.../raw"
          initialValue={prefs.cloudRulesUrl}
          maskInput={false}
          palette={palette}
          onTest={async (url) => {
            const resp = await fetch('/api/rules/fetch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ url }),
            });
            const data = (await parseJsonResponse(resp)) as { ok?: boolean; chars?: number; body?: string; hint?: string };
            if (data.ok && data.body) {
              // Cache temporarily until user clicks Save
              pendingRulesCacheRef.current = { url, body: data.body };
              return `ok (${data.chars || data.body.length} chars)`;
            }
            return data.hint || 'failed';
          }}
          onSave={(url) => {
            const tested = pendingRulesCacheRef.current;
            pendingRulesCacheRef.current = null;
            if (tested && tested.url === url) {
              updatePrefs({ cloudRulesUrl: url, cloudRulesCache: tested.body });
            } else {
              updatePrefs({ cloudRulesUrl: url });
            }
            setRoute('SETTINGS');
          }}
          onClear={() => {
            pendingRulesCacheRef.current = null;
            updatePrefs({ cloudRulesUrl: '', cloudRulesCache: '' });
          }}
          onCancel={() => {
            pendingRulesCacheRef.current = null;
            setRoute('SETTINGS');
          }}
        />
      )}

      {route === 'VOICE_PICKER' && (
        <VoicePickerScreen
          selectedVoice={prefs.voice}
          palette={palette}
          onSelectVoice={(voice) => updatePrefs({ voice })}
          onBack={() => setRoute('SETTINGS')}
        />
      )}

      {route === 'ACCESSIBILITY_EXPLAINER' && (
        <AccessibilityExplainerView
          palette={palette}
          onBack={() => setRoute('SETTINGS')}
        />
      )}

      {prefs.floatingOrbEnabled && route !== 'HOME' && (
        <FloatingMiniOrb
          state={orbState}
          audioLevel={audioLevel}
          onTap={() => void startOrStopLiveSession()}
        />
      )}

      {/* Sandboxed Live HTML Project Preview Modal */}
      {previewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewModal.title}`}
          className="fixed inset-0 z-50 bg-black/90 flex flex-col p-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-white/15">
            <span className="vision-mono lowercase text-white truncate">{previewModal.title}</span>
            <button
              type="button"
              onClick={() => setPreviewModal(null)}
              className="vision-mono lowercase text-white/70 hover:text-white bg-transparent border-0 cursor-pointer"
            >
              close
            </button>
          </div>
          <iframe
            title={previewModal.title}
            srcDoc={previewModal.html}
            sandbox="allow-scripts"
            className="flex-1 w-full bg-white mt-3 border-0"
          />
        </div>
      )}

      {/* Explicit user confirmation modal for GitHub writes */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={confirmDialog.title}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6"
        >
          <div
            className="w-full max-w-md p-6 flex flex-col gap-4"
            style={{ backgroundColor: palette.bg, border: `1px solid ${palette.divider}`, color: palette.primary }}
          >
            <span className="vision-mono lowercase" style={{ color: palette.primary }}>
              {confirmDialog.title}
            </span>
            <p className="vision-body-light m-0" style={{ color: palette.secondary }}>
              {confirmDialog.detail}
            </p>
            <div className="flex items-center justify-end gap-5 pt-2">
              <button
                type="button"
                onClick={() => resolveCurrentConfirmation(false)}
                className="vision-mono lowercase py-1 bg-transparent border-0 cursor-pointer"
                style={{ color: palette.secondary }}
              >
                cancel
              </button>
              <button
                type="button"
                onClick={() => resolveCurrentConfirmation(true)}
                className="vision-mono lowercase py-1 bg-transparent border-0 cursor-pointer"
                style={{ color: palette.primary }}
              >
                confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
