# Migration plan: Next.js → Vite + React SPA and Hono API on Cloudflare Workers

Status: done (2026-12-10). Every page and API runs on the SPA and the Worker, production is on Cloudflare, and Next has been removed (§9). §2 shows the layout after the removal; §8 is the record of the port and uses the paths of that time.

## 1. Why

- Vercel paused the account on 2026-11-12 (Fluid Active CPU, shared by all projects). HistAct is to be finished this fiscal year and published as open source (MIT); it needs a host that a third party can also run for free.
- OpenNext (Next as-is on Cloudflare) was tried and rejected: the Worker was about 5 MB gzip (free plan limit 3 MB), and server rendering every page would not fit 10 ms of CPU per request. The trial is kept in history as commit `wip: OpenNext trial (rejected)`.
- Decision (owner, 2026-12-09): Vite + React single-page app served as static files by Workers Assets, plus a Hono API Worker for `/api/*` only. This follows the `~/git/CLAUDE.md` rule for apps (pages never cost a Worker invocation; only the API uses CPU).

## 2. Layout

```
web/                     Vite + React SPA (build → web/dist, served by Workers Assets)
  index.html
  vite.config.ts         `@/` → src/, Swagger UI bundle alias, /api proxy in dev
  src/main.tsx           router: /  (ja), /en (en), /ja (ja, accepted)
  src/RootLayout.tsx     providers + Header/Footer
  src/routes/*.tsx       routes, grouped by area
  src/pages/**           the pages; folders mirror the URL (`projects/[id]/timeline/page.tsx`)
worker/                  Hono API Worker (wrangler.jsonc → main)
  src/index.ts           app, per-request DB scope, session middleware, route groups
  src/auth/*             GakuNin RDM OAuth, encrypted session cookie
  src/routes/*.ts        which handler answers which URL, grouped by area
  src/api/**/route.ts    the API handlers, `(request, { params }) => Response`
  src/mount.ts           mounts such a handler on Hono
  src/cron.ts            Cron Triggers
src/                     shared code: lib/, components/, messages/, i18n/ (used by both)
wrangler.jsonc           assets + SPA fallback + run_worker_first ["/api/*"] + sharp stub + crons
```

During the port (until 2026-12-10) the pages and handlers stayed in `src/app/` and ran in both apps, Next and the SPA/Worker, through small stand-ins for Next's modules (shims). That kept behaviour from drifting while both apps were live. The removal (§9) replaced the stand-ins with the real modules and moved the files.

Rejected:
- **Copying pages/routes into `web/` and `worker/` now.** Two copies of the same 30k lines would diverge while both apps run.
- **`@cloudflare/vite-plugin` (one dev server).** One more dependency; `wrangler dev` + Vite's proxy is enough.
- **React Router framework mode / SSR.** Same CPU problem as Next on the free plan.

## 3. Authentication (replaces next-auth)

- `GET /api/auth/signin/gakunin?callbackUrl=…` → 302 to GakuNin RDM (OSF CAS) with a random `state`, kept in a short-lived encrypted cookie.
- `GET /api/auth/callback/gakunin` → exchanges the code, reads `/v2/users/me/`, remembers the display name, sets the session cookie, returns to `callbackUrl` (same-origin only). **The callback path is next-auth's**, so the OAuth app registered on RDM does not need to change, as long as `APP_URL` equals the old `NEXTAUTH_URL`.
- Session = one cookie `histact_session`, AES-GCM encrypted (key from `SESSION_SECRET` via HKDF; `NEXTAUTH_SECRET` is accepted as a fallback), HttpOnly, SameSite=Lax, Secure on https, 8 h. It contains the RDM access token (and refresh token when `GAKUNIN_OAUTH_ACCESS_TYPE=offline`). No server-side store: the Worker stays stateless, like next-auth's JWT sessions. Logging in again after the switch is required (old next-auth cookies are ignored).
- The page never sees the RDM token: `GET /api/auth/session` returns `{ user, expires, accessTokenExpires, error }`. `next-auth/react`'s `useSession / signIn / signOut` are re-implemented on top of it (web/src/shims/next-auth-react.tsx), so components are unchanged.
- Token refresh happens in the session middleware, as next-auth's `jwt` callback did (src/lib/rdm/oauth.ts is reused).
- API keys and RDM personal tokens as `Authorization: Bearer` keep working unchanged: `src/lib/auth-helper.ts` is reused as is; its `getServerSession()` call is answered by worker/src/shims/next-auth-next.ts from the decoded session (AsyncLocalStorage).
- CSRF: same as before (SameSite=Lax cookie; state-changing routes are POST/PUT/PATCH/DELETE with JSON bodies).
- Local demo: `GET /api/auth/dev-login` signs in as the mock RDM's demo user. It exists only when `DEV_LOGIN=1` **and** `RDM_API_BASE` points at localhost.

