import { useEffect, useMemo, useState } from "react";
import { DIVISIONS, type CatalogCard } from "@shared/contracts";
import { fetchCatalog } from "../lib/storeApi";
import { IconSearch } from "../lib/icons";
import { BarChart, StatTile } from "../viz";
import AppCard from "./AppCard";

const ALL = "전체";
type Sort = "installs" | "recent" | "name";
const SORTS: { id: Sort; label: string }[] = [
  { id: "installs", label: "인기순" },
  { id: "recent", label: "최신순" },
  { id: "name", label: "이름순" },
];

// 랜딩: LobeHub형 중앙 히어로(그라데이션 타이틀 + 검색 + 부서 칩 + 실데이터 스탯) → 그리드.
export default function CatalogScreen() {
  const [division, setDivision] = useState(ALL);
  const [sort, setSort] = useState<Sort>("installs");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<CatalogCard[]>([]);
  const [all, setAll] = useState<CatalogCard[]>([]); // 히어로 스탯용(필터 무관 전체)
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [debouncedQ, setDebouncedQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 220);
    return () => clearTimeout(t);
  }, [q]);

  // 히어로 실데이터: 게시된 전체를 한 번 로드(필터 무관).
  useEffect(() => {
    fetchCatalog({ sort: "installs" })
      .then((r) => setAll(r.items))
      .catch(() => {});
  }, []);

  // 그리드: 필터/정렬/검색 반응형.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchCatalog({
      division: division === ALL ? undefined : division,
      sort,
      q: debouncedQ || undefined,
    })
      .then((r) => {
        if (!alive) return;
        setItems(r.items);
        setError(null);
      })
      .catch(() => alive && setError("카탈로그를 불러오지 못했습니다. dev 서버가 켜져 있나요?"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [division, sort, debouncedQ]);

  const chips = useMemo(() => [ALL, ...DIVISIONS], []);

  // 실데이터 파생 통계.
  const totalApps = all.length;
  const totalInstalls = all.reduce((s, a) => s + a.installs, 0);
  const byDivision = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of all) m.set(a.division, (m.get(a.division) || 0) + 1);
    return DIVISIONS.map((d) => ({ label: d, value: m.get(d) || 0 })).filter((x) => x.value > 0);
  }, [all]);
  const topApps = useMemo(() => all.slice(0, 4), [all]);

  return (
    <div className="catalog">
      {/* ── LobeHub형 중앙 히어로 ── */}
      <section className="hero">
        <span className="hero-eyebrow">사내 앱 카탈로그</span>
        <h1 className="hero-title">
          말로 만든 앱을,
          <br />
          <span className="hero-title-grad">한 곳에서 찾고 AI Works로</span>
        </h1>
        <p className="hero-sub">
          직원이 만든 앱을 둘러보고, 심사를 거쳐 게시된 앱을 AI Works에서 바로 가져다 씁니다.
        </p>

        <div className="hero-search">
          <IconSearch size={20} className="hero-search-icon" />
          <input
            type="search"
            placeholder="앱 · 제작자 · 태그 검색"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="검색"
          />
        </div>

        <div className="hero-chips">
          {chips.map((c) => (
            <button
              key={c}
              className={division === c ? "chip active" : "chip"}
              onClick={() => setDivision(c)}
            >
              {c}
            </button>
          ))}
        </div>

        {/* 실데이터 스탯 스트립 */}
        {totalApps > 0 && (
          <div className="hero-stats">
            <div className="hero-stat-tiles">
              <StatTile value={totalApps} label="게시된 앱" accent />
              <StatTile value={totalInstalls.toLocaleString()} label="총 설치" />
            </div>
            {byDivision.length > 0 && (
              <div className="hero-chart">
                <span className="hero-chart-title">부서별 앱</span>
                <BarChart data={byDivision} barHeight={20} gap={8} labelWidth={72} />
              </div>
            )}
            {topApps.length > 0 && (
              <div className="hero-top">
                <span className="hero-chart-title">많이 쓰는 앱</span>
                <div className="hero-top-list">
                  {topApps.map((a) => (
                    <span key={a.appId} className="hero-top-chip">
                      {a.name}
                      <b>{a.installs.toLocaleString()}</b>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ── 카탈로그 ── */}
      <section className="catalog-body">
        <div className="catalog-bar">
          <h2 className="section-title">
            {division === ALL ? "전체 앱" : `${division} 앱`}
            <span className="section-count">{items.length}</span>
          </h2>
          <div className="sort-select">
            {SORTS.map((s) => (
              <button
                key={s.id}
                className={sort === s.id ? "seg active" : "seg"}
                onClick={() => setSort(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <p className="empty">{error}</p>
        ) : loading ? (
          <p className="empty">불러오는 중…</p>
        ) : items.length === 0 ? (
          <p className="empty">
            {division === ALL && !debouncedQ
              ? "아직 게시된 앱이 없습니다. 업로드 → 관리자 승인·게시하면 여기에 표시됩니다."
              : "조건에 맞는 앱이 없습니다."}
          </p>
        ) : (
          <div className="card-grid">
            {items.map((app) => (
              <AppCard key={app.appId} app={app} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
