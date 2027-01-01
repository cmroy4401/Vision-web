import { isBlockedAppOrUrl } from './blockedApps';
import {
  buildProjectPreviewHtml,
  exportProjectZip,
  getProjectFiles,
  listProjects,
  readProjectFile,
  saveProjectFile,
} from './codeWorkspace';
import { updateActiveTask } from './contextManager';
import { deleteMemory, getAllMemories, saveMemory } from './memoryStore';
import { deleteNote, getAllNotes, saveNote } from './notesStore';
import { getBatteryInfo, scheduleAlarm, scheduleTimer } from './offlineCommands';
import type { VisionPrefsState } from './preferences';
import { deleteRoutine, findRoutine, listAllRoutines, saveRoutineDetailed } from './routineStore';

export interface ToolContext {
  getPrefs: () => VisionPrefsState;
  updatePrefs: (patch: Partial<VisionPrefsState>) => void;
  getActiveGoal: () => string;
  onPreviewProject: (title: string, html: string) => void;
  onNotify: (message: string) => void;
  onLinkReady?: (url: string) => void;
  confirmAction?: (title: string, detail: string) => Promise<boolean>;
}

export async function parseJsonResponse(resp: Response): Promise<Record<string, unknown>> {
  const ct = resp.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await resp.json()) as Record<string, unknown>;
  }
  const text = (await resp.text()).trim();
  return {
    ok: false,
    error: `http_${resp.status}`,
    hint: text && !text.startsWith('<') ? text.slice(0, 200) : `Server returned HTTP ${resp.status}.`,
  };
}