## 4. i18n

- `use-intl` (the framework-free core of next-intl, already a dependency of next-intl, same version 4.11.0). The message JSON in `src/messages/<locale>/*.json`, the ICU syntax and every `useTranslations()` call stay as they are. Each locale is loaded as a separate chunk and merged with the same "one namespace per file" check as `src/i18n/request.ts`.
- Rejected: react-i18next (different interpolation syntax; every message would have to be rewritten).
- Server components that used `getTranslations()` are made synchronous with `useTranslations()` where that is all they did (done for Footer and Hero; they still work in Next).

## 5. Routing

- React Router 8 (data router, `lazy` routes: one chunk per page). URLs are unchanged: Japanese without prefix, English under `/en`; `/ja/...` is also accepted.
- The page tree is defined once (`web/src/routes.tsx`) and mounted under `/`, `/ja` and `/en`.
- `@/i18n/routing` (`Link`, `useRouter`, `usePathname`, `getPathname`) and `next/navigation` (`useParams`, `useSearchParams`, `usePathname`, `useRouter`) are provided by shims. A catch-all segment (`[[...path]]`) is declared as `path: '…/*'` with `handle: { catchAll: 'path' }` and arrives as `params.path: string[]`, as in Next.
- `redirect()` / `notFound()` are server-only in Next; the shims throw with a message. Pages that use them (the legacy-URL redirect pages) get a 5-line SPA version rendering `<Navigate replace to={legacyDetailHref(…)} />`.
- Workers Assets serves `index.html` for any unknown path (`not_found_handling: single-page-application`); the router decides. `run_worker_first: ["/api/*"]` keeps page and asset requests away from the Worker.

## 6. Server pages → API calls

32 of the 42 pages are already client components that fetch `/api/...`; they are registered as lazy routes pointing at the existing file. The 10 server pages:

| Page | Server-only use | SPA approach |
|---|---|---|
| `/` | session, `getTranslations` | done: web/src/pages/Home.tsx (`useSession`) |
| `/about`, `/api-docs` | `getTranslations`, `generateMetadata` | make synchronous; title via `document.title` |
| `/profile` | session | `useSession` + `/api/me` |
| `*-hierarchy/[type]/[instanceId]` (3), `entity/[entityId]` | `redirect()` to the canonical URL | `<Navigate>` with the same `legacyDetailHref()` |
| `layout.tsx` (locale) | providers, metadata | done: web/src/RootLayout.tsx |

SEO/OG: the public part is small (home, about). The SPA's `index.html` carries a static title and description. If link previews for public project pages are wanted later, the Worker can inject a title into `index.html` for `/projects/:id` (one DB read), as the `~/git/CLAUDE.md` rule allows. `sitemap.ts` lists template pages (`/example`) and can be dropped or replaced by a static `public/sitemap.xml`.

## 7. Worker runtime

**Prisma on Workers.** `engineType = "client"` (query compiler as Wasm, no Rust binary) + `@prisma/adapter-pg` (`pg` over Cloudflare sockets). `src/lib/db.ts` keeps exporting `prisma`; in the Worker every request (and cron run) is wrapped in `runWithDatabase()`, which creates the client on first use and closes it with `waitUntil` after the response. In Node (Next, scripts) a single client is used as before.

