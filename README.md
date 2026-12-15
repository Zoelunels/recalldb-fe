# RecallDB web app (recalldb-fe)

[![CI](https://github.com/Zoelunels/recalldb-fe/actions/workflows/ci.yml/badge.svg)](https://github.com/Zoelunels/recalldb-fe/actions/workflows/ci.yml)

Frontend for **RecallDB**, an evidence-based document retrieval and question-answering platform. Upload
documents into a workspace, watch them being processed, search them, and ask questions. Every answer is
built from cited passages you can open and check, and the app says so plainly when the documents do not
contain the answer.

API: **`recalldb-be`** (FastAPI, PostgreSQL + pgvector; private repository). This app
only talks to it over HTTP; there is no shared code. The API contract is published in [docs/api](docs/api/API.md).

Stack: React 19, TypeScript (strict), Vite, Tailwind CSS 4, TanStack Query, React Router, Zod, Vitest +
Testing Library, Playwright.

## Screens

| # | Screen | Route | What you can do |
|---|---|---|---|
| 1 | Sign in / register | `/login`, `/register` | Client-side validation that mirrors the API's rules; API errors shown inline |
| 2 | Dashboard | `/w/:id` | Document status breakdown, recent documents and conversations, latest evaluation, active providers, one-click demo data |
| 3 | Document library | `/w/:id/documents` | Filter by status, type and title; live status while processing; pagination |
| 4 | Upload | `/w/:id/upload` | Drag and drop several files, pre-validated before upload, per-file result |
| 5 | Processing detail | `/w/:id/documents/:docId` | Status, failure reason and step, processing log, attempts, versions with hashes, indexed passages with section / page / line, rename, reprocess, new version, download, delete |
| 6 | Collections | `/w/:id/collections` | Create and list retrieval boundaries |
| 7 | Collection detail | `/w/:id/collections/:cid` | Add or remove documents, search inside the collection, ask the collection |
| 8 | Semantic search | `/w/:id/search` | Hybrid / vector / keyword, scope and type filters, highlighted passages, scores, retrieval trace |
| 9 | Q&A | `/w/:id/ask[/:conversationId]` | Answers with clickable `[n]` citations; source panel with the exact quote highlighted in its passage and a link to it in the document; evidence indicator with its inputs; conflict warnings; follow-ups |
| 10 | Conversation history | `/w/:id/conversations` | Your private conversations, resume or delete |
| 11 | Evaluation dashboard | `/w/:id/evaluations[/:runId]` | Start runs, metrics labelled *Deterministic*, *Lexical proxy* or *LLM judge*, deltas against the previous run, run history, per-case results with relevant hits marked |
| 12 | Settings | `/w/:id/settings` | Profile, sign out everywhere, workspace details, members and roles, providers, recent activity, delete workspace |

### Screenshots

Captured by the Playwright journey against a real recalldb-be API and worker (PostgreSQL + pgvector, Redis),
with the fictional Lumen Fieldworks demo data and the deterministic demo providers. All of them are in
[docs/screenshots](docs/screenshots).

| | |
|---|---|
| **Dashboard**<br>![Dashboard](docs/screenshots/02-dashboard.png) | **Document library**<br>![Document library](docs/screenshots/03-document-library.png) |
| **Upload**<br>![Upload](docs/screenshots/04-upload.png) | **Processing status and log**<br>![Processing detail](docs/screenshots/05-processing-detail.png) |
| **Collection detail with scoped search**<br>![Collection detail](docs/screenshots/07-collection-detail.png) | **Search with highlights and trace**<br>![Search](docs/screenshots/08-search.png) |
| **Q&A with citation inspection**<br>![Cited answer](docs/screenshots/09-ask-citations.png) | **Conflicting sources**<br>![Conflict warning](docs/screenshots/09b-ask-conflict.png) |
| **Evaluation dashboard**<br>![Evaluation](docs/screenshots/11-evaluation.png) | **Settings and members**<br>![Settings](docs/screenshots/12-settings.png) |

## Honesty in the interface

- The **evidence indicator** is a labelled level (strong / moderate / weak / insufficient) shown with the
  numbers it is based on and the API's statement that it is **not a calibrated probability**. No percentages.
- **Demo mode** (the backend's extractive generator) is labelled wherever answers appear.
- Citation markers that the backend could not match to a passage are shown as `[n?]`, never as links.
- Metrics that were not evaluated show `n/a` with the reason. LLM-judge metrics are never estimated.
- Sources that were deleted after an answer keep their saved quote and say the live source is gone.

## Run locally

```bash
bun install
cp .env.example .env          # VITE_API_URL=http://localhost:8000
bun run dev                   # http://localhost:5173
```

Start the backend first. From a checkout of recalldb-be: `docker compose up -d --build`, then
`docker compose --profile seed run --rm seed` for the fictional demo workspace (`demo@recalldb.local` /
`recalldb-demo-password`, local only). The backend's `CORS_ORIGINS` must include `http://localhost:5173`.

## Quality gates

Identical locally and in [CI](.github/workflows/ci.yml):

```bash
bun run lint          # oxlint
bun run typecheck     # tsc -b, strict, noUncheckedIndexedAccess
bun run test          # Vitest: 27 unit / component / page tests
bun run build
bun run e2e           # Playwright against a running recalldb-be (see below)
```

### Unit and component tests (`tests/unit`)

- `lib.test.ts`: answer and citation parsing, quote location, formatting, form schemas, upload pre-checks,
  the API client's error mapping, single refresh-and-retry on 401, sign-out on failed refresh, multipart uploads.
- `components.test.tsx`: citation buttons and unresolved markers, quote highlighting and source links,
  evidence panel (basis text, conflicts, no percentages), highlight rendering without HTML injection,
  metric-type labels and `n/a`.
- `pages.test.tsx`: auth guard redirect, login validation and sign-in, API error display, session restore from
  the refresh token, demo loading, the full ask flow with citation inspection, and inaccessible workspaces.

### End-to-end tests (`tests/e2e`)

One serial journey through the real UI, API and worker, with no mocks: register, create a workspace, load the
demo plus an own upload, wait for indexing, search with highlights, cited answers, a follow-up, insufficient
evidence, conflicting sources, conversation history, collection scoping, an evaluation run with labelled
metrics, adding a member who sees documents but not the owner's conversations, an outsider who cannot reach
the workspace, and a scanned PDF failing with `NO_EXTRACTABLE_TEXT`.

```bash
# backend running on :8000 with CORS_ORIGINS including http://localhost:5173
bunx playwright install chromium        # or PW_CHANNEL=msedge / chrome to use an installed browser
E2E_SCREENSHOTS=docs/screenshots bun run e2e
# Port 5173 taken? E2E_PORT=5199 bun run e2e  (and add http://localhost:5199 to the API's CORS_ORIGINS)
```

In CI, the `e2e` job checks out the private `recalldb-be` repository (read-only deploy key, secret `BACKEND_DEPLOY_KEY`), starts its Docker Compose stack
(PostgreSQL + pgvector, Redis, API, worker) and runs this suite against it.

## Architecture

```mermaid
flowchart LR
  subgraph browser[Browser]
    router[React Router<br/>route per screen] --> pages[pages/*]
    pages --> rq[TanStack Query<br/>cache, polling while processing]
    rq --> client[lib/api.ts<br/>typed endpoints, error envelope]
    auth[lib/auth.tsx<br/>access token in memory,<br/>rotating refresh token] --> client
  end
  client -->|/api/v1 + Bearer| be[(recalldb-be)]
```

- `src/lib/api.ts`: one typed function per backend route; maps the `{"error": …}` envelope to `ApiError`
  (with field errors and request id); on a 401 it performs a **single-flight refresh** and retries once.
- `src/lib/auth.tsx`: the access token lives only in memory. The rotating refresh token is kept in
  `localStorage` so reloads stay signed in. Signing out in one tab signs out all tabs.
- `src/lib/types.ts`: response types mirroring the backend's `docs/openapi.json`.
- `src/components/evidence.tsx`: answer text with citation buttons, source cards, evidence panel, highlights, retrieval trace.
- Queries poll only while something is `queued` or `processing` (documents, evaluation runs).
- Client errors (4xx) are never retried; 404 for another workspace's data shows the API's message.

## Security notes

- nginx sends a strict CSP (`script-src 'self'`, `frame-ancestors 'none'`), `nosniff`, `DENY` framing and a
  referrer policy. The app renders no HTML from the API: highlights arrive as structured segments.
- The refresh token in `localStorage` is readable by scripts on this origin. The CSP limits that exposure,
  and the backend revokes the whole session family if a rotated token is replayed. HttpOnly-cookie refresh
  is a possible hardening step.
- Files are pre-checked in the browser for convenience only. The API re-validates everything.

## Docker

```bash
docker build --build-arg VITE_API_URL=https://api.example.com -t recalldb-fe .
docker run -p 8080:8080 recalldb-fe        # nginx-unprivileged, SPA fallback, /healthz
```

`VITE_API_URL` is baked in at build time. The site is **not deployed** to a hosted environment as part of this project.

## Accessibility

Labelled form controls with linked error messages, `role="alert"` for errors, `aria-live` regions for answers
and upload progress, keyboard-usable citation buttons with `aria-pressed`, a skip link, visible focus rings,
and modal confirmations for destructive actions.

## License

[MIT](LICENSE)
