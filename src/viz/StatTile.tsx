// 스탯 타일 — 헤드라인 숫자(차트 아님). dataviz: 단일 수치는 차트보다 큰 숫자가 낫다.
// 선택적 라인 아이콘 + 라벨 + 큰 값. 잉크 토큰만 사용.
import type { ReactNode } from "react";

export default function StatTile({
  value,
  label,
  icon,
  accent,
}: {
  value: ReactNode;
  label: string;
  icon?: ReactNode;
  accent?: boolean;
}) {
  return (
    <div className={accent ? "stat-tile accent" : "stat-tile"}>
      {icon && <span className="stat-tile-icon">{icon}</span>}
      <div className="stat-tile-body">
        <div className="stat-tile-value">{value}</div>
        <div className="stat-tile-label">{label}</div>
      </div>
    </div>
  );
}
