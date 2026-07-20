// 번들 파일 통제(빌더 server/fileGuard.mjs + appFile.mjs 가드 계승·확장).
// 인입(push/upload)으로 들어오는 모든 파일 경로·확장자·개수·용량을 서버에서 강제한다.
// UI 뿐 아니라 직접 API 호출도 여기서 막힌다.
import path from "node:path";
import { Buffer } from "node:buffer";

// loose 매니페스트 파일 allowlist(단일 HTML 인입·업로드 시).
//  README.md 는 local 앱 메타(설명) 겸용으로 허용(텍스트, 실행 위험 없음).
export const ALLOWED_LOOSE = new Set([
  "index.html",
  "app.yaml",
  "app.mcp.json",
  "SKILL.md",
  "README.md",
]);

// 실행 파일류 차단(이중 안전) — 빌더 DENY_EXT 계승.
const DENY_EXT = /\.(exe|bat|cmd|ps1|psm1|com|msi|scr|vbs|sh|dll|jar|app)$/i;

// 빌드 산출물·의존성·VCS 는 인입 파일로 받지 않는다(빌드/서버가 생성).
const BLOCK_SEG = new Set(["node_modules", ".git", ".workspace"]);

// 인입 상한(빌더 appFile.mjs 계승) — 프로토타입 가드.
export const LIMITS = {
  MAX_FILES: 200, // 빌드형 dist 포함 여유
  MAX_ONE_BYTES: 2_000_000, // 파일 1개 2MB
  MAX_TOTAL_BYTES: 12_000_000, // 합계 12MB
  MAX_DEPTH: 8, // 경로 깊이
  MAX_ZIP_ENTRIES: 400, // zip 엔트리 개수(zip-bomb 방어)
};

// 번들 하위의 상대경로를 안전한 형태로 정규화한다.
// traversal(.., 절대경로)·이상 확장자·차단 세그먼트·깊이 초과는 null.
// (빌더 appFilePath / safeExportRelPath 를 합친 형태 — 대소문자 우회까지 방어)
export function safeRelPath(rel) {
  if (typeof rel !== "string" || !rel) return null;
  const norm = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  const segs = norm.split("/").filter(Boolean);
  if (segs.length === 0 || segs.length > LIMITS.MAX_DEPTH) return null;
  for (const s of segs) {
    if (s === "." || s === "..") return null;
    // 소문자 비교 — Windows 대소문자 무시 FS 우회(NODE_MODULES/·.GIT/) 차단.
    if (BLOCK_SEG.has(s.toLowerCase())) return null;
    if (!/^[\w. -]+$/.test(s)) return null; // 세그먼트 문자 화이트리스트
  }
  if (DENY_EXT.test(segs[segs.length - 1])) return null;
  return segs.join("/");
}

// zip-slip 최종 방어: root 아래로만 해석되는 절대경로. 벗어나면 null.
export function confineToRoot(root, rel) {
  const safe = safeRelPath(rel);
  if (!safe) return null;
  const abs = path.resolve(root, safe);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

// loose 파일명(단일 인입) 검사 — basename 기준.
export function isAllowedLoose(base) {
  if (!base || base === "." || base === "..") return false;
  if (DENY_EXT.test(base)) return false;
  return ALLOWED_LOOSE.has(base);
}

// 파일 목록 [{path, content}] 을 검증·정규화한다. 상한 초과·이상 경로는 skipped.
// 반환 { files:[{rel, content, bytes}], skipped:[{path,reason}], totalBytes }.
export function validateFiles(list) {
  const files = [];
  const skipped = [];
  let totalBytes = 0;
  for (const f of Array.isArray(list) ? list : []) {
    if (files.length >= LIMITS.MAX_FILES) {
      skipped.push({ path: f?.path, reason: "too_many_files" });
      continue;
    }
    const rel = safeRelPath(f?.path);
    if (!rel) {
      skipped.push({ path: f?.path, reason: "unsafe_path" });
      continue;
    }
    const content = String(f?.content ?? "");
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > LIMITS.MAX_ONE_BYTES) {
      skipped.push({ path: f.path, reason: "file_too_large" });
      continue;
    }
    if (totalBytes + bytes > LIMITS.MAX_TOTAL_BYTES) {
      skipped.push({ path: f.path, reason: "total_too_large" });
      continue;
    }
    totalBytes += bytes;
    files.push({ rel, content, bytes });
  }
  return { files, skipped, totalBytes };
}
