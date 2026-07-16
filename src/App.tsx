import { NavLink, Route, Routes, Navigate } from "react-router-dom";
import { ROLES, ROLE_LABEL } from "@shared/contracts";
import { useRole, setRole, can } from "./lib/role";
import { IconCatalog, IconUpload, IconShield } from "./lib/icons";
import CatalogScreen from "./catalog/CatalogScreen";
import AppDetailPage from "./detail/AppDetailPage";
import UploadForm from "./upload/UploadForm";
import ReviewConsole from "./admin/ReviewConsole";

// 글로벌 셸: 브랜드 + 탭(역할 게이팅) + 역할 스위처(dev). 라우팅은 react-router.
export default function App() {
  const role = useRole();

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
            <NavLink to="/upload" className={navClass}>
              <IconUpload size={16} /> 업로드
            </NavLink>
          )}
          {can.admin(role) && (
            <NavLink to="/admin" className={navClass}>
              <IconShield size={16} /> 관리자
            </NavLink>
          )}
        </div>

        <div className="nav-right">
          {/* dev 역할 스위처 — 실제 로그인(SSO)은 C 영역. */}
          <label className="role-switch" title="dev 전용 역할 스위처 (실제 로그인은 SSO/C)">
            <span className="role-switch-label">역할</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as (typeof ROLES)[number])}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <span className="env-badge">🔒 온프레미스</span>
        </div>
      </nav>

      <div className="mvp-banner">
        ⚠ PROTOTYPE · dev 전용 — 실제 인증(SSO/RBAC)·샌드박스·권한 집행은 다음 단계(팀 검수).
        역할 스위처는 화면 게이팅용 데모입니다.
      </div>

      <main className="screen">
        <Routes>
          <Route path="/" element={<CatalogScreen />} />
          <Route path="/apps/:appId" element={<AppDetailPage />} />
          <Route
            path="/upload"
            element={can.upload(role) ? <UploadForm /> : <Navigate to="/" replace />}
          />
          <Route
            path="/admin"
            element={can.admin(role) ? <ReviewConsole /> : <Navigate to="/" replace />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function navClass({ isActive }: { isActive: boolean }) {
  return isActive ? "nav-tab active" : "nav-tab";
}
