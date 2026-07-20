// 권한 판정 — "권한 인정된 사용자"만 좌표 해석·원파일 다운로드 가능.
// openship Role/scope 의 경량 차용. 매니페스트 선언(access/division)을 로그인 사용자와 교집합.
//
// ⚠ 래피드 프로토타입: 사용자 division 은 로컬 속성(users.json).
//    후일 AI Works OIDC 클레임 → division 매핑으로 대체(getAuthProvider/getCurrentUser 시임).

// user: 공개 사용자({id,name,role,division}) | null
// target: { access: "department"|"company", division: string }
// 반환 { ok, reason? }.
export function canAccess(user, target) {
  if (!user) return { ok: false, reason: "unauthenticated" };
  if (user.role === "admin") return { ok: true }; // 관리자는 전 부서 허용
  const access = target?.access === "company" ? "company" : "department";
  if (access === "company") return { ok: true }; // 🌐 전사 앱 — 로그인 사용자 누구나
  // 🔒 부서 한정 — 사용자 부서 == 앱 부서.
  const appDiv = String(target?.division || "");
  const userDiv = String(user.division || "");
  if (appDiv && userDiv && appDiv === userDiv) return { ok: true };
  return { ok: false, reason: "division_mismatch" };
}
