# Vision

Vision is a React + Express rewrite of the original Android Vision AI assistant (`cmroy4401/nova-assistant`), preserving its animated multi-color HUD Reactor Orb, interactive chat with file attachments, monochrome settings, workspace dashboard, memory, routines, and server-side Gemini integration.

## Features

- **Animated HUD Reactor Orb**: Five-layer HTML5 Canvas orb cycling smoothly through Cyber Cyan, Emerald Green, Lime, Mystic Gold, and Cosmic Pink via CSS variables (zero unnecessary React re-renders) across `STANDBY`, `LISTENING`, `THINKING`, and `SPEAKING` states. Double-click or long-press the status line to reveal debug controls.
- **Live Voice & Wake Word**: Real-time bidirectional audio streaming via WebSocket (`/ws/live`, 2 MB frame cap) bridged to Gemini Live (`gemini-4-live`) with AudioWorklet 16 kHz resampled PCM capture, 24 kHz gapless playback, live transcriptions, and optional browser wake-word listening (`"hey vision"`, `"ok vision"`, `"vision"`) with 16-band spectral voice lock verification.
- **Interactive Chat & Attachments**: Persistent chat history (`localStorage`, up to 200 messages), floating last-2 bubbles during active sessions, clickable links from `open_url`, file/photo/video/audio/PDF attachments (up to 100 MB accepted; inline media up to 16 MB, text/code up to 512 KB, larger files send metadata), copy/clear actions, `Escape` key close, and multi-round tool calling via `/api/chat`.
- **Voice Picker**: All 8 preset voices (`Aoede`, `Charon`, `Kore`, `Fenrir`, `Puck`, `Leda`, `Orus`, `Zephyr`) with live server-side TTS preview (`/api/voice-preview`).
- **Workspace Dashboard**:
  - **Memory**: Local persistent memory store (up to 500 entries) with category inference, hashed trigram similarity retrieval, safe exact-first delete, and automatic blocking of passwords, PINs, OTPs, and Luhn card numbers.
  - **Projects**: Browser-local multi-file code/web workspace with file viewer/editor, safe sandboxed HTML/CSS/JS live preview modal, and `.zip` archive download.
  - **Routines & Timers**: Built-in presets (`morning briefing`, `trading mode`, `sleep mode`), custom multi-step routine builder (1–10 steps), and persisted timers/alarms with live cancellation controls.
- **Integrations**: Monochrome entry views and modular server proxy routes (`server/`) for GitHub Personal Access Tokens (kept for the current tab session only, with in-app confirmation modal before writes), MCP servers (JSON-RPC 2.0 / REST with error & JSON validation), and live Cloud Rules URL syncing. Local/private network URLs are blocked across backend proxy fetches.
- **Themes & Floating Mini Orb**: Light/dark monochrome themes applied across Home, Settings, and Workspace, plus an optional draggable mini orb widget.

## Environment Variables

Configure in `.env` (or AI Studio **Settings > Secrets**):

- `GEMINI_API_KEY` — Server-side Gemini API key used by Express proxy routes and `/ws/live`.
- `PORT` — Server port (defaults to `3000`).

## Scripts

- `npm run dev` — Starts Express + Vite middleware server on `http://0.0.0.0:3000`.
- `npm run build` — Builds the client bundle into `dist/`.
- `npm start` — Starts the production server (`node server.ts`).
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`).
- `npm test` — Runs unit tests for backend safety and core client logic.
