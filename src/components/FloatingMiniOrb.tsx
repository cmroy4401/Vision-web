import { useRef, useState } from 'react';
import { VisionOrb } from './VisionOrb';
import type { OrbState } from '../lib/liveVoiceClient';

interface FloatingMiniOrbProps {
  state: OrbState;
  audioLevel: number;
  onTap: () => void;
}

export function FloatingMiniOrb({ state, audioLevel, onTap }: FloatingMiniOrbProps) {
  const [pos, setPos] = useState({ x: 20, y: 20 });
  const hostRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);

  return (
    <div
      ref={hostRef}
      role="button"
      tabIndex={0}
      aria-label="Floating Vision Orb"
      className="fixed z-40 rounded-full flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
      style={{
        right: pos.x,
        bottom: pos.y,
        width: 72,
        height: 72,
        background: 'rgba(4, 8, 17, 0.82)',
        border: '1px solid rgba(var(--vision-accent-rgb, 0, 229, 255), 0.45)',
        boxShadow: '0 0 20px rgba(var(--vision-accent-rgb, 0, 229, 255), 0.25)',
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onTap();
        }
      }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        dragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          origX: pos.x,
          origY: pos.y,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (!d) return;
        const dx = d.startX - e.clientX;
        const dy = d.startY - e.clientY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
        setPos({
          x: Math.max(8, Math.min(window.innerWidth - 80, d.origX + dx)),
          y: Math.max(8, Math.min(window.innerHeight - 80, d.origY + dy)),
        });
      }}
      onPointerUp={() => {
        const moved = dragRef.current?.moved;
        dragRef.current = null;
        if (!moved) onTap();
      }}
      title="Floating Vision Orb (drag to move, click to talk/stop)"
    >
      <VisionOrb state={state} audioLevel={audioLevel} size={62} accentHostRef={hostRef} />
    </div>
  );
}
