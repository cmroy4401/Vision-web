import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { registerGithubRoutes } from './server/github.ts';
import { attachLiveWebSocket } from './server/liveWs.ts';
import { registerMcpAndRulesRoutes } from './server/mcp.ts';
import { VISION_TOOL_DEFS, VISION_VOICE_NAMES } from './server/tools.ts';
import { fetchWithTimeout } from './server/urlSafety.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Lazy Gemini client cache keyed by active env API key so key updates don't stay frozen on empty string
let cachedKey = '';
let cachedAi: GoogleGenAI | null = null;
let cachedV1BetaAi: GoogleGenAI | null = null;

function ensureClients(): { ai: GoogleGenAI; betaAi: GoogleGenAI } {
  const key = process.env.GEMINI_API_KEY?.trim() || '';
  if (key !== cachedKey || !cachedAi || !cachedV1BetaAi) {
    cachedKey = key;
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedV1BetaAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { ai: cachedAi, betaAi: cachedV1BetaAi };
}

function getApiKeyMissingResponse() {
  return {
    ok: false,
    error: 'missing_api_key',
    hint: 'Gemini API key is not configured. Check the Settings > Secrets panel.',
  };
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const fallback = err instanceof Error ? err.message : 'Upstream request failed.';
  const e = err as { status?: number; code?: number; message?: string };
  const status = typeof e?.status === 'number' ? e.status : typeof e?.code === 'number' ? e.code : 500;
  return { status: status >= 400 && status < 600 ? status : 500, message: e?.message || fallback };
}

const app = express();
app.use(express.json({ limit: '30mb' }));

// Health check (boolean only — never leaks keys)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
});

// Multi-turn Vision Text Chat with function calling & multimodal attachment support
app.post('/api/chat', async (req, res) => {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    res.status(503).json(getApiKeyMissingResponse());
    return;
  }

  try {
    const {
      systemInstruction = '',
      input,
      deepThinking = false,
      useTools = true,
    } = req.body as {
      systemInstruction?: string;
      input: unknown;
      deepThinking?: boolean;
      useTools?: boolean;
    };

    if (!input) {
      res.status(400).json({ ok: false, error: 'empty_input', hint: 'Provide message input.' });
      return;
    }

    const { ai } = ensureClients();
    const model = deepThinking ? 'gemini-4-hydrogen' : 'gemini-helium';
    const tools = useTools
      ? VISION_TOOL_DEFS.map((t) => ({
          type: 'function' as const,
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        }))
      : undefined;

    const interaction = await ai.interactions.create({
      model,
      input: input as never,
      system_instruction: systemInstruction || undefined,
      tools: tools as never,
      generation_config: {
        thinking_level: deepThinking ? 'high' : 'low',
      },
      store: false,
    });

    const steps = (interaction.steps ?? []) as Array<Record<string, unknown>>;
    const functionCalls = steps.filter((s) => s.type === 'function_call');

    if (functionCalls.length > 0) {
      res.json({
        ok: true,
        status: 'tool_calls',
        model,
        steps,
        calls: functionCalls.map((fc) => ({
          id: String(fc.id ?? ''),
          name: String(fc.name ?? ''),
          arguments: (fc.arguments && typeof fc.arguments === 'object' ? fc.arguments : {}) as Record<string, unknown>,
        })),
      });
      return;
    }

    const reply = (interaction.output_text ?? '').trim();
    res.json({
      ok: true,
      status: 'final',
      model,
      reply: reply || 'Done.',
    });
  } catch (err) {
    const { status, message } = extractGeminiError(err);
    res.status(status).json({
      ok: false,
      error: `gemini_http_${status}`,
      hint: message,
    });
  }
});

