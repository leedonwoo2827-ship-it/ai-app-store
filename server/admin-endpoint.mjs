// 그룹 C — 관리자 심사 (라이프사이클 재사용).
//   GET    /api/admin/queue                                   — 상태별 큐
//   POST   /api/admin/apps/:appId/versions/:version/transition — {to, reason?}
//   DELETE /api/admin/apps/:appId/versions/:version            — 버전+번들 삭제
//   DELETE /api/admin/apps/:appId                              — 앱+전 버전 삭제
// ⚠ 지금은 loopback dev — role(admin) 실집행은 SSO(C)에서 체인에 삽입.
import path from "node:path";
import { execFile } from "node:child_process";
import { readJson, sendJson } from "./http.mjs";
import {
  queue,
  transition,
  removeVersion,
  removeApp,
  getApp,
  getVersion,
  listRequests,
  decideAccess,
} from "./registry.mjs";
import { deleteVersion, deleteAppFiles, versionDir } from "./bundleStore.mjs";

// 승인(게시) 시 자동 호스팅 배포 — runtime:hosted 앱만, HOSTED_AUTODEPLOY=1 일 때만(안전 게이트).
//  deploy-app.sh <appId> <download.zip> 를 백그라운드 실행 → /apps/<appId>/ URL 로 뜬다.
//  ⚠ 업로드된 코드를 서버에서 실행(격리 없음, 사내 신뢰 앱만). 실서비스 전 격리 필요.
function maybeAutoDeploy(appId, version) {
  if (process.env.HOSTED_AUTODEPLOY !== "1") return;
  const v = getVersion(appId, version);
  if (v?.manifest?.runtime !== "hosted") return;
  const dir = versionDir(appId, version);
  if (!dir) return;
  const zip = path.join(dir, "download.zip");
  const script = process.env.DEPLOY_SCRIPT || "/root/deploy-app.sh";
  console.log(`[autodeploy] ${appId}@${version} 시작 → ${script}`);
  execFile("bash", [script, appId, zip], { timeout: 300000 }, (err, stdout, stderr) => {
    if (err) console.error(`[autodeploy] ${appId} 실패:`, String(stderr || err.message).trim());
    else console.log(`[autodeploy] ${appId} 완료:`, String(stdout).trim().split("\n").pop());
  });
}

export function handleQueue(req, res) {
  return sendJson(res, 200, queue());
}

// 앱 신청 승인 — 사용자별 앱 사용 요청 목록(?status= 로 필터).
export function handleRequestsList(req, res) {
  const status = new URL(req.url, "http://localhost").searchParams.get("status") || undefined;
  return sendJson(res, 200, { requests: listRequests(status) });
}
// 신청 결정 — {decision: "approved"|"rejected"}.
export async function handleDecideRequest(req, res, params) {
  let body;
  try { body = await readJson(req); } catch { return sendJson(res, 400, { error: "invalid_request" }); }
  const r = decideAccess(params.appId, params.uid, body?.decision, req.user?.id);
  if (!r.ok) return sendJson(res, 404, r);
  return sendJson(res, 200, r);
}

export async function handleTransition(req, res, params) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return sendJson(res, 400, { error: "invalid_request" });
  }
  const to = body?.to;
  // actor = 승인한 관리자 id → 게시 시 생성되는 좌표의 issuedBy.
  const r = transition(params.appId, params.version, to, body?.reason, req.user?.id);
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
