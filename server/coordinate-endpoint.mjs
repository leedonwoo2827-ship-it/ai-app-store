// 좌표(Coordinate) 해석 — AI Works 하네스가 승인된 앱의 좌표를 권한 확인 후 단기 다운로드 토큰으로 교환.
//   GET /api/coordinates/:coordinateId/resolve
//     · 좌표 active·미만료 확인
//     · canAccess(로그인 사용자, {access,division}) — 권한 인정된 사용자만
//     · 통과 시 단기 서명 다운로드 토큰 + downloadUrl 반환 → 사용자 PC가 원파일(ZIP) 다운로드
// openship: Shop(앱스토어)→Link(좌표)→Channel(AI Works), ApiKey(다운로드 토큰).
import { sendJson } from "./http.mjs";
import { getCoordinate } from "./registry.mjs";
import { canAccess } from "./auth/access.mjs";
import { signDownloadToken } from "./auth/session.mjs";

export function handleResolveCoordinate(req, res, params) {
  const coord = getCoordinate(params.coordinateId);
  if (!coord) return sendJson(res, 404, { error: "coordinate_not_found" });
  if (coord.status !== "active")
    return sendJson(res, 410, { error: "coordinate_revoked" }); // 폐기됨(게시 내림 등)
  if (coord.expiresAt && Date.now() > coord.expiresAt)
    return sendJson(res, 410, { error: "coordinate_expired" });

  // 권한 인정된 사용자만(access ∩ division). req.user 는 라우터가 주입.
  const verdict = canAccess(req.user, { access: coord.access, division: coord.division });
  if (!verdict.ok)
    return sendJson(res, 403, { error: "forbidden", reason: verdict.reason });

  // 이번 범위: 스토어 호스팅 ZIP 만. external(관리서버 URL)은 후일.
  if (coord.fileRef?.type !== "hosted")
    return sendJson(res, 501, { error: "external_fileref_not_supported" });

  const token = signDownloadToken({
    coordinateId: coord.coordinateId,
    appId: coord.appId,
    version: coord.version,
    uid: req.user.id,
  });
  const q = `?version=${encodeURIComponent(coord.version)}&token=${encodeURIComponent(token)}`;
  return sendJson(res, 200, {
    coordinateId: coord.coordinateId,
    appId: coord.appId,
    version: coord.version,
    checksum: coord.checksum,
    token,
    downloadUrl: `/api/apps/${coord.appId}/download${q}`,
    expiresInSec: 300,
  });
}
