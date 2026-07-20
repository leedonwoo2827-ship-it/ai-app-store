// 사용자 스토어(로그인 계정) — JSON 영속(data/users.json) + bcrypt.
// caind-oda-saas 의 bcrypt 패턴 계승(단, Postgres 대신 JSON — 단일 프로세스 안전).
// UserStore 인터페이스 뒤 구현 → 후일 SQLite/Postgres 드롭인 교체(같은 함수 시그니처).
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { DATA_ROOT, ensureDataRoot } from "../bundleStore.mjs";

const USERS_PATH = path.resolve(DATA_ROOT, "users.json");
const ROLES = new Set(["admin", "uploader", "viewer"]);
// 부서 목록(contracts.ts DIVISIONS 계승) — 시드/샘플 배정용.
const DIVISIONS = ["교육사업부", "경영지원", "플랫폼", "영업", "인사"];

let state = null; // { users: [{ id, name, role, passwordHash, createdAt, updatedAt }] }

function load() {
  if (state) return state;
  ensureDataRoot();
  try {
    const raw = fs.readFileSync(USERS_PATH, "utf8");
    const parsed = JSON.parse(raw);
    state = { users: Array.isArray(parsed.users) ? parsed.users : [] };
  } catch {
    state = { users: [] };
  }
  if (state.users.length === 0) seed(); // 최초 기동 시드
  return state;
}

function save() {
  ensureDataRoot();
  const tmp = USERS_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, USERS_PATH);
}

// 최초 시드: admin/1234(admin) + guest1~10/1234(uploader). env 로 초기 관리자 override.
// ⚠ 약한 비번 = 내부 테스트용. 실배포 전 교체(DEPLOY.md).
export function seed() {
  ensureDataRoot();
  const now = Date.now();
  const adminId = process.env.STORE_ADMIN_ID || "admin";
  const adminPw = process.env.STORE_ADMIN_PW || "1234";
  const users = [
    { id: adminId, name: "관리자", role: "admin", division: "플랫폼", passwordHash: bcrypt.hashSync(adminPw, 10), createdAt: now, updatedAt: now },
  ];
  for (let i = 1; i <= 10; i++) {
    users.push({
      id: `guest${i}`, name: `게스트${i}`, role: "uploader",
      division: DIVISIONS[(i - 1) % DIVISIONS.length], // 부서 샘플 배정(권한 판정 데모)
      passwordHash: bcrypt.hashSync("1234", 10), createdAt: now, updatedAt: now,
    });
  }
  state = { users };
  save();
  return users.length;
}

function toPublic(u) {
  if (!u) return null;
  const { passwordHash, ...pub } = u; // passwordHash 제외
  void passwordHash;
  return pub;
}

// 아이디+비번 검증. 성공 시 공개 사용자, 실패 시 null.
export function verify(id, password) {
  const u = load().users.find((x) => x.id === id);
  if (!u) return null;
  if (!bcrypt.compareSync(String(password || ""), u.passwordHash)) return null;
  return toPublic(u);
}

export function getUser(id) {
  return toPublic(load().users.find((x) => x.id === id));
}
export function listUsers() {
  return load().users.map(toPublic);
}

// 관리자: 계정 생성/역할변경/삭제.
export function createUser({ id, name, role, division, password }) {
  const s = load();
  if (!id || !/^[a-zA-Z0-9._-]{2,32}$/.test(id)) return { error: "bad_id" };
  if (s.users.some((u) => u.id === id)) return { error: "exists" };
  const r = ROLES.has(role) ? role : "viewer";
  const now = Date.now();
  const u = { id, name: name || id, role: r, division: division || "", passwordHash: bcrypt.hashSync(String(password || "1234"), 10), createdAt: now, updatedAt: now };
  s.users.push(u);
  save();
  return { user: toPublic(u) };
}
export function updateUser(id, { name, role, division, password }) {
  const s = load();
  const u = s.users.find((x) => x.id === id);
  if (!u) return { error: "not_found" };
  if (name != null) u.name = name;
  if (role && ROLES.has(role)) u.role = role;
  if (division != null) u.division = division;
  if (password) u.passwordHash = bcrypt.hashSync(String(password), 10);
  u.updatedAt = Date.now();
  save();
  return { user: toPublic(u) };
}
export function deleteUser(id) {
  const s = load();
  const before = s.users.length;
  // 마지막 admin 삭제 방지.
  const target = s.users.find((x) => x.id === id);
  if (target?.role === "admin" && s.users.filter((x) => x.role === "admin").length <= 1)
    return { error: "last_admin" };
  s.users = s.users.filter((x) => x.id !== id);
  if (s.users.length === before) return { error: "not_found" };
  save();
  return { ok: true };
}
