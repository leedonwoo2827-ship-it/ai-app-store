// 마이페이지 — 로그인 사용자가 올린 앱 + 상태. (uploader+; 라우터가 게이팅)
import { sendJson } from "./http.mjs";
import { listByCreator } from "./registry.mjs";

export function handleMyApps(req, res) {
  const me = req.user?.id;
  if (!me) return sendJson(res, 401, { error: "unauthenticated" });
  return sendJson(res, 200, { apps: listByCreator(me) });
}
