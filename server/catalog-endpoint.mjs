// 그룹 B — 카탈로그/소비 (스토어 UI + AI Works). ★ 소비 계약의 심장.
//   GET /api/catalog                     — 카드 그리드(게시된 것만)
//   GET /api/apps/:appId                 — 상세(앱 + 버전들)
//   GET /api/apps/:appId/manifest        — app.yaml (text/yaml | ?format=json)
//   GET /api/apps/:appId/mcp             — app.mcp.json
//   GET /api/apps/:appId/bundle          — single=html / build=json 파일세트 (+checksum 헤더)
//   GET /api/registry/index.json         — AI Works 폴링용 안정 인덱스
//   POST /api/apps/:appId/install        — 설치 카운터 +1(데모)
import { sendJson, sendText, query } from "./http.mjs";
import {
  buildCatalog,
  buildRegistryIndex,
  appDetail,
  getApp,
  getVersion,
  install,
} from "./registry.mjs";
import { manifestToYaml } from "./manifest.mjs";
import { listBundle, readBundleText } from "./bundleStore.mjs";

const BUNDLE_PORT = 5182;

// 번들 URL prefix.
// - 프로덕션(standalone): 동일 오리진 `/_bundle`(Nginx 한 블록, 별도 포트 불필요).
// - dev/LAN: 별도 오리진 번들 서버(:5182) — 요청 Host 에서 유도(loopback·LAN 모두 동작).
function bundlePrefix(req) {
  if (process.env.NODE_ENV === "production") return "/_bundle";
  const host = String(req.headers.host || "127.0.0.1:5180").split(":")[0];
  return `http://${host}:${BUNDLE_PORT}`;
}

// 게시된 버전 결정: ?version= 우선, 없으면 app.currentVersion.
function resolveVersion(appId, q) {
  const app = getApp(appId);
  if (!app) return null;
  const version = q.get("version") || app.currentVersion;
  if (!version) return null;
  const v = getVersion(appId, version);
  return v || null;
}

export function handleCatalog(req, res) {
  const q = query(req);
  const cards = buildCatalog({
    division: q.get("division") || undefined,
    category: q.get("category") || undefined,
    q: q.get("q") || undefined,
    sort: q.get("sort") || undefined,
  });
  return sendJson(res, 200, { items: cards, total: cards.length });
}

export function handleAppDetail(req, res, params) {
  const detail = appDetail(params.appId);
  if (!detail) return sendJson(res, 404, { error: "not_found" });
  return sendJson(res, 200, detail);
}

export function handleManifest(req, res, params) {
  const q = query(req);
  const v = resolveVersion(params.appId, q);
  if (!v) return sendJson(res, 404, { error: "not_found" });
  if (q.get("format") === "json")
    return sendJson(res, 200, v.manifest);
  return sendText(res, 200, manifestToYaml(v.manifest), "text/yaml; charset=utf-8");
}

export function handleMcp(req, res, params) {
  const q = query(req);
  const v = resolveVersion(params.appId, q);
  if (!v) return sendJson(res, 404, { error: "not_found" });
  return sendJson(res, 200, v.mcp);
}

// 번들 다운로드 — AI Works 가 pull 하는 지점.
//  single-html: 원본 index.html (text/html) → 소비자가 srcdoc 로 실행.
//  build:       파일 세트 JSON { kind, entry, files:[{path,content}], runUrl }.
//  두 경우 모두 X-Bundle-Checksum / X-Bundle-Kind 헤더로 무결성·형태 통지.
export function handleBundle(req, res, params) {
  const q = query(req);
  const v = resolveVersion(params.appId, q);
  if (!v) return sendJson(res, 404, { error: "not_found" });
  const headers = {
    "X-Bundle-Checksum": v.checksum,
    "X-Bundle-Kind": v.kind,
    "X-Bundle-Version": v.version,
  };
  if (v.kind === "single-html") {
    const html = readBundleText(params.appId, v.version, "index.html");
    if (html == null) return sendJson(res, 404, { error: "bundle_missing" });
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    for (const [k, val] of Object.entries(headers)) res.setHeader(k, val);
    return res.end(html);
  }
  // build: 텍스트 파일 세트(프로토타입 — 텍스트 자산 기준).
  const list = listBundle(params.appId, v.version);
  const files = list
    .map((f) => ({
      path: f.path,
      content: readBundleText(params.appId, v.version, f.path),
    }))
    .filter((f) => f.content != null);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [k, val] of Object.entries(headers)) res.setHeader(k, val);
  return res.end(
    JSON.stringify({
      kind: "build",
      entry: v.entry,
      checksum: v.checksum,
      runUrl: `${bundlePrefix(req)}/${params.appId}/${v.version}/${v.entry}`,
      files,
    })
  );
}

export function handleRegistryIndex(req, res) {
  const index = buildRegistryIndex("");
  // ETag: 게시 앱들의 (appId·version·installs) 지문 — 내용이 같으면 304.
  const fp = index.apps
    .map((a) => `${a.appId}@${a.version}#${a.installs}`)
    .sort()
    .join("|");
  const etag = `"reg-${index.apps.length}-${hash32(fp)}"`;
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("ETag", etag);
  if (req.headers["if-none-match"] === etag) {
    res.statusCode = 304;
    return res.end();
  }
  return sendJson(res, 200, index);
}

// 가벼운 32bit 해시(FNV-1a) — ETag 지문용.
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16);
}

export async function handleInstall(req, res, params) {
  const n = install(params.appId);
  if (n == null) return sendJson(res, 404, { error: "not_found" });
  return sendJson(res, 200, { installs: n });
}