// Structured Deep-Think Planner endpoint
app.post('/api/deep-think', async (req, res) => {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    res.status(503).json(getApiKeyMissingResponse());
    return;
  }

  try {
    const { task = '', context = '', mode = 'pro' } = req.body as {
      task?: string;
      context?: string;
      mode?: string;
    };
    const cleanTask = String(task).trim();
    if (!cleanTask) {
      res.status(400).json({ ok: false, error: 'invalid_arg', hint: 'Provide the task or problem to plan.' });
      return;
    }

    const { ai } = ensureClients();
    const model = String(mode).toLowerCase() === 'fast' ? 'gemini-helium' : 'gemini-4-hydrogen';
    const prompt = [
      "You are Vision's Deep Engineering & Strategy Brain.",
      'Respond with ONE valid JSON object (no markdown commentary outside JSON) following this exact schema:',
      '{',
      '  "goal": "concise overall objective",',
      '  "steps": [',
      '    {',
      '      "step_number": 1,',
      '      "title": "short action step",',
      '      "tool": "exact Vision tool name (e.g. save_project_file, deep_think_plan, open_url)",',
      '      "expected_result": "what proves this step worked",',
      '      "failure_condition": "what indicates failure or fallback needed"',
      '    }',
      '  ],',
      '  "verification_method": "how to verify final task completion objectively",',
      '  "final_status": "ready_to_execute",',
      '  "code_or_solution": "optional complete code/solution ready for save_project_file"',
      '}',
      '',
      'TASK:',
      cleanTask,
      ...(String(context).trim() ? ['', 'CONTEXT:', String(context).trim().slice(0, 4000)] : []),
    ].join('\n');

    const interaction = await ai.interactions.create({
      model,
      input: prompt,
      generation_config: {
        thinking_level: String(mode).toLowerCase() === 'fast' ? 'low' : 'high',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
      store: false,
    });

    const rawOutput = (interaction.output_text ?? '').trim();
    const cleaned = rawOutput
      .replace(/^```(?:json|JSON)?/, '')
      .replace(/```$/, '')
      .trim();

    let planJson: Record<string, unknown> | null = null;
    let structuredValid = false;
    let stepCount = 0;

    try {
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      const candidate = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
      const parsed = JSON.parse(candidate) as { goal?: string; steps?: Array<{ title?: string; tool?: string }> };
      planJson = parsed as Record<string, unknown>;
      if (parsed.goal?.trim() && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
        stepCount = parsed.steps.filter((s) => s?.title?.trim() || s?.tool?.trim()).length;
        structuredValid = stepCount > 0;
      }
    } catch {
      planJson = null;
    }

    res.json({
      ok: true,
      model,
      structured_valid: structuredValid,
      step_count: stepCount,
      plan: planJson,
      response: rawOutput.slice(0, 8000),
    });
  } catch (err) {
    const { status, message } = extractGeminiError(err);
    res.status(status).json({ ok: false, error: 'deep_think_failed', hint: message });
  }
});

// Live voice preview using Gemini TTS (returns complete WAV base64)
app.post('/api/voice-preview', async (req, res) => {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    res.status(503).json(getApiKeyMissingResponse());
    return;
  }

  try {
    const { voice = 'Kore' } = req.body as { voice?: string };
    const safeVoice = VISION_VOICE_NAMES.has(String(voice)) ? String(voice) : 'Kore';

    const { betaAi } = ensureClients();
    const interaction = await betaAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: 'Hi, this is my new voice.',
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Warm, natural, crisp voice assistant',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice: safeVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ ok: false, error: 'no_audio', hint: 'Voice preview returned empty audio.' });
      return;
    }

    res.json({
      ok: true,
      voice: safeVoice,
      mimeType: audio.mime_type || 'audio/wav',
      data: audio.data,
    });
  } catch (err) {
    const { status, message } = extractGeminiError(err);
    res.status(status).json({ ok: false, error: 'preview_failed', hint: message });
  }
});

// Live weather proxy (no API key needed)
app.post('/api/weather', async (req, res) => {
  const city = String(req.body?.city || 'New Delhi').trim() || 'New Delhi';
  try {
    const geoResp = await fetchWithTimeout(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&format=json`,
      {},
      8000
    );
    if (!geoResp.ok) {
      res.status(502).json({ ok: false, error: 'weather_geo_failed', hint: 'Could not look up location.' });
      return;
    }
    const geo = (await geoResp.json()) as {
      results?: Array<{ name?: string; country?: string; latitude?: number; longitude?: number }>;
    };
    const loc = geo.results?.[0];
    if (!loc || typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number') {
      res.status(404).json({ ok: false, error: 'city_not_found', hint: `Could not find weather for '${city}'.` });
      return;
    }
    const wResp = await fetchWithTimeout(
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code`,
      {},
      8000
    );
    if (!wResp.ok) {
      res.status(502).json({ ok: false, error: 'weather_fetch_failed', hint: 'Weather service unavailable.' });
      return;
    }
    const wData = (await wResp.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        weather_code?: number;
      };
    };
    const cur = wData.current || {};
    res.json({
      ok: true,
      city: loc.name || city,
      country: loc.country || '',
      temperature_c: cur.temperature_2m,
      humidity_percent: cur.relative_humidity_2m,
      wind_kmh: cur.wind_speed_10m,
      weather_code: cur.weather_code,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: 'weather_error',
      hint: err instanceof Error ? err.message : 'Weather lookup failed.',
    });
  }
});

registerGithubRoutes(app);
registerMcpAndRulesRoutes(app);

// Always return JSON for API body-parse / payload-size errors
app.use((err: { status?: number; type?: string; message?: string }, req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api/')) {
    const status = err.type === 'entity.too.large' ? 413 : typeof err.status === 'number' ? err.status : 400;
    res.status(status).json({
      ok: false,
      error: err.type || 'bad_request',
      hint: status === 413 ? 'Payload is too large for inline upload (max 16 MB binary).' : err.message || 'Invalid request body.',
    });
    return;
  }
  next(err);
});

async function startServer() {
  const server = http.createServer(app);
  attachLiveWebSocket(server, () => ensureClients().betaAi);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Vision server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Vision server:', err);
  process.exit(1);
});
