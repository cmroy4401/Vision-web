import JSZip from 'jszip';

export interface WorkspaceProject {
  name: string;
  updatedAt: number;
  files: Record<string, string>;
}

const STORAGE_KEY = 'vision_code_workspace_v1';
const MAX_FILE_BYTES = 400_000;

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

function sanitizeRelativePath(rawPath: string): string | null {
  const clean = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.split('/').some((seg) => seg === '..' || seg === '')) return null;
  return clean;
}

export function resolveRelativeAssetPath(entryPath: string, assetRef: string): string | null {
  if (/^(https?:|data:|blob:|\/\/)/i.test(assetRef.trim())) return null;
  const cleanedRef = assetRef.trim().split('?')[0].split('#')[0].replace(/\\/g, '/');
  if (!cleanedRef) return null;
  const baseParts = entryPath.split('/').slice(0, -1);
  const parts = cleanedRef.startsWith('/') ? cleanedRef.slice(1).split('/') : [...baseParts, ...cleanedRef.split('/')];
  const resolved: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') {
      if (resolved.length === 0) return null;
      resolved.pop();
    } else {
      resolved.push(p);
    }
  }
  return resolved.length > 0 ? resolved.join('/') : null;
}

function inlineProjectAssetsSafe(
  entryHtml: string,
  entryPath: string,
  files: Record<string, string>
): string {
  let html = entryHtml.replace(
    /<link[^>]+href=["']([^"']+\.css(?:\?[^"']*)?)["'][^>]*>/gi,
    (match, href: string) => {
      const resolved = resolveRelativeAssetPath(entryPath, href);
      const css = resolved ? files[resolved] : undefined;
      if (css === undefined) return match;
      const safeCss = css.replace(/<\/style/gi, '<\\/style');
      return `<style>\n${safeCss}\n</style>`;
    }
  );

  html = html.replace(
    /<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["'][^>]*>\s*<\/script>/gi,
    (match, src: string) => {
      const resolved = resolveRelativeAssetPath(entryPath, src);
      const js = resolved ? files[resolved] : undefined;
      if (js === undefined) return match;
      const safeJs = js.replace(/<\/script/gi, '<\\/script');
      return `<script>\n${safeJs}\n</script>`;
    }
  );

  return html;
}

// Re-export the clean safe implementation
export { inlineProjectAssetsSafe as renderInlinedHtml };

