// GitHub 인입 — repo URL 을 받아 zip 을 서버가 내려받아 정적 앱만 스토어에 등록.
// 정적 판정: dist/index.html(선빌드) 또는 자체완결 루트 index.html 만 수용.
// 빌드·서버형(package.json build 만 있고 dist 없음 / server.* · express)은 422 거절 + 안내.
// SSRF 방어: host allowlist(github/codeload/api.github.com), https, owner/repo 형식만.
import { Buffer } from "node:buffer";
import { sendJson, readJson } from "./http.mjs";
import { ingestCore, unzipBuffer } from "./ingest-endpoint.mjs";

const MAX_ZIP_BYTES = 20 * 1024 * 1024; // 20MB
const FETCH_TIMEOUT = 20_000;

// "https://github.com/owner/repo(.git)?(/tree/branch)?" → { owner, repo, branch? }
function parseRepoUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return null;
  const segs = u.pathname.split("/").filter(Boolean);
  if (segs.length < 2) return null;
  const owner = segs[0];
  const repo = segs[1].replace(/\.git$/, "");
  const nameRe = /^[A-Za-z0-9._-]+$/;
  if (!nameRe.test(owner) || !nameRe.test(repo)) return null;
  let branch = null;
  if (segs[2] === "tree" && segs[3]) branch = segs.slice(3).join("/"); // tree/<branch>
  return { owner, repo, branch };
}

async function fetchWithTimeout(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(t);
  }
}

async function defaultBranch(owner, repo) {
  try {
    const r = await fetchWithTimeout(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { "User-Agent": "ai-app-store", Accept: "application/vnd.github+json" },
    });
    if (r.ok) {
      const j = await r.json();
      if (j?.default_branch) return j.default_branch;
    }
  } catch {
    /* 폴백 */
  }
  return null;
}

async function downloadZip(owner, repo, branch) {
  const url = `https://codeload.github.com/${owner}/${repo}/zip/refs/heads/${encodeURIComponent(branch)}`;
  const r = await fetchWithTimeout(url, { headers: { "User-Agent": "ai-app-store" } });
  if (!r.ok) return null;
  const ab = await r.arrayBuffer();
  if (ab.byteLength > MAX_ZIP_BYTES) throw new Error("too_large");
  return Buffer.from(ab);
}

// 정적 판정. 반환 { ok } 또는 { reject, reason }.
function assessStatic(files) {
  const paths = files.map((f) => f.path);
  const has = (re) => paths.some((p) => re.test(p));
  const hasDist = paths.includes("dist/index.html");
  const hasRootIndex = paths.includes("index.html");
  const hasServer = has(/^server\.(t|j)s$/i) || has(/^src\/server\./i);
  const pkg = files.find((f) => f.path === "package.json");
  let needsBuild = false;
  if (pkg) {
    try {
      const j = JSON.parse(pkg.content);
      const deps = { ...(j.dependencies || {}), ...(j.devDependencies || {}) };
      const hasBuild = j.scripts && j.scripts.build;
      // 번들러 의존 + build 스크립트인데 dist 없음 → 빌드 필요.
      if (hasBuild && !hasDist && (deps.vite || deps.webpack || deps.parcel || deps["react-scripts"])) needsBuild = true;
      if (deps.express || deps.fastify || deps.koa) return { reject: true, reason: "server" };
    } catch {
      /* 무시 */
    }
  }
  if (hasServer) return { reject: true, reason: "server" };
  if (hasDist || hasRootIndex) {
    // 루트 index.html 이 Vite 엔트리(`/src/…` 모듈)면 빌드 필요 → dist 없으면 거절.
    if (!hasDist && hasRootIndex) {
      const idx = files.find((f) => f.path === "index.html");
      if (idx && /<script[^>]+type=["']module["'][^>]+src=["']\/?src\//i.test(idx.content)) {
        return { reject: true, reason: "needs_build" };
      }
    }
    return { ok: true };
  }
  if (needsBuild) return { reject: true, reason: "needs_build" };
  return { reject: true, reason: "no_entry" };
}

