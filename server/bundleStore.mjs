// 앱 번들의 디스크 저장소(빌더 server/appFile.mjs 계승).
// 레이아웃: .store-data/apps/<appId>/<version>/  (index.html | app.yaml | app.mcp.json | SKILL.md? | src/ dist/)
// 인덱스(카탈로그 레코드)는 registry.mjs(JSON)가 따로 관리한다 — 여기는 파일 페이로드만.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Buffer } from "node:buffer";
import { confineToRoot } from "./fileGuard.mjs";

// 런타임 데이터 루트. 명확성을 위해 `data/`(gitignore). users.json·registry.json·apps/ 가 여기 산다.
const DATA_ROOT = path.resolve(process.cwd(), "data");
const APPS_ROOT = path.resolve(DATA_ROOT, "apps");

export function ensureDataRoot() {
  fs.mkdirSync(APPS_ROOT, { recursive: true });
  return APPS_ROOT;
}

// 세그먼트 정화(빌더 appDir 계승) — [^\w.-]→_, 60자 제한, ./.. 거부.
function seg(v) {
  const s = String(v || "")
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 60);
  return !s || s === "." || s === ".." ? null : s;
}

// appId/version → 검증된 버전 폴더 절대경로(APPS_ROOT 하위 강제). 이상하면 null.
export function versionDir(appId, version) {
  const a = seg(appId);
  const v = seg(version);
  if (!a || !v) return null;
  const dir = path.resolve(APPS_ROOT, a, v);
  if (!dir.startsWith(APPS_ROOT + path.sep)) return null;
  return dir;
}
export function appRootDir(appId) {
  const a = seg(appId);
  if (!a) return null;
  const dir = path.resolve(APPS_ROOT, a);
  if (dir !== APPS_ROOT && !dir.startsWith(APPS_ROOT + path.sep)) return null;
  return dir;
}

// BOM 기반 UTF-8/UTF-16 견고 디코딩(빌더 decodeToUtf8 계승).
function decodeToUtf8(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
    return buf.toString("utf8", 3);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe)
    return buf.toString("utf16le", 2);
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const le = Buffer.alloc(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      le[i - 2] = buf[i + 1];
      le[i - 1] = buf[i];
    }
    return le.toString("utf16le");
  }
  return buf.toString("utf8");
}

// 검증된 파일 목록 [{rel, content}] 을 버전 폴더에 기록(항상 UTF-8, no BOM).
// rel 은 fileGuard.validateFiles 로 이미 정화된 값이어야 안전. 재차 confine 로 이중 방어.
// 반환 { written:[rel], size, fileCount, checksum }.
export function writeBundle(appId, version, files) {
  const dir = versionDir(appId, version);
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  const written = [];
  let size = 0;
  for (const f of files) {
    const abs = confineToRoot(dir, f.rel);
    if (!abs) continue; // 이중 방어
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const content = String(f.content ?? "");
    fs.writeFileSync(abs, content, "utf8");
    size += Buffer.byteLength(content, "utf8");
    written.push(f.rel);
  }
  written.sort();
  return {
    written,
    size,
    fileCount: written.length,
    checksum: checksumOf(written, files),
  };
}

// 번들 무결성 체크섬 — 정렬된 (경로+내용) 해시. AI Works 가 pull 후 검증한다.
function checksumOf(sortedRels, files) {
  const h = crypto.createHash("sha256");
  const byRel = new Map(files.map((f) => [f.rel, String(f.content ?? "")]));
  for (const rel of sortedRels) {
    h.update(rel, "utf8");
    h.update("\0", "utf8");
    h.update(byRel.get(rel) ?? "", "utf8");
    h.update("\0", "utf8");
  }
  return "sha256:" + h.digest("hex");
}

// ── local 앱 다운로드 ZIP(불투명 블롭) ────────────────────
// 로컬 실행 앱의 실행 페이로드(bat·server.ts 등 포함)는 텍스트 번들로 풀지 않고
// download.zip 블롭으로 그대로 저장한다(파일가드 텍스트 화이트리스트/실행파일 차단 우회).
const MAX_DOWNLOAD_BYTES = 15_000_000; // 15MB — 그 이상은 source_url(GitHub/HF) 권장.

