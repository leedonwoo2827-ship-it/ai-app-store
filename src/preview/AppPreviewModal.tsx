import { useEffect, useState } from "react";
import { fetchBundle, type BundleResult } from "../lib/storeApi";
import { withPreviewShim } from "../lib/previewShim";
import { IconClose } from "../lib/icons";

// 앱 미리보기 모달(빌더 AppPreviewModal 계승).
//  single-html: srcDoc + 인메모리 shim, sandbox 에 allow-same-origin 없음(격리 유지).
//  build:       번들 오리진(:5182)의 runUrl 을 iframe src 로(상대경로 에셋 해결).
export default function AppPreviewModal({
  appId,
  name,
  version,
  onClose,
}: {
  appId: string;
  name: string;
  version?: string;
  onClose: () => void;
}) {
  const [bundle, setBundle] = useState<BundleResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    fetchBundle(appId, version)
      .then((b) => alive && setBundle(b))
      .catch(() => alive && setErr("번들을 불러오지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [appId, version]);

  return (
    <div className="preview-modal-backdrop" onClick={onClose}>
      <div className="preview-modal" onClick={(e) => e.stopPropagation()}>
        <div className="preview-modal-bar">
          <span className="preview-modal-title">{name} · 미리보기</span>
          <button className="preview-modal-close" onClick={onClose} aria-label="닫기">
            <IconClose size={18} />
          </button>
        </div>
        {err ? (
          <div className="preview-modal-empty">{err}</div>
        ) : !bundle ? (
          <div className="preview-modal-empty">불러오는 중…</div>
        ) : bundle.kind === "single-html" ? (
          <iframe
            className="preview-modal-frame"
            title={`${name} 미리보기`}
            srcDoc={withPreviewShim(bundle.html || "")}
            // allow-same-origin 미포함 — 스토어 미리보기 격리 유지(스토리지 shim 사용).
            sandbox="allow-scripts allow-forms allow-modals"
          />
        ) : (
          <iframe
            className="preview-modal-frame"
            title={`${name} 미리보기`}
            src={bundle.runUrl}
            sandbox="allow-scripts allow-forms allow-modals"
          />
        )}
      </div>
    </div>
  );
}
