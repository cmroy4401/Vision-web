import type { Express, Request } from 'express';
import { fetchWithTimeout } from './urlSafety.ts';

const GITHUB_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;

export function isValidGithubRepoSlug(raw: string): boolean {
  const parts = raw.split('/');
  if (parts.length !== 2) return false;
  return parts.every((p) => p.length > 0 && p !== '.' && p !== '..' && GITHUB_SEGMENT_RE.test(p));
}

export function encodeGithubRepoPath(rawPath: string): string | null {
  const clean = rawPath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  const segments = clean.split('/');
  const encoded: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('\0')) return null;
    encoded.push(encodeURIComponent(seg));
  }
  return encoded.join('/');
}

function getGithubToken(req: Request): string {
  return String(req.headers['x-github-token'] || '').trim();
}

function extractGithubError(raw: string, fallback: string): string {
  try {
    const parsed = JSON.parse(raw) as { message?: string };
    return parsed.message?.trim() || fallback;
  } catch {
    return fallback;
  }
}

async function resolveGithubFullRepo(token: string, rawRepo: string): Promise<string | null> {
  const clean = rawRepo.trim().replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  if (clean.includes('/')) {
    return isValidGithubRepoSlug(clean) ? clean : null;
  }
  if (!GITHUB_SEGMENT_RE.test(clean) || clean === '.' || clean === '..') return null;
  const resp = await fetchWithTimeout('https://api.github.com/user', {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'VisionAssistant/1.0',
    },
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { login?: string };
  const candidate = data.login ? `${data.login}/${clean}` : '';
  return isValidGithubRepoSlug(candidate) ? candidate : null;
}

async function putGithubContentFile(
  token: string,
  fullRepo: string,
  encodedPath: string,
  contentBase64: string,
  message: string,
  branch: string
): Promise<{ ok: boolean; shaOrError: string }> {
  const branchQuery = branch ? `?ref=${encodeURIComponent(branch)}` : '';
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'VisionAssistant/1.0',
    'Content-Type': 'application/json',
  };
  let existingSha: string | undefined;
  try {
    const getResp = await fetchWithTimeout(
      `https://api.github.com/repos/${fullRepo}/contents/${encodedPath}${branchQuery}`,
      { headers }
    );
    if (getResp.ok) {
      const existing = (await getResp.json()) as { sha?: string };
      existingSha = existing.sha;
    }
  } catch {
    // New file path
  }

  const body: Record<string, string> = {
    message,
    content: contentBase64,
  };
  if (existingSha) body.sha = existingSha;
  if (branch) body.branch = branch;

  const putResp = await fetchWithTimeout(
    `https://api.github.com/repos/${fullRepo}/contents/${encodedPath}`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    }
  );
  const raw = await putResp.text();
  if (!putResp.ok) {
    return { ok: false, shaOrError: extractGithubError(raw, `HTTP ${putResp.status}`) };
  }
  try {
    const parsed = JSON.parse(raw) as { commit?: { sha?: string } };
    return { ok: true, shaOrError: parsed.commit?.sha || '' };
  } catch {
    return { ok: true, shaOrError: '' };
  }
}

async function enableGithubPages(token: string, fullRepo: string, branch: string): Promise<string | null> {
  const resp = await fetchWithTimeout(`https://api.github.com/repos/${fullRepo}/pages`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'VisionAssistant/1.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ source: { branch, path: '/' } }),
  });
  if (resp.ok || resp.status === 409) {
    const [owner, name] = fullRepo.split('/');
    return `https://${owner}.github.io/${name}/`;
  }
  return null;
}

