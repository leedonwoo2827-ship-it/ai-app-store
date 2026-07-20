// 데모 소비자 = "AI Works" 목(mock). 스토어의 소비 계약이 실제로 동작함을 증명한다.
//  1) /api/registry/index.json 폴링(ETag) — 스토어↔AI Works 계약.
//  2) 게시 앱 목록 렌더.
//  3) "실행" → bundleUrl pull → 샌드박스 iframe(allow-same-origin 없음)으로 실행 + checksum 확인.
// 스토어 프론트와 분리된 독립 미니 페이지(스토어 내비에 없음).
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { RegistryIndex, RegistryEntry } from "@shared/contracts";
import { withPreviewShim } from "../src/lib/previewShim";
import { resolveCoordinate, ApiError } from "../src/lib/storeApi";
import "../src/styles/tokens.css";
import "./consumer.css";

// local 앱 좌표 해석→다운로드 상태(권한 확인 + 체크섬 검증).
interface DlState {
  status: "idle" | "loading" | "ready" | "denied" | "error";
  msg?: string;
  checksumOk?: boolean;
  url?: string;
  filename?: string;
}

const BUNDLE_ORIGIN =
  (import.meta as any).env?.VITE_BUNDLE_ORIGIN || "http://127.0.0.1:5182";

interface RunState {
  entry: RegistryEntry;
  kind: "single-html" | "build" | "local";
  html?: string;
  runUrl?: string;
  checksumOk: boolean;
}

