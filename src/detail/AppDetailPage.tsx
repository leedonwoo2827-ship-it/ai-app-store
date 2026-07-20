import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { AppVersion, StoreApp } from "@shared/contracts";
import { fetchAppDetail, installApp, fetchMyAccess, requestAccess, type AccessStatus } from "../lib/storeApi";
import { STATUS_BADGE, STATUS_LABEL } from "../lib/lifecycle";
import { AppIcon, IconArrowLeft, IconPlay, IconSpark, IconTool, IconDatabase, IconLayers } from "../lib/icons";
import AppPreviewModal from "../preview/AppPreviewModal";

// 앱 상세(LobeHub 상세 톤): 히어로 + 설명 + 권한(매니페스트) + MCP 도구 + 버전 + 미리보기 + AI Works 추가.
export default function AppDetailPage() {
  const { appId = "" } = useParams();
  const [data, setData] = useState<{ app: StoreApp; versions: AppVersion[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [installs, setInstalls] = useState<number | null>(null);
  const [added, setAdded] = useState(false);
  const [access, setAccess] = useState<AccessStatus>("none"); // 앱 신청 상태
  const [reqBusy, setReqBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchAppDetail(appId)
      .then((d) => alive && (setData(d), setInstalls(d.app.installs)))
      .catch(() => alive && setError("앱을 찾을 수 없습니다."));
    fetchMyAccess(appId).then((a) => alive && setAccess(a.status)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [appId]);

  async function doRequest() {
    setReqBusy(true);
    try {
      const r = await requestAccess(appId);
      setAccess(r.status);
    } finally {
      setReqBusy(false);
    }
  }

  if (error) return <div className="detail"><p className="empty">{error} <Link to="/">← 카탈로그</Link></p></div>;
  if (!data) return <div className="detail"><p className="empty">불러오는 중…</p></div>;

  const { app, versions } = data;
  const current = versions.find((v) => v.version === app.currentVersion) || versions[0];
  const isCompany = app.access === "company";
  const isLocal = current?.kind === "local";
  const isHosted = current?.manifest?.runtime === "hosted"; // 서버 호스팅(URL 발급)
  const hostedUrl = `/apps/${encodeURIComponent(appId)}/`; // 게시된 호스팅 앱 공개 URL
  const downloadUrl = current
    ? `/api/apps/${encodeURIComponent(appId)}/download?version=${encodeURIComponent(current.version)}`
    : "";

  async function addToAiWorks() {
    // 데모: 설치 카운터 +1 + 소비자가 pull 할 bundleUrl 안내.
    const r = await installApp(appId);
    setInstalls(r.installs);
    setAdded(true);
  }

  const bundleUrl = current
    ? `/api/apps/${encodeURIComponent(appId)}/bundle?version=${encodeURIComponent(current.version)}`
    : "";

  return (
    <div className="detail">
      <Link to="/" className="back-link"><IconArrowLeft size={16} /> 카탈로그</Link>

      <header className="detail-hero">
        <AppIcon name={app.appId} kind={current?.kind} size={72} className="detail-hero-icon" />
        <div className="detail-hero-main">
          <h1 className="detail-name">{app.name}</h1>
          <p className="detail-meta">
            <span>{app.creator}</span>
            <span className="dot">·</span>
            <span>{app.division}</span>
            <span className={`badge ${isCompany ? "badge-success" : "badge-neutral"}`}>
              {isCompany ? "🌐 전사" : "🔒 부서한정"}
            </span>
          </p>
          <p className="detail-desc">{app.desc || "설명이 없습니다."}</p>
          <div className="detail-actions">
            {current && !isLocal && (
              <button className="btn-secondary" onClick={() => setPreview(true)}>
                <IconPlay size={16} /> 미리보기
              </button>
            )}
            {current && isHosted && access === "approved" && (
              <a className="btn-primary" href={hostedUrl} target="_blank" rel="noreferrer">
                <IconPlay size={16} /> 앱 열기 ↗
              </a>
            )}
            {current && isHosted && access === "pending" && (
              <button className="btn-secondary" disabled>
                <IconSpark size={16} /> 승인 대기중…
              </button>
            )}
            {current && isHosted && (access === "none" || access === "rejected") && (
              <button className="btn-primary" onClick={doRequest} disabled={reqBusy}>
                <IconSpark size={16} /> {reqBusy ? "신청 중…" : access === "rejected" ? "다시 신청" : "앱 신청"}
              </button>
            )}
            {current && isLocal && !isHosted && current.hasDownload && (
              <a className="btn-secondary" href={downloadUrl}>
                <IconPlay size={16} /> 패키지 ZIP 다운로드
              </a>
            )}
            {current && isLocal && !isHosted && !current.hasDownload && current.manifest.source_url && (
              <a className="btn-secondary" href={current.manifest.source_url} target="_blank" rel="noreferrer">
                <IconPlay size={16} /> 소스 열기 (GitHub/HF)
              </a>
            )}
            <button className={added ? "btn-primary added" : "btn-primary"} onClick={addToAiWorks}>
              <IconSpark size={16} /> {added ? "AI Works에 추가됨" : "AI Works에 추가"}
            </button>
          </div>
          {added && (
            <p className="detail-hint">
              AI Works는 이 앱을 <code>{bundleUrl}</code> 에서 pull 해 실행합니다.
              (데모 소비 페이지에서 확인: <a href="/consumer/">/consumer/</a>)
            </p>
          )}
        </div>
        <div className="detail-stat">
          <div className="stat-num">{(installs ?? app.installs).toLocaleString()}</div>
          <div className="stat-label">설치</div>
        </div>
      </header>

      <div className="detail-grid">
        {/* 서버 호스팅 앱: 공개 URL 노출 */}
        {isHosted && current && (
          <section className="panel">
            <h2 className="panel-title"><IconLayers size={17} /> 서버 호스팅 앱</h2>
            <p className="panel-note">
              스토어 서버가 호스팅합니다. 사용하려면 <b>앱 신청 → 관리자 승인</b> 후 공개 URL이 열립니다.
            </p>
            {access === "approved" ? (
              <p className="skill-note" style={{ fontSize: 15 }}>
                🔗 <a href={hostedUrl} target="_blank" rel="noreferrer"><b>{hostedUrl}</b></a>
              </p>
            ) : (
              <p className="skill-note">
                🔒 {access === "pending"
                  ? "승인 대기중 — 관리자 승인 후 URL이 표시됩니다."
                  : access === "rejected"
                  ? "신청이 거절되었습니다. 다시 신청할 수 있습니다."
                  : "아직 신청 전입니다. 위 ‘앱 신청’을 누르고 승인되면 URL이 표시됩니다."}
              </p>
            )}
            <div className="decl-badges">
              {(current.manifest.requires_key || []).map((k) => <span key={k} className="decl-badge tool">key: {k}</span>)}
              {(current.manifest.models || []).map((m) => <span key={m} className="decl-badge">model: {m}</span>)}
            </div>
          </section>
        )}

        {/* 로컬 실행 앱: 실행·다운로드 안내 */}
        {isLocal && !isHosted && current && (
          <section className="panel">
            <h2 className="panel-title"><IconLayers size={17} /> 로컬 실행 앱</h2>
            <p className="panel-note">
              스토어는 실행하지 않습니다. 사용자 PC에서 받아 실행하고, DB·데이터는 로컬에만 둡니다.
              API 키는 회사 하네스(LiteLLM)가 사용자별 임시 가상키로 배포합니다 —
              앱에 키를 넣지 말고 <code>.env</code>로만 주입하세요.
            </p>
            <ol className="local-steps">
              <li><code>.env.example</code> → <code>.env</code> 복사 후 <code>UBION_LITELLM_KEY</code> 입력(회사 발급).</li>
              {current.manifest.run?.setup && <li>최초 준비: <code>{current.manifest.run.setup}</code></li>}
              <li>기동: <code>{current.manifest.run?.start || "run_local.bat"}</code>
                {current.manifest.run?.port && <> → <code>http://localhost:{current.manifest.run.port}</code></>}
              </li>
            </ol>
            <div className="decl-badges">
              {(current.manifest.requires_key || []).map((k) => <span key={k} className="decl-badge tool">key: {k}</span>)}
              {(current.manifest.models || []).map((m) => <span key={m} className="decl-badge">model: {m}</span>)}
            </div>
            {current.manifest.source_url && (
              <p className="skill-note">소스: <a href={current.manifest.source_url} target="_blank" rel="noreferrer">{current.manifest.source_url}</a></p>
            )}
          </section>
        )}

        {/* 권한(매니페스트) 선언 */}
        <section className="panel">
          <h2 className="panel-title"><IconDatabase size={17} /> 권한 선언 (매니페스트)</h2>
          <p className="panel-note">
            앱이 선언한 범위입니다. 실제 실행 권한은 <b>사용자 권한 ∩ 앱 선언</b> 교집합으로 강제됩니다(AI Works, C).
          </p>
          {current && (
            <>
              <div className="decl-group">
                <span className="decl-label">데이터 범위 (RAG)</span>
                <div className="decl-badges">
                  {current.manifest.rag_scope.length ? (
                    current.manifest.rag_scope.map((s) => <span key={s} className="decl-badge">{s}</span>)
                  ) : (
                    <span className="decl-empty">선언 없음</span>
                  )}
                </div>
              </div>
              <div className="decl-group">
                <span className="decl-label">허용 도구 (MCP)</span>
                <div className="decl-badges">
                  {current.manifest.mcp_allow.length ? (
                    current.manifest.mcp_allow.map((s) => <span key={s} className="decl-badge tool">{s}</span>)
                  ) : (
                    <span className="decl-empty">선언 없음</span>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        {/* MCP descriptor tools */}
        <section className="panel">
          <h2 className="panel-title"><IconTool size={17} /> MCP descriptor</h2>
          <p className="panel-note">노하우=SKILL · 도구=MCP · 모델=LiteLLM 계약 중 도구 선언.</p>
          {current && (
            <ul className="tool-list">
              {current.mcp.tools.length ? (
                current.mcp.tools.map((t) => (
                  <li key={t.name}>
                    <span className="tool-name">{t.name}</span>
                    <span className="tool-status">{t.status}</span>
                  </li>
                ))
              ) : (
                <li className="decl-empty">선언된 도구 없음</li>
              )}
            </ul>
          )}
          {current?.hasSkill && <p className="skill-note">📘 SKILL.md 포함(노하우)</p>}
        </section>

        {/* 버전 목록 */}
        <section className="panel">
          <h2 className="panel-title"><IconLayers size={17} /> 버전</h2>
          <div className="version-list">
            {versions.map((v) => (
              <div key={v.version} className="version-row">
                <span className="version-id">{v.version}</span>
                {v.version === app.currentVersion && <span className="version-current">현재</span>}
                <span className={STATUS_BADGE[v.status]}>● {STATUS_LABEL[v.status]}</span>
                <span className="version-kind">{v.kind === "local" ? "로컬" : v.kind === "build" ? "빌드형" : "단일"}</span>
                <span className="version-date">
                  {new Date(v.submittedAt).toLocaleDateString("ko-KR")}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {preview && current && (
        <AppPreviewModal
          appId={appId}
          name={app.name}
          version={current.version}
          onClose={() => setPreview(false)}
        />
      )}
    </div>
  );
}
