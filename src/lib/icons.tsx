// 아이콘 체계(1) — 단색 라인 아이콘 세트 + 그라데이션 앱 아이콘 박스.
// 라인 아이콘: currentColor stroke, 24 그리드, round join. 크기는 size prop.
// 외부 아이콘 라이브러리 의존 0(전부 인라인 SVG) — 온프레미스/라이선스 안전.
import type { CSSProperties } from "react";

interface IconProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

function base(size = 20, className?: string, style?: CSSProperties) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    style,
    "aria-hidden": true,
  };
}

export function IconCatalog({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}
export function IconUpload({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M12 16V4" />
      <path d="M7 9l5-5 5 5" />
      <path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </svg>
  );
}
export function IconShield({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}
export function IconSearch({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}
export function IconBox({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" />
      <path d="M3 8l9 5 9-5" />
      <path d="M12 13v8" />
    </svg>
  );
}
export function IconChart({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M22 20H2" />
    </svg>
  );
}
export function IconCheck({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}
export function IconArrowRight({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}
export function IconArrowLeft({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </svg>
  );
}
export function IconPlay({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M7 4l13 8-13 8V4z" />
    </svg>
  );
}
export function IconUsers({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.2a3.2 3.2 0 0 1 0 6" />
      <path d="M17.5 20a5.5 5.5 0 0 0-3-4.9" />
    </svg>
  );
}
export function IconLayers({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M12 3l9 5-9 5-9-5 9-5z" />
      <path d="M3 13l9 5 9-5" />
    </svg>
  );
}
export function IconClose({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
export function IconSpark({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
    </svg>
  );
}
export function IconTool({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <path d="M14.5 6.5a3.5 3.5 0 0 1-4.6 4.6L5 16v3h3l4.9-4.9a3.5 3.5 0 0 1 4.6-4.6l-2.5 2.5-2-2 2.5-2.5z" />
    </svg>
  );
}
export function IconDatabase({ size, className, style }: IconProps) {
  return (
    <svg {...base(size, className, style)}>
      <ellipse cx="12" cy="5" rx="8" ry="3" />
      <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
      <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </svg>
  );
}

// ── 그라데이션 앱 아이콘 박스(1) ──────────────────────────
// 이름을 해시해 hue 를 만들고 2-스톱 그라데이션 라운드 박스 + 흰 단색 글리프.
// glyph 는 kind/category 로 결정(폴백: 박스). PostHog 고슴도치 자리의 우리 시그니처.
function hueOf(seed: string): number {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

type GlyphKind = "single-html" | "build" | string | undefined;
function Glyph({ kind, size }: { kind: GlyphKind; size: number }) {
  const s = { size: Math.round(size * 0.5) };
  if (kind === "build") return <IconLayers {...s} />;
  return <IconBox {...s} />;
}

export function AppIcon({
  name,
  kind,
  size = 44,
  className,
}: {
  name: string;
  kind?: GlyphKind;
  size?: number;
  className?: string;
}) {
  const hue = hueOf(name || "app");
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: "var(--radius-icon)",
    // 2-스톱 그라데이션(hue → hue+38), 명도 곡선으로 깊이감. 의도적 그라데이션(디자인 예외).
    background: `linear-gradient(135deg, hsl(${hue} 78% 58%), hsl(${(hue + 38) % 360} 72% 46%))`,
    color: "#fff",
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    boxShadow: "var(--shadow-icon)",
  };
  return (
    <span className={className} style={style} aria-hidden>
      <Glyph kind={kind} size={size} />
    </span>
  );
}
