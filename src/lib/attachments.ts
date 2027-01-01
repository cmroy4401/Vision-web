import JSZip from 'jszip';
import { MAX_FILE_BYTES, MAX_INLINE_UPLOAD_BYTES, MAX_PROMPT_EXTRACT_CHARS } from './constants';

export interface AttachedFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64Data?: string;
  localTextExtract?: string;
  statusNote: string;
  categoryLabel: string;
  formattedSize: string;
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function getCategoryLabel(mime: string): string {
  if (mime.startsWith('video/')) return 'VIDEO';
  if (mime.startsWith('image/')) return 'PHOTO';
  if (mime.startsWith('audio/')) return 'AUDIO';
  if (mime === 'application/pdf') return 'PDF';
  return 'FILE';
}

function isTextLike(mime: string, ext: string): boolean {
  return (
    mime.startsWith('text/') ||
    [
      'txt', 'md', 'csv', 'json', 'xml', 'html', 'htm', 'css', 'js', 'ts', 'tsx', 'jsx',
      'py', 'kt', 'java', 'c', 'cpp', 'h', 'log', 'yaml', 'yml', 'gradle', 'kts', 'sh',
    ].includes(ext)
  );
}

function isGeminiMultimodalMime(mime: string): boolean {
  return (
    mime.startsWith('image/') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    mime === 'application/pdf'
  );
}

function resolveMime(file: File): string {
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    ogg: 'audio/ogg',
    pdf: 'application/pdf',
    html: 'text/html',
    htm: 'text/html',
    json: 'application/json',
    csv: 'text/csv',
    zip: 'application/zip',
    apk: 'application/zip',
    docx: 'application/zip',
    txt: 'text/plain',
    md: 'text/plain',
  };
  return map[ext] || 'application/octet-stream';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export async function prepareAttachmentFile(file: File): Promise<AttachedFile> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File is larger than 100 MB limit.');
  }

  const mimeType = resolveMime(file);
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  let localTextExtract: string | undefined;
  let base64Data: string | undefined;
  let statusNote = 'ready';

  if (isTextLike(mimeType, ext) && file.size <= 512_000) {
    localTextExtract = (await file.text()).slice(0, 120_000);
    statusNote = 'text attached';
  } else if (['zip', 'apk', 'docx', 'xlsx', 'pptx'].includes(ext) || mimeType === 'application/zip') {
    try {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.keys(zip.files).slice(0, 120);
      let docxText = '';
      if (ext === 'docx' && zip.files['word/document.xml']) {
        const entry = zip.files['word/document.xml'] as unknown as { _data?: { uncompressedSize?: number }; async: (t: 'string') => Promise<string> };
        const uncompressed = Number(entry._data?.uncompressedSize ?? 0);
        if (uncompressed <= 5 * 1024 * 1024) {
          const xml = await entry.async('string');
          docxText = xml
            .replace(/<[^>]+>/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 20_000);
        }
      }
      localTextExtract = [
        ...(docxText ? ['Document text:', docxText, ''] : []),
        `Archive contents (${entries.length} entries shown):`,
        ...entries.map((e) => `- ${e}`),
      ]
        .join('\n')
        .slice(0, 25_000);
      statusNote = 'archive contents extracted';
    } catch {
      statusNote = 'archive metadata only';
    }
  } else if (isGeminiMultimodalMime(mimeType) && file.size <= MAX_INLINE_UPLOAD_BYTES) {
    base64Data = await readFileAsBase64(file);
    statusNote = 'attached for analysis';
  } else {
    localTextExtract = `File name: ${file.name}\nMIME: ${mimeType}\nSize: ${formatFileSize(file.size)}`;
    statusNote =
      isTextLike(mimeType, ext) && file.size > 512_000
        ? 'metadata only (>512KB text limit)'
        : file.size > MAX_INLINE_UPLOAD_BYTES
          ? 'metadata only (>16MB inline media limit)'
          : 'metadata only';
  }

  return {
    id: crypto.randomUUID(),
    name: file.name,
    mimeType,
    sizeBytes: file.size,
    base64Data,
    localTextExtract,
    statusNote,
    categoryLabel: getCategoryLabel(mimeType),
    formattedSize: formatFileSize(file.size),
  };
}

export function selectRelevantChunks(
  fullText: string,
  query: string,
  maxChars = MAX_PROMPT_EXTRACT_CHARS
): string {
  if (fullText.length <= maxChars) return fullText;
  const CHUNK = 5000;
  const chunks: Array<{ idx: number; body: string }> = [];
  for (let i = 0; i < fullText.length; i += CHUNK) {
    chunks.push({ idx: chunks.length, body: fullText.slice(i, i + CHUNK) });
  }
  const tokens = Array.from(
    new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3)
    )
  );
  const selected = new Set<number>([0]);
  let used = chunks[0].body.length;
  const rest = chunks
    .slice(1)
    .map((c) => ({
      ...c,
      hits: tokens.filter((t) => c.body.toLowerCase().includes(t)).length,
    }))
    .sort((a, b) => b.hits - a.hits || a.idx - b.idx);

  for (const c of rest) {
    if (used + c.body.length + 32 > maxChars) continue;
    selected.add(c.idx);
    used += c.body.length + 32;
  }
  return Array.from(selected)
    .sort((a, b) => a - b)
    .map((i) => chunks[i].body)
    .join('\n... [chunk gap] ...\n')
    .slice(0, maxChars);
}
