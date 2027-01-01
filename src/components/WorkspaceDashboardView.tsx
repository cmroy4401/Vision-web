import { useEffect, useState } from 'react';
import {
  buildProjectPreviewHtml,
  deleteProject,
  deleteProjectFile,
  exportProjectZip,
  getProjectFiles,
  listProjectSummaries,
  saveProjectFile,
} from '../lib/codeWorkspace';
import {
  clearMemories,
  deleteMemory,
  getAllMemories,
  saveMemory,
} from '../lib/memoryStore';
import {
  cancelAlert,
  listActiveAlerts,
} from '../lib/offlineCommands';
import {
  deleteRoutine,
  listAllRoutines,
  MAX_ROUTINE_STEPS,
  saveRoutineDetailed,
  type RoutineStep,
} from '../lib/routineStore';
import { HairlineDivider, SettingsTopBar, type VisionPalette } from './SettingsComponents';

interface WorkspaceDashboardViewProps {
  palette: VisionPalette;
  onBack: () => void;
  onRunRoutine: (name: string) => Promise<Record<string, unknown>>;
  onPreviewProject: (title: string, html: string) => void;
}

const ROUTINE_TOOL_OPTIONS = [
  { tool: 'battery_status', label: 'battery_status', defaultArgs: '{}' },
  { tool: 'get_weather', label: 'get_weather', defaultArgs: '{"city":"New Delhi"}' },
  { tool: 'manage_note', label: 'manage_note', defaultArgs: '{"action":"list"}' },
  { tool: 'open_url', label: 'open_url', defaultArgs: '{"url":"https://www.nseindia.com"}' },
  { tool: 'set_timer', label: 'set_timer', defaultArgs: '{"seconds":300,"label":"Break"}' },
  { tool: 'deep_think_plan', label: 'deep_think_plan', defaultArgs: '{"task":"Plan my next sprint"}' },
  { tool: 'list_memories', label: 'list_memories', defaultArgs: '{}' },
];

