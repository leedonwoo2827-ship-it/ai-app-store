import { NavLink, Route, Routes, Navigate } from "react-router-dom";
import { ROLE_LABEL } from "@shared/contracts";
import { useAuth, logout, can } from "./lib/auth";
import { IconCatalog, IconUpload, IconShield, IconLayers } from "./lib/icons";
import LoginPage from "./auth/LoginPage";
import CatalogScreen from "./catalog/CatalogScreen";
import AppDetailPage from "./detail/AppDetailPage";
import UploadForm from "./upload/UploadForm";
import ReviewConsole from "./admin/ReviewConsole";
import MyPage from "./mypage/MyPage";

// 글로벌 셸: 로그인 게이트 + 역할 기반 내비 + 로그아웃. 라우팅은 react-router.
export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="boot"><span className="brand-mark" aria-hidden>◆</span> 불러오는 중…</div>;
  }
  if (!user) return <LoginPage />;

  const role = user.role;

  return (
    <div className="app-shell">
      <nav className="top-nav">
        <NavLink to="/" className="brand">
          <span className="brand-mark" aria-hidden>◆</span>
          <span className="brand-text">App Store</span>
        </NavLink>

        <div className="nav-tabs">
          <NavLink to="/" end className={navClass}>
            <IconCatalog size={16} /> 카탈로그
          </NavLink>
          {can.upload(role) && (
            <>
              <NavLink to="/upload" className={navClass}>
                <IconUpload size={16} /> 업로드
              </NavLink>
              <NavLink to="/mine" className={navClass}>
                <IconLayers size={16} /> 내 제출
              </NavLink>
            </>
          )}
          {can.admin(role) && (
            <NavLink to="/admin" className={navClass}>
              <IconShield size={16} /> 관리자
            </NavLink>
          )}
        </div>

        <div className="nav-right">
          <span className="user-pill">
            <span className="user-name">{user.name}</span>
            <span className="user-role">{ROLE_LABEL[role]}</span>
          </span>
          <button className="logout-btn" onClick={() => logout()}>로그아웃</button>
        </div>
      </nav>

      <div className="mvp-banner">
        ⚠ PROTOTYPE · dev 전용 — 실제 SSO/RBAC·샌드박스·권한 집행은 다음 단계(팀 검수). 공개 배포 시 비밀번호를 반드시 교체하세요.
      </div>

      <main className="screen">
        <Routes>
          <Route path="/" element={<CatalogScreen />} />
          <Route path="/apps/:appId" element={<AppDetailPage />} />
          <Route path="/upload" element={can.upload(role) ? <UploadForm /> : <Navigate to="/" replace />} />
          <Route path="/mine" element={can.upload(role) ? <MyPage /> : <Navigate to="/" replace />} />
          <Route path="/admin" element={can.admin(role) ? <ReviewConsole /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function navClass({ isActive }: { isActive: boolean }) {
  return isActive ? "nav-tab active" : "nav-tab";
}