**Database connection.** Production: Hyperdrive in front of the Supabase pooler (binding `HYPERDRIVE`, created by the owner; free plan includes Hyperdrive). It pools connections at the edge, so opening a connection per request is cheap. Fallback without Hyperdrive: `DATABASE_URL` = Supabase transaction pooler (port 6543), as on Vercel. Local: the docker Postgres (`127.0.0.1:54329`).

**Bundle budget (measured 2026-12-09, `wrangler deploy --dry-run`).**

| Build | Total gzip | of which |
|---|---|---|
| Skeleton (auth + 11 routes) | 935 KiB | Prisma query compiler Wasm 746 KiB, JS 203 KiB |
| Probe: all 52 route modules imported | 1,512 KiB | JS 787 KiB (largest: zod 807 KB raw, exceljs 424 KB, Prisma 343 KB, sharp 224 KB, n3 106 KB) |

Both are under the 3 MB free limit with 1.5 MB to spare. The SPA's entry chunk is 117 KiB gzip; each page is its own chunk.

**CPU (10 ms per request on the free plan).** Not observable with `wrangler dev` (local workerd does not report CPU time; `Server-Timing: app;dur=` is wall time, mostly DB round trips). Local wall times with the 233-resource demo project: project 67 ms, stats 41 ms, recent 27 ms, project list 30 ms, me 17 ms, user names 12 ms. Real CPU must be read from Workers Observability (`cpuTime`) after a preview deployment; that is the first thing to check before porting the heavy packages. Known risks:

| Route | Why heavy | Plan |
|---|---|---|
| `projects/[id]/convert`, `convert/template` | exceljs parse/write of whole workbooks | Move the Excel ⇄ JSON step into the browser (exceljs runs there); the API receives JSON batches through the existing resources API. CLI does the same locally. |
| `projects/[id]/rdf/export` | n3 serialisation of a whole project | Stream page by page (`ReadableStream`, one DB page per pull) or let the browser assemble Turtle from paged JSON. |
| `projects/[id]/rdf/import` | n3 parse of an uploaded file | Parse in the browser/CLI, POST JSON batches. |
| `cron/sync-dydra` | serialises every public project, pushes to Dydra | Not on Workers: a scheduled GitHub Actions job running `scripts/sync-postgres-to-dydra.ts` (free once the repo is public). The Worker cron is a stub that logs. |
| `projects/[id]/stats`, `search`, hierarchies | JS aggregation over many rows | Measure; push aggregation into SQL (`groupBy`, `count`) where it exceeds the budget. |
| `openapi.json` | builds the document with zod at runtime | Generate at build time into `web/dist/openapi.json`; the route returns the asset. |
| `files/[fileId]/content` (thumbnails) | `sharp` (native) | `sharp` cannot load on Workers; the existing fallback (no resize) applies. Alias `sharp` to an empty module, or use Cloudflare Images if resizing is needed. |
| `storage/[storageId]/upload` | request body passed through to RDM | Free plan request body limit is 100 MB; stream, do not buffer. |

**Cron Triggers.** `wrangler.jsonc` `triggers.crons`; `worker/src/cron.ts` dispatches on `controller.cron`. `keepalive` (daily `SELECT 1`) is implemented; `sync-dydra` is a stub (above). The `/api/cron/*` HTTP routes are not mounted on the Worker.

**Environment.** `process.env` is populated from vars and secrets (`nodejs_compat`, compatibility date ≥ 2025-04-01), so module-level reads such as `RDM_API_BASE` in `src/lib/rdm/client.ts` work unchanged (verified with the mock RDM). New names: `SESSION_SECRET`, `APP_URL` (the `NEXTAUTH_*` fallbacks were dropped with Next), `DEV_LOGIN`, `RDM_AUTHORIZE_URL` (mock only), binding `HYPERDRIVE`.

## 8. Work packages (parallel port)

