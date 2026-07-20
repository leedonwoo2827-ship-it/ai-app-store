// 그룹 A — 인입: 빌더 푸시(/api/ingest/push) + 수동 업로드(/api/ingest/upload).
// (GitHub 인입은 github-endpoint.mjs 가 ingestCore 를 재사용.)
// 번들은 html · files[] · zipBase64 중 하나(JSON 바디, 멀티파트 미사용).
// 매니페스트는 (1) 번들 안 app.yaml 우선(빌더 ZIP 핸드오프) → (2) body.manifest → 없으면 에러.
// creator 는 로그인 사용자(req.user)로 자동 기록(마이페이지 소유권).
import yauzl from "yauzl";
import { Buffer } from "node:buffer";
import { readJson, sendJson } from "./http.mjs";
import { validateFiles, LIMITS, isAllowedLoose } from "./fileGuard.mjs";
import { writeBundle, detectKindEntry } from "./bundleStore.mjs";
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
  if (!bundleFiles.length) return { status: 400, body: { error: "empty_bundle" } };

  // 1) 매니페스트: 번들 app.yaml 우선 → opts.manifestText.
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

async function handleIngest(req, res, source) {
  let body;
  try {
    body = await readJson(req);
  } catch (e) {
    return sendJson(res, e.message === "too_large" ? 413 : 400, { error: "invalid_request" });
  }
  let bundleFiles;
  try {
    bundleFiles = await collectFiles(body);
  } catch (e) {
    return sendJson(res, 400, { error: "bundle_error", reason: e.message });
  }
  const r = await ingestCore({
    bundleFiles,
    manifestText: typeof body.manifest === "string" ? body.manifest : null,
    mcpText: typeof body.mcp === "string" ? body.mcp : null,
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
