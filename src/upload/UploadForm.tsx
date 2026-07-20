import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { DIVISIONS, type Access } from "@shared/contracts";
import { ingestUpload, ingestGithub, ApiError } from "../lib/storeApi";
import { useAuth } from "../lib/auth";
import { IconUpload, IconBox } from "../lib/icons";

const RAG_OPTIONS = ["교육사업부 인덱스", "경영지원 인덱스", "플랫폼 문서", "전사 공통 문서"];
const MCP_OPTIONS = ["LMS 조회", "사내 검색", "일정 조회", "메일 발송", "HR 조회"];

// app.yaml 텍스트 생성(클라) — 서버 manifest.mjs 와 동일 규약. creator 는 서버가 세션으로 덮어씀.
function toYaml(m: {
  app_id: string; name: string; creator: string; division: string;
  access: Access; category?: string; rag_scope: string[]; mcp_allow: string[];
  // local 확장(있을 때만 방출)
  runtime?: "local" | "hosted"; run?: { setup?: string; start?: string; port?: number };
  requires_key?: string[]; models?: string[]; source_url?: string;
}) {
  const s = (v: string) => JSON.stringify(String(v ?? ""));
  const list = (a: string[]) => (a.length ? "\n" + a.map((i) => `  - ${s(i)}`).join("\n") : " []");
  const lines = [
    `app_id: ${s(m.app_id)}`, `name: ${s(m.name)}`, `creator: ${s(m.creator)}`,
    `division: ${s(m.division)}`, `access: ${s(m.access)}`,
  ];
  if (m.category) lines.push(`category: ${s(m.category)}`);
  lines.push(`rag_scope:${list(m.rag_scope)}`);
  lines.push(`mcp_allow:${list(m.mcp_allow)}`);
  if (m.runtime) lines.push(`runtime: ${s(m.runtime)}`);
  if (m.run && (m.run.setup || m.run.start || m.run.port)) {
    lines.push(`run:`);
    if (m.run.setup) lines.push(`  setup: ${s(m.run.setup)}`);
    if (m.run.start) lines.push(`  start: ${s(m.run.start)}`);
    if (m.run.port) lines.push(`  port: ${Number(m.run.port)}`);
  }
  if (m.requires_key && m.requires_key.length) lines.push(`requires_key:${list(m.requires_key)}`);
  if (m.models && m.models.length) lines.push(`models:${list(m.models)}`);
  if (m.source_url) lines.push(`source_url: ${s(m.source_url)}`);
  lines.push(`status: ${s("draft")}`);
  return lines.join("\n") + "\n";
}
function slugify(name: string) {
  const s = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s || "ubion-app";
}
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const res = String(r.result || ""); resolve(res.includes(",") ? res.split(",")[1] : res); };
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
function fileToText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = reject;
    r.readAsText(file);
  });
}
function toggle(list: string[], v: string) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export default function UploadForm() {
  const nav = useNavigate();
  const { user } = useAuth();

  // ── GitHub 인입 ──
  const [ghUrl, setGhUrl] = useState("");
  const [ghBusy, setGhBusy] = useState(false);
  const [ghMsg, setGhMsg] = useState<string | null>(null);
  const [ghDrag, setGhDrag] = useState(false);

  function onDropUrl(e: React.DragEvent) {
    e.preventDefault();
    setGhDrag(false);
    const uri = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    const found = (uri || "").split(/\s+/).find((s) => /github\.com/i.test(s));
    if (found) setGhUrl(found.trim());
  }
  async function importGithub() {
    setGhMsg(null);
    if (!/github\.com/i.test(ghUrl)) return setGhMsg("github.com 저장소 URL을 입력하세요.");
    setGhBusy(true);
    try {
      const r = await ingestGithub({ url: ghUrl.trim() });
      nav(`/apps/${encodeURIComponent(r.appId)}`);
    } catch (e) {
      if (e instanceof ApiError && (e.detail as any)?.message) setGhMsg((e.detail as any).message);
      else setGhMsg("가져오기에 실패했습니다.");
    } finally {
      setGhBusy(false);
    }
  }

  // ── 파일/ZIP 업로드 ──
  const [name, setName] = useState("");
  const [appId, setAppId] = useState("");
  const [division, setDivision] = useState(DIVISIONS[0]);
  const [access, setAccess] = useState<Access>("department");
  const [category, setCategory] = useState("");
  const [desc, setDesc] = useState("");
  const [tags, setTags] = useState("");
  const [rag, setRag] = useState<string[]>([RAG_OPTIONS[0]]);
  const [mcp, setMcp] = useState<string[]>([MCP_OPTIONS[0]]);
  const [kind, setKind] = useState<"single-html" | "build" | "local">("single-html");
  const [htmlText, setHtmlText] = useState("");
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // local 실행 앱 필드
  const [localZip, setLocalZip] = useState<File | null>(null);
  const [runSetup, setRunSetup] = useState("setup.bat");
  const [runStart, setRunStart] = useState("run_local.bat");
  const [runPort, setRunPort] = useState("3000");
  const [reqLitellm, setReqLitellm] = useState(true);
  const [models, setModels] = useState("gpt-4o");
  const [sourceUrl, setSourceUrl] = useState("");
  const [hosted, setHosted] = useState(false); // true=서버 호스팅(URL 발급) / false=로컬 다운로드

  const effectiveAppId = appId.trim() || slugify(name);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!name.trim()) return setMsg("앱 이름을 입력하세요.");
    if (kind === "single-html" && !htmlText.trim()) return setMsg("HTML 내용을 넣거나 파일을 선택하세요.");
    if (kind === "build" && !zipFile) return setMsg("ZIP 파일을 선택하세요.");
    if (kind === "local" && !localZip && !sourceUrl.trim())
      return setMsg("로컬 실행 앱은 패키지 ZIP 또는 소스 URL(GitHub/HF)이 필요합니다.");

    const isLocal = kind === "local";
    const manifest = toYaml({
      app_id: effectiveAppId, name: name.trim(), creator: user?.id || "unknown",
      division, access, category: category.trim() || undefined, rag_scope: rag, mcp_allow: mcp,
      ...(isLocal
        ? {
            runtime: (hosted ? "hosted" : "local") as "local" | "hosted",
            run: { setup: runSetup.trim() || undefined, start: runStart.trim() || undefined, port: Number(runPort) || undefined },
            requires_key: reqLitellm ? ["litellm"] : [],
            models: models.split(",").map((m) => m.trim()).filter(Boolean),
            source_url: sourceUrl.trim() || undefined,
          }
        : {}),
    });
    setBusy(true);
    try {
      const payload: Parameters<typeof ingestUpload>[0] = {
        manifest, desc: desc.trim(), tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      };
      if (kind === "single-html") payload.html = htmlText;
      else if (kind === "build") payload.zipBase64 = await fileToBase64(zipFile!);
      else if (isLocal && localZip) payload.downloadZipBase64 = await fileToBase64(localZip);
      const r = await ingestUpload(payload);
      nav(`/apps/${encodeURIComponent(r.appId)}`);
    } catch (err) {
      setMsg("업로드 실패: " + (err instanceof Error ? err.message : "알 수 없는 오류"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="upload">
      <header className="admin-head">
        <h1 className="section-title lead"><IconUpload size={22} /> 앱 업로드</h1>
        <p className="section-sub">
          올린 앱은 <b>심사 대기</b>로 들어가고, 관리자 승인·게시 후 카탈로그에 노출됩니다. 제출자는 <b>{user?.name}</b> 로 기록됩니다.
        </p>
      </header>

      {/* ── GitHub에서 가져오기 (드래그/붙여넣기) ── */}
      <section className="gh-card">
        <h2 className="section-title"><IconBox size={18} /> GitHub에서 가져오기</h2>
        <p className="panel-note">공개 GitHub 저장소를 가져옵니다. <b>정적 앱</b>(자체완결 <code>index.html</code>/<code>dist</code>)은 물론, <code>app.yaml</code>에 <code>runtime: local</code> 또는 <code>hosted</code>를 선언한 <b>로컬 실행·서버 호스팅 앱</b>도 지원합니다. (그 외 빌드·서버형은 안내와 함께 거절)</p>
        <div
          className={ghDrag ? "gh-drop drag" : "gh-drop"}
          onDragOver={(e) => { e.preventDefault(); setGhDrag(true); }}
          onDragLeave={() => setGhDrag(false)}
          onDrop={onDropUrl}
        >
          <IconBox size={22} />
          <span>여기로 GitHub 저장소 링크를 <b>드래그</b>하거나 아래에 붙여넣으세요</span>
        </div>
        <div className="gh-row">
          <input
            value={ghUrl}
            onChange={(e) => setGhUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            spellCheck={false}
          />
          <button className="btn-primary" onClick={importGithub} disabled={ghBusy} type="button">
            {ghBusy ? "가져오는 중…" : "가져오기"}
          </button>
        </div>
        {ghMsg && <p className="form-msg">{ghMsg}</p>}
      </section>

      {/* ── 직접 업로드 ── */}
      <form className="upload-form" onSubmit={submit}>
        <h2 className="section-title"><IconUpload size={18} /> 파일로 업로드</h2>
        <div className="form-grid">
          <label className="field"><span>앱 이름 *</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 수강 현황 알리미" /></label>
          <label className="field"><span>app_id</span>
            <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder={effectiveAppId} />
            <small>영문 kebab-case. 비우면 이름에서 자동 생성.</small></label>
          <label className="field"><span>부서</span>
            <select value={division} onChange={(e) => setDivision(e.target.value)}>{DIVISIONS.map((d) => <option key={d}>{d}</option>)}</select></label>
          <label className="field"><span>접근권한</span>
            <select value={access} onChange={(e) => setAccess(e.target.value as Access)}>
              <option value="department">🔒 부서 한정</option><option value="company">🌐 전사</option></select></label>
          <label className="field"><span>카테고리(선택)</span>
            <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="예: 생산성" /></label>
        </div>

        <label className="field"><span>설명</span>
          <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} placeholder="이 앱이 하는 일을 한두 줄로." /></label>
        <label className="field"><span>태그(쉼표로 구분)</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="교육, 통계" /></label>

        <div className="form-grid">
          <div className="field"><span>데이터 범위 (RAG)</span>
            <div className="check-chips">{RAG_OPTIONS.map((o) => (
              <button type="button" key={o} className={rag.includes(o) ? "chip active" : "chip"} onClick={() => setRag(toggle(rag, o))}>{o}</button>))}</div></div>
          <div className="field"><span>허용 도구 (MCP)</span>
            <div className="check-chips">{MCP_OPTIONS.map((o) => (
              <button type="button" key={o} className={mcp.includes(o) ? "chip active" : "chip"} onClick={() => setMcp(toggle(mcp, o))}>{o}</button>))}</div></div>
        </div>

        <div className="field"><span>번들 형태</span>
          <div className="sort-select">
            <button type="button" className={kind === "single-html" ? "seg active" : "seg"} onClick={() => setKind("single-html")}>단일 HTML</button>
            <button type="button" className={kind === "build" ? "seg active" : "seg"} onClick={() => setKind("build")}>빌드형 ZIP</button>
            <button type="button" className={kind === "local" ? "seg active" : "seg"} onClick={() => setKind("local")}>로컬 실행</button>
          </div>
        </div>

        {kind === "single-html" ? (
          <label className="field"><span>HTML (붙여넣기 또는 파일 선택)</span>
            <input type="file" accept=".html,text/html" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setHtmlText(await fileToText(f)); }} />
            <textarea value={htmlText} onChange={(e) => setHtmlText(e.target.value)} rows={8} placeholder="<!doctype html>…" className="mono" /></label>
        ) : kind === "build" ? (
          <label className="field"><span>ZIP (빌더 내보내기 ZIP 또는 dist 포함)</span>
            <input type="file" accept=".zip,application/zip" onChange={(e) => setZipFile(e.target.files?.[0] || null)} />
            <small>빌더 "내보내기 → ZIP"이면 안의 app.yaml을 자동으로 읽습니다. 텍스트 자산 기준(프로토타입).</small></label>
        ) : (
          <>
            <div className="field"><span>실행 방식</span>
              <div className="sort-select">
                <button type="button" className={!hosted ? "seg active" : "seg"} onClick={() => setHosted(false)}>로컬 다운로드</button>
                <button type="button" className={hosted ? "seg active" : "seg"} onClick={() => setHosted(true)}>서버 호스팅(URL)</button>
              </div>
            </div>
            <p className="panel-note">
              {hosted ? (
                <><b>서버 호스팅</b> — 승인 시 스토어 서버가 이 앱을 빌드·기동하고 <code>/apps/&lt;app_id&gt;/</code> URL을 발급합니다(사용자는 URL 클릭만).</>
              ) : (
                <><b>로컬 다운로드</b> — 스토어는 실행하지 않고 등재·다운로드만 제공합니다. 실행·DB·데이터는 사용자 PC.</>
              )}
              {" "}API 키는 회사 하네스(LiteLLM)가 배포합니다. 키는 앱에 넣지 말고 <code>.env</code>로만 주입하세요.
            </p>
            <label className="field"><span>패키지 ZIP (node_modules·.env 제외)</span>
              <input type="file" accept=".zip,application/zip" onChange={(e) => setLocalZip(e.target.files?.[0] || null)} />
              <small>사용자가 받아 로컬에서 실행할 실행 패키지. 15MB 초과면 아래 소스 URL을 쓰세요.</small></label>
            <label className="field"><span>소스 URL(선택 · GitHub/HF)</span>
              <input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://github.com/owner/repo" spellCheck={false} /></label>
            <div className="form-grid">
              <label className="field"><span>준비 스크립트</span>
                <input value={runSetup} onChange={(e) => setRunSetup(e.target.value)} placeholder="setup.bat" /></label>
              <label className="field"><span>기동 스크립트</span>
                <input value={runStart} onChange={(e) => setRunStart(e.target.value)} placeholder="run_local.bat" /></label>
              <label className="field"><span>포트</span>
                <input value={runPort} onChange={(e) => setRunPort(e.target.value)} placeholder="3000" inputMode="numeric" /></label>
              <label className="field"><span>모델(쉼표로 구분)</span>
                <input value={models} onChange={(e) => setModels(e.target.value)} placeholder="gpt-4o" /></label>
            </div>
            <label className="field checkbox-row" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <input type="checkbox" checked={reqLitellm} onChange={(e) => setReqLitellm(e.target.checked)} style={{ width: "auto" }} />
              <span style={{ margin: 0 }}>회사 LiteLLM 키 필요 (하네스가 사용자별 임시 가상키 배포)</span></label>
          </>
        )}

        {msg && <p className="form-msg">{msg}</p>}
        <div className="form-actions">
          <button className="btn-primary" disabled={busy} type="submit"><IconUpload size={16} /> {busy ? "업로드 중…" : "업로드 (심사 요청)"}</button>
        </div>
      </form>
    </div>
  );
}
