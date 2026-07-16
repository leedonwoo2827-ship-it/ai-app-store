// 가로 막대 차트 — 단일 시리즈 magnitude(예: 부서별 앱 수).
// dataviz 규율: 단일 hue(범례 불필요), 둥근 데이터끝(4px), recessive 트랙,
// 값은 잉크 토큰(시리즈색 아님)으로 직접 라벨, 막대 사이 2px 면 간격.
// 의존성 0 — 순수 인라인 SVG.
export interface BarDatum {
  label: string;
  value: number;
}

export default function BarChart({
  data,
  height,
  barHeight = 26,
  gap = 10,
  labelWidth = 84,
}: {
  data: BarDatum[];
  height?: number;
  barHeight?: number;
  gap?: number;
  labelWidth?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const rowH = barHeight + gap;
  const h = height ?? data.length * rowH;
  const valueW = 34; // 우측 값 라벨 공간
  const trackX = labelWidth + 8;

  return (
    <svg
      width="100%"
      height={h}
      viewBox={`0 0 320 ${h}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="부서별 앱 수"
    >
      {data.map((d, i) => {
        const y = i * rowH;
        const cy = y + barHeight / 2;
        const trackW = 320 - trackX - valueW;
        const w = Math.max(3, (d.value / max) * trackW);
        return (
          <g key={d.label}>
            {/* 라벨(잉크 토큰) */}
            <text
              x={labelWidth}
              y={cy}
              textAnchor="end"
              dominantBaseline="central"
              fill="var(--color-secondary)"
              fontSize="12"
              fontWeight={500}
            >
              {d.label}
            </text>
            {/* 트랙(recessive) */}
            <rect
              x={trackX}
              y={y}
              width={trackW}
              height={barHeight}
              rx="5"
              fill="var(--chart-track)"
            />
            {/* 막대(단일 hue, 둥근 끝) */}
            <rect
              x={trackX}
              y={y}
              width={w}
              height={barHeight}
              rx="5"
              fill="var(--chart-bar)"
            />
            {/* 값(잉크 토큰, 직접 라벨) */}
            <text
              x={320}
              y={cy}
              textAnchor="end"
              dominantBaseline="central"
              fill="var(--color-ink)"
              fontSize="12"
              fontWeight={700}
            >
              {d.value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
