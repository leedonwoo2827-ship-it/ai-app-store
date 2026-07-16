// 그룹 C — 관리자 심사 (라이프사이클 재사용).
//   GET    /api/admin/queue                                   — 상태별 큐
//   POST   /api/admin/apps/:appId/versions/:version/transition — {to, reason?}
//   DELETE /api/admin/apps/:appId/versions/:version            — 버전+번들 삭제
//   DELETE /api/admin/apps/:appId                              — 앱+전 버전 삭제
// ⚠ 지금은 loopback dev — role(admin) 실집행은 SSO(C)에서 체인에 삽입.
import { readJson, sendJson } from "./http.mjs";
import {
  queue,
  transition,
  removeVersion,
  removeApp,
  getApp,
} from "./registry.mjs";
import { deleteVersion, deleteAppFiles } from "./bundleStore.mjs";

export function handleQueue(req, res) {
  return sendJson(res, 200, queue());
}

export async function handleTransition(req, res, params) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { error: "invalid_request" });
  }
  const to = body?.to;
  const r = transition(params.appId, params.version, to, body?.reason);
  if (!r.ok) {
    if (r.error === "not_found") return sendJson(res, 404, r);
    if (r.error === "illegal_transition") return sendJson(res, 409, r); // 잘못된 전이
    return sendJson(res, 400, r);
  }
  return sendJson(res, 200, r);
}

export function handleDeleteVersion(req, res, params) {
  if (!getApp(params.appId)) return sendJson(res, 404, { error: "not_found" });
  deleteVersion(params.appId, params.version); // 디스크 번들
  removeVersion(params.appId, params.version); // 인덱스
  return sendJson(res, 200, { ok: true });
}

export function handleDeleteApp(req, res, params) {
  if (!getApp(params.appId)) return sendJson(res, 404, { error: "not_found" });
  deleteAppFiles(params.appId); // 디스크 전체
  removeApp(params.appId); // 인덱스
  return sendJson(res, 200, { ok: true });
}
