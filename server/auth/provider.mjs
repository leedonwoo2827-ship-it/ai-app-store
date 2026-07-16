// 인증 어댑터 선택기(빌더 server/exec/provider.mjs 의 교체형 패턴 계승, fail-closed).
// 지금은 stub(=로컬 dev 보안 체인)만 제공하고, 실제 SSO/RBAC 는 팀 영역(C)에서
// 이 자리를 교체한다. UI·인입·소비 흐름은 그대로 두고 인증 엔진만 바뀐다.
//
//   AUTH_PROVIDER=stub        # 기본(프로토타입) — loopback + Origin/Host 검사
//   # 이후: AUTH_PROVIDER=sso  # SAML/OIDC 세션 + RBAC (미구현, throw)

import { securityStubs } from "../security.mjs";

// stub 인증: 요청 주체는 없다(익명 dev). identify()는 creator 만 다루는 프로토타입에서
// null 을 돌려주고, 보안은 securityStubs(loopback/Origin) 체인이 담당한다.
const stubProvider = {
  name: "stub",
  chain: securityStubs,
  // 미래 SSO 를 위한 자리 — 지금은 주체 미상.
  identify(/* req */) {
    return null; // { userId, roles, division, ... } 를 C 에서 채운다.
  },
};

const PROVIDERS = {
  stub: () => stubProvider,
  sso: () => {
    // 팀 영역(C): SAML/OIDC 세션 검증 + AD 그룹→부서/직급/역할 매핑 + RBAC.
    throw new Error(
      "[auth] AUTH_PROVIDER=sso 는 아직 미구현입니다(팀 영역 C). 기본 stub 을 사용하세요."
    );
  },
};

export function getAuthProvider() {
  const name = process.env.AUTH_PROVIDER || "stub";
  const make = PROVIDERS[name];
  if (!make) {
    // fail-closed: 알 수 없는 값이면 시작을 막는다(조용히 무인증으로 열리지 않게).
    throw new Error(
      `[auth] 알 수 없는 AUTH_PROVIDER='${name}'. 허용: ${Object.keys(PROVIDERS).join(", ")}`
    );
  }
  return make();
}