function loadAll(): Record<string, WorkspaceProject> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, WorkspaceProject>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveAll(data: Record<string, WorkspaceProject>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

export function listProjectSummaries(): Array<{ name: string; fileCount: number; updatedAt: number }> {
  const all = loadAll();
  return Object.values(all)
    .map((p) => ({
      name: p.name,
      fileCount: Object.keys(p.files).length,
      updatedAt: p.updatedAt,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveProjectFile(
  project: string,
  filePath: string,
  content: string
): Record<string, unknown> {
  const slug = sanitizeSlug(project);
  if (!slug) return { ok: false, error: 'invalid_project', hint: 'Provide a valid project name.' };
  const rel = sanitizeRelativePath(filePath);
  if (!rel) {
    return {
      ok: false,
      error: 'invalid_path',
      hint: 'Provide a valid relative file path (e.g. index.html or src/app.js).',
    };
  }
  if (content.length > MAX_FILE_BYTES) {
    return { ok: false, error: 'file_too_large', hint: 'Single file size limit is 400 KB.' };
  }
  const all = loadAll();
  const existing = all[slug] || { name: slug, updatedAt: Date.now(), files: {} };
  existing.files[rel] = content;
  existing.updatedAt = Date.now();
  all[slug] = existing;
  saveAll(all);
  return {
    ok: true,
    project: slug,
    file: rel,
    bytes: new Blob([content]).size,
    message: `Saved ${rel} in project '${slug}' (${content.length} chars).`,
  };
}

export function deleteProjectFile(project: string, filePath: string): boolean {
  const slug = sanitizeSlug(project);
  const rel = sanitizeRelativePath(filePath);
  if (!slug || !rel) return false;
  const all = loadAll();
  const proj = all[slug];
  if (!proj || proj.files[rel] === undefined) return false;
  delete proj.files[rel];
  proj.updatedAt = Date.now();
  all[slug] = proj;
  saveAll(all);
  return true;
}

export function readProjectFile(project: string, filePath: string): Record<string, unknown> {
  const slug = sanitizeSlug(project);
  const all = loadAll();
  const proj = all[slug];
  if (!proj) return { ok: false, error: 'project_not_found', hint: `Project '${project}' does not exist.` };
  const rel = sanitizeRelativePath(filePath);
  if (!rel) return { ok: false, error: 'invalid_path', hint: 'Invalid file path.' };
  const raw = proj.files[rel];
  if (raw === undefined) {
    return { ok: false, error: 'file_not_found', hint: `File '${filePath}' not found in '${slug}'.` };
  }
  return {
    ok: true,
    project: slug,
    file: rel,
    truncated: raw.length > 8000,
    content: raw.slice(0, 8000),
  };
}

export function listProjects(project = ''): Record<string, unknown> {
  const all = loadAll();
  const slug = sanitizeSlug(project);
  if (slug) {
    const proj = all[slug];
    if (!proj) return { ok: false, error: 'project_not_found', hint: `Project '${slug}' does not exist.` };
    const files = Object.entries(proj.files)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, content]) => ({ path, bytes: content.length }));
    return { ok: true, project: slug, file_count: files.length, files };
  }
  const projects = listProjectSummaries().map((p) => ({
    project: p.name,
    file_count: p.fileCount,
  }));
  return { ok: true, project_count: projects.length, projects };
}

export function getProjectFiles(project: string): Array<{ path: string; content: string }> | null {
  const slug = sanitizeSlug(project);
  const proj = loadAll()[slug];
  if (!proj) return null;
  const entries = Object.entries(proj.files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, content]) => ({ path, content }));
  return entries.length > 0 ? entries : null;
}

export function deleteProject(project: string): boolean {
  const slug = sanitizeSlug(project);
  const all = loadAll();
  if (!all[slug]) return false;
  delete all[slug];
  saveAll(all);
  return true;
}

export function buildProjectPreviewHtml(project: string, entryFile = 'index.html'): {
  ok: boolean;
  html?: string;
  title?: string;
  hint?: string;
} {
  const slug = sanitizeSlug(project);
  const proj = loadAll()[slug];
  if (!proj) return { ok: false, hint: `Project '${project}' does not exist.` };
  let entry = sanitizeRelativePath(entryFile || 'index.html') || 'index.html';
  let html = proj.files[entry];
  if (html === undefined) {
    const firstHtml = Object.keys(proj.files).find((k) => k.endsWith('.html'));
    if (!firstHtml) return { ok: false, hint: `Entry file '${entry}' not found in '${slug}'.` };
    entry = firstHtml;
    html = proj.files[firstHtml];
  }

  return {
    ok: true,
    html: inlineProjectAssetsSafe(html, entry, proj.files),
    title: `${slug}/${entry}`,
  };
}

export async function exportProjectZip(project: string): Promise<Record<string, unknown>> {
  const slug = sanitizeSlug(project);
  const proj = loadAll()[slug];
  if (!proj) return { ok: false, error: 'project_not_found', hint: `Project '${project}' does not exist.` };
  const entries = Object.entries(proj.files);
  if (entries.length === 0) {
    return { ok: false, error: 'empty_project', hint: `Project '${slug}' has no files to zip.` };
  }
  const zip = new JSZip();
  for (const [relPath, content] of entries) {
    zip.file(relPath, content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return {
    ok: true,
    project: slug,
    zip_file: `${slug}.zip`,
    files_packed: entries.length,
    bytes: blob.size,
    message: `Exported ${slug}.zip (${entries.length} files).`,
  };
}
