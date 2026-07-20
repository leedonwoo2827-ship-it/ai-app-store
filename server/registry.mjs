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

let state = null; // { apps: [], versions: [] }

function load() {
  if (state) return state;
  ensureDataRoot();
  try {
    const raw = fs.readFileSync(REG_PATH, "utf8");
    const parsed = JSON.parse(raw);
    state = {
      apps: Array.isArray(parsed.apps) ? parsed.apps : [],
      versions: Array.isArray(parsed.versions) ? parsed.versions : [],
    };
  } catch {
    state = { apps: [], versions: [] };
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
// 반환 { ok, error?, from?, to? }.
export function transition(appId, version, to, reason) {
  const s = load();
  const v = s.versions.find((x) => x.appId === appId && x.version === version);
  if (!v) return { ok: false, error: "not_found" };
  if (!TRANSITIONS[v.status]?.includes(to))
    return { ok: false, error: "illegal_transition", from: v.status, to };

  const from = v.status;
  v.status = to;
  v.updatedAt = Date.now();
  if (to === "rejected") v.reason = reason || "";

  const app = s.apps.find((a) => a.appId === appId);
  if (app) {
    if (to === "published") {
      app.currentVersion = version; // 게시 → 현재 버전 포인터
      app.updatedAt = Date.now();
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
  save();
  return { ok: true, from, to };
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
  // 남은 버전이 없으면 앱도 제거.
  if (!s.versions.some((v) => v.appId === appId))
    s.apps = s.apps.filter((a) => a.appId !== appId);
  save();
}
export function removeApp(appId) {
  const s = load();
  s.versions = s.versions.filter((v) => v.appId !== appId);
  s.apps = s.apps.filter((a) => a.appId !== appId);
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

// 테스트/시드용: 전체 초기화.
export function _reset() {
  state = { apps: [], versions: [] };
  save();
}
