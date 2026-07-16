// 도넛 차트 — 상태 분포(status 팔레트). dataviz 규율: status 색은 예약색이며
// 반드시 라벨과 함께(색만으로 식별 금지). 세그먼트 사이 2px 면 간격, 중앙 총계.
// 의존성 0 — 순수 인라인 SVG.
export interface DonutSlice {
  label: string;
  value: number;
  color: string; // 의미색 fg 토큰(var(--success-fg) 등)
}

export default function Donut({
  slices,
  size = 132,
  thickness = 16,
  centerLabel = "총계",
}: {
  slices: DonutSlice[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const gapPx = total > 1 ? 2 : 0; // 세그먼트 면 간격
  let offset = 0;

  return (
    <div className="donut">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={centerLabel}>
        {/* 트랙 */}
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--chart-track)" strokeWidth={thickness} />
        {total > 0 &&
          slices
            .filter((s) => s.value > 0)
            .map((s) => {
              const frac = s.value / total;
              const len = Math.max(0, frac * circ - gapPx);
              const dash = `${len} ${circ - len}`;
              const el = (
                <circle
                  key={s.label}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={thickness}
                  strokeDasharray={dash}
                  strokeDashoffset={-offset}
                  strokeLinecap="butt"
                  transform={`rotate(-90 ${cx} ${cy})`}
                />
              );
              offset += frac * circ;
              return el;
            })}
        {/* 중앙 총계(잉크 토큰) */}
        <text x={cx} y={cy - 4} textAnchor="middle" fill="var(--color-ink)" fontSize="24" fontWeight={800}>
          {total}
        </text>
        <text x={cx} y={cy + 15} textAnchor="middle" fill="var(--color-tertiary)" fontSize="11" fontWeight={600}>
          {centerLabel}
        </text>
      </svg>
      {/* 범례 = 색 + 라벨(색만으로 식별 금지) */}
      <ul className="donut-legend">
        {slices.map((s) => (
          <li key={s.label}>
            <span className="donut-dot" style={{ background: s.color }} aria-hidden />
            <span className="donut-legend-label">{s.label}</span>
            <span className="donut-legend-val">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
