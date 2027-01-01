import type { Express } from 'express';
import { assertSafeRemoteUrl, parseUrlAndSecret, safeRemoteFetch } from './urlSafety.ts';

function isValidMcpToolsPayload(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as {
      jsonrpc?: string;
      result?: { tools?: unknown };
      tools?: unknown;
    };
    if (Array.isArray(parsed.result?.tools)) return true;
    if (Array.isArray(parsed.tools)) return true;
    return parsed.jsonrpc === '2.0' && typeof parsed.result === 'object' && parsed.result !== null;
  } catch {
    return false;
  }
}

export function registerMcpAndRulesRoutes(app: Express): void {
  app.post('/api/mcp/test', async (req, res) => {
    const { rawConfig = '' } = req.body as { rawConfig?: string };
    const [url, bearer] = parseUrlAndSecret(String(rawConfig));
    const check = await assertSafeRemoteUrl(url);
    if (!check.ok) {
      res.status(400).json({ ok: false, status: check.reason || 'invalid url' });
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'VisionAssistant/1.0',
    };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;

    try {
      const rpcResp = await safeRemoteFetch(
        url,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        },
        8000
      );
      if (rpcResp.ok) {
        const text = await rpcResp.text();
        if (isValidMcpToolsPayload(text)) {
          res.json({ ok: true, status: 'ok' });
          return;
        }
      }

      const restResp = await safeRemoteFetch(
        `${url.replace(/\/+$/, '')}/tools`,
        {
          headers: bearer ? { Authorization: `Bearer ${bearer}`, Accept: 'application/json' } : { Accept: 'application/json' },
        },
        8000
      );
      if (restResp.ok) {
        const ct = restResp.headers.get('content-type') || '';
        const text = await restResp.text();
        if (ct.includes('application/json') && isValidMcpToolsPayload(text)) {
          res.json({ ok: true, status: 'ok' });
          return;
        }
        res.json({ ok: false, status: 'not an mcp json endpoint' });
        return;
      }

      res.json({ ok: false, status: `http ${rpcResp.status}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'failed';
      res.json({ ok: false, status: msg.includes('blocked') ? msg : 'failed' });
    }
  });

  app.post('/api/mcp/list-tools', async (req, res) => {
    const { rawConfig = '' } = req.body as { rawConfig?: string };
    const [url, bearer] = parseUrlAndSecret(String(rawConfig));
    const check = await assertSafeRemoteUrl(url);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: 'invalid_url', hint: check.reason || 'Configure a valid public http/https MCP server URL.' });
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'User-Agent': 'VisionAssistant/1.0',
    };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;

    try {
      const rpcResp = await safeRemoteFetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      if (rpcResp.ok) {
        const raw = await rpcResp.text();
        if (isValidMcpToolsPayload(raw)) {
          const root = JSON.parse(raw) as {
            result?: { tools?: Array<{ name?: string; description?: string }> };
            tools?: Array<{ name?: string; description?: string }>;
          };
          const arr = root.result?.tools || root.tools || [];
          res.json({
            ok: true,
            count: arr.length,
            tools: arr.slice(0, 30).map((t) => ({ name: t.name || '', description: (t.description || '').slice(0, 120) })),
          });
          return;
        }
      }

      const restResp = await safeRemoteFetch(`${url.replace(/\/+$/, '')}/tools`, { headers });
      if (!restResp.ok) {
        res.status(restResp.status).json({
          ok: false,
          error: `mcp_http_${restResp.status}`,
          hint: `MCP server returned HTTP ${restResp.status}.`,
        });
        return;
      }
      const raw = await restResp.text();
      if (!isValidMcpToolsPayload(raw)) {
        res.status(502).json({ ok: false, error: 'invalid_mcp_response', hint: 'Endpoint did not return valid MCP JSON tools.' });
        return;
      }
      const root = JSON.parse(raw) as {
        result?: { tools?: Array<{ name?: string; description?: string }> };
        tools?: Array<{ name?: string; description?: string }>;
      };
      const arr = root.result?.tools || root.tools || [];
      res.json({
        ok: true,
        count: arr.length,
        tools: arr.slice(0, 30).map((t) => ({ name: t.name || '', description: (t.description || '').slice(0, 120) })),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: 'mcp_unreachable',
        hint: err instanceof Error ? err.message : 'Could not connect to MCP server.',
      });
    }
  });

  app.post('/api/mcp/call-tool', async (req, res) => {
    const { rawConfig = '', tool_name = '', arguments_json = '{}' } = req.body as {
      rawConfig?: string;
      tool_name?: string;
      arguments_json?: string;
    };
    const [url, bearer] = parseUrlAndSecret(String(rawConfig));
    const check = await assertSafeRemoteUrl(url);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: 'invalid_url', hint: check.reason || 'Configure a valid public MCP server URL.' });
      return;
    }

    let argsObj: Record<string, unknown> = {};
    try {
      argsObj = JSON.parse(String(arguments_json).trim() || '{}') as Record<string, unknown>;
    } catch {
      argsObj = {};
    }

    const headers: Record<string, string> = {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'User-Agent': 'VisionAssistant/1.0',
    };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;

    try {
      const rpcResp = await safeRemoteFetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: tool_name, arguments: argsObj },
        }),
      });
      if (rpcResp.ok) {
        const text = await rpcResp.text();
        try {
          const obj = JSON.parse(text) as {
            error?: { code?: number; message?: string };
            result?: { content?: Array<{ text?: string }>; isError?: boolean };
          };
          if (obj.error) {
            res.status(502).json({
              ok: false,
              error: 'mcp_rpc_error',
              hint: obj.error.message || `MCP error code ${obj.error.code ?? 'unknown'}`,
            });
            return;
          }
          const texts = (obj.result?.content || []).map((c) => c.text).filter(Boolean);
          res.json({
            ok: !obj.result?.isError,
            tool: tool_name,
            result: (texts.length > 0 ? texts.join('\n') : JSON.stringify(obj.result ?? obj)).slice(0, 6000),
          });
          return;
        } catch {
          // Fall through to REST fallback
        }
      }

      const restResp = await safeRemoteFetch(`${url.replace(/\/+$/, '')}/call`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: tool_name, arguments: argsObj }),
      });
      const raw = await restResp.text();
      if (!restResp.ok) {
        res.status(restResp.status).json({
          ok: false,
          error: `mcp_call_http_${restResp.status}`,
          hint: raw.slice(0, 300) || `HTTP ${restResp.status}`,
        });
        return;
      }
      res.json({ ok: true, tool: tool_name, result: raw.slice(0, 6000) });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: 'mcp_call_failed',
        hint: err instanceof Error ? err.message : 'MCP tool call failed.',
      });
    }
  });

  app.post('/api/rules/fetch', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    const check = await assertSafeRemoteUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: 'invalid_url', hint: check.reason || 'Provide a valid public http/https URL.' });
      return;
    }

    try {
      const resp = await safeRemoteFetch(
        rawUrl,
        { headers: { 'User-Agent': 'VisionAssistant/1.0' } },
        8000
      );
      if (!resp.ok) {
        res.status(resp.status).json({ ok: false, error: `http_${resp.status}`, hint: 'failed' });
        return;
      }
      const body = (await resp.text()).trim().slice(0, 12000);
      if (!body) {
        res.status(404).json({ ok: false, error: 'empty_body', hint: 'failed' });
        return;
      }
      res.json({ ok: true, chars: body.length, body });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: 'fetch_failed',
        hint: err instanceof Error ? err.message : 'failed',
      });
    }
  });
}
