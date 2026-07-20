// 계정 재시드 — admin/1234 + guest1~10/1234. `npm run seed:users`.
// ⚠ 기존 users.json 을 덮어쓴다(계정 초기화). 초기 관리자는 STORE_ADMIN_ID/PW env 로 override.
import { seed } from "./auth/users.mjs";
const n = seed();
console.log(`[seed:users] 계정 ${n}개 시드 완료(admin + guest1~10, 비번 1234).`);
