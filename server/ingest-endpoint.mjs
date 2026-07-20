// 그룹 A — 인입: 빌더 푸시(/api/ingest/push) + 수동 업로드(/api/ingest/upload).
// (GitHub 인입은 github-endpoint.mjs 가 ingestCore 를 재사용.)
// 번들은 html · files[] · zipBase64 중 하나(JSON 바디, 멀티파트 미사용).
// 매니페스트는 (1) 번들 안 app.yaml 우선(빌더 ZIP 핸드오프) → (2) body.manifest → 없으면 에러.
// creator 는 로그인 사용자(req.user)로 자동 기록(마이페이지 소유권).
import yauzl from "yauzl";
import { Buffer } from "node:buffer";
import { readJson, sendJson } from "./http.mjs";
import { validateFiles, LIMITS, isAllowedLoose } from "./fileGuard.mjs";
import { writeBundle, detectKindEntry, writeDownloadBlob } from "./bundleStore.mjs";
import { parseManifestYaml, manifestToYaml, parseMcp, buildMcpDescriptor } from "./manifest.mjs";
import { upsertVersion, nextVersion } from "./registry.mjs";

// base64 ZIP → [{path, content}] (UTF-8 텍스트). 순수 JS yauzl(네이티브 빌드 없음).
// stripTop: true 면 최상위 폴더 1겹 제거(GitHub codeload zip 은 {repo}-{branch}/ 로 감쌈).
export function unzipBuffer(buf, { stripTop = false } = {}) {
  return new Promise((resolve, reject) => {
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
            let name = entry.fileName;
            if (stripTop) name = name.replace(/^[^/]+\//, ""); // 최상위 폴더 제거
            if (name) files.push({ path: name, content: Buffer.concat(chunks).toString("utf8") });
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

function unzipBase64(b64) {
  let buf;
  try {
    buf = Buffer.from(b64, "base64");
  } catch {
    return Promise.reject(new Error("bad_base64"));
  }
  return unzipBuffer(buf);
}

async function collectFiles(body) {
  if (typeof body.html === "string" && body.html.trim())
    return [{ path: "index.html", content: body.html }];
  if (Array.isArray(body.files) && body.files.length) return body.files;
  if (typeof body.zipBase64 === "string" && body.zipBase64) return await unzipBase64(body.zipBase64);
  return [];
}

// 번들 파일에서 app.yaml / app.mcp.json 텍스트 추출(basename 기준).
function findInBundle(files, base) {
  const f = files.find((x) => String(x.path || "").split("/").pop() === base);
  return f ? String(f.content ?? "") : null;
}

// 인입 코어 — upload/push/github 공용. 반환 {status, body}.
// opts: { bundleFiles, manifestText?, mcpText?, skill?, desc?, tags?, draft?, version?, source, sourceUrl?, creator? }
export async function ingestCore(opts) {
  const bundleFiles = opts.bundleFiles || [];

  // 1) 매니페스트: 번들 app.yaml 우선 → opts.manifestText. (local 은 번들이 없을 수 있음)
  const manText = findInBundle(bundleFiles, "app.yaml") || opts.manifestText;
  if (!manText || !manText.trim()) return { status: 400, body: { error: "manifest_required" } };
  const manifest = parseManifestYaml(manText);
  if (!manifest.app_id || !manifest.name) return { status: 400, body: { error: "manifest_incomplete" } };
  if (!/^[a-z0-9][a-z0-9-]*$/.test(manifest.app_id)) return { status: 400, body: { error: "bad_app_id" } };
  // creator = 로그인 사용자(소유권). 없으면 매니페스트 값 유지.
  if (opts.creator) manifest.creator = opts.creator;

  // 2) mcp descriptor: 번들 app.mcp.json → opts.mcpText → 생성.
  const mcpText = findInBundle(bundleFiles, "app.mcp.json") || opts.mcpText;
  const providedMcp = mcpText && mcpText.trim();
  const mcp = providedMcp ? parseMcp(mcpText, manifest) : buildMcpDescriptor(manifest);

  // 2.5) 로컬 실행 앱 — 스토어는 실행 안 함. 메타 + 불투명 다운로드 ZIP 저장.
  //  local ZIP 업로드(forceLocal)면 매니페스트에 runtime 이 없어도 로컬로 취급/보정.
  if (manifest.runtime === "local" || manifest.runtime === "hosted" || opts.forceLocal) {
    if (!manifest.runtime) manifest.runtime = "local";
    return ingestLocal({ opts, manifest, mcp, bundleFiles, providedMcp });
  }

  // (이하 정적/빌드형) 번들이 반드시 있어야 함.
  if (!bundleFiles.length) return { status: 400, body: { error: "empty_bundle" } };

  // 3) 매니페스트/mcp/skill 을 표준 파일로 재기록(인입측 값 중복 제거).
  const skill = findInBundle(bundleFiles, "SKILL.md") || (typeof opts.skill === "string" ? opts.skill : null);
  const passthrough = bundleFiles.filter((f) => {
    const base = String(f.path || "").split("/").pop();
    return !["app.yaml", "app.mcp.json", "SKILL.md"].includes(base);
  });
  const all = [
    ...passthrough,
    { path: "app.yaml", content: manifestToYaml(manifest) },
    { path: "app.mcp.json", content: JSON.stringify(mcp, null, 2) },
  ];
  if (skill && skill.trim()) all.push({ path: "SKILL.md", content: skill });

  // loose 루트 파일은 allowlist 로 한 번 더 거른다.
  const filtered = all.filter((f) => {
    const parts = String(f.path || "").split("/").filter(Boolean);
    if (parts.length === 1) return isAllowedLoose(parts[0]);
    return true;
  });

  const { files, skipped } = validateFiles(filtered);
  const hasEntry = files.some((f) => f.rel === "index.html" || f.rel === "dist/index.html");
  if (!hasEntry) return { status: 400, body: { error: "no_entry", skipped } };

  const appId = manifest.app_id;
  const version =
    (typeof opts.version === "string" && opts.version.trim()) ||
    (providedMcp && /^v?\d/.test(String(mcp.version)) ? String(mcp.version) : "") ||
    nextVersion(appId);
  if (!providedMcp) mcp.version = version;

  const wrote = writeBundle(appId, version, files);
  if (!wrote) return { status: 400, body: { error: "write_failed" } };
  const { kind, entry } = detectKindEntry(appId, version);

  const rec = upsertVersion({
    appId, version, kind, entry,
    size: wrote.size, fileCount: wrote.fileCount, checksum: wrote.checksum,
    hasSkill: !!(skill && skill.trim()), manifest, mcp,
    source: opts.source, sourceUrl: opts.sourceUrl,
    desc: typeof opts.desc === "string" ? opts.desc : "",
    tags: Array.isArray(opts.tags) ? opts.tags.map(String) : [],
    status: opts.draft ? "draft" : "review",
  });
  return { status: 201, body: { appId, version, status: rec.status, kind, checksum: wrote.checksum, skipped } };
}

// 로컬 실행 앱 인입 — 스토어는 실행하지 않는다.
//  · 텍스트 메타(app.yaml/app.mcp.json/README/SKILL)만 표준 저장.
//  · 실행 페이로드는 downloadZipBase64(불투명 ZIP 블롭)로 저장하거나 source_url 로 대체.
//  · index.html 엔트리 요구를 면제한다.
function ingestLocal({ opts, manifest, mcp, bundleFiles, providedMcp }) {
  const hasBlob =
    typeof opts.downloadZipBase64 === "string" && opts.downloadZipBase64.trim();
  if (!hasBlob && !manifest.source_url)
    return {
      status: 400,
      body: {
        error: "local_no_payload",
        message: "로컬앱은 downloadZipBase64(패키지 ZIP) 또는 매니페스트의 source_url 이 필요합니다.",
      },
    };

  const appId = manifest.app_id;
  const version =
    (typeof opts.version === "string" && opts.version.trim()) ||
    (providedMcp && /^v?\d/.test(String(mcp.version)) ? String(mcp.version) : "") ||
    nextVersion(appId);
  if (!providedMcp) mcp.version = version;

  // 메타 텍스트 파일(모두 loose allowlist 통과 — 실행파일/서버소스는 여기 없음).
  const skill = findInBundle(bundleFiles, "SKILL.md") || (typeof opts.skill === "string" ? opts.skill : null);
  const readme = findInBundle(bundleFiles, "README.md");
  const metaFiles = [
    { path: "app.yaml", content: manifestToYaml(manifest) },
    { path: "app.mcp.json", content: JSON.stringify(mcp, null, 2) },
  ];
  if (readme && readme.trim()) metaFiles.push({ path: "README.md", content: readme });
  if (skill && skill.trim()) metaFiles.push({ path: "SKILL.md", content: skill });

  const { files } = validateFiles(metaFiles);
  const wrote = writeBundle(appId, version, files);
  if (!wrote) return { status: 400, body: { error: "write_failed" } };

  // 실행 페이로드 ZIP(불투명 블롭). 체크섬은 블롭 기준(무결성) — 없으면 메타 체크섬.
  let blob = null;
  if (hasBlob) {
    blob = writeDownloadBlob(appId, version, opts.downloadZipBase64);
    // 블롭 실패(용량 초과 등): source_url 이 있으면 링크 배포로 폴백, 없으면 에러.
    if (!blob && !manifest.source_url)
      return {
        status: 400,
        body: { error: "bad_download", message: "다운로드 ZIP(base64) 해석 실패 또는 용량 초과(최대 15MB). source_url 로 배포하세요." },
      };
  }
  const checksum = blob ? blob.checksum : wrote.checksum;

  const rec = upsertVersion({
    appId,
    version,
    kind: "local",
    entry: manifest.run?.start || "",
    size: (blob ? blob.size : 0) + wrote.size,
    fileCount: wrote.fileCount,
    checksum,
    hasSkill: !!(skill && skill.trim()),
    hasDownload: !!blob,
    manifest,
    mcp,
    source: opts.source,
    sourceUrl: opts.sourceUrl || manifest.source_url,
    desc: typeof opts.desc === "string" ? opts.desc : "",
    tags: Array.isArray(opts.tags) ? opts.tags.map(String) : [],
    status: opts.draft ? "draft" : "review",
  });
  return {
    status: 201,
    body: { appId, version, status: rec.status, kind: "local", checksum, hasDownload: !!blob },
  };
}

async function handleIngest(req, res, source) {
  let body;
  try {
    // local 다운로드 ZIP(base64)까지 담을 수 있도록 상한 상향(15MB 블롭 ≈ 20MB base64).
    body = await readJson(req, 25_000_000);
  } catch (e) {
    return sendJson(res, e.message === "too_large" ? 413 : 400, { error: "invalid_request" });
  }
  let bundleFiles;
  try {
    bundleFiles = await collectFiles(body);
  } catch (e) {
    return sendJson(res, 400, { error: "bundle_error", reason: e.message });
  }

  // local 패키지 업로드: 사용자는 ZIP 하나 + 설명만 올린다.
  //  → ZIP 안의 app.yaml/app.mcp.json/README 를 꺼내 매니페스트로 쓰고(별도 폼 불필요),
  //    ZIP 자체는 downloadZipBase64 로 넘겨 불투명 다운로드 블롭으로 보관한다.
  const hasLocalZip = typeof body.downloadZipBase64 === "string" && body.downloadZipBase64.trim();
  if (hasLocalZip) {
    try {
      const inner = await unzipBase64(body.downloadZipBase64);
      const META = new Set(["app.yaml", "app.mcp.json", "README.md", "SKILL.md"]);
      const meta = inner.filter((f) => META.has(String(f.path || "").split("/").pop()));
      if (meta.length) bundleFiles = meta; // ZIP 내부 메타가 폼/명시값보다 우선
    } catch {
      /* ZIP 해석 실패 시 body.manifest 로 폴백 */
    }
  }

  const r = await ingestCore({
    bundleFiles,
    manifestText: typeof body.manifest === "string" ? body.manifest : null,
    mcpText: typeof body.mcp === "string" ? body.mcp : null,
    downloadZipBase64: hasLocalZip ? body.downloadZipBase64 : null,
    forceLocal: !!hasLocalZip, // local ZIP 업로드는 항상 로컬 실행 앱으로 취급
    skill: body.skill,
    desc: body.desc,
    tags: body.tags,
    draft: body.draft,
    version: body.version,
    source,
    creator: req.user?.id,
  });
  return sendJson(res, r.status, r.body);
}

export function handleIngestPush(req, res) {
  return handleIngest(req, res, "push");
}
export function handleIngestUpload(req, res) {
  return handleIngest(req, res, "upload");
}
