import { useState } from "react";
import { login } from "../lib/auth";
import { ApiError } from "../lib/storeApi";

// 로그인 화면 — 아이디 + 비밀번호. 미로그인 시 App 이 이걸 전면 표시.
export default function LoginPage() {
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await login(id.trim(), pw);
      // useAuth 상태가 갱신되면 App 이 자동 전환.
    } catch (e2) {
      setErr(e2 instanceof ApiError && e2.status === 401 ? "아이디 또는 비밀번호가 올바르지 않습니다." : "로그인에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <span className="brand-mark" aria-hidden>◆</span> App Store
        </div>
        <h1 className="login-title">로그인</h1>
        <p className="login-sub">사내 앱 카탈로그 — 아이디로 접속하세요.</p>

        <label className="field">
          <span>아이디</span>
          <input value={id} onChange={(e) => setId(e.target.value)} autoFocus autoComplete="username" placeholder="예: admin / guest1" />
        </label>
        <label className="field">
          <span>비밀번호</span>
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" placeholder="비밀번호" />
        </label>

        {err && <p className="form-msg">{err}</p>}

        <button className="btn-primary login-btn" disabled={busy} type="submit">
          {busy ? "확인 중…" : "로그인"}
        </button>
        <p className="login-hint">테스트 계정: <code>admin / 1234</code> · <code>guest1~10 / 1234</code></p>
      </form>
    </div>
  );
}
