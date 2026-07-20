// app.yaml 매니페스트 · app.mcp.json descriptor 파싱/생성(서버).
// 빌더 src/lib/manifest.ts · mcp.ts 를 계승. 빌더는 "생성"만 했지만
// 스토어는 인입 시 "파싱"도 필요하다 → 우리 스키마 전용 관용 파서를 둔다.

const ACCESS = new Set(["department", "company"]);

function slugify(name) {
  const s = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "ubion-app";
}

// YAML 안전 스칼라: 항상 큰따옴표 + 이스케이프(콜론·줄바꿈 등 injection 방지).
function yamlStr(v) {
  return JSON.stringify(String(v ?? ""));
}
function yamlList(items) {
  if (!items || !items.length) return " []";
  return "\n" + items.map((i) => `  - ${yamlStr(i)}`).join("\n");
}

// 스칼라 언쿼트: "..." / '...' / bare 모두 허용.
function unquote(raw) {
  const v = String(raw ?? "").trim();
  if (!v) return "";
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    try {
      return v[0] === '"' ? JSON.parse(v) : v.slice(1, -1);
    } catch {
      return v.slice(1, -1);
    }
  }
  // 주석(#) 제거(따옴표 안이 아닐 때만 — bare 값 기준).
  const hash = v.indexOf(" #");
  return (hash >= 0 ? v.slice(0, hash) : v).trim();
}

// Manifest 객체 → app.yaml 문자열(빌더 manifestToYaml 계승 + category).
export function manifestToYaml(m) {
  const lines = [
    `app_id: ${yamlStr(m.app_id || slugify(m.name))}`,
    `name: ${yamlStr(m.name || "ubion-app")}`,
    `creator: ${yamlStr(m.creator || "unknown")}`,
    `division: ${yamlStr(m.division || "")}`,
    `access: ${yamlStr(ACCESS.has(m.access) ? m.access : "department")}`,
  ];
  if (m.category) lines.push(`category: ${yamlStr(m.category)}`);
  lines.push(`rag_scope:${yamlList(m.rag_scope)}`);
  lines.push(`mcp_allow:${yamlList(m.mcp_allow)}`);
  // ── 로컬앱 확장 필드(있을 때만 방출 — 정적앱 출력은 그대로 유지) ──
  if (m.runtime) lines.push(`runtime: ${yamlStr(m.runtime)}`);
  if (m.run && (m.run.setup || m.run.start || m.run.port)) {
    lines.push(`run:`);
    if (m.run.setup) lines.push(`  setup: ${yamlStr(m.run.setup)}`);
    if (m.run.start) lines.push(`  start: ${yamlStr(m.run.start)}`);
    if (m.run.port) lines.push(`  port: ${Number(m.run.port)}`);
  }
  if (m.requires_key && m.requires_key.length) lines.push(`requires_key:${yamlList(m.requires_key)}`);
  if (m.models && m.models.length) lines.push(`models:${yamlList(m.models)}`);
  if (m.source_url) lines.push(`source_url: ${yamlStr(m.source_url)}`);
  lines.push(`status: ${yamlStr(m.status || "draft")}`);
  return lines.join("\n") + "\n";
}

// app.yaml 문자열 → Manifest 객체(우리 스키마 전용 관용 파서).
// 스칼라 키(app_id/name/…)와 리스트 키(rag_scope/mcp_allow, "[]" 또는 "- item")를 처리.
const LIST_KEYS = new Set(["rag_scope", "mcp_allow", "requires_key", "models"]);

