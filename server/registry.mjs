// 스토어 인덱스(카탈로그 레코드)의 단일 출처 — JSON 파일 영속.
// 앱(StoreApp)·버전(AppVersion) 상태·집계를 관리하고, 라이프사이클 전이를 강제한다.
// 빌더 src/lib/appStore.ts 의 TRANSITIONS 상태머신을 그대로 계승하되,
// status 를 "버전"에 두어 실 스토어에 필요한 버전 관리를 얹었다.
//
// 저장: .store-data/registry.json (원자적 쓰기: temp → renameSync).
// 동시성: 단일 Node 프로세스 + 동기 read/modify/write → 인메모리 상태가 항상 정합.
// 나중에 이 파일을 better-sqlite3/Postgres 로 교체하면 인터페이스는 유지된다(Registry 시임).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_ROOT, ensureDataRoot } from "./bundleStore.mjs";

const REG_PATH = path.resolve(DATA_ROOT, "registry.json");

// 허용 상태 전이(빌더 계승). 정방향 + 관리자 역방향(되돌리기). 그 외 임의 전이 거부.
//  정방향: draft→review→approved→published / review→rejected
//  역방향: published→approved(게시 내림) / approved→review(승인 취소)
export const TRANSITIONS = {
  draft: ["review"],
  review: ["approved", "rejected"],
  approved: ["published", "review"],
  published: ["approved"],
  rejected: [],
};

let state = null; // { apps: [], versions: [], coordinates: [], requests: [] }

function load() {
  if (state) return state;
  ensureDataRoot();
  try {
    const raw = fs.readFileSync(REG_PATH, "utf8");
    const parsed = JSON.parse(raw);
    state = {
      apps: Array.isArray(parsed.apps) ? parsed.apps : [],
      versions: Array.isArray(parsed.versions) ? parsed.versions : [],
      coordinates: Array.isArray(parsed.coordinates) ? parsed.coordinates : [],
      requests: Array.isArray(parsed.requests) ? parsed.requests : [],
    };
  } catch {
    state = { apps: [], versions: [], coordinates: [], requests: [] };
  }
  return state;
}

function save() {
  ensureDataRoot();
  const tmp = REG_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, REG_PATH); // 원자적 교체
}

// ── 조회 ────────────────────────────────────────────────
export function getApp(appId) {
  return load().apps.find((a) => a.appId === appId) || null;
}
export function listApps() {
  return load().apps.slice();
}
export function getVersion(appId, version) {
  return (
    load().versions.find((v) => v.appId === appId && v.version === version) ||
    null
  );
}
export function listVersions(appId) {
  return load()
    .versions.filter((v) => v.appId === appId)
    .sort((a, b) => b.submittedAt - a.submittedAt);
}

// 다음 자동 버전(v1, v2 …). 명시 version 이 없을 때만 사용.
export function nextVersion(appId) {
  const nums = load()
    .versions.filter((v) => v.appId === appId)
    .map((v) => {
      const m = /^v(\d+)$/.exec(v.version);
      return m ? Number(m[1]) : 0;
    });
  return "v" + ((nums.length ? Math.max(...nums) : 0) + 1);
}

// ── 인입: 앱 upsert + 새 버전 삽입 ──────────────────────
// meta: { appId, version, kind, entry, size, fileCount, checksum, hasSkill,
//         manifest, mcp, source, desc, tags, status }
export function upsertVersion(meta) {
  const s = load();
  const now = Date.now();
  let app = s.apps.find((a) => a.appId === meta.appId);
  if (!app) {
    app = {
      appId: meta.appId,
      name: meta.manifest.name,
      creator: meta.manifest.creator,
      division: meta.manifest.division,
      access: meta.manifest.access,
      category: meta.manifest.category,
      desc: meta.desc || "",
      tags: meta.tags || [],
      installs: 0,
      currentVersion: null,
      createdAt: now,
      updatedAt: now,
    };
    s.apps.push(app);
  } else {
    // 최신 인입의 메타로 앱 표시 정보 갱신(게시 전 미리 반영은 안 함 — 이름/설명만).
    app.name = meta.manifest.name;
    app.creator = meta.manifest.creator;
    app.division = meta.manifest.division;
    app.access = meta.manifest.access;
    app.category = meta.manifest.category;
    if (meta.desc) app.desc = meta.desc;
    if (meta.tags?.length) app.tags = meta.tags;
    app.updatedAt = now;
  }

  // 같은 (appId, version) 이 있으면 교체(재인입).
  const existingIdx = s.versions.findIndex(
    (v) => v.appId === meta.appId && v.version === meta.version
  );
  const record = {
    appId: meta.appId,
    version: meta.version,
    status: meta.status || "review",
    kind: meta.kind,
    manifest: meta.manifest,
    mcp: meta.mcp,
    hasSkill: !!meta.hasSkill,
    hasDownload: !!meta.hasDownload,
    entry: meta.entry,
    size: meta.size,
    fileCount: meta.fileCount,
    checksum: meta.checksum,
    source: meta.source,
    sourceUrl: meta.sourceUrl,
    submittedAt: now,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    record.submittedAt = s.versions[existingIdx].submittedAt; // 최초 제출 시각 보존
    s.versions[existingIdx] = record;
  } else {
    s.versions.push(record);
  }
  save();
  return record;
}