export async function dispatchVisionTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<Record<string, unknown>> {
  const prefs = ctx.getPrefs();
  const str = (k: string, fallback = '') => String(args[k] ?? fallback).trim();
  const bool = (k: string) => Boolean(args[k]);
  const num = (k: string, fallback = 0) => {
    const n = Number(args[k]);
    return Number.isFinite(n) ? n : fallback;
  };

  let result: Record<string, unknown>;

  switch (name) {
    case 'remember_fact': {
      const ok = saveMemory(str('key'), str('value'), str('category'));
      result = ok
        ? { ok: true, message: `Remembered '${str('key')}'.` }
        : {
            ok: false,
            error: 'memory_blocked',
            hint: 'Could not save memory (empty input or blocked sensitive credential/card data).',
          };
      break;
    }

    case 'list_memories': {
      const items = getAllMemories();
      result = {
        ok: true,
        count: items.length,
        memories: items.map((m, idx) => ({
          index: idx + 1,
          key: m.key,
          value: m.value,
          category: m.category,
          uses: m.useCount,
        })),
      };
      break;
    }

    case 'delete_memory': {
      const ok = deleteMemory(str('key_or_index'));
      result = ok
        ? { ok: true, message: `Deleted memory '${str('key_or_index')}'.` }
        : { ok: false, error: 'not_found', hint: `Memory '${str('key_or_index')}' not found.` };
      break;
    }

    case 'manage_note': {
      const action = str('action', 'list').toLowerCase();
      if (action === 'save' || action === 'create' || action === 'add') {
        const note = saveNote(str('title'), str('content'));
        result = { ok: true, title: note.title, message: `Saved note '${note.title}'.` };
      } else if (action === 'delete' || action === 'remove') {
        const ok = deleteNote(str('title'));
        result = ok
          ? { ok: true, message: `Deleted note '${str('title')}'.` }
          : { ok: false, error: 'not_found', hint: 'Note not found.' };
      } else {
        const notes = getAllNotes();
        result = {
          ok: true,
          count: notes.length,
          notes: notes.map((n, i) => ({
            index: i + 1,
            title: n.title,
            content: n.content,
            updatedAt: n.updatedAt,
          })),
        };
      }
      break;
    }

    case 'manage_routine': {
      const action = str('action', 'list').toLowerCase();
      if (action === 'save' || action === 'create' || action === 'add') {
        const saved = saveRoutineDetailed(str('name'), str('description'), str('steps_json'));
        result = saved.ok
          ? { ok: true, message: saved.message, steps_count: saved.stepsCount }
          : { ok: false, error: saved.error, hint: saved.message };
      } else if (action === 'delete' || action === 'remove') {
        const ok = deleteRoutine(str('name'));
        result = ok
          ? { ok: true, message: `Deleted routine '${str('name')}'.` }
          : { ok: false, error: 'not_found', hint: 'Custom routine not found.' };
      } else {
        const routines = listAllRoutines();
        result = {
          ok: true,
          count: routines.length,
          routines: routines.map((r) => ({
            name: r.name,
            description: r.description,
            built_in: r.builtIn,
            steps_count: r.steps.length,
          })),
        };
      }
      break;
    }

    case 'run_routine': {
      const routine = findRoutine(str('name'));
      if (!routine) {
        result = { ok: false, error: 'routine_not_found', hint: `Routine '${str('name')}' not found.` };
        break;
      }
      const outcomes: Array<Record<string, unknown>> = [];
      for (const step of routine.steps) {
        const stepOut = await dispatchVisionTool(step.tool, step.args, ctx);
        outcomes.push({ tool: step.tool, result: stepOut });
      }
      result = {
        ok: true,
        routine: routine.name,
        steps_executed: outcomes.length,
        results: outcomes,
      };
      break;
    }

    case 'save_project_file': {
      result = saveProjectFile(str('project'), str('file_path'), String(args.content ?? ''));
      break;
    }

    case 'read_project_file': {
      result = readProjectFile(str('project'), str('file_path'));
      break;
    }

    case 'list_projects': {
      result = listProjects(str('project'));
      break;
    }

    case 'preview_web_project': {
      const preview = buildProjectPreviewHtml(str('project'), str('entry_file', 'index.html'));
      if (preview.ok && preview.html && preview.title) {
        ctx.onPreviewProject(preview.title, preview.html);
        result = { ok: true, preview: preview.title, message: `Opened live preview for ${preview.title}.` };
      } else {
        result = { ok: false, error: 'preview_failed', hint: preview.hint || 'Could not preview project.' };
      }
      break;
    }

    case 'export_project_zip': {
      result = await exportProjectZip(str('project'));
      break;
    }

    case 'deep_think_plan': {
      const resp = await fetch('/api/deep-think', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: str('task'),
          context: str('context'),
          mode: str('mode', 'pro'),
        }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'get_weather': {
      const resp = await fetch('/api/weather', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city: str('city', 'New Delhi') }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'battery_status': {
      const info = await getBatteryInfo();
      result = { ok: true, ...info };
      break;
    }

    case 'set_timer': {
      const res = scheduleTimer(num('seconds', 60), str('label', 'Vision Timer'), ctx.onNotify);
      result = { ...res, message: `Timer set for ${res.seconds}s.` };
      break;
    }

    case 'set_alarm': {
      const res = scheduleAlarm(num('hour', 7), num('minute', 0), str('label', 'Vision Alarm'), ctx.onNotify);
      result = { ...res, message: `Alarm set for ${res.time}.` };
      break;
    }

    case 'open_url': {
      const url = str('url');
      if (!/^https?:\/\//i.test(url)) {
        result = { ok: false, error: 'invalid_url', hint: 'Provide a full https:// URL.' };
        break;
      }
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          result = { ok: false, error: 'invalid_url', hint: 'Only http/https URLs are allowed.' };
          break;
        }
      } catch {
        result = { ok: false, error: 'invalid_url', hint: 'Provide a valid https:// URL.' };
        break;
      }
      if (isBlockedAppOrUrl(url)) {
        result = {
          ok: false,
          error: 'blocked_site',
          hint: 'Banking, payment, wallet, and password sites are blocked for safety.',
        };
        break;
      }
      if (ctx.onLinkReady) ctx.onLinkReady(url);
      else ctx.onNotify(`Ready to open: ${url}`);
      result = { ok: true, url, message: `Link ready for user: ${url}` };
      break;
    }

    case 'github_create_repo': {
      const repoName = str('name');
      const isPrivate = bool('is_private');
      const confirmed = ctx.confirmAction
        ? await ctx.confirmAction(
            'create github repo',
            `Create ${isPrivate ? 'private' : 'public'} repository '${repoName}'?`
          )
        : false;
      if (!confirmed) {
        result = { ok: false, error: 'user_cancelled', hint: 'User cancelled creating the GitHub repository.' };
        break;
      }
      const resp = await fetch('/api/github/create-repo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Token': prefs.githubToken,
        },
        body: JSON.stringify({
          name: repoName,
          description: str('description'),
          is_private: isPrivate,
          enable_pages: bool('enable_pages'),
          user_confirmed: true,
        }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'github_push_file': {
      const targetRepo = str('repo');
      const filePath = str('file_path');
      const confirmed = ctx.confirmAction
        ? await ctx.confirmAction(
            'push file to github',
            `Push '${filePath}' to repository '${targetRepo}'?`
          )
        : false;
      if (!confirmed) {
        result = { ok: false, error: 'user_cancelled', hint: 'User cancelled pushing file to GitHub.' };
        break;
      }
      const resp = await fetch('/api/github/push-file', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Token': prefs.githubToken,
        },
        body: JSON.stringify({
          repo: targetRepo,
          file_path: filePath,
          content: String(args.content ?? ''),
          commit_message: str('commit_message', 'Update via Vision'),
          user_confirmed: true,
        }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'github_push_project': {
      const projectName = str('project');
      const targetRepo = str('repo');
      const files = getProjectFiles(projectName);
      if (!files) {
        result = {
          ok: false,
          error: 'project_not_found',
          hint: `Local project '${projectName}' has no files.`,
        };
        break;
      }
      const confirmed = ctx.confirmAction
        ? await ctx.confirmAction(
            'push project to github',
            `Push ${files.length} file(s) from '${projectName}' to '${targetRepo || projectName}'?`
          )
        : false;
      if (!confirmed) {
        result = { ok: false, error: 'user_cancelled', hint: 'User cancelled pushing project to GitHub.' };
        break;
      }
      const resp = await fetch('/api/github/push-project', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Token': prefs.githubToken,
        },
        body: JSON.stringify({
          project: projectName,
          repo: targetRepo,
          files,
          enable_pages: bool('enable_pages'),
          user_confirmed: true,
        }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'github_check_status': {
      const resp = await fetch('/api/github/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Token': prefs.githubToken,
        },
        body: JSON.stringify({ repo: str('repo') }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'mcp_list_tools': {
      const rawConfig = str('server_url') || prefs.mcpServerUrl;
      const resp = await fetch('/api/mcp/list-tools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawConfig }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'mcp_call_tool': {
      const rawConfig = str('server_url') || prefs.mcpServerUrl;
      const resp = await fetch('/api/mcp/call-tool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawConfig,
          tool_name: str('tool_name'),
          arguments_json: str('arguments_json', '{}'),
        }),
      });
      result = await parseJsonResponse(resp);
      break;
    }

    case 'sync_cloud_rules': {
      const url = str('url') || prefs.cloudRulesUrl;
      if (!url) {
        result = { ok: false, error: 'missing_rules_url', hint: 'Configure rules url in Settings.' };
        break;
      }
      const resp = await fetch('/api/rules/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = (await parseJsonResponse(resp)) as {
        ok?: boolean;
        body?: string;
        chars?: number;
        hint?: string;
      };
      if (data.ok && data.body) {
        ctx.updatePrefs({ cloudRulesUrl: url, cloudRulesCache: data.body });
        result = {
          ok: true,
          chars: data.chars || data.body.length,
          preview: data.body.slice(0, 300),
          message: `Synced ${data.body.length} chars of cloud rules.`,
        };
      } else {
        result = { ok: false, error: 'rules_fetch_failed', hint: data.hint || 'Failed to sync cloud rules.' };
      }
      break;
    }

    case 'task_done': {
      result = { ok: true, summary: str('summary', 'Done.') };
      break;
    }

    default:
      result = { ok: false, error: 'unknown_tool', hint: `Tool '${name}' is not available on web.` };
      break;
  }

  updateActiveTask(
    ctx.getActiveGoal(),
    name,
    Boolean(result.ok),
    String(result.hint ?? result.error ?? '')
  );

  return result;
}
