import { useEffect, useId, useState } from 'react';

interface SmileyLogoProps {
  size?: number;
  className?: string;
  animate?: boolean;
}

/**
 * Architectural 亗 SMILEY HOST 亗 SVG Emblem:
 * Crisp dual-theme geometry, orbital telemetry ring, and path-drawn smile arc.
 */
export function SmileyLogo({ size = 34, className = '', animate = true }: SmileyLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradMain = `sh-arch-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradMain} x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="currentColor" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
      </defs>

      {/* Outer precision frame */}
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="14"
        className="fill-zinc-950 dark:fill-[#0A0B0E] stroke-zinc-300 dark:stroke-white/15"
        strokeWidth="1.5"
      />

      {/* Rotating geometric orbital ring */}
      <g className={animate ? 'arch-spin-slow' : ''} style={{ transformOrigin: '32px 32px' }}>
        <circle
          cx="32"
          cy="32"
          r="21.5"
          stroke="#10B981"
          strokeOpacity="0.32"
          strokeWidth="1.1"
          strokeDasharray="4 6"
        />
        <circle cx="32" cy="10.5" r="1.7" fill="#10B981" />
      </g>

      {/* Connected node eyes */}
      <path
        d="M23.5 25.5H40.5"
        stroke="#71717A"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeDasharray="2 2.5"
        strokeLinecap="round"
      />
      <circle cx="23.5" cy="25.5" r="3" fill="#F4F4F5" />
      <circle cx="40.5" cy="25.5" r="3" fill="#10B981" />

      {/* Animated smile arc */}
      <path
        d="M19.5 36.5C22.4 42.6 27 45.5 32 45.5C37 45.5 41.6 42.6 44.5 36.5"
        stroke="#10B981"
        strokeWidth="3.4"
        strokeLinecap="round"
        className={animate ? 'arch-draw-path' : ''}
      />
    </svg>
  );
}

interface TypingSvgProps {
  lines: string[];
  width?: number;
  height?: number;
  className?: string;
  speedMs?: number;
  pauseMs?: number;
}

/**
 * Lightweight vector Typing SVG console readout in JetBrains Mono.
 */
export function TypingSvg({
  lines,
  width = 540,
  height = 38,
  className = '',
  speedMs = 38,
  pauseMs = 1900,
}: TypingSvgProps) {
  const [lineIndex, setLineIndex] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const currentLine = lines[lineIndex % lines.length] ?? '';

  useEffect(() => {
    if (reducedMotion || lines.length === 0) return;

    if (!deleting && charCount < currentLine.length) {
      const t = setTimeout(() => setCharCount((c) => c + 1), speedMs);
      return () => clearTimeout(t);
    }

    if (!deleting && charCount === currentLine.length) {
      const t = setTimeout(() => setDeleting(true), pauseMs);
      return () => clearTimeout(t);
    }

    if (deleting && charCount > 0) {
      const t = setTimeout(() => setCharCount((c) => c - 1), Math.max(18, Math.floor(speedMs * 0.55)));
      return () => clearTimeout(t);
    }

    if (deleting && charCount === 0) {
      setDeleting(false);
      setLineIndex((idx) => (idx + 1) % lines.length);
    }
  }, [charCount, currentLine, deleting, lines.length, pauseMs, reducedMotion, speedMs]);

  const shownText = reducedMotion ? currentLine : currentLine.slice(0, charCount);
  const approxCharWidth = 8.4;
  const cursorX = Math.min(width - 14, 24 + shownText.length * approxCharWidth);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`w-full h-auto block select-none ${className}`}
      role="img"
      aria-label={currentLine}
    >
      <rect
        x="0.5"
        y="0.5"
        width={width - 1}
        height={height - 1}
        rx="8"
        className="fill-zinc-100 dark:fill-[#0B0C10] stroke-zinc-200 dark:stroke-white/10"
      />

      {/* Prompt chevron */}
      <path
        d="M11 14L15.5 19L11 24"
        stroke="#10B981"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      <text
        x="24"
        y={height / 2 + 4.8}
        className="fill-zinc-900 dark:fill-zinc-100"
        fontFamily="JetBrains Mono, ui-monospace, monospace"
        fontSize="13.4"
        fontWeight="500"
      >
        {shownText}
      </text>

      {!reducedMotion && (
        <rect
          x={cursorX + 4}
          y={height / 2 - 8.5}
          width="2.4"
          height="17"
          rx="1"
          fill="#10B981"
          className="arch-cursor"
        />
      )}
    </svg>
  );
}

/**
 * Architectural system schematic SVG: Cloud, Server Rack, Database, Security Shield,
 * and moving data rails. Automatically adapts cleanly to Light & Dark surfaces.
 */
export function ObsidianInfraSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 520 220"
      className={`w-full h-auto block ${className}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Geometric reference rings */}
      <g className="arch-spin-slow" style={{ transformOrigin: '260px 110px' }}>
        <circle cx="260" cy="110" r="88" stroke="#10B981" strokeOpacity="0.16" strokeWidth="1" strokeDasharray="5 7" />
      </g>
      <g className="arch-spin-reverse" style={{ transformOrigin: '260px 110px' }}>
        <circle cx="260" cy="110" r="64" className="stroke-zinc-400/25 dark:stroke-white/15" strokeWidth="1" strokeDasharray="3 6" />
      </g>

      {/* Network signal rails */}
      <path d="M120 110 C170 110, 180 78, 224 78" className="stroke-zinc-300 dark:stroke-white/10" strokeWidth="1.5" />
      <path
        d="M120 110 C170 110, 180 78, 224 78"
        stroke="#10B981"
        strokeWidth="1.7"
        strokeDasharray="6 6"
        className="arch-signal-dash"
      />
      <path d="M296 78 C340 78, 350 110, 400 110" className="stroke-zinc-300 dark:stroke-white/10" strokeWidth="1.5" />
      <path
        d="M296 78 C340 78, 350 110, 400 110"
        stroke="#10B981"
        strokeWidth="1.7"
        strokeDasharray="6 6"
        className="arch-signal-dash"
      />
      <path d="M120 132 C175 132, 185 162, 228 162" className="stroke-zinc-300 dark:stroke-white/10" strokeWidth="1.5" />
      <path
        d="M120 132 C175 132, 185 162, 228 162"
        className="stroke-zinc-600 dark:stroke-zinc-400 arch-signal-dash"
        strokeWidth="1.6"
        strokeDasharray="5 7"
      />
      <path d="M292 162 C338 162, 350 132, 400 132" className="stroke-zinc-300 dark:stroke-white/10" strokeWidth="1.5" />
      <path
        d="M292 162 C338 162, 350 132, 400 132"
        stroke="#10B981"
        strokeWidth="1.6"
        strokeDasharray="5 7"
        className="arch-signal-dash"
      />

      {/* Left: Server Rack */}
      <g>
        <rect x="36" y="66" width="84" height="88" rx="10" className="fill-white dark:fill-[#111318] stroke-zinc-300 dark:stroke-white/15" />
        <rect x="46" y="78" width="64" height="16" rx="4" className="fill-zinc-100 dark:fill-[#0A0B0E] stroke-zinc-300 dark:stroke-white/15" />
        <circle cx="54" cy="86" r="2.2" fill="#10B981" />
        <line x1="62" y1="86" x2="100" y2="86" className="stroke-zinc-400 dark:stroke-zinc-500" strokeWidth="1.6" strokeLinecap="round" />

        <rect x="46" y="102" width="64" height="16" rx="4" className="fill-zinc-100 dark:fill-[#0A0B0E] stroke-zinc-300 dark:stroke-white/15" />
        <circle cx="54" cy="110" r="2.2" className="fill-zinc-500 dark:fill-zinc-300" />
        <line x1="62" y1="110" x2="94" y2="110" className="stroke-zinc-400 dark:stroke-zinc-500" strokeWidth="1.6" strokeLinecap="round" />

        <rect x="46" y="126" width="64" height="16" rx="4" className="fill-zinc-100 dark:fill-[#0A0B0E] stroke-zinc-300 dark:stroke-white/15" />
        <circle cx="54" cy="134" r="2.2" fill="#10B981" />
        <line x1="62" y1="134" x2="98" y2="134" className="stroke-zinc-400 dark:stroke-zinc-500" strokeWidth="1.6" strokeLinecap="round" />
      </g>

      {/* Top Center: Floating Cloud Core */}
      <g className="arch-float">
        <rect x="214" y="34" width="92" height="64" rx="12" className="fill-white dark:fill-[#111318]" stroke="#10B981" strokeOpacity="0.6" />
        <path
          d="M244 74H277C282.5 74 287 69.8 287 64.5C287 59.7 283.3 55.7 278.5 55.1C276.6 49.7 271.5 46 265.5 46C258 46 251.9 51.8 251.5 59.2C246.7 59.8 243 63.8 243 68.7C243 71.7 244 74 244 74Z"
          stroke="#10B981"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <circle cx="256" cy="63" r="1.6" className="fill-zinc-800 dark:fill-zinc-100" />
        <circle cx="268" cy="63" r="1.6" fill="#10B981" />
        <path d="M256 67.5C258.5 70 265.5 70 268 67.5" className="stroke-zinc-800 dark:stroke-zinc-100" strokeWidth="1.5" strokeLinecap="round" />
      </g>

      {/* Bottom Center: Database Store */}
      <g>
        <rect x="220" y="132" width="80" height="58" rx="10" className="fill-white dark:fill-[#111318] stroke-zinc-300 dark:stroke-white/15" />
        <ellipse cx="260" cy="149" rx="18" ry="5.5" stroke="#10B981" strokeWidth="1.6" />
        <path d="M242 149V173C242 176 250 178.5 260 178.5C270 178.5 278 176 278 173V149" className="stroke-zinc-600 dark:stroke-zinc-400" strokeWidth="1.6" />
        <path d="M242 161C242 164 250 166.5 260 166.5C270 166.5 278 164 278 161" className="stroke-zinc-500 dark:stroke-zinc-400" strokeWidth="1.4" />
      </g>

      {/* Right: Security Shield */}
      <g>
        <rect x="400" y="66" width="84" height="88" rx="10" className="fill-white dark:fill-[#111318] stroke-zinc-300 dark:stroke-white/15" />
        <path
          d="M442 84L458 90.5V104C458 114.5 451.1 123.6 442 127C432.9 123.6 426 114.5 426 104V90.5L442 84Z"
          className="stroke-zinc-800 dark:stroke-zinc-200"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          d="M435.5 105.5L440 110L449 100"
          stroke="#10B981"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line x1="422" y1="139" x2="462" y2="139" className="stroke-zinc-400 dark:stroke-zinc-500" strokeWidth="1.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