Rules for every package:
- **Own files only.** Each package adds one route file `worker/src/routes/<pkg>.ts` and one `web/src/routes/<pkg>.tsx`, plus one line each in `worker/src/index.ts` and `web/src/routes.tsx` (or `web/src/routes/project-children.ts` for pages under `/projects/:id`). Those one-line edits are the only shared lines; rebase conflicts there are trivial.
- **Port = register + verify.** For a client page: a `lazy` route to the existing file. For an API route: `nextRoute(handler)` on the same path (`[id]` → `:id`, `[[...x]]` → `*` with `{ catchAll: 'x' }`). Then open the page against `npm run worker:dev` + mock RDM and check it end to end.
- **Shared code** (`src/lib/**`, `src/components/**`): fix only what blocks the Worker or the SPA (Node-only API, server-only import), keep it working in Next, and say so in the PR. Files in the shims, `src/lib/db.ts`, `worker/src/auth/**` belong to P0; ask before changing them.
- **CPU**: any route that loops over a whole project must state its measured `cpuTime` or its plan from §7.

| Package | Pages (`src/app/[locale]/…`) | API routes (`src/app/api/…`) |
|---|---|---|
| **P0 core** (done) | `page` (→ web/src/pages/Home), `projects/page`, `projects/[id]/layout`, `projects/[id]/page` | `auth/[...nextauth]` (→ worker/src/auth), `projects` GET POST, `projects/[id]` GET, `projects/[id]/stats`, `projects/[id]/recent`, `me`, `users/names`, `api-keys` GET POST, `api-keys/[id]` PATCH DELETE |
| **P1 site & account** | `about`, `api-docs`, `profile` | `openapi.json` (build-time), `sitemap.ts` (drop/static) |
| **P2 records** | `activities/{page,new,[activityId],[activityId]/edit}`, `entities/{page,new,[resourceId],[resourceId]/edit}`, `agents/{page,new,[resourceId],[resourceId]/edit}`, `entity/[entityId]` (redirect), `resources/[resourceId]/history` | `projects/[id]/resources` GET POST, `resources/[resourceId]` GET PUT DELETE, `resources/[resourceId]/revisions`, `resources/[resourceId]/restore`, `projects/[id]/entity`, `projects/[id]/classes`, `activity-classes`, `bibliography`, `projects/[id]/members` |
| **P3 hierarchies** | `activity-hierarchy/{page,[type],[type]/[instanceId]}`, `agent-hierarchy/{…}`, `entity-hierarchy/{…}` (3 redirects) | `projects/[id]/{activities,agents,entities}/hierarchy`, `…/by-type/[type]` (3 each), `activities/instance`, `activities/network` |
| **P4 form settings** | `profiles/page`, `profiles/new`, `profiles/[profileId]/edit` | `profiles`, `profiles/list`, `projects/[id]/profiles` GET POST, `profiles/[profileId]` GET PUT DELETE, `profiles/[profileId]/duplicate`, `profiles/for-class`, `profiles/import`, `profiles/install-standard`, `profiles/predicates` |
| **P5 search, timeline, trash, SPARQL** | `search`, `timeline`, `trash`, `sparql` | `projects/[id]/search`, `search`, `projects/[id]/timeline`, `projects/[id]/trash`, `sparql` GET POST |
| **P6 files & storage** | `files/[fileId]`, `storage/page`, `storage/[storageId]/[[...path]]` | `projects/[id]/files/[fileId]` GET DELETE, `files/[fileId]/content`, `projects/[id]/attachments` GET POST, `projects/[id]/storage`, `storage/[storageId]/[[...path]]`, `storage/[storageId]/upload` |
| **P7 import / export** (heavy) | `convert`, `import`, `export` | `projects/[id]/convert`, `convert/template`, `projects/[id]/rdf/export`, `projects/[id]/rdf/import` |
| **P8 operations** | — | `cron/keepalive` (done in worker/src/cron.ts), `cron/sync-dydra` (GitHub Actions), Hyperdrive, preview deploy, CI (`web:build`, `worker:typecheck`, `cf:build` size check), `docs/deploy/*` |

Count: 42 pages (P0 3, P1 3, P2 14, P3 9, P4 3, P5 4, P6 3, P7 3; plus the locale and project layouts) and 53 route files = 52 API routes + next-auth (P0 8 + auth, P1 1, P2 9, P3 8, P4 9, P5 5, P6 6, P7 4, P8 2). Packages P2–P6 touch disjoint pages and routes and can run in parallel; P7 waits for the CPU measurements; P1 and P8 are independent.

