// 라이프사이클 표시 헬퍼(백엔드 registry.mjs TRANSITIONS 와 동일 규약).
// 상태 라벨·배지 클래스·전이 버튼 정의. 실제 전이 강제는 서버가 한다.
import type { AppStatus } from "@shared/contracts";

export const STATUS_LABEL: Record<AppStatus, string> = {
  draft: "초안",
  review: "심사 중",
  approved: "승인됨",
  published: "게시됨",
  rejected: "반려됨",
};

// 배지 색 클래스(tokens 기반).
export const STATUS_BADGE: Record<AppStatus, string> = {
  draft: "status-badge draft",
  review: "status-badge review",
  approved: "status-badge approved",
  published: "status-badge published",
  rejected: "status-badge rejected",
};

// 관리자 콘솔에서 각 상태에 노출할 전이 버튼(라벨 + 목표 상태 + 스타일 + 사유입력 여부).
export interface TransitionBtn {
  label: string;
  to: AppStatus;
  kind: "primary" | "secondary" | "danger";
  needReason?: boolean;
}
export const TRANSITION_BUTTONS: Partial<Record<AppStatus, TransitionBtn[]>> = {
  review: [
    { label: "승인", to: "approved", kind: "primary" },
    { label: "반려", to: "rejected", kind: "secondary", needReason: true },
  ],
  approved: [
    { label: "게시", to: "published", kind: "primary" },
    { label: "승인 취소", to: "review", kind: "secondary" },
  ],
  published: [{ label: "게시 내림", to: "approved", kind: "secondary" }],
  draft: [{ label: "심사 요청", to: "review", kind: "primary" }],
};
