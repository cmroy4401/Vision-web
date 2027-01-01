import { useEffect, useRef } from 'react';
import type { OrbState } from '../lib/liveVoiceClient';

const HUD_PALETTE: Array<[number, number, number]> = [
  [0x00, 0xe5, 0xff], // Cyber Cyan
  [0x00, 0xe6, 0x76], // Emerald Green
  [0xae, 0xea, 0x00], // Lime
  [0xff, 0xb3, 0x00], // Mystic Gold
  [0xf0, 0x62, 0x92], // Cosmic Pink
];

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export function getHudAccentRgb(elapsedSeconds: number): [number, number, number] {
  const cycleSeconds = 4.5;
  const pos = (elapsedSeconds / cycleSeconds) % HUD_PALETTE.length;
  const idx = Math.floor(pos) % HUD_PALETTE.length;
  const nextIdx = (idx + 1) % HUD_PALETTE.length;
  const frac = pos - Math.floor(pos);
  return lerpRgb(HUD_PALETTE[idx], HUD_PALETTE[nextIdx], frac);
}

export function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

interface VisionOrbProps {
  state: OrbState;
  audioLevel: number;
  pulseEnabled?: boolean;
  size?: number;
  onClick?: () => void;
  accentHostRef?: { current: HTMLElement | null };
  className?: string;
}