// ── 라이프사이클 전이(TRANSITIONS 강제) ─────────────────
// 반환 { ok, error?, from?, to?, coordinateId? }. actor = 전이를 실행한 관리자 id(좌표 issuedBy).
export function transition(appId, version, to, reason, actor) {
  const s = load();
  const v = s.versions.find((x) => x.appId === appId && x.version === version);
  if (!v) return { ok: false, error: "not_found" };
  if (!TRANSITIONS[v.status]?.includes(to))
    return { ok: false, error: "illegal_transition", from: v.status, to };

  const from = v.status;
  v.status = to;
  v.updatedAt = Date.now();
  if (to === "rejected") v.reason = reason || "";

  let coordinateId = null;
  const app = s.apps.find((a) => a.appId === appId);
  if (app) {
    if (to === "published") {
      app.currentVersion = version; // 게시 → 현재 버전 포인터
      app.updatedAt = Date.now();
      // ★ 승인(게시) 훅 — 로컬 실행 앱만 AI Works 배포 좌표 생성(openship Link).
      //   정적/빌드형은 샌드박스 실행이라 "원파일 다운로드" 좌표가 필요 없다.
      if (v.kind === "local") coordinateId = mintCoordinate(appId, version, actor).coordinateId;
    } else if (from === "published" && app.currentVersion === version) {
      // 게시 내림 → 다른 게시 버전으로 repoint, 없으면 null.
      const other = s.versions
        .filter(
          (x) =>
            x.appId === appId &&
            x.version !== version &&
            x.status === "published"
        )
        .sort((a, b) => b.submittedAt - a.submittedAt)[0];
      app.currentVersion = other ? other.version : null;
      app.updatedAt = Date.now();
    }
  }
  // 게시가 아닌 상태로 가면(게시 내림/반려 등) 해당 버전의 활성 좌표 폐기(openship ApiKey revoke).
  if (to !== "published") revokeCoordinates(appId, version);
  save();
  return { ok: true, from, to, coordinateId };
}

// ── 좌표(Coordinate) — 승인 시 생성되는 AI Works 배포 좌표(openship Link+ApiKey). ──
// mint: 같은 (appId,version)의 활성 좌표가 있으면 재사용(idempotent), 없으면 새로 발급.
// caller(transition)가 save() 를 책임진다.
export function mintCoordinate(appId, version, issuedBy) {
  const s = load();
  const existing = s.coordinates.find(
    (c) => c.appId === appId && c.version === version && c.status === "active"
  );
  if (existing) return existing;
  const v = s.versions.find((x) => x.appId === appId && x.version === version);
  const coord = {
    coordinateId: crypto.randomUUID(),
    appId,
    version,
    channel: "ai-works",
    access: v?.manifest?.access || "department",
    division: v?.manifest?.division || "",
    fileRef: { type: "hosted" }, // 이번 범위: 스토어 호스팅 ZIP. external(관리서버)은 후일.
    checksum: v?.checksum || "",
    status: "active",
    issuedAt: Date.now(),
    issuedBy: issuedBy || "system",
  };
  s.coordinates.push(coord);
  return coord;
}

// 해당 (appId,version)의 활성 좌표 폐기(status→revoked). caller 가 save().
export function revokeCoordinates(appId, version) {
  const s = load();
  let n = 0;
  for (const c of s.coordinates) {
    if (c.appId === appId && c.version === version && c.status === "active") {
      c.status = "revoked";
      n++;
    }
  }
  return n;
}

export function getCoordinate(coordinateId) {
  return load().coordinates.find((c) => c.coordinateId === coordinateId) || null;
}
export function listCoordinates() {
  return load().coordinates.slice();
}
// 다운로드 성공 시 사용 시각 기록(openship ApiKey lastUsedAt).
export function touchCoordinate(coordinateId) {
  const c = getCoordinate(coordinateId);
  if (!c) return;
  c.lastUsedAt = Date.now();
  save();
}

