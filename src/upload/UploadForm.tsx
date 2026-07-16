import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { DIVISIONS, type Access } from "@shared/contracts";
import { ingestUpload } from "../lib/storeApi";
import { IconUpload } from "../lib/icons";

// 데모용 선택지(빌더 manifest.ts 계승).
const RAG_OPTIONS = ["교육사업부 인덱스", "경영지원 인덱스", "플랫폼 문서", "전사 공통 문서"];
const MCP_OPTIONS = ["LMS 조회", "사내 검색", "일정 조회", "메일 발송", "HR 조회"];

// app.yaml 텍스트 생성(클라) — 서버 manifest.mjs 와 동일 규약(YAML-safe quoting).
function toYaml(m: {
  app_id: string;
  name: string;
  creator: string;
  division: string;
  access: Access;
  category?: string;
  rag_scope: string[];
  mcp_allow: string[];
}) {
  const s = (v: string) => JSON.stringify(String(v ?? ""));
  const list = (a: string[]) => (a.length ? "\n" + a.map((i) => `  - ${s(i)}`).join("\n") : " []");
  const lines = [
    `app_id: ${s(m.app_id)}`,
    `name: ${s(m.name)}`,
    `creator: ${s(m.creator)}`,
    `division: ${s(m.division)}`,
    `access: ${s(m.access)}`,
  ];
  if (m.category) lines.push(`category: ${s(m.category)}`);
  lines.push(`rag_scope:${list(m.rag_scope)}`);
  lines.push(`mcp_allow:${list(m.mcp_allow)}`);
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
    r.onload = () => {
      const res = String(r.result || "");
      resolve(res.includes(",") ? res.split(",")[1] : res); // data:...;base64,XXXX
    };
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
  const [name, setName] = useState("");
  const [appId, setAppId] = useState("");
  const [creator, setCreator] = useState("");
  const [division, setDivision] = useState(DIVISIONS[0]);
  const [access, setAccess] = useState<Access>("department");
  const [category, setCategory] = useState("");
  const [desc, setDesc] = useState("");
  const [tags, setTags] = useState("");
  const [rag, setRag] = useState<string[]>([RAG_OPTIONS[0]]);
  const [mcp, setMcp] = useState<string[]>([MCP_OPTIONS[0]]);
  const [kind, setKind] = useState<"single-html" | "build">("single-html");
  const [htmlText, setHtmlText] = useState("");
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const effectiveAppId = appId.trim() || slugify(name);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!name.trim()) return setMsg("앱 이름을 입력하세요.");
    if (!creator.trim()) return setMsg("제작자를 입력하세요.");
    if (kind === "single-html" && !htmlText.trim()) return setMsg("HTML 내용을 넣거나 파일을 선택하세요.");
    if (kind === "build" && !zipFile) return setMsg("ZIP 파일을 선택하세요.");

    const manifest = toYaml({
      app_id: effectiveAppId,
      name: name.trim(),
      creator: creator.trim(),
      division,
      access,
      category: category.trim() || undefined,
      rag_scope: rag,
      mcp_allow: mcp,
    });

    setBusy(true);
    try {
      const payload: Parameters<typeof ingestUpload>[0] = {
        manifest,
        desc: desc.trim(),
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      };
      if (kind === "single-html") payload.html = htmlText;
      else payload.zipBase64 = await fileToBase64(zipFile!);

      const r = await ingestUpload(payload);
      setMsg(null);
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
          앱을 올리면 <b>심사 대기</b>로 들어갑니다. 관리자 승인·게시 후 스토어에 노출됩니다.
        </p>
      </header>

      <form className="upload-form" onSubmit={submit}>
        <div className="form-grid">
          <label className="field">
            <span>앱 이름 *</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 수강 현황 알리미" />
          </label>
          <label className="field">
            <span>app_id</span>
            <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder={effectiveAppId} />
            <small>영문 kebab-case. 비우면 이름에서 자동 생성.</small>
          </label>
          <label className="field">
            <span>제작자 *</span>
            <input value={creator} onChange={(e) => setCreator(e.target.value)} placeholder="예: 김교육" />
          </label>
          <label className="field">
            <span>부서</span>
            <select value={division} onChange={(e) => setDivision(e.target.value)}>
              {DIVISIONS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </label>
          <label className="field">
            <span>접근권한</span>
            <select value={access} onChange={(e) => setAccess(e.target.value as Access)}>
              <option value="department">🔒 부서 한정</option>
              <option value="company">🌐 전사</option>
            </select>
          </label>
          <label className="field">
            <span>카테고리(선택)</span>
            <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="예: 생산성" />
          </label>
        </div>

        <label className="field">
          <span>설명</span>
          <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} placeholder="이 앱이 하는 일을 한두 줄로." />
        </label>
        <label className="field">
          <span>태그(쉼표로 구분)</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="교육, 통계" />
        </label>

        <div className="form-grid">
          <div className="field">
            <span>데이터 범위 (RAG)</span>
            <div className="check-chips">
              {RAG_OPTIONS.map((o) => (
                <button type="button" key={o} className={rag.includes(o) ? "chip active" : "chip"} onClick={() => setRag(toggle(rag, o))}>
                  {o}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span>허용 도구 (MCP)</span>
            <div className="check-chips">
              {MCP_OPTIONS.map((o) => (
                <button type="button" key={o} className={mcp.includes(o) ? "chip active" : "chip"} onClick={() => setMcp(toggle(mcp, o))}>
                  {o}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="field">
          <span>번들 형태</span>
          <div className="sort-select">
            <button type="button" className={kind === "single-html" ? "seg active" : "seg"} onClick={() => setKind("single-html")}>단일 HTML</button>
            <button type="button" className={kind === "build" ? "seg active" : "seg"} onClick={() => setKind("build")}>빌드형 ZIP</button>
          </div>
        </div>

        {kind === "single-html" ? (
          <label className="field">
            <span>HTML (붙여넣기 또는 파일 선택)</span>
            <input type="file" accept=".html,text/html" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setHtmlText(await fileToText(f));
            }} />
            <textarea value={htmlText} onChange={(e) => setHtmlText(e.target.value)} rows={8} placeholder="<!doctype html>…" className="mono" />
          </label>
        ) : (
          <label className="field">
            <span>ZIP (dist/index.html 포함, 빌드형)</span>
            <input type="file" accept=".zip,application/zip" onChange={(e) => setZipFile(e.target.files?.[0] || null)} />
            <small>텍스트 자산 기준(프로토타입). 바이너리 자산은 보장하지 않음.</small>
          </label>
        )}

        {msg && <p className="form-msg">{msg}</p>}

        <div className="form-actions">
          <button className="btn-primary" disabled={busy} type="submit">
            <IconUpload size={16} /> {busy ? "업로드 중…" : "업로드 (심사 요청)"}
          </button>
        </div>
      </form>
    </div>
  );
}
