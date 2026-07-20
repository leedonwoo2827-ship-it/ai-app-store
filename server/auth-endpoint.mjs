// 인증 엔드포인트 — 로그인/로그아웃/내정보 + 관리자 사용자 관리.
//   POST   /api/auth/login   {id, password} → 쿠키 설정 + {user}
//   POST   /api/auth/logout  → 쿠키 삭제
//   GET    /api/auth/me      → {user} 또는 401
//   GET    /api/admin/users              (admin) → {users}
//   POST   /api/admin/users  {id,name,role,password} (admin)
//   PATCH  /api/admin/users/:id {name?,role?,password?} (admin)
//   DELETE /api/admin/users/:id (admin)
import { readJson, sendJson } from "./http.mjs";
import { verify, listUsers, createUser, updateUser, deleteUser } from "./auth/users.mjs";
import { signToken, setAuthCookie, clearAuthCookie, getCurrentUser } from "./auth/session.mjs";

export async function handleLogin(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { error: "invalid_request" });
  }
  const user = verify(body?.id, body?.password);
  if (!user) return sendJson(res, 401, { error: "invalid_credentials" });
  res.setHeader("Set-Cookie", setAuthCookie(signToken(user)));
  return sendJson(res, 200, { user });
}

export function handleLogout(_req, res) {
  res.setHeader("Set-Cookie", clearAuthCookie());
  return sendJson(res, 200, { ok: true });
}

export function handleMe(req, res) {
  const user = getCurrentUser(req);
  if (!user) return sendJson(res, 401, { error: "unauthenticated" });
  return sendJson(res, 200, { user });
}

// ── 관리자 사용자 관리(라우터가 role:admin 게이팅) ──
export function handleUsersList(_req, res) {
  return sendJson(res, 200, { users: listUsers() });
}
export async function handleUserCreate(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { error: "invalid_request" });
  }
  const r = createUser(body || {});
  if (r.error) return sendJson(res, r.error === "exists" ? 409 : 400, r);
  return sendJson(res, 201, r);
}
export async function handleUserUpdate(req, res, params) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { error: "invalid_request" });
  }
  const r = updateUser(params.id, body || {});
  if (r.error) return sendJson(res, 404, r);
  return sendJson(res, 200, r);
}
export function handleUserDelete(_req, res, params) {
  const r = deleteUser(params.id);
  if (r.error) return sendJson(res, r.error === "last_admin" ? 409 : 404, r);
  return sendJson(res, 200, r);
}