const REJECT_MSG = {
  server: "서버가 필요한 풀스택 앱입니다(예: Express server). 스토어는 정적 앱만 실행할 수 있어요. dist를 포함한 정적 산출물 또는 자체완결 HTML로 올려주세요.",
  needs_build: "빌드가 필요한 앱입니다(Vite/React 등). 먼저 빌드해 dist/index.html을 포함시키거나, 자체완결 단일 HTML로 올려주세요.",
  no_entry: "정적 진입점(index.html 또는 dist/index.html)을 찾지 못했습니다.",
};

export async function handleIngestGithub(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { error: "invalid_request" });
  }
  const info = parseRepoUrl(body?.url);
  if (!info) return sendJson(res, 400, { error: "bad_url", message: "github.com/{owner}/{repo} 형태의 https URL만 지원합니다." });

  // 브랜치 결정: URL 지정 → default_branch → main/master 폴백.
  let branch = info.branch || (await defaultBranch(info.owner, info.repo)) || "main";
  let buf;
  try {
    buf = await downloadZip(info.owner, info.repo, branch);
    if (!buf && branch !== "master") {
      branch = "master";
      buf = await downloadZip(info.owner, info.repo, branch);
    }
  } catch (e) {
    return sendJson(res, e.message === "too_large" ? 413 : 502, { error: "fetch_failed", message: "저장소를 내려받지 못했습니다(크기 20MB 초과 또는 접근 불가)." });
  }
  if (!buf) return sendJson(res, 404, { error: "repo_not_found", message: "저장소/브랜치를 찾을 수 없습니다(공개 저장소만 지원)." });

  let files;
  try {
    files = await unzipBuffer(buf, { stripTop: true }); // 최상위 {repo}-{branch}/ 제거
  } catch {
    return sendJson(res, 400, { error: "bad_zip" });
  }

  // 로컬 실행 앱 여부: 요청 플래그(body.runtime/local) 또는 번들 app.yaml 의 runtime: local 선언.
  const bundleAppYaml = files.find((f) => String(f.path || "").split("/").pop() === "app.yaml");
  const declaresLocal =
    bundleAppYaml && /(^|\n)\s*runtime:\s*["']?(local|hosted)\b/.test(bundleAppYaml.content);
  const wantLocal =
    body.runtime === "local" || body.runtime === "hosted" || body.local === true || declaresLocal;

  // 정적앱만 실행 가능 — local 이 아니면 서버/빌드형 거절(기존 정책 유지).
  if (!wantLocal) {
    const verdict = assessStatic(files);
    if (verdict.reject)
      return sendJson(res, 422, { error: "not_static", reason: verdict.reason, message: REJECT_MSG[verdict.reason] });
  }

  // 매니페스트: 번들 app.yaml 우선(ingestCore 도 우선). 없으면 폼 필드+repo 정보로 최소 생성.
  //  local 인데 app.yaml 이 없으면 runtime/run 기본값을 넣어 로컬앱으로 등재.
  const fallbackManifest = [
    `app_id: ${JSON.stringify(info.repo.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app")}`,
    `name: ${JSON.stringify(body.name || info.repo)}`,
    `creator: ${JSON.stringify(req.user?.id || info.owner)}`,
    `division: ${JSON.stringify(body.division || "플랫폼")}`,
    `access: ${JSON.stringify(body.access === "company" ? "company" : "department")}`,
    `rag_scope: []`,
    `mcp_allow: []`,
    ...(wantLocal
      ? [
          `runtime: "local"`,
          `source_url: ${JSON.stringify(`https://github.com/${info.owner}/${info.repo}`)}`,
        ]
      : []),
    `status: "draft"`,
  ].join("\n");

  const r = await ingestCore({
    bundleFiles: files,
    manifestText: fallbackManifest,
    // local: 레포 ZIP 원본을 불투명 다운로드 블롭으로 보관(사용자가 받아 로컬 실행).
    downloadZipBase64: wantLocal ? buf.toString("base64") : undefined,
    desc: body.desc || "",
    tags: Array.isArray(body.tags) ? body.tags : ["github"],
    source: "github",
    sourceUrl: `https://github.com/${info.owner}/${info.repo}`,
    creator: req.user?.id,
    draft: body.draft,
  });
  return sendJson(res, r.status, { ...r.body, sourceUrl: `https://github.com/${info.owner}/${info.repo}`, branch });
}