function App() {
  const [index, setIndex] = useState<RegistryIndex | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [dl, setDl] = useState<DlState>({ status: "idle" });
  const [log, setLog] = useState<string[]>([]);
  const etag = useRef<string | null>(null);

  const addLog = (m: string) => setLog((l) => [`${new Date().toLocaleTimeString("ko-KR")}  ${m}`, ...l].slice(0, 20));

  // 레지스트리 폴링(ETag 로 변화 없으면 304 → 스킵).
  async function poll() {
    try {
      const res = await fetch("/api/registry/index.json", {
        headers: etag.current ? { "If-None-Match": etag.current } : {},
      });
      if (res.status === 304) {
        addLog("레지스트리 변화 없음 (304)");
        return;
      }
      etag.current = res.headers.get("etag");
      const data: RegistryIndex = await res.json();
      setIndex(data);
      setErr(null);
      addLog(`레지스트리 수신: 게시 앱 ${data.apps.length}개 (ETag ${etag.current || "-"})`);
    } catch {
      setErr("스토어 API에 연결하지 못했습니다. dev 서버(5180)가 켜져 있나요?");
    }
  }

  useEffect(() => {
    poll();
    const t = setInterval(poll, 5000); // 5초마다 폴링(계약 시연)
    return () => clearInterval(t);
  }, []);

  // 앱 pull + 실행.
  async function runApp(entry: RegistryEntry) {
    // local: 스토어는 실행하지 않는다 — 좌표를 해석해 권한 확인 후 원파일을 사용자 PC로 받는다.
    if (entry.kind === "local") {
      addLog(`local: ${entry.appId}@${entry.version} — 좌표 ${entry.coordinateId || "(없음)"}`);
      setDl({ status: "idle" });
      setRun({ entry, kind: "local", checksumOk: true });
      return;
    }
    addLog(`pull: ${entry.appId}@${entry.version} → ${entry.bundleUrl}`);
    try {
      const res = await fetch(entry.bundleUrl);
      const kind = (res.headers.get("x-bundle-kind") as RunState["kind"]) || entry.kind;
      const checksum = res.headers.get("x-bundle-checksum") || "";
      const checksumOk = checksum === entry.checksum;
      addLog(`checksum ${checksumOk ? "일치 ✓" : "불일치 ✗"} (${checksum.slice(0, 20)}…)`);
      if (kind === "single-html") {
        const html = await res.text();
        setRun({ entry, kind, html, checksumOk });
      } else {
        const data = await res.json();
        setRun({
          entry,
          kind,
          runUrl: data.runUrl || `${BUNDLE_ORIGIN}/${entry.appId}/${entry.version}/${entry.entry}`,
          checksumOk,
        });
      }
    } catch {
      addLog("pull 실패");
    }
  }

  // local: 좌표 해석 → 권한 확인 → 단기 토큰 → 원파일 다운로드 → 체크섬 검증.
  async function getViaCoordinate(entry: RegistryEntry) {
    if (!entry.coordinateId) {
      setDl({ status: "error", msg: "좌표가 없습니다(게시/승인 필요)." });
      return;
    }
    setDl({ status: "loading" });
    addLog(`좌표 해석: ${entry.coordinateId} → 권한 확인·토큰 요청`);
    try {
      const r = await resolveCoordinate(entry.coordinateId);
      addLog(`토큰 발급 ✓ (만료 ${r.expiresInSec}s) → 원파일 다운로드`);
      const res = await fetch(r.downloadUrl);
      if (!res.ok) {
        setDl({ status: "error", msg: `다운로드 실패(${res.status})` });
        return;
      }
      const checksum = res.headers.get("x-bundle-checksum") || "";
      const checksumOk = checksum === entry.checksum;
      addLog(`checksum ${checksumOk ? "일치 ✓" : "불일치 ✗"} (${checksum.slice(0, 20)}…)`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setDl({ status: "ready", url, filename: `${entry.appId}-${entry.version}.zip`, checksumOk });
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        addLog("권한 없음 — 부서 불일치(403)");
        setDl({ status: "denied", msg: "이 앱은 부서 한정입니다. 로그인 사용자 부서가 일치하지 않습니다." });
      } else {
        addLog("좌표 해석 실패");
        setDl({ status: "error", msg: "좌표 해석/다운로드 실패." });
      }
    }
  }

  return (
    <div className="cwrap">
      <header className="chead">
        <div>
          <h1>AI Works <span className="cbadge">데모 소비자</span></h1>
          <p>
            이 페이지는 실제 AI Works를 흉내낸 <b>목(mock)</b>입니다. 스토어의 소비 계약
            (<code>/api/registry/index.json</code> → <code>bundleUrl</code> pull → 샌드박스 실행)이
            동작함을 보여줍니다.
          </p>
        </div>
        <a className="clink" href="/">← 스토어로</a>
      </header>

      {err && <p className="cerror">{err}</p>}

      <div className="clayout">
        <section className="clist">
          <h2>레지스트리의 게시 앱 <span className="ccount">{index?.apps.length ?? "…"}</span></h2>
          {index && index.apps.length === 0 && (
            <p className="cempty">게시된 앱이 없습니다. 스토어에서 업로드 → 승인 → 게시하세요.</p>
          )}
          {index?.apps.map((a) => (
            <div key={a.appId + a.version} className="citem">
              <div className="citem-main">
                <div className="citem-name">{a.name} <span className="citem-ver">{a.version}</span></div>
                <div className="citem-meta">{a.creator} · {a.division} · {a.kind === "local" ? "로컬 실행" : a.kind === "build" ? "빌드형" : "단일"}</div>
                <div className="citem-decl">
                  {a.mcp_allow.map((t) => <span key={t} className="cchip tool">{t}</span>)}
                  {a.rag_scope.map((s) => <span key={s} className="cchip">{s}</span>)}
                </div>
              </div>
              <button className="crun" onClick={() => runApp(a)}>실행 ▶</button>
            </div>
          ))}
        </section>

        <section className="cstage">
          <h2>실행 (샌드박스)</h2>
          {!run ? (
            <div className="cstage-empty">왼쪽에서 앱을 "실행"하면 여기서 돌아갑니다.</div>
          ) : (
            <>
              <div className="cstage-bar">
                <b>{run.entry.name}</b> · {run.entry.version}
                {run.kind === "local"
                  ? dl.status === "ready" && (
                      <span className={dl.checksumOk ? "cok" : "cbad"}>
                        {dl.checksumOk ? "checksum ✓" : "checksum ✗"}
                      </span>
                    )
                  : (
                      <span className={run.checksumOk ? "cok" : "cbad"}>
                        {run.checksumOk ? "checksum ✓" : "checksum ✗"}
                      </span>
                    )}
              </div>
              {run.kind === "local" ? (
                <div className="clocal">
                  <p className="clocal-lead">
                    <b>로컬 실행 앱</b>입니다. AI Works는 <b>좌표</b>를 해석해 권한을 확인한 뒤,
                    단기 토큰으로 <b>원파일(ZIP)</b>을 사용자 PC로 내려받습니다. 실행·DB·데이터는 로컬,
                    API 키는 회사 하네스(LiteLLM)가 배포합니다.
                  </p>
                  <div className="clocal-actions">
                    {dl.status === "idle" && (
                      <button className="crun" onClick={() => getViaCoordinate(run.entry)}>
                        AI Works에서 받기 (좌표 해석 ▶)
                      </button>
                    )}
                    {dl.status === "loading" && <span>해석·다운로드 중…</span>}
                    {dl.status === "ready" && dl.url && (
                      <a className="crun" href={dl.url} download={dl.filename}>패키지 ZIP 저장 ↓ ({dl.filename})</a>
                    )}
                    {dl.status === "denied" && <span className="cbad">권한 없음 — {dl.msg}</span>}
                    {dl.status === "error" && <span className="cbad">{dl.msg}</span>}
                  </div>
                  <ol className="clocal-steps">
                    <li>ZIP을 풀고 <code>.env.example</code>을 <code>.env</code>로 복사합니다.</li>
                    <li><code>UBION_LITELLM_KEY</code>에 회사가 발급한 키를 넣습니다(하네스가 사용자별 배포).</li>
                    {run.entry.run?.setup && <li>최초 준비: <code>{run.entry.run.setup}</code></li>}
                    <li>기동: <code>{run.entry.run?.start || "run_local.bat"}</code>
                      {run.entry.run?.port && <> → 브라우저에서 <code>http://localhost:{run.entry.run.port}</code></>}
                    </li>
                  </ol>
                  <div className="clocal-decl">
                    {(run.entry.requires_key || []).map((k) => <span key={k} className="cchip tool">key: {k}</span>)}
                    {(run.entry.models || []).map((m) => <span key={m} className="cchip">model: {m}</span>)}
                  </div>
                </div>
              ) : run.kind === "single-html" ? (
                <iframe
                  className="cframe"
                  title={run.entry.name}
                  srcDoc={withPreviewShim(run.html || "")}
                  sandbox="allow-scripts allow-forms allow-modals"
                />
              ) : (
                <iframe
                  className="cframe"
                  title={run.entry.name}
                  src={run.runUrl}
                  sandbox="allow-scripts allow-forms allow-modals"
                />
              )}
            </>
          )}
        </section>
      </div>

      <section className="clog">
        <h2>소비 로그 (계약 추적)</h2>
        <ul>{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </section>
    </div>
  );
}

createRoot(document.getElementById("consumer-root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