export function parseManifestYaml(text) {
  const out = {
    app_id: "",
    name: "",
    creator: "",
    division: "",
    access: "department",
    category: undefined,
    rag_scope: [],
    mcp_allow: [],
    status: "draft",
    // 로컬앱 확장(있을 때만 채움)
    runtime: undefined,
    run: undefined,
    requires_key: [],
    models: [],
    source_url: undefined,
  };
  const lines = String(text || "").split(/\r?\n/);
  let listKey = null; // 현재 수집 중인 리스트 키
  let mapKey = null; // 현재 수집 중인 중첩 맵 키(현재는 "run")
  let skipBlock = false; // 알 수 없는 중첩 블록(예: third_party_keys) 통째 스킵
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const indented = /^\s/.test(line);

    // 스킵 중이면 들여쓰기 라인은 통째로 삼키고, 최상위(비들여쓰기)에서 스킵 종료.
    if (skipBlock) {
      if (indented) continue;
      skipBlock = false;
    }

    const item = line.match(/^\s*-\s+(.*)$/);
    if (listKey && item) {
      out[listKey].push(unquote(item[1]));
      continue;
    }

    // 중첩 맵(run:)의 자식 — 들여쓰기된 `key: value`.
    if (mapKey && indented) {
      const sub = line.match(/^\s+([A-Za-z0-9_]+):\s*(.*)$/);
      if (sub) {
        const sk = sub[1];
        const sv = unquote(sub[2]);
        if (mapKey === "run") {
          out.run = out.run || {};
          if (sk === "port") out.run.port = Number(sv) || undefined;
          else if (sk === "setup" || sk === "start") out.run[sk] = sv;
        }
        continue;
      }
    }

    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const rest = kv[2];

    // 새 최상위 키 → 리스트/맵 수집 컨텍스트 종료.
    listKey = null;
    mapKey = null;

    if (LIST_KEYS.has(key)) {
      out[key] = out[key] || [];
      listKey = key;
      const inline = rest.trim();
      if (inline && inline !== "[]") {
        // 인라인 리스트 "[a, b]" 도 관용 처리.
        const m = inline.match(/^\[(.*)\]$/);
        if (m) {
          out[key] = m[1]
            .split(",")
            .map((x) => unquote(x))
            .filter(Boolean);
          listKey = null;
        }
      }
      continue;
    }
    if (key === "run") {
      out.run = out.run || {};
      mapKey = "run";
      continue;
    }
    // 스토어 구조 스키마에 없는 중첩 블록(예: third_party_keys)은 스킵(원본 app.yaml/다운로드 ZIP에 보존).
    if (key === "third_party_keys" && !rest.trim()) {
      skipBlock = true;
      continue;
    }

    const val = unquote(rest);
    if (key === "app_id") out.app_id = slugify(val);
    else if (key === "name") out.name = val;
    else if (key === "creator") out.creator = val;
    else if (key === "division") out.division = val;
    else if (key === "access") out.access = ACCESS.has(val) ? val : "department";
    else if (key === "category") out.category = val || undefined;
    else if (key === "status") out.status = val || "draft";
    else if (key === "runtime") out.runtime = (val === "local" || val === "hosted") ? val : undefined;
    else if (key === "source_url") out.source_url = val || undefined;
  }
  if (!out.app_id) out.app_id = slugify(out.name);
  // 빈 확장 필드는 정리(정적앱 매니페스트를 오염시키지 않도록).
  if (!out.requires_key.length) delete out.requires_key;
  if (!out.models.length) delete out.models;
  if (out.runtime === undefined) delete out.runtime;
  if (out.run === undefined) delete out.run;
  if (out.source_url === undefined) delete out.source_url;
  return out;
}

// Manifest → app.mcp.json descriptor 객체(빌더 buildMcpDescriptor 계승).
export function buildMcpDescriptor(m, version = "0.1.0") {
  return {
    $schema: "ubion-app-mcp/prototype-v0",
    name: m.name || m.app_id || "ubion-app",
    version,
    status: "declared",
    access: ACCESS.has(m.access) ? m.access : "department",
    division: m.division || "",
    tools: (m.mcp_allow || []).map((t) => ({ name: t, status: "declared" })),
    data_scopes: m.rag_scope || [],
    note: "PROTOTYPE descriptor — 선언만 표현. 실제 MCP 실행/권한 교집합 강제는 팀/추후(C).",
  };
}

// app.mcp.json 텍스트 → 객체(파싱 실패 시 매니페스트로 폴백 생성).
export function parseMcp(text, manifest) {
  try {
    const obj = JSON.parse(text);
    if (obj && typeof obj === "object") return obj;
  } catch {
    /* 폴백 */
  }
  return buildMcpDescriptor(manifest);
}

export { slugify };
