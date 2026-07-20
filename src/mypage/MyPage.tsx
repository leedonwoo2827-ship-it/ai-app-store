import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchMine, type MyApp } from "../lib/storeApi";
import { STATUS_BADGE, STATUS_LABEL } from "../lib/lifecycle";
import { AppIcon, IconUpload } from "../lib/icons";
import { StatTile } from "../viz";

// 마이페이지 — 내가 올린 앱 + 상태. (uploader/admin)
export default function MyPage() {
  const [apps, setApps] = useState<MyApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchMine()
      .then((r) => setApps(r.apps))
      .catch(() => setError("불러오지 못했습니다."));
  }, []);

  if (error) return <div className="mypage"><p className="empty">{error}</p></div>;
  if (!apps) return <div className="mypage"><p className="empty">불러오는 중…</p></div>;

  const total = apps.length;
  const published = apps.filter((a) => a.currentVersion).length;
  const pending = apps.filter((a) => a.versions.some((v) => v.status === "review")).length;

  return (
    <div className="mypage">
      <header className="admin-head">
        <h1 className="section-title lead">내 제출</h1>
        <p className="section-sub">내가 올린 앱과 심사 상태입니다.</p>
      </header>

      <section className="admin-overview">
        <div className="admin-overview-tiles">
          <StatTile value={total} label="올린 앱" accent />
          <StatTile value={published} label="게시됨" />
          <StatTile value={pending} label="심사 대기" />
        </div>
      </section>

      {apps.length === 0 ? (
        <p className="empty">
          아직 올린 앱이 없습니다. <Link to="/upload" className="inline-link"><IconUpload size={14} /> 업로드하러 가기</Link>
        </p>
      ) : (
        <div className="mine-list">
          {apps.map((a) => (
            <div key={a.appId} className="mine-row">
              <AppIcon name={a.appId} size={40} />
              <div className="mine-main">
                <Link to={`/apps/${encodeURIComponent(a.appId)}`} className="mine-name">{a.name}</Link>
                <div className="mine-meta">{a.division} · 설치 {a.installs.toLocaleString()}</div>
              </div>
              <div className="mine-versions">
                {a.versions.map((v) => (
                  <span key={v.version} className="mine-ver" title={v.reason || ""}>
                    <span className="version-id">{v.version}</span>
                    <span className={STATUS_BADGE[v.status]}>● {STATUS_LABEL[v.status]}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