// 설치 카운터 +1(데모).
export function install(appId) {
  const app = getApp(appId);
  if (!app) return null;
  app.installs += 1;
  app.updatedAt = Date.now();
  save();
  return app.installs;
}

// ── 삭제 ────────────────────────────────────────────────
export function removeVersion(appId, version) {
  const s = load();
  s.versions = s.versions.filter(
    (v) => !(v.appId === appId && v.version === version)
  );
  const app = s.apps.find((a) => a.appId === appId);
  if (app && app.currentVersion === version) {
    const other = s.versions
      .filter((x) => x.appId === appId && x.status === "published")
      .sort((a, b) => b.submittedAt - a.submittedAt)[0];
    app.currentVersion = other ? other.version : null;
  }
  // 삭제된 버전의 좌표 제거.
  s.coordinates = s.coordinates.filter(
    (c) => !(c.appId === appId && c.version === version)
  );
  // 남은 버전이 없으면 앱도 제거.
  if (!s.versions.some((v) => v.appId === appId))
    s.apps = s.apps.filter((a) => a.appId !== appId);
  save();
}
export function removeApp(appId) {
  const s = load();
  s.versions = s.versions.filter((v) => v.appId !== appId);
  s.apps = s.apps.filter((a) => a.appId !== appId);
  s.coordinates = s.coordinates.filter((c) => c.appId !== appId);
  s.requests = s.requests.filter((r) => r.appId !== appId);
  save();
}

// ── 파생 뷰 ─────────────────────────────────────────────
// 게시된 앱의 "현재 버전"만 카드로. filters: {division, category, q, sort}.
export function buildCatalog(filters = {}) {
  const s = load();
  let cards = s.apps
    .filter((a) => a.currentVersion)
    .map((a) => {
      const v = s.versions.find(
        (x) => x.appId === a.appId && x.version === a.currentVersion
      );
      if (!v) return null;
      return {
        appId: a.appId,
        name: a.name,
        creator: a.creator,
        division: a.division,
        access: a.access,
        category: a.category,
        desc: a.desc,
        tags: a.tags,
        installs: a.installs,
        version: v.version,
        kind: v.kind,
        runtime: v.manifest.runtime,
        hasSkill: v.hasSkill,
        _updatedAt: a.updatedAt,
      };
    })
    .filter(Boolean);

  if (filters.division && filters.division !== "전체")
    cards = cards.filter((c) => c.division === filters.division);
  if (filters.category)
    cards = cards.filter((c) => c.category === filters.category);
  if (filters.q) {
    const q = String(filters.q).toLowerCase();
    cards = cards.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.desc.toLowerCase().includes(q) ||
        c.creator.toLowerCase().includes(q) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }
  const sort = filters.sort || "installs";
  cards.sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "recent") return b._updatedAt - a._updatedAt;
    return b.installs - a.installs; // installs 기본
  });
  cards.forEach((c) => delete c._updatedAt);
  return cards;
}

// AI Works 소비 계약: 게시된 현재 버전들의 안정 인덱스.
export function buildRegistryIndex(baseApi = "") {
  const s = load();
  const apps = s.apps
    .filter((a) => a.currentVersion)
    .map((a) => {
      const v = s.versions.find(
        (x) => x.appId === a.appId && x.version === a.currentVersion
      );
      if (!v) return null;
      const q = `?version=${encodeURIComponent(v.version)}`;
      const isLocal = v.kind === "local";
      // 이 게시 버전의 활성 좌표(승인 시 생성). AI Works 는 이 좌표로 원파일을 받는다.
      const coord = s.coordinates.find(
        (c) => c.appId === a.appId && c.version === v.version && c.status === "active"
      );
      return {
        appId: a.appId,
        name: a.name,
        version: v.version,
        kind: v.kind,
        access: a.access,
        division: a.division,
        creator: a.creator,
        mcp_allow: v.manifest.mcp_allow || [],
        rag_scope: v.manifest.rag_scope || [],
        entry: v.entry,
        checksum: v.checksum,
        manifestUrl: `${baseApi}/api/apps/${a.appId}/manifest${q}`,
        mcpUrl: `${baseApi}/api/apps/${a.appId}/mcp${q}`,
        bundleUrl: `${baseApi}/api/apps/${a.appId}/bundle${q}`,
        installs: a.installs,
        // ── 좌표: 권한 확인→단기 다운로드 토큰 발급 경로 ──
        coordinateId: coord ? coord.coordinateId : null,
        resolveUrl: coord ? `${baseApi}/api/coordinates/${coord.coordinateId}/resolve` : null,
        // ── local 앱: 실행·다운로드 정보(사용자 PC에서 실행) ──
        ...(isLocal
          ? {
              runtime: v.manifest.runtime || "local",
              run: v.manifest.run || null,
              requires_key: v.manifest.requires_key || [],
              models: v.manifest.models || [],
              source_url: v.manifest.source_url || null,
              downloadUrl: v.hasDownload
                ? `${baseApi}/api/apps/${a.appId}/download${q}`
                : null,
            }
          : {}),
      };
    })
    .filter(Boolean);
  return { schema: "ubion-app-registry/v0", generatedAt: Date.now(), apps };
}

