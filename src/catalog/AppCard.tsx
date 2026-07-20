import { Link } from "react-router-dom";
import type { CatalogCard } from "@shared/contracts";
import { AppIcon, IconUsers } from "../lib/icons";

// 카탈로그 카드 — 그라데이션 앱 아이콘(1) + 의미 상태색(3) + 제품급 타이포(4).
export default function AppCard({ app }: { app: CatalogCard }) {
  const isCompany = app.access === "company";
  return (
    <Link to={`/apps/${encodeURIComponent(app.appId)}`} className="app-card">
      <div className="app-card-top">
        <AppIcon name={app.appId} kind={app.kind} size={46} />
        <div className="app-card-headings">
          <h3 className="app-card-name">{app.name}</h3>
          <div className="app-card-meta">
            <span>{app.creator}</span>
            <span className="dot">·</span>
            <span>{app.division}</span>
          </div>
        </div>
      </div>

      <p className="app-card-desc">{app.desc || "설명이 없습니다."}</p>

      <div className="app-card-tags">
        <span className={`badge ${isCompany ? "badge-success" : "badge-neutral"}`}>
          {isCompany ? "🌐 전사" : "🔒 부서한정"}
        </span>
        {(app.tags || []).slice(0, 3).map((t) => (
          <span key={t} className="tag">
            {t}
          </span>
        ))}
        {app.hasSkill && <span className="tag tag-skill">SKILL</span>}
      </div>

      <div className="app-card-footer">
        <span className="app-card-users">
          <IconUsers size={15} /> {app.installs.toLocaleString()}
        </span>
        <span className="app-card-version">{app.version}</span>
        <span className="kind-badge">
          {app.kind === "local" ? "로컬 실행" : app.kind === "build" ? "빌드형" : "단일 HTML"}
        </span>
      </div>
    </Link>
  );
}