interface PairingLinkSvgProps {
  connected: boolean;
  waiting: boolean;
}

/**
 * Animated architectural SVG bridge: Device <-> 亗 SMILEY HOST 亗 <-> WhatsApp.
 */
export function PairingLinkSvg({ connected, waiting }: PairingLinkSvgProps) {
  const strokeMain = connected ? '#10B981' : waiting ? '#F59E0B' : '#71717A';

  return (
    <svg
      viewBox="0 0 480 96"
      className="w-full h-auto block"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <line x1="82" y1="42" x2="200" y2="42" className="stroke-zinc-300 dark:stroke-white/15" strokeWidth="2" />
      <line x1="280" y1="42" x2="398" y2="42" className="stroke-zinc-300 dark:stroke-white/15" strokeWidth="2" />

      {(connected || waiting) && (
        <>
          <line
            x1="82"
            y1="42"
            x2="200"
            y2="42"
            stroke={strokeMain}
            strokeWidth="2.2"
            strokeDasharray="6 6"
            className="arch-signal-dash"
          />
          <line
            x1="280"
            y1="42"
            x2="398"
            y2="42"
            stroke={strokeMain}
            strokeWidth="2.2"
            strokeDasharray="6 6"
            className="arch-signal-dash"
          />
        </>
      )}

      {/* Mobile */}
      <rect x="20" y="16" width="62" height="52" rx="10" className="fill-white dark:fill-[#111318] stroke-zinc-300 dark:stroke-white/15" />
      <rect x="43" y="27" width="16" height="29" rx="3" stroke={strokeMain} strokeWidth="1.8" />
      <line x1="48" y1="51" x2="54" y2="51" stroke={strokeMain} strokeWidth="1.8" strokeLinecap="round" />
      <text x="51" y="85" textAnchor="middle" className="fill-zinc-500 dark:fill-zinc-400" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif">
        Mobile Device
      </text>

      {/* SMILEY HOST Core */}
      <rect
        x="200"
        y="12"
        width="80"
        height="60"
        rx="12"
        className="fill-zinc-950 dark:fill-[#0A0B0E]"
        stroke={strokeMain}
        strokeOpacity="0.8"
        strokeWidth="1.6"
      />
      <circle cx="231" cy="35" r="2.6" fill="#F4F4F5" />
      <circle cx="249" cy="35" r="2.6" fill="#10B981" />
      <path
        d="M228 45C230.8 49.4 235 51.4 240 51.4C245 51.4 249.2 49.4 252 45"
        stroke="#10B981"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <text x="240" y="87" textAnchor="middle" className="fill-zinc-900 dark:fill-zinc-100" fontSize="10.5" fontWeight="700" fontFamily="Outfit, sans-serif">
        SMILEY HOST
      </text>

      {/* WhatsApp */}
      <rect x="398" y="16" width="62" height="52" rx="10" className="fill-white dark:fill-[#111318] stroke-zinc-300 dark:stroke-white/15" />
      <path
        d="M420 51L422.4 45.2C420.8 42.9 420.4 39.9 421.5 37.1C423 33.3 426.8 31 430.8 31.4C435.5 31.9 439 36 438.8 40.7C438.6 45.7 434.4 49.6 429.4 49.5C427.8 49.5 426.3 49 425 48.2L420 51Z"
        stroke={strokeMain}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <text x="429" y="85" textAnchor="middle" className="fill-zinc-500 dark:fill-zinc-400" fontSize="10.5" fontFamily="Plus Jakarta Sans, sans-serif">
        WhatsApp
      </text>
    </svg>
  );
}