// 관리자 콘솔 큐: 상태별 버전 목록(+앱 표시정보 조인).
export function queue() {
  const s = load();
  const byId = new Map(s.apps.map((a) => [a.appId, a]));
  const rows = s.versions.map((v) => {
    const a = byId.get(v.appId);
    return {
      appId: v.appId,
      version: v.version,
      name: a?.name || v.manifest.name,
      creator: a?.creator || v.manifest.creator,
      division: a?.division || v.manifest.division,
      access: a?.access || v.manifest.access,
      status: v.status,
      kind: v.kind,
      reason: v.reason,
      submittedAt: v.submittedAt,
      isCurrent: a?.currentVersion === v.version,
    };
  });
  return {
    review: rows.filter((r) => r.status === "review"),
    approved: rows.filter((r) => r.status === "approved"),
    published: rows.filter((r) => r.status === "published"),
    rejected: rows.filter((r) => r.status === "rejected"),
    draft: rows.filter((r) => r.status === "draft"),
  };
}

// 마이페이지: creator(로그인 아이디)의 앱 + 각 앱의 버전 상태 요약.
export function listByCreator(creator) {
  const s = load();
  return s.apps
    .filter((a) => a.creator === creator)
    .map((a) => ({
      appId: a.appId,
      name: a.name,
      division: a.division,
      access: a.access,
      desc: a.desc,
      installs: a.installs,
      currentVersion: a.currentVersion,
      updatedAt: a.updatedAt,
      versions: s.versions
        .filter((v) => v.appId === a.appId)
        .sort((x, y) => y.submittedAt - x.submittedAt)
        .map((v) => ({ version: v.version, status: v.status, kind: v.kind, submittedAt: v.submittedAt, reason: v.reason })),
    }))
    .sort((x, y) => y.updatedAt - x.updatedAt);
}

// 앱 상세: 앱 + 버전 목록.
export function appDetail(appId) {
  const app = getApp(appId);
  if (!app) return null;
  return { app, versions: listVersions(appId) };
}

// ── 앱 신청(사용자별 사용 요청) — 신청→관리자 승인→URL 부여 ──
//   requests: [{ appId, uid, status: "pending"|"approved"|"rejected", requestedAt, decidedBy?, decidedAt? }]
export function requestAccess(appId, uid) {
  const s = load();
  let r = s.requests.find((x) => x.appId === appId && x.uid === uid);
  if (r) {
    // 거절된 건 재신청 시 다시 pending 으로.
    if (r.status === "rejected") { r.status = "pending"; r.requestedAt = Date.now(); r.decidedBy = undefined; r.decidedAt = undefined; save(); }
    return r;
  }
  r = { appId, uid, status: "pending", requestedAt: Date.now() };
  s.requests.push(r);
  save();
  return r;
}
// 사용자의 앱 접근 상태: "none" | "pending" | "approved" | "rejected".
export function getAccessStatus(appId, uid) {
  const r = load().requests.find((x) => x.appId === appId && x.uid === uid);
  return r ? r.status : "none";
}
// 관리자 결정: decision = "approved" | "rejected".
export function decideAccess(appId, uid, decision, decidedBy) {
  const s = load();
  const r = s.requests.find((x) => x.appId === appId && x.uid === uid);
  if (!r) return { ok: false, error: "not_found" };
  r.status = decision === "approved" ? "approved" : "rejected";
  r.decidedBy = decidedBy || "";
  r.decidedAt = Date.now();
  save();
  return { ok: true, status: r.status };
}
// 관리자 콘솔: 신청 목록(앱 표시정보 조인). status 로 필터 가능.
export function listRequests(status) {
  const s = load();
  const byId = new Map(s.apps.map((a) => [a.appId, a]));
  return s.requests
    .filter((r) => !status || r.status === status)
    .map((r) => ({ ...r, appName: byId.get(r.appId)?.name || r.appId }))
    .sort((a, b) => b.requestedAt - a.requestedAt);
}

// 테스트/시드용: 전체 초기화.
export function _reset() {
  state = { apps: [], versions: [], coordinates: [], requests: [] };
  save();
}