export function WorkspaceDashboardView({
  palette,
  onBack,
  onRunRoutine,
  onPreviewProject,
}: WorkspaceDashboardViewProps) {
  const [selectedTab, setSelectedTab] = useState<0 | 1 | 2>(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [memories, setMemories] = useState(() => getAllMemories());
  const [projects, setProjects] = useState(() => listProjectSummaries());
  const [routines, setRoutines] = useState(() => listAllRoutines());
  const [alerts, setAlerts] = useState(() => listActiveAlerts());

  // Memory drafts
  const [memKeyDraft, setMemKeyDraft] = useState('');
  const [memValDraft, setMemValDraft] = useState('');

  // Project inspector & editor state
  const [expandedProject, setExpandedProject] = useState<string | null>(null);
  const [editingFilePath, setEditingFilePath] = useState<string | null>(null);
  const [editingFileContent, setEditingFileContent] = useState('');
  const [newFilePathDraft, setNewFilePathDraft] = useState('');

  // Routine multi-step builder state
  const [routineNameDraft, setRoutineNameDraft] = useState('');
  const [routineDescDraft, setRoutineDescDraft] = useState('');
  const [stepToolDraft, setStepToolDraft] = useState('battery_status');
  const [stepArgsDraft, setStepArgsDraft] = useState('{}');
  const [routineStepsDraft, setRoutineStepsDraft] = useState<RoutineStep[]>([
    { tool: 'battery_status', args: {} },
  ]);

  const refreshAll = () => {
    setMemories(getAllMemories());
    setProjects(listProjectSummaries());
    setRoutines(listAllRoutines());
    setAlerts(listActiveAlerts());
  };

  useEffect(() => {
    if (selectedTab !== 2) return;
    const id = window.setInterval(() => setAlerts(listActiveAlerts()), 2000);
    return () => window.clearInterval(id);
  }, [selectedTab]);

  const tabs = [
    `memory (${memories.length})`,
    `projects (${projects.length})`,
    `routines (${routines.length})`,
  ];

  const handleAddStep = () => {
    if (routineStepsDraft.length >= MAX_ROUTINE_STEPS) {
      setStatusMsg(`max ${MAX_ROUTINE_STEPS} steps per routine`);
      return;
    }
    let parsedArgs: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(stepArgsDraft.trim() || '{}');
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        setStatusMsg('step args must be a JSON object');
        return;
      }
      parsedArgs = candidate as Record<string, unknown>;
    } catch {
      setStatusMsg('step args must be valid JSON');
      return;
    }
    setRoutineStepsDraft((prev) => [...prev, { tool: stepToolDraft, args: parsedArgs }]);
    setStatusMsg(`added step: ${stepToolDraft}`);
  };

  return (
    <div
      className="h-full w-full flex flex-col px-6 py-3"
      style={{ backgroundColor: palette.bg, color: palette.primary }}
    >
      <div className="max-w-2xl w-full mx-auto flex flex-col h-full">
        <SettingsTopBar title="workspace" backLabel="done" palette={palette} onBack={onBack} />

        <div className="flex items-center gap-4 pb-3 flex-wrap shrink-0" role="tablist">
          {tabs.map((label, idx) => {
            const active = selectedTab === idx;
            return (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSelectedTab(idx as 0 | 1 | 2);
                  setStatusMsg(null);
                  refreshAll();
                }}
                className="vision-mono lowercase px-2.5 py-1.5 bg-transparent cursor-pointer whitespace-nowrap"
                style={{
                  color: active ? palette.primary : palette.secondary,
                  border: `1px solid ${active ? palette.primary : palette.divider}`,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {statusMsg && (
          <p className="vision-mono lowercase pb-2 m-0 shrink-0" style={{ color: palette.primary }}>
            {statusMsg}
          </p>
        )}

        <HairlineDivider palette={palette} />

        {selectedTab === 0 && (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="py-3 flex flex-col gap-2 shrink-0">
              <div className="px-3 py-2.5" style={{ border: `1px solid ${palette.divider}` }}>
                <input
                  aria-label="Memory key"
                  value={memKeyDraft}
                  onChange={(e) => setMemKeyDraft(e.target.value)}
                  placeholder="key (e.g. favourite_site)"
                  className="w-full bg-transparent outline-none vision-body-light"
                  style={{ color: palette.primary }}
                />
              </div>
              <div className="px-3 py-2.5" style={{ border: `1px solid ${palette.divider}` }}>
                <input
                  aria-label="Memory value"
                  value={memValDraft}
                  onChange={(e) => setMemValDraft(e.target.value)}
                  placeholder="value / rule to remember"
                  className="w-full bg-transparent outline-none vision-body-light"
                  style={{ color: palette.primary }}
                />
              </div>
              <div className="flex items-center gap-5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!memKeyDraft.trim() || !memValDraft.trim()) return;
                    const saved = saveMemory(memKeyDraft, memValDraft);
                    if (saved) {
                      setMemKeyDraft('');
                      setMemValDraft('');
                      refreshAll();
                      setStatusMsg('saved memory');
                    } else {
                      setStatusMsg('blocked: passwords, PINs, OTPs & cards are not allowed');
                    }
                  }}
                  className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                  style={{ color: palette.primary }}
                >
                  save memory
                </button>
                {memories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearMemories();
                      refreshAll();
                      setStatusMsg('cleared all memories');
                    }}
                    className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                    style={{ color: palette.secondary }}
                  >
                    clear all
                  </button>
                )}
              </div>
            </div>
            <HairlineDivider palette={palette} />
            <div className="flex-1 overflow-y-auto vision-scrollbar">
              {memories.length === 0 ? (
                <p className="vision-body-light py-5 m-0" style={{ color: palette.secondary }}>
                  no saved memories yet.
                </p>
              ) : (
                memories.map((item) => (
                  <div key={item.key}>
                    <div className="py-3.5">
                      <div className="vision-mono lowercase" style={{ color: palette.secondary }}>
                        {item.key} (used {item.useCount}x)
                      </div>
                      <div className="vision-body-light mt-1" style={{ color: palette.primary }}>
                        {item.value}
                      </div>
                      <div className="flex items-center gap-5 mt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setMemKeyDraft(item.key);
                            setMemValDraft(item.value);
                          }}
                          className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                          style={{ color: palette.primary }}
                        >
                          edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteMemory(item.key);
                            refreshAll();
                            setStatusMsg(`deleted ${item.key}`);
                          }}
                          className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                          style={{ color: palette.secondary }}
                        >
                          delete
                        </button>
                      </div>
                    </div>
                    <HairlineDivider palette={palette} />
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {selectedTab === 1 && (
          <div className="flex-1 overflow-y-auto vision-scrollbar">
            {projects.length === 0 ? (
              <p className="vision-body-light py-5 m-0" style={{ color: palette.secondary }}>
                no projects yet. ask vision to build a website or code project!
              </p>
            ) : (
              projects.map((p) => {
                const isExpanded = expandedProject === p.name;
                const projectFiles = isExpanded ? getProjectFiles(p.name) || [] : [];
                return (
                  <div key={p.name}>
                    <div className="py-4">
                      <div className="vision-body-light" style={{ color: palette.primary }}>
                        {p.name}
                      </div>
                      <div className="vision-mono lowercase mt-0.5" style={{ color: palette.secondary }}>
                        {p.fileCount} file(s)
                      </div>
                      <div className="flex items-center gap-5 mt-2.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedProject((cur) => (cur === p.name ? null : p.name));
                            setEditingFilePath(null);
                            setEditingFileContent('');
                            setNewFilePathDraft('');
                          }}
                          className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                          style={{ color: palette.primary }}
                        >
                          {isExpanded ? 'hide files' : 'files'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const preview = buildProjectPreviewHtml(p.name);
                            if (preview.ok && preview.html && preview.title) {
                              onPreviewProject(preview.title, preview.html);
                              setStatusMsg(`previewing ${p.name}`);
                            } else {
                              setStatusMsg(preview.hint || 'preview failed');
                            }
                          }}
                          className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                          style={{ color: palette.primary }}
                        >
                          preview
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await exportProjectZip(p.name);
                            setStatusMsg(String(res.message || res.hint || 'exported'));
                          }}
                          className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                          style={{ color: palette.primary }}
                        >
                          zip & download
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteProject(p.name);
                            if (expandedProject === p.name) {
                              setExpandedProject(null);
                              setEditingFilePath(null);
                            }
                            refreshAll();
                            setStatusMsg(`deleted ${p.name}`);
                          }}
                          className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                          style={{ color: palette.secondary }}
                        >
                          delete
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="mt-3 pl-3" style={{ borderLeft: `1px solid ${palette.divider}` }}>
                          <div className="flex items-center gap-2 pb-2">
                            <input
                              aria-label={`New file path in ${p.name}`}
                              value={newFilePathDraft}
                              onChange={(e) => setNewFilePathDraft(e.target.value)}
                              placeholder="new file (e.g. style.css)"
                              className="flex-1 bg-transparent outline-none vision-mono lowercase px-2 py-1.5"
                              style={{ color: palette.primary, border: `1px solid ${palette.divider}` }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const fp = newFilePathDraft.trim();
                                if (!fp) return;
                                const saved = saveProjectFile(p.name, fp, '');
                                if (saved.ok) {
                                  setNewFilePathDraft('');
                                  setEditingFilePath(String(saved.file));
                                  setEditingFileContent('');
                                  refreshAll();
                                  setStatusMsg(`created ${saved.file}`);
                                } else {
                                  setStatusMsg(String(saved.hint || 'could not create file'));
                                }
                              }}
                              className="vision-mono lowercase px-2 py-1 cursor-pointer bg-transparent border-0"
                              style={{ color: palette.primary }}
                            >
                              add file
                            </button>
                          </div>

                          {projectFiles.map((f) => (
                            <div key={f.path} className="flex items-center justify-between py-1.5 gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFilePath(f.path);
                                  setEditingFileContent(f.content);
                                }}
                                className="vision-mono lowercase text-left truncate bg-transparent border-0 cursor-pointer"
                                style={{
                                  color: editingFilePath === f.path ? palette.primary : palette.secondary,
                                }}
                              >
                                {f.path} ({f.content.length} chars)
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  deleteProjectFile(p.name, f.path);
                                  if (editingFilePath === f.path) setEditingFilePath(null);
                                  refreshAll();
                                  setStatusMsg(`deleted ${f.path}`);
                                }}
                                className="vision-mono lowercase bg-transparent border-0 cursor-pointer shrink-0"
                                style={{ color: palette.secondary }}
                              >
                                remove
                              </button>
                            </div>
                          ))}

                          {editingFilePath && (
                            <div className="mt-3 flex flex-col gap-2">
                              <div className="vision-mono lowercase" style={{ color: palette.secondary }}>
                                editing: {editingFilePath}
                              </div>
                              <textarea
                                aria-label={`Edit ${editingFilePath}`}
                                value={editingFileContent}
                                onChange={(e) => setEditingFileContent(e.target.value)}
                                rows={8}
                                className="w-full bg-transparent outline-none font-mono text-[12px] p-2.5 resize-y"
                                style={{ color: palette.primary, border: `1px solid ${palette.divider}` }}
                              />
                              <div className="flex items-center gap-4">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = saveProjectFile(p.name, editingFilePath, editingFileContent);
                                    refreshAll();
                                    setStatusMsg(String(res.message || res.hint || 'saved'));
                                  }}
                                  className="vision-mono lowercase py-1 bg-transparent border-0 cursor-pointer"
                                  style={{ color: palette.primary }}
                                >
                                  save file
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingFilePath(null)}
                                  className="vision-mono lowercase py-1 bg-transparent border-0 cursor-pointer"
                                  style={{ color: palette.secondary }}
                                >
                                  close
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <HairlineDivider palette={palette} />
                  </div>
                );
              })
            )}
          </div>
        )}

        {selectedTab === 2 && (
          <div className="flex flex-col flex-1 min-h-0 overflow-y-auto vision-scrollbar">
            {/* Active persisted timers / alarms */}
            {alerts.length > 0 && (
              <div className="py-3 shrink-0">
                <div className="vision-mono lowercase pb-2" style={{ color: palette.secondary }}>
                  active timers & alarms ({alerts.length})
                </div>
                {alerts.map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-1.5 gap-3">
                    <span className="vision-mono lowercase truncate" style={{ color: palette.primary }}>
                      {a.kind}: {a.label} ({a.displayTime})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        cancelAlert(a.id);
                        refreshAll();
                        setStatusMsg(`cancelled ${a.label}`);
                      }}
                      className="vision-mono lowercase bg-transparent border-0 cursor-pointer shrink-0"
                      style={{ color: palette.secondary }}
                    >
                      cancel
                    </button>
                  </div>
                ))}
                <div className="pt-2">
                  <HairlineDivider palette={palette} />
                </div>
              </div>
            )}

            {/* Multi-step routine creator */}
            <div className="py-3 flex flex-col gap-2 shrink-0">
              <div className="px-3 py-2.5" style={{ border: `1px solid ${palette.divider}` }}>
                <input
                  aria-label="Routine name"
                  value={routineNameDraft}
                  onChange={(e) => setRoutineNameDraft(e.target.value)}
                  placeholder="routine name (e.g. desk mode)"
                  className="w-full bg-transparent outline-none vision-body-light"
                  style={{ color: palette.primary }}
                />
              </div>
              <div className="px-3 py-2.5" style={{ border: `1px solid ${palette.divider}` }}>
                <input
                  aria-label="Routine description"
                  value={routineDescDraft}
                  onChange={(e) => setRoutineDescDraft(e.target.value)}
                  placeholder="short description"
                  className="w-full bg-transparent outline-none vision-body-light"
                  style={{ color: palette.primary }}
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap pt-1">
                <select
                  aria-label="Routine step tool"
                  value={stepToolDraft}
                  onChange={(e) => {
                    const tool = e.target.value;
                    setStepToolDraft(tool);
                    const opt = ROUTINE_TOOL_OPTIONS.find((o) => o.tool === tool);
                    if (opt) setStepArgsDraft(opt.defaultArgs);
                  }}
                  className="bg-transparent vision-mono lowercase px-2.5 py-2 outline-none"
                  style={{ color: palette.primary, border: `1px solid ${palette.divider}` }}
                >
                  {ROUTINE_TOOL_OPTIONS.map((opt) => (
                    <option key={opt.tool} value={opt.tool} style={{ color: '#000000', backgroundColor: '#FFFFFF' }}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Routine step arguments JSON"
                  value={stepArgsDraft}
                  onChange={(e) => setStepArgsDraft(e.target.value)}
                  placeholder='{"city":"Mumbai"}'
                  className="flex-1 min-w-[140px] bg-transparent vision-mono px-2.5 py-2 outline-none"
                  style={{ color: palette.primary, border: `1px solid ${palette.divider}` }}
                />
                <button
                  type="button"
                  onClick={handleAddStep}
                  className="vision-mono lowercase px-2.5 py-2 cursor-pointer bg-transparent border-0 whitespace-nowrap"
                  style={{ color: palette.primary }}
                >
                  + step
                </button>
              </div>

              {routineStepsDraft.length > 0 && (
                <div className="flex flex-col gap-1 pt-1">
                  {routineStepsDraft.map((st, idx) => (
                    <div key={`${st.tool}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="vision-mono lowercase truncate" style={{ color: palette.secondary }}>
                        {idx + 1}. {st.tool} {JSON.stringify(st.args)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRoutineStepsDraft((prev) => prev.filter((_, i) => i !== idx))}
                        className="vision-mono lowercase bg-transparent border-0 cursor-pointer shrink-0"
                        style={{ color: palette.secondary }}
                      >
                        remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!routineNameDraft.trim()) {
                      setStatusMsg('enter a routine name');
                      return;
                    }
                    if (routineStepsDraft.length === 0) {
                      setStatusMsg('add at least one step');
                      return;
                    }
                    const res = saveRoutineDetailed(
                      routineNameDraft,
                      routineDescDraft,
                      JSON.stringify(routineStepsDraft)
                    );
                    if (res.ok) {
                      setRoutineNameDraft('');
                      setRoutineDescDraft('');
                      setStepToolDraft('battery_status');
                      setStepArgsDraft('{}');
                      setRoutineStepsDraft([{ tool: 'battery_status', args: {} }]);
                      refreshAll();
                    }
                    setStatusMsg(res.message);
                  }}
                  className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                  style={{ color: palette.primary }}
                >
                  add routine
                </button>
              </div>
            </div>
            <HairlineDivider palette={palette} />

            {routines.map((r) => (
              <div key={r.name}>
                <div className="py-3.5">
                  <div className="vision-mono lowercase" style={{ color: palette.primary }}>
                    {r.name} {r.builtIn ? '(preset)' : '(custom)'} · {r.steps.length} step(s)
                  </div>
                  <div className="vision-body-light mt-1" style={{ color: palette.secondary }}>
                    {r.description}
                  </div>
                  <div className="flex items-center gap-5 mt-2">
                    {r.steps.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          setStatusMsg(`running ${r.name}...`);
                          const out = await onRunRoutine(r.name);
                          const stepsRan = Number(out.steps_executed ?? 0);
                          refreshAll();
                          setStatusMsg(`ran ${r.name} (${stepsRan} steps)`);
                        }}
                        className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                        style={{ color: palette.primary }}
                      >
                        run now
                      </button>
                    )}
                    {!r.builtIn && (
                      <button
                        type="button"
                        onClick={() => {
                          deleteRoutine(r.name);
                          refreshAll();
                          setStatusMsg(`deleted ${r.name}`);
                        }}
                        className="vision-mono lowercase py-1 cursor-pointer bg-transparent border-0"
                        style={{ color: palette.secondary }}
                      >
                        delete
                      </button>
                    )}
                  </div>
                </div>
                <HairlineDivider palette={palette} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