/**
 * Crisp architectural section SVGs
 */
export function ServerRackSvg({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="20" height="8" rx="2.5" stroke="#10B981" strokeWidth="1.7" />
      <rect x="4" y="16" width="20" height="8" rx="2.5" className="stroke-zinc-600 dark:stroke-zinc-400" strokeWidth="1.7" />
      <circle cx="8.5" cy="8" r="1.2" fill="#10B981" />
      <circle cx="8.5" cy="20" r="1.2" className="fill-zinc-500 dark:fill-zinc-300" />
      <line x1="12.5" y1="8" x2="20" y2="8" className="stroke-zinc-400 dark:stroke-zinc-500" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="12.5" y1="20" x2="20" y2="20" className="stroke-zinc-400 dark:stroke-zinc-500" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function TerminalSvg({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="3.5" y="5" width="21" height="18" rx="3" className="stroke-zinc-700 dark:stroke-zinc-300" strokeWidth="1.7" />
      <path d="M8.5 11.5L12 14.5L8.5 17.5" stroke="#10B981" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="14" y1="17.5" x2="19.5" y2="17.5" className="stroke-zinc-500 dark:stroke-zinc-400" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function DatabaseSvg({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <ellipse cx="14" cy="7.5" rx="8.5" ry="3.2" stroke="#10B981" strokeWidth="1.7" />
      <path d="M5.5 7.5V20.5C5.5 22.3 9.3 23.7 14 23.7C18.7 23.7 22.5 22.3 22.5 20.5V7.5" className="stroke-zinc-700 dark:stroke-zinc-300" strokeWidth="1.7" />
      <path d="M5.5 14C5.5 15.8 9.3 17.2 14 17.2C18.7 17.2 22.5 15.8 22.5 14" className="stroke-zinc-500 dark:stroke-zinc-400" strokeWidth="1.5" />
    </svg>
  );
}

export function SecuritySvg({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path
        d="M14 3.5L22.5 7V13.8C22.5 19.1 18.8 23.6 14 25C9.2 23.6 5.5 19.1 5.5 13.8V7L14 3.5Z"
        className="stroke-zinc-700 dark:stroke-zinc-300"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M10.5 14.2L13 16.7L18 11.2" stroke="#10B981" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