## 9. Finishing

1. All packages ported; the Worker serves every route; preview deployment checked against the mock RDM and a real RDM login.
2. Remove Next: `next`, `next-auth`, `next-intl`, `@opennextjs/*`, `next.config.ts`, `src/proxy.ts`, `src/i18n/request.ts`, the shims (by rewriting the imports to the real modules: `react-router`, `use-intl`, local auth/session hooks), and the `nextRoute` adapter (rewrite handlers to Hono's `(c) => …` or keep `Request → Response` handlers). Move `src/app/api/**` → `worker/src/routes/**` and client pages → `web/src/pages/**` with `git mv`.
3. Update CONTRIBUTING.md, AGENTS.md, docs/deploy, the CLI docs (API unchanged), the manual's login steps.

Done on 2026-12-10 (branch `feat/remove-next`). Where it differs from the plan above, and why:

- **Handlers stay `Request → Response`.** They were not rewritten to Hono's `(c) => …`: the plain form needs no Hono to test or call, and a rewrite of 53 files would only move code. `NextRequest` / `NextResponse` became the standard `Request` / `Response` (`request.nextUrl` → `new URL(request.url)`). The adapter is `worker/src/mount.ts`.
- **Handlers went to `worker/src/api/`, not `worker/src/routes/`.** `worker/src/routes/` already holds the files that map URLs to handlers.
- **The stand-ins became real modules** instead of being inlined: `src/lib/navigation.ts` (route params on React Router), `src/lib/session-client.tsx` (the browser session), `src/i18n/routing.tsx` (locale-aware links). `next-intl` → `use-intl` directly. The pages kept their code; only imports changed.
- **The session lookup on the server** is `src/lib/session-scope.ts` (moved from `worker/src/auth/context.ts`, now also the home of the `SessionData` type), read directly by `src/lib/auth-helper.ts` and `/api/me`.
- **Server-only pages were deleted**, not ported: the Next layouts, the home page (the SPA has `web/src/pages/Home.tsx`), the four redirect pages (the SPA renders `<Navigate>`), `sitemap.ts` (static `sitemap.xml` at build time).
- **Lint.** `eslint-config-next` loads Next's Babel parser and fails without `next`. It was replaced by the plugins it bundled (typescript-eslint, eslint-plugin-react, -react-hooks, -jsx-a11y), pinned to the versions already in the lockfile, with the same rule overrides. The `@next/next/*` rules are gone.
- **Local scripts.** `dev`, `dev:offline`, `demo:app` now start the Worker (`scripts/dev/worker-dev.zsh`; `demo:app` builds the SPA first and serves it from the Worker's port). `dev:op` / `dev:localdb` (Next against the real GakuNin RDM) have no replacement: a real RDM login is checked on production. `demo:cookie` prints a `histact_session` cookie sealed the way the Worker does it.
- **Vercel.** `vercel.json` and `.vercelignore` were deleted; the app can no longer be deployed to Vercel.

Measured after the removal (local, docker DB + mock RDM): type checks (app, SPA, Worker, CLI) and ESLint pass; `test-cli.zsh` 53/53, `test-read-access.ts` 29/29, `test-file-content.ts` 24/24, `test-attachments.ts` 30/30. Worker bundle 1,005 KiB gzip (before: about 1,001 KiB).

## 10. Decisions needed from the owner

- Hyperdrive in front of Supabase (recommended) or the Supabase pooler directly.
- Where the Dydra sync runs (recommended: scheduled GitHub Actions after the repo is public).
- Heavy import/export: move Excel/RDF conversion into the browser and CLI (recommended), which changes `convert` and `rdf/*` from "upload a file" to "send JSON batches" for API users.
- Domain: keep `histact.ldas.jp` (then `APP_URL` stays the same and the RDM OAuth app needs no change).
- Sign-in again after the switch (unavoidable: session format changes).

## Change log

- 2026-12-10: Next removed (§9); layout in §2 updated.
- 2026-12-09: plan written; skeleton (auth, 11 API routes, cron, home, project list, project overview) running locally against the docker DB and the mock RDM.