export function VisionOrb({
  state,
  audioLevel,
  pulseEnabled = true,
  size = 270,
  onClick,
  accentHostRef,
  className = '',
}: VisionOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const audioRef = useRef<number>(audioLevel);
  const pulseRef = useRef<boolean>(pulseEnabled);
  const hostRef = useRef(accentHostRef);

  stateRef.current = state;
  audioRef.current = Math.max(0, Math.min(1, audioLevel));
  pulseRef.current = pulseEnabled;
  hostRef.current = accentHostRef;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let lastMs = 0;
    let elapsedTime = 0;
    let rotOuter = 0;
    let rotMid = 0;
    let rotInner = 0;
    let smoothedAudio = 0;
    let scale = 1;
    let lastNotifyMs = 0;

    const degToRad = (d: number) => (d * Math.PI) / 180;

    const render = (nowMs: number) => {
      if (lastMs === 0) lastMs = nowMs;
      const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      elapsedTime += dt;

      const audioDamp = 1 - Math.exp(-14 * dt);
      smoothedAudio += (audioRef.current - smoothedAudio) * audioDamp;

      const activePulse = pulseRef.current ? 1 : 0;
      let speedMult = 1;
      let targetScale = 1;

      switch (stateRef.current) {
        case 'STANDBY':
          speedMult = 1;
          targetScale = 1 + Math.sin(elapsedTime * 1.8) * 0.03 * activePulse;
          break;
        case 'LISTENING':
          speedMult = 1.9 + smoothedAudio * 1.2;
          targetScale = 1.03 + smoothedAudio * 0.14 * activePulse;
          break;
        case 'THINKING':
          speedMult = 3.2;
          targetScale = 0.96 + Math.sin(elapsedTime * 5) * 0.03 * activePulse;
          break;
        case 'SPEAKING':
          speedMult = 2.4 + smoothedAudio * 1.5;
          targetScale = 1.04 + smoothedAudio * 0.18 * activePulse;
          break;
      }

      const paramDamp = 1 - Math.exp(-8 * dt);
      scale += (targetScale - scale) * paramDamp;

      rotOuter = (rotOuter + 24 * speedMult * dt) % 360;
      rotMid = (rotMid - 42 * speedMult * dt) % 360;
      rotInner = (rotInner + 68 * speedMult * dt) % 360;

      const accent = getHudAccentRgb(elapsedTime);
      const secondary = lerpRgb(accent, [0xff, 0xd5, 0x4f], 0.35);

      const host = hostRef.current?.current;
      if (host && nowMs - lastNotifyMs > 60) {
        lastNotifyMs = nowMs;
        host.style.setProperty('--vision-accent-rgb', `${accent[0]}, ${accent[1]}, ${accent[2]}`);
      }

      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.44 * scale;
      const strokeThin = size * 0.008;
      const strokeMed = size * 0.014;

      // 1. Soft radial core glow
      const glowR = baseR * (0.68 + smoothedAudio * 0.25);
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR);
      glow.addColorStop(0, rgba(accent, 0.55));
      glow.addColorStop(0.55, rgba(accent, 0.18));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
      ctx.fill();

      // 2. Outer arc segments
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(degToRad(rotOuter));
      ctx.strokeStyle = rgba(accent, 0.78);
      ctx.lineWidth = strokeMed;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const start = degToRad(i * 90 + 12);
        const end = degToRad(i * 90 + 12 + 58);
        ctx.beginPath();
        ctx.arc(0, 0, baseR * 0.96, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // 3. Secondary segmented ring + 36 radial tick marks
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(degToRad(rotMid));
      ctx.strokeStyle = rgba(secondary, 0.82);
      ctx.lineWidth = strokeThin * 1.4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const start = degToRad(i * 60 + 10);
        const end = degToRad(i * 60 + 10 + 32);
        ctx.beginPath();
        ctx.arc(0, 0, baseR * 0.8, start, end);
        ctx.stroke();
      }

      const tickCount = 36;
      for (let i = 0; i < tickCount; i++) {
        const rad = degToRad(i * (360 / tickCount));
        const innerR = baseR * 0.65;
        const outerR = i % 3 === 0 ? baseR * 0.74 : baseR * 0.7;
        ctx.strokeStyle = rgba(accent, i % 3 === 0 ? 0.9 : 0.45);
        ctx.lineWidth = i % 3 === 0 ? strokeThin * 1.2 : strokeThin * 0.7;
        ctx.beginPath();
        ctx.moveTo(Math.cos(rad) * innerR, Math.sin(rad) * innerR);
        ctx.lineTo(Math.cos(rad) * outerR, Math.sin(rad) * outerR);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Inner rotating ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(degToRad(rotInner));
      const innerRingR = baseR * 0.56;
      ctx.strokeStyle = rgba(accent, 0.42);
      ctx.lineWidth = strokeThin;
      ctx.beginPath();
      ctx.arc(0, 0, innerRingR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = strokeMed * 0.9;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const start = degToRad(i * 120);
        const end = degToRad(i * 120 + 45);
        ctx.beginPath();
        ctx.arc(0, 0, innerRingR, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // 4b. Smooth radar sweep arc
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(degToRad(rotOuter * 1.6));
      const sweepR = baseR * 0.88;
      ctx.fillStyle = rgba(accent, 0.22);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, sweepR, 0, degToRad(55));
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = strokeMed * 0.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, sweepR, degToRad(52), degToRad(55));
      ctx.stroke();
      ctx.restore();

      // 4c. Pulsing concentric energy wave ring
      const waveProgress = (((rotOuter / 120) % 1) + 1) % 1;
      const waveR = baseR * (0.36 + waveProgress * 0.62);
      ctx.strokeStyle = rgba(accent, (1 - waveProgress) * 0.38);
      ctx.lineWidth = strokeThin * 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
      ctx.stroke();

      // 4d. Orbiting energy particles
      const particleCount = 8;
      for (let i = 0; i < particleCount; i++) {
        const orbitR = baseR * (i % 2 === 0 ? 0.94 : 0.76);
        const speed = i % 2 === 0 ? 1.3 : -1.8;
        const rad = degToRad(i * (360 / particleCount) + rotOuter * speed);
        const px = cx + Math.cos(rad) * orbitR;
        const py = cy + Math.sin(rad) * orbitR;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.9)' : rgba(secondary, 0.9);
        ctx.beginPath();
        ctx.arc(px, py, strokeMed * (i % 2 === 0 ? 0.9 : 0.7), 0, Math.PI * 2);
        ctx.fill();
      }

      // 4e. Cardinal HUD targeting ticks
      const bracketIn = baseR * 0.96;
      const bracketOut = baseR * 1.04;
      ctx.strokeStyle = rgba(accent, 0.78);
      ctx.lineWidth = strokeMed * 0.8;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const rad = degToRad(i * 90);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * bracketIn, cy + Math.sin(rad) * bracketIn);
        ctx.lineTo(cx + Math.cos(rad) * bracketOut, cy + Math.sin(rad) * bracketOut);
        ctx.stroke();
      }

      // 5. Crisp bright core sphere
      const coreR = baseR * (0.3 + smoothedAudio * 0.12);
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      coreGrad.addColorStop(0.55, rgba(accent, 0.85));
      coreGrad.addColorStop(1, rgba(accent, 0.15));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      onClick={onClick}
      style={{ width: size, height: size }}
      aria-label="Vision Reactor Orb"
      className={`block select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
    />
  );
}
