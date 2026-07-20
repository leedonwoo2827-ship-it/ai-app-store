// 앱 데이터 초기화 — registry.json + apps/ 만 지운다(계정 users.json 은 유지).
// 배포 전 더미 앱 제거 / 테스트 리셋용. `npm run reset`.
import fs from "node:fs";
import path from "node:path";
import { DATA_ROOT, APPS_ROOT } from "./bundleStore.mjs";

const reg = path.resolve(DATA_ROOT, "registry.json");
fs.rmSync(reg, { force: true });
fs.rmSync(APPS_ROOT, { recursive: true, force: true });
console.log("[reset] 앱 데이터 초기화 완료(registry.json + apps/). 계정(users.json)은 유지.");