export function registerGithubRoutes(app: Express): void {
  app.post('/api/github/test', async (req, res) => {
    const token = getGithubToken(req);
    if (!token) {
      res.status(400).json({ ok: false, error: 'missing_token', hint: 'GitHub token is empty.' });
      return;
    }
    try {
      const resp = await fetchWithTimeout('https://api.github.com/user', {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'VisionAssistant/1.0',
        },
      });
      if (!resp.ok) {
        res.status(resp.status).json({ ok: false, error: `http_${resp.status}`, hint: 'failed' });
        return;
      }
      const data = (await resp.json()) as { login?: string };
      res.json({ ok: true, login: data.login || '' });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: 'network_error',
        hint: err instanceof Error ? err.message : 'failed',
      });
    }
  });

  app.post('/api/github/create-repo', async (req, res) => {
    const token = getGithubToken(req);
    if (!token) {
      res.status(400).json({
        ok: false,
        error: 'missing_github_token',
        hint: 'Save your GitHub token in Settings > github token.',
      });
      return;
    }
    const {
      name = '',
      description = '',
      is_private = false,
      enable_pages = false,
      user_confirmed = false,
    } = req.body as {
      name?: string;
      description?: string;
      is_private?: boolean;
      enable_pages?: boolean;
      user_confirmed?: boolean;
    };
    const slug = String(name).trim().replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug || slug === '.' || slug === '..') {
      res.status(400).json({ ok: false, error: 'invalid_repo_name', hint: 'Provide a valid repository name.' });
      return;
    }
    if (!user_confirmed) {
      res.status(400).json({
        ok: false,
        error: 'needs_confirmation',
        hint: `User confirmation required before creating GitHub repo '${slug}' (${is_private ? 'private' : 'public'}).`,
      });
      return;
    }

    try {
      const resp = await fetchWithTimeout('https://api.github.com/user/repos', {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'VisionAssistant/1.0',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: slug,
          ...(description.trim() ? { description: description.trim() } : {}),
          private: Boolean(is_private),
          auto_init: true,
        }),
      });
      const raw = await resp.text();
      if (!resp.ok) {
        res.status(resp.status).json({
          ok: false,
          error: `github_api_${resp.status}`,
          hint: extractGithubError(raw, 'Failed to create repo.'),
        });
        return;
      }
      const json = JSON.parse(raw) as { full_name?: string; html_url?: string; default_branch?: string };
      const fullName = json.full_name || '';
      const defaultBranch = json.default_branch || 'main';
      let pagesUrl = '';
      if (enable_pages && isValidGithubRepoSlug(fullName)) {
        pagesUrl = (await enableGithubPages(token, fullName, defaultBranch)) || '';
      }
      res.json({
        ok: true,
        repo: fullName,
        url: json.html_url || '',
        default_branch: defaultBranch,
        ...(pagesUrl ? { pages_url: pagesUrl } : {}),
        message: `Created GitHub repo ${fullName} (${json.html_url || ''}).`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: 'github_network_error',
        hint: err instanceof Error ? err.message : 'GitHub request failed.',
      });
    }
  });

  app.post('/api/github/push-file', async (req, res) => {
    const token = getGithubToken(req);
    if (!token) {
      res.status(400).json({
        ok: false,
        error: 'missing_github_token',
        hint: 'Save your GitHub token in Settings > github token.',
      });
      return;
    }
    const {
      repo = '',
      file_path = '',
      content = '',
      commit_message = 'Update via Vision',
      branch = '',
      user_confirmed = false,
    } = req.body as {
      repo?: string;
      file_path?: string;
      content?: string;
      commit_message?: string;
      branch?: string;
      user_confirmed?: boolean;
    };
    const encodedPath = encodeGithubRepoPath(String(file_path));
    if (!encodedPath) {
      res.status(400).json({ ok: false, error: 'invalid_path', hint: 'Provide a valid relative file path.' });
      return;
    }
    if (!user_confirmed) {
      res.status(400).json({
        ok: false,
        error: 'needs_confirmation',
        hint: `User confirmation required before pushing '${file_path}' to '${repo}'.`,
      });
      return;
    }
    try {
      const fullRepo = await resolveGithubFullRepo(token, String(repo));
      if (!fullRepo) {
        res.status(400).json({ ok: false, error: 'invalid_repo', hint: "Provide a valid 'owner/repo' or repo name." });
        return;
      }
      const result = await putGithubContentFile(
        token,
        fullRepo,
        encodedPath,
        Buffer.from(String(content), 'utf8').toString('base64'),
        String(commit_message).trim() || `Update ${file_path} via Vision`,
        String(branch).trim()
      );
      if (!result.ok) {
        res.status(502).json({ ok: false, error: 'push_failed', hint: result.shaOrError });
        return;
      }
      res.json({
        ok: true,
        repo: fullRepo,
        file: file_path.trim().replace(/^\/+/, ''),
        commit_sha: result.shaOrError,
        message: `Pushed ${file_path} to ${fullRepo}.`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: 'github_network_error',
        hint: err instanceof Error ? err.message : 'GitHub push failed.',
      });
    }
  });

  app.post('/api/github/push-project', async (req, res) => {
    const token = getGithubToken(req);
    if (!token) {
      res.status(400).json({
        ok: false,
        error: 'missing_github_token',
        hint: 'Save your GitHub token in Settings > github token.',
      });
      return;
    }
    const {
      project = '',
      repo = '',
      files = [],
      commit_message = 'Deploy project via Vision',
      branch = '',
      enable_pages = false,
      user_confirmed = false,
    } = req.body as {
      project?: string;
      repo?: string;
      files?: Array<{ path: string; content: string }>;
      commit_message?: string;
      branch?: string;
      enable_pages?: boolean;
      user_confirmed?: boolean;
    };
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ ok: false, error: 'project_not_found', hint: `Local project '${project}' has no files.` });
      return;
    }
    if (!user_confirmed) {
      res.status(400).json({
        ok: false,
        error: 'needs_confirmation',
        hint: `User confirmation required before pushing ${files.length} files from '${project}' to '${repo}'.`,
      });
      return;
    }
    try {
      const fullRepo = await resolveGithubFullRepo(token, String(repo || project));
      if (!fullRepo) {
        res.status(400).json({ ok: false, error: 'invalid_repo', hint: `Could not resolve GitHub repo '${repo}'.` });
        return;
      }
      let pushed = 0;
      const errors: string[] = [];
      for (const file of files) {
        const encodedPath = encodeGithubRepoPath(String(file.path || ''));
        if (!encodedPath) {
          errors.push(`${file.path}: invalid path`);
          continue;
        }
        const r = await putGithubContentFile(
          token,
          fullRepo,
          encodedPath,
          Buffer.from(String(file.content ?? ''), 'utf8').toString('base64'),
          `${String(commit_message).trim() || 'Deploy via Vision'} (${file.path})`,
          String(branch).trim()
        );
        if (r.ok) pushed++;
        else errors.push(`${file.path}: ${r.shaOrError}`);
      }
      let pagesUrl = '';
      if (enable_pages && pushed > 0) {
        pagesUrl = (await enableGithubPages(token, fullRepo, String(branch).trim() || 'main')) || '';
      }
      res.json({
        ok: pushed > 0,
        repo: fullRepo,
        files_pushed: pushed,
        total_files: files.length,
        ...(pagesUrl ? { pages_url: pagesUrl } : {}),
        ...(errors.length > 0 ? { errors: errors.join('; ').slice(0, 300) } : {}),
        message: `Pushed ${pushed}/${files.length} files from '${project}' to ${fullRepo}.${pagesUrl ? ` Pages URL: ${pagesUrl}` : ''}`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: 'github_network_error',
        hint: err instanceof Error ? err.message : 'GitHub push failed.',
      });
    }
  });

  app.post('/api/github/status', async (req, res) => {
    const token = getGithubToken(req);
    if (!token) {
      res.status(400).json({
        ok: false,
        error: 'missing_github_token',
        hint: 'Save your GitHub token in Settings > github token.',
      });
      return;
    }
    const { repo = '' } = req.body as { repo?: string };
    try {
      const fullRepo = await resolveGithubFullRepo(token, String(repo));
      if (!fullRepo) {
        res.status(400).json({ ok: false, error: 'invalid_repo', hint: 'Provide a valid repo name or owner/repo.' });
        return;
      }
      const headers = {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'VisionAssistant/1.0',
      };
      const runsResp = await fetchWithTimeout(
        `https://api.github.com/repos/${fullRepo}/actions/runs?per_page=3`,
        { headers }
      );
      const recentRuns: Array<Record<string, string>> = [];
      if (runsResp.ok) {
        const data = (await runsResp.json()) as {
          workflow_runs?: Array<{ name?: string; status?: string; conclusion?: string | null; html_url?: string }>;
        };
        for (const r of (data.workflow_runs || []).slice(0, 3)) {
          recentRuns.push({
            name: r.name || '',
            status: r.status || '',
            conclusion: r.conclusion || 'pending',
            html_url: r.html_url || '',
          });
        }
      }
      let pagesUrl = '';
      let pagesStatus = '';
      const pagesResp = await fetchWithTimeout(`https://api.github.com/repos/${fullRepo}/pages`, { headers });
      if (pagesResp.ok) {
        const p = (await pagesResp.json()) as { html_url?: string; status?: string };
        pagesUrl = p.html_url || '';
        pagesStatus = p.status || '';
      }
      res.json({
        ok: true,
        repo: fullRepo,
        recent_runs: recentRuns,
        ...(pagesUrl ? { pages_url: pagesUrl } : {}),
        ...(pagesStatus ? { pages_status: pagesStatus } : {}),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: 'github_status_error',
        hint: err instanceof Error ? err.message : 'Failed to check GitHub status.',
      });
    }
  });
}