// base64 → download.zip 기록. 반환 { size, checksum } 또는 null(해석 실패·용량 초과).
export function writeDownloadBlob(appId, version, base64) {
  const dir = versionDir(appId, version);
  if (!dir) return null;
  let buf;
  try {
    buf = Buffer.from(String(base64 || ""), "base64");
  } catch {
    return null;
  }
  if (!buf.length || buf.length > MAX_DOWNLOAD_BYTES) return null;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "download.zip"), buf);
  const sha = crypto.createHash("sha256").update(buf).digest("hex");
  return { size: buf.length, checksum: "sha256:" + sha };
}

// download.zip 원본 바이트 읽기(다운로드 서빙). 없으면 null.
export function readDownloadBlob(appId, version) {
  const dir = versionDir(appId, version);
  if (!dir) return null;
  try {
    return fs.readFileSync(path.join(dir, "download.zip"));
  } catch {
    return null;
  }
}

export function hasDownloadBlob(appId, version) {
  const dir = versionDir(appId, version);
  if (!dir) return false;
  try {
    return fs.statSync(path.join(dir, "download.zip")).isFile();
  } catch {
    return false;
  }
}

// 번들 kind·entry 판별. dist/index.html 있으면 build, 아니면 index.html 단일.
export function detectKindEntry(appId, version) {
  const dir = versionDir(appId, version);
  if (!dir) return { kind: "single-html", entry: "index.html" };
  if (fs.existsSync(path.join(dir, "dist", "index.html")))
    return { kind: "build", entry: "dist/index.html" };
  return { kind: "single-html", entry: "index.html" };
}

// 버전 폴더의 단일 파일 텍스트 읽기(BOM 견고). 경로는 confine 로 강제.
export function readBundleText(appId, version, rel) {
  const dir = versionDir(appId, version);
  if (!dir) return null;
  const abs = confineToRoot(dir, rel);
  if (!abs) return null;
  try {
    return decodeToUtf8(fs.readFileSync(abs));
  } catch {
    return null;
  }
}

// 버전 폴더 파일 목록(상대경로+size). node_modules/.git 제외는 fileGuard 가 인입 때 이미 차단.
export function listBundle(appId, version) {
  const dir = versionDir(appId, version);
  if (!dir) return [];
  const out = [];
  const walk = (abs, depth) => {
    if (depth > 8) return;
    let entries = [];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const child = path.join(abs, e.name);
      if (e.isDirectory()) walk(child, depth + 1);
      else if (e.isFile()) {
        let sz = 0;
        try {
          sz = fs.statSync(child).size;
        } catch {
          /* 무시 */
        }
        out.push({ path: path.relative(dir, child).replace(/\\/g, "/"), size: sz });
      }
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

// 안전 삭제(빌더 safeRemove 계승): boundary 하위여야 하고 symlink/junction 이면 거부.
export function safeRemove(target, boundaryRoot) {
  let st;
  try {
    st = fs.lstatSync(target);
  } catch (e) {
    if (e && e.code === "ENOENT") return { ok: true, existed: false };
    return { ok: false, reason: e?.code || "lstat" };
  }
  if (st.isSymbolicLink()) return { ok: false, reason: "symlink" };
  let realTarget, realRoot;
  try {
    realTarget = fs.realpathSync(target);
    realRoot = fs.realpathSync(boundaryRoot);
  } catch (e) {
    return { ok: false, reason: e?.code || "realpath" };
  }
  if (realTarget === realRoot || !realTarget.startsWith(realRoot + path.sep))
    return { ok: false, reason: "outside" };
  try {
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true, existed: true };
  } catch (e) {
    return { ok: false, reason: e?.code || "rm" };
  }
}

// 버전 폴더 삭제(APPS_ROOT 하위 강제 + symlink 방어).
export function deleteVersion(appId, version) {
  const dir = versionDir(appId, version);
  if (!dir) return false;
  return safeRemove(dir, APPS_ROOT).ok;
}
// 앱 폴더 전체 삭제(전 버전).
export function deleteAppFiles(appId) {
  const dir = appRootDir(appId);
  if (!dir || dir === APPS_ROOT) return false;
  return safeRemove(dir, APPS_ROOT).ok;
}

export { APPS_ROOT, DATA_ROOT };
