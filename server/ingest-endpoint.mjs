// 그룹 A — 인입: 빌더 푸시(/api/ingest/push) + 수동 업로드(/api/ingest/upload).
// 둘 다 JSON 바디(멀티파트 미사용). 번들은 html · files[] · zipBase64 중 하나.
// 매니페스트/mcp 검증 → fileGuard 통과 → checksum → 디스크 기록 → 버전 review 삽입.
import yauzl from "yauzl";
import { Buffer } from "node:buffer";
import { readJson, sendJson } from "./http.mjs";
import { validateFiles, LIMITS, isAllowedLoose } from "./fileGuard.mjs";
import { writeBundle, detectKindEntry } from "./bundleStore.mjs";
import {
  parseManifestYaml,
  manifestToYaml,
  parseMcp,
  buildMcpDescriptor,
} from "./manifest.mjs";
import { upsertVersion, nextVersion } from "./registry.mjs";

// base64 ZIP → [{path, content}] (UTF-8 텍스트로 해제). 순수 JS yauzl(네이티브 빌드 없음).
// ⚠ 프로토타입: 텍스트 자산만 안전 round-trip. 바이너리 자산은 보장하지 않음(체크리스트 참고).
function unzipBase64(b64) {
  return new Promise((resolve, reject) => {
    let buf;
    try {
      buf = Buffer.from(b64, "base64");
    } catch {
      return reject(new Error("bad_base64"));
    }
    yauzl.fromBuffer(buf, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject(new Error("bad_zip"));
      const files = [];
      let count = 0;
      zip.on("entry", (entry) => {
        if (/\/$/.test(entry.fileName)) return zip.readEntry(); // 디렉터리 스킵
        if (++count > LIMITS.MAX_ZIP_ENTRIES) {
          zip.close();
          return reject(new Error("too_many_zip_entries"));
        }
        zip.openReadStream(entry, (e, stream) => {
          if (e || !stream) return zip.readEntry();
          const chunks = [];
          stream.on("data", (c) => chunks.push(c));
          stream.on("end", () => {
            files.push({
              path: entry.fileName,
              content: Buffer.concat(chunks).toString("utf8"),
            });
            zip.readEntry();
          });
          stream.on("error", () => zip.readEntry());
        });
      });
      zip.on("end", () => resolve(files));
      zip.on("error", () => reject(new Error("bad_zip")));
      zip.readEntry();
    });
  });
}

async function collectFiles(body) {
  if (typeof body.html === "string" && body.html.trim())
    return [{ path: "index.html", content: body.html }];
  if (Array.isArray(body.files) && body.files.length) return body.files;
  if (typeof body.zipBase64 === "string" && body.zipBase64)
    return await unzipBase64(body.zipBase64);
  return [];
}

async function handleIngest(req, res, source) {
  let body;
  try {
    body = await readJson(req);
  } catch (e) {
    return sendJson(res, e.message === "too_large" ? 413 : 400, {
      error: "invalid_request",
    });
  }

  // 1) 매니페스트 필수 + 파싱.
  if (typeof body.manifest !== "string" || !body.manifest.trim())
    return sendJson(res, 400, { error: "manifest_required" });
  const manifest = parseManifestYaml(body.manifest);
  if (!manifest.app_id || !manifest.name)
    return sendJson(res, 400, { error: "manifest_incomplete" });
  if (!/^[a-z0-9][a-z0-9-]*$/.test(manifest.app_id))
    return sendJson(res, 400, { error: "bad_app_id" });

  // 2) mcp descriptor(있으면 파싱, 없으면 매니페스트로 생성).
  const providedMcp = typeof body.mcp === "string" && body.mcp.trim();
  const mcp = providedMcp ? parseMcp(body.mcp, manifest) : buildMcpDescriptor(manifest);

  // 3) 번들 파일 수집.
  let bundleFiles;
  try {
    bundleFiles = await collectFiles(body);
  } catch (e) {
    return sendJson(res, 400, { error: "bundle_error", reason: e.message });
  }
  if (!bundleFiles.length)
    return sendJson(res, 400, { error: "empty_bundle" });

  // 4) 매니페스트/mcp/skill 을 번들에 포함(loose 이름은 allowlist).
  const manifestText = manifestToYaml(manifest);
  const all = [
    ...bundleFiles.filter((f) => {
      // 인입측이 넣은 매니페스트 파일명은 우리가 다시 생성하므로 중복 제거.
      const base = String(f.path || "").split("/").pop();
      return !["app.yaml", "app.mcp.json"].includes(base);
    }),
    { path: "app.yaml", content: manifestText },
    { path: "app.mcp.json", content: JSON.stringify(mcp, null, 2) },
  ];
  const hasSkill = typeof body.skill === "string" && body.skill.trim();
  if (hasSkill) all.push({ path: "SKILL.md", content: body.skill });

  // loose 단일 파일(루트 레벨)은 allowlist 로 한 번 더 거른다.
  const filtered = all.filter((f) => {
    const parts = String(f.path || "").split("/").filter(Boolean);
    if (parts.length === 1) return isAllowedLoose(parts[0]);
    return true; // 하위 경로는 validateFiles 가 세그먼트·확장자 검사
  });

  // 5) 검증·정규화.
  const { files, skipped } = validateFiles(filtered);
  const hasEntry = files.some(
    (f) => f.rel === "index.html" || f.rel === "dist/index.html"
  );
  if (!hasEntry)
    return sendJson(res, 400, { error: "no_entry", skipped });

  // 6) appId·version 결정.
  //    명시 version 우선 → (caller 가 mcp 를 직접 준 경우에만) mcp.version → 자동 증가(v1,v2…).
  //    우리가 mcp 를 생성한 경우엔 기본 "0.1.0" 이 새어들지 않게 자동 버전을 쓴다.
  const appId = manifest.app_id;
  const version =
    (typeof body.version === "string" && body.version.trim()) ||
    (providedMcp && /^v?\d/.test(String(mcp.version)) ? String(mcp.version) : "") ||
    nextVersion(appId);
  // 생성한 descriptor 의 version 을 앱 version 과 맞춰 저장(일관성).
  if (!providedMcp) mcp.version = version;

  // 7) 디스크 기록.
  const wrote = writeBundle(appId, version, files);
  if (!wrote) return sendJson(res, 400, { error: "write_failed" });
  const { kind, entry } = detectKindEntry(appId, version);

  // 8) 인덱스 삽입(기본 review, draft 요청 시 draft).
  const status = body.draft ? "draft" : "review";
  const rec = upsertVersion({
    appId,
    version,
    kind,
    entry,
    size: wrote.size,
    fileCount: wrote.fileCount,
    checksum: wrote.checksum,
    hasSkill: !!hasSkill,
    manifest,
    mcp,
    source,
    desc: typeof body.desc === "string" ? body.desc : "",
    tags: Array.isArray(body.tags) ? body.tags.map(String) : [],
    status,
  });

  return sendJson(res, 201, {
    appId,
    version,
    status: rec.status,
    kind,
    checksum: wrote.checksum,
    skipped,
  });
}

export function handleIngestPush(req, res) {
  return handleIngest(req, res, "push");
}
export function handleIngestUpload(req, res) {
  return handleIngest(req, res, "upload");
}
