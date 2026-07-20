import { useCallback, useEffect, useState } from "react";
import type { AppStatus } from "@shared/contracts";
import {
  fetchQueue,
  transitionVersion,
  deleteVersion,
  fetchRequests,
  decideRequest,
  type Queue,
  type QueueRow,
  type AccessRequest,
} from "../lib/storeApi";
import { STATUS_BADGE, STATUS_LABEL, TRANSITION_BUTTONS } from "../lib/lifecycle";
import { Donut, StatTile } from "../viz";
import { IconShield } from "../lib/icons";

// 관리자 심사 콘솔(빌더 AdminScreen 계승). 상태별 섹션 + 전이 버튼을 서버 API 에 연결.
// 전이 규칙은 서버 TRANSITIONS 가 강제(위반 시 409) — 프론트는 표시만.
export default function ReviewConsole() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    fetchQueue()
      .then(setQueue)
      .catch(() => setError("큐를 불러오지 못했습니다. dev 서버 확인."));
    fetchRequests().then((r) => setRequests(r.requests)).catch(() => {});
  }, []);
  useEffect(() => reload(), [reload]);

  async function decide(r: AccessRequest, decision: "approved" | "rejected") {
    try {
      await decideRequest(r.appId, r.uid, decision);
      reload();
    } catch {
      alert("신청 처리에 실패했습니다.");
    }
  }

  async function act(row: QueueRow, to: AppStatus, needReason?: boolean) {
    let reason: string | undefined;
    if (needReason) reason = window.prompt(`'${row.name}' 반려 사유 (선택)`) ?? "";
    try {
      await transitionVersion(row.appId, row.version, to, reason);
      reload();
    } catch {
      alert("상태 전이에 실패했습니다(잘못된 전이일 수 있음).");
    }
  }
  async function remove(row: QueueRow) {
    if (!window.confirm(`'${row.name}' ${row.version} 을(를) 삭제할까요? 되돌릴 수 없습니다.`)) return;
    try {
      await deleteVersion(row.appId, row.version);
      reload();
    } catch {
      alert("삭제 실패.");
    }
  }

  if (error) return <div className="admin"><p className="admin-empty">{error}</p></div>;
  if (!queue) return <div className="admin"><p className="admin-empty">불러오는 중…</p></div>;

  const Row = (row: QueueRow) => (
    <div key={row.appId + row.version} className="admin-row">
      <span className="admin-row-name">
        {row.name} <span className="admin-row-ver">{row.version}</span>
      </span>
      <span className="admin-row-meta">
        {row.creator} · {row.division}
      </span>
      <div className="admin-row-right">
        <span className={STATUS_BADGE[row.status]}>● {STATUS_LABEL[row.status]}</span>
        <div className="admin-actions">
          {(TRANSITION_BUTTONS[row.status] || []).map((b) => (
            <button
              key={b.to}
              className={
                b.kind === "primary"
                  ? "btn-primary"
                  : b.kind === "danger"
                  ? "btn-danger-pill"
                  : "btn-secondary-pill"
              }
              onClick={() => act(row, b.to, b.needReason)}
            >
              {b.label}
            </button>
          ))}
          <button className="btn-danger-pill" onClick={() => remove(row)} title="삭제">
            삭제
          </button>
        </div>
      </div>
    </div>
  );

  const section = (title: string, rows: QueueRow[], emptyMsg?: string) => (
    <section className="admin-section">
      <h2 className="admin-section-title">
        {title} <span className="admin-count">{rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        emptyMsg ? <p className="admin-empty">{emptyMsg}</p> : null
      ) : (
        <div className="admin-list">{rows.map(Row)}</div>
      )}
    </section>
  );

  // 상태 분포(도넛) — status 예약색 + 라벨. 스탯 타일.
  const donutSlices = [
    { label: "심사 대기", value: queue.review.length, color: "var(--warning-fg)" },
    { label: "승인됨", value: queue.approved.length, color: "var(--info-fg)" },
    { label: "게시됨", value: queue.published.length, color: "var(--success-fg)" },
    { label: "반려됨", value: queue.rejected.length, color: "var(--danger-fg)" },
    { label: "초안", value: queue.draft.length, color: "var(--neutral-fg)" },
  ].filter((s) => s.value > 0);
  const pendingCount = queue.review.length;

  return (
    <div className="admin">
      <header className="admin-head">
        <h1 className="section-title lead"><IconShield size={22} /> 관리자 심사</h1>
        <p className="section-sub">
          업로드된 앱을 승인·반려하고, 승인한 앱을 스토어에 게시합니다. 게시된 앱만 AI Works가 가져갑니다.
        </p>
        <p className="admin-note">
          ⚠ PROTOTYPE · dev 전용 — 실제 권한 집행·인증(SSO/RBAC)은 팀 검수(C).
        </p>
      </header>

      {/* 상태 개요 — 도넛 + 스탯 */}
      <section className="admin-overview">
        <Donut slices={donutSlices.length ? donutSlices : [{ label: "없음", value: 0, color: "var(--neutral-fg)" }]} centerLabel="버전" />
        <div className="admin-overview-tiles">
          <StatTile value={pendingCount} label="심사 대기" accent />
          <StatTile value={queue.published.length} label="게시됨" />
          <StatTile value={queue.approved.length} label="게시 대기" />
        </div>
      </section>

      {/* 앱 신청 승인 — 사용자별 앱 사용 요청 */}
      <section className="admin-section">
        <h2 className="admin-section-title">
          앱 신청 승인 <span className="admin-count">{requests.filter((r) => r.status === "pending").length}</span>
        </h2>
        {requests.length === 0 ? (
          <p className="admin-empty">사용자 신청이 없습니다.</p>
        ) : (
          <div className="admin-list">
            {requests.map((r) => (
              <div key={r.appId + r.uid} className="admin-row">
                <span className="admin-row-name">
                  {r.appName} <span className="admin-row-ver">신청자 {r.uid}</span>
                </span>
                <span className="admin-row-meta">{new Date(r.requestedAt).toLocaleString("ko-KR")}</span>
                <div className="admin-row-right">
                  <span className={`badge ${r.status === "approved" ? "badge-success" : "badge-neutral"}`}>
                    {r.status === "approved" ? "승인됨" : r.status === "rejected" ? "거절됨" : "대기"}
                  </span>
                  {r.status === "pending" && (
                    <div className="admin-actions">
                      <button className="btn-primary" onClick={() => decide(r, "approved")}>승인</button>
                      <button className="btn-danger-pill" onClick={() => decide(r, "rejected")}>거절</button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {section("심사 대기", queue.review, "심사 대기 중인 앱이 없습니다. 업로드하면 여기에 표시됩니다.")}
      {section("승인됨 — 게시 대기", queue.approved)}
      {section("게시됨", queue.published, "게시된 앱이 없습니다.")}
      {queue.draft.length > 0 && section("초안", queue.draft)}
      {queue.rejected.length > 0 && section("반려됨", queue.rejected)}
    </div>
  );
}
