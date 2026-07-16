# AI App Store

A small, self-hostable **app catalog service**. Builders publish self-contained apps
(single-file HTML, or built multi-file bundles); the store reviews and lists them; and a
host runtime (e.g. an AI workspace) pulls published apps over a **stable REST contract** and
runs them in a sandbox.

It is the middle layer of a three-part flow:

```
   App Builder            ▶     App Store (this repo)     ▶      Host runtime
(makes the app)          push /       catalog + review        pulls & runs
                        upload         + registry API          (demo consumer page)
```

> Prototype / dev-only. Real authentication (SSO/RBAC), isolated sandbox execution, and
> permission enforcement are intentionally out of scope here and left as clearly-marked seams.
> License-clean: MIT / Apache-2.0 parts only.

---

## Quick start

```bash
npm install
npm run seed        # optional: adds a few sample published apps
npm run dev         # store UI + API on http://127.0.0.1:5180  (loopback only)
npm run dev:bundle  # (optional) bundle-serving origin on :5182 for build-type apps
```

Open:
- **http://127.0.0.1:5180/** — the store (catalog · upload · admin)
- **http://127.0.0.1:5180/consumer/** — a demo "host runtime" that pulls & runs published apps

Everything binds to `127.0.0.1` (no LAN exposure).

---

## What's inside

- **Catalog UI** — card grid with search, category/division filter, sort; per-app detail page
  with declared permissions (RAG scope / MCP tools), version list, and a live sandboxed preview.
- **Ingestion (two paths)**
  - `POST /api/ingest/push` — a builder pushes an app on publish (JSON body).
  - `POST /api/ingest/upload` — manual upload of a single HTML file or a build ZIP (base64 in JSON).
- **Lifecycle / review** — `draft → review → approved → published` (with admin reversals),
  enforced server-side. Versioned: each app can have multiple versions; only the published
  current version is served to consumers.
- **Consumption contract (the point of the whole thing)**
  - `GET /api/registry/index.json` — a stable, ETag-cacheable index the host polls.
  - `GET /api/apps/:id/manifest` · `/mcp` · `/bundle` — pull the manifest, MCP descriptor, and bundle.
  - Bundles carry a `sha256` checksum (returned as `X-Bundle-Checksum`) the consumer verifies.
- **Roles (dev)** — `viewer` / `uploader` / `admin` via a header/switcher; real per-user identity
  slots in at the auth seam later.

## App contract

Each app declares an `app.yaml` manifest and an `app.mcp.json` descriptor:

```yaml
app_id: my-app            # english kebab-case (primary key)
name: 앱 이름
creator: 홍길동
division: 부서
access: department | company
rag_scope: ["..."]        # declared data scopes
mcp_allow: ["..."]        # declared tools
```

Declarations are stored and displayed; runtime permission enforcement
(`user role ∩ app rag_scope ∩ app mcp_allow`) belongs to the host runtime.

---

## Ports

| Port | What |
|---|---|
| 5180 | Store UI + `/api/*` (dev: mounted on Vite; prod: standalone server) |
| 5182 | Bundle-serving origin (separate origin for build-type app assets & preview isolation) |

## Layout

```
server/     # backend (plain ESM): router, registry (JSON index), bundle store, ingest/catalog/admin, security
src/        # store frontend (React + Vite + TS): catalog, detail, admin, upload, preview
consumer/   # demo host-runtime page that consumes the registry API
shared/     # shared TypeScript contracts (the source of truth for API shapes)
```

## Scripts

- `npm run dev` — store UI + API (dev)
- `npm run dev:bundle` — bundle-serving origin
- `npm run seed` — seed sample published apps
- `npm run build` — typecheck + production bundle

## Promoting to a real deployment

The dev security chain (loopback + Origin checks) and the JSON-file registry are deliberate
prototype choices behind swappable seams: an `AUTH_PROVIDER` adapter (for SSO/RBAC), a `Registry`
interface (swap JSON for SQLite/Postgres), and `server/standalone.mjs` (a guarded production entry
that refuses to expose the network until hardened). Do not expose to a network before replacing
the security chain with real authentication.
