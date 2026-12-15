# API

Base path: `/api/v1`. The machine-readable contract is [openapi.json](openapi.json), generated from the code by
`scripts/export_openapi.py`. A test fails if the committed file drifts from the application. Interactive
docs are served at `/docs` when `ENABLE_DOCS=true`.

## Conventions

- **Auth**: `Authorization: Bearer <access_token>`. Access tokens are HS256 JWTs valid for 15 minutes. Refresh tokens are opaque, valid for 14 days, rotated on every use and stored only as SHA-256 hashes.
- **Tenancy**: every resource lives under `/workspaces/{workspace_id}`. If you are not a member, the API answers **404**, not 403, so it never reveals that the workspace exists.
- **Errors**: `{"error": {"code": "VALIDATION_ERROR", "message": "...", "details": [...], "request_id": "..."}}`. Validation details are `{field, message}` items.
- **Pagination**: `?limit=1..100&offset=0`, response `{"data": [...], "page": {"limit", "offset", "total"}}`.
- **Rate limits** (per 60 s window, configurable): register 10 per IP, login 10 per IP + email, refresh 60 per IP, questions 30 per user, uploads and new versions 30 per user. Exceeding a limit returns `429 RATE_LIMITED` with a `Retry-After` header.
- **Provider outages**: if a configured embedding or LLM provider fails, the API returns `503 PROVIDER_UNAVAILABLE` and stores nothing.

## Endpoints

### Auth

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | `{email, password (10–128), display_name}` → tokens (201) |
| POST | `/auth/login` | Same message for an unknown email and a wrong password |
| POST | `/auth/refresh` | `{refresh_token}` → new pair. Replaying a used token revokes the whole session family |
| POST | `/auth/logout` | `{refresh_token, all_sessions?}` → 204 (unknown tokens accepted silently) |
| GET / PATCH | `/auth/me` | Profile and workspace memberships / update `display_name` |

### Workspaces and members

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/workspaces` | any user (POST makes you owner; max 20 owned) |
| GET | `/workspaces/{id}` | member (includes stats and your permissions) |
| PATCH | `/workspaces/{id}` | admin+ |
| DELETE | `/workspaces/{id}` | owner (deletes stored files too) |
| GET / POST | `/workspaces/{id}/members` | member / admin+ (admins may add members only) |
| PATCH / DELETE | `/workspaces/{id}/members/{user_id}` | owner manages admins; admins manage members; anyone may leave; the owner cannot be removed |
| GET | `/workspaces/{id}/audit-events` | admin+ |
| POST | `/workspaces/{id}/demo` | admin+ (installs the fictional demo once) |

### Documents

| Method | Path | Notes |
|---|---|---|
| POST | `/documents` | multipart `file`, optional `title`, `auto_process` (default true) → 202. 409 `DUPLICATE_DOCUMENT` if identical content exists |
| GET | `/documents` | filters `status`, `media_type`, `q` (title / filename), `collection_id` |
| GET / PATCH / DELETE | `/documents/{id}` | detail includes versions, latest job with processing log, collections, `can_manage` |
| POST | `/documents/{id}/versions` | new file of the same type → 202; 409 `DUPLICATE_VERSION`, 422 `MEDIA_TYPE_CHANGED` |
| POST | `/documents/{id}/reprocess` | 202; 409 if a job is already queued or running |
| GET | `/documents/{id}/jobs` | job history |
| GET | `/documents/{id}/chunks` | indexed passages with section / page / line metadata and flags |
| GET | `/documents/{id}/chunks/{chunk_id}` | a passage with its previous and next neighbours |
| GET | `/documents/{id}/file` | original file of the current version (attachment) |

Members may manage documents they uploaded; admins and owners may manage all.

### Collections

`GET/POST /collections`, `GET/PATCH/DELETE /collections/{id}`, `POST /collections/{id}/documents` (`{document_ids}`),
`DELETE /collections/{id}/documents/{document_id}`, `POST /collections/{id}/search`.
Documents from another workspace are rejected with 404 and listed in `details.document_ids`.

### Search and questions

| Method | Path | Body |
|---|---|---|
| POST | `/search` | `{query, strategy?, top_k?, min_similarity?, collection_id?, document_ids?, media_types?}` |
| POST | `/questions` | `{question, conversation_id?, collection_id?, strategy?, top_k?, min_similarity?}` |
| GET | `/conversations`, `/conversations/{id}`, `/conversations/{id}/messages` | your own conversations only |
| DELETE | `/conversations/{id}` | |

A question response contains `conversation`, `question` and `answer`. The answer message has:

- `answer_status`: `answered` or `insufficient_evidence`
- `citations[]`: `marker`, `quote` (the cited sentence), `passage` (the stored chunk text), `document_title`, `section`, `page_start/end`, `line_start/end`, `similarity`, `source_available`
- `evidence`: `level` (`strong | moderate | weak | insufficient`), `basis`, `supporting_passages`, `distinct_documents`, `top_similarity`, `retrieved_passages`, `conflicts[]`, `flagged_passages`, `related_documents`, `notes[]`
- `retrieval`: the retrieval trace (strategy, thresholds, candidate counts, timings, ranked results, `rewritten_query` for follow-ups)
- `provider`: `extractive-demo` or `openai:<model>`

### Evaluation

`GET/POST /evaluation-datasets`, `GET/DELETE /evaluation-datasets/{id}`, `GET/POST /evaluations`,
`GET /evaluations/{id}`, `GET /evaluations/{id}/results`. Starting a run needs admin+. `use_judge: true`
returns `422 JUDGE_UNAVAILABLE` unless an LLM provider is configured.

### Operations

`GET /health` (liveness) and `GET /ready` (database and Redis checks, active providers).

## Example

```bash
TOKEN=$(curl -s localhost:8000/api/v1/auth/login -H 'content-type: application/json' \
  -d '{"email":"demo@recalldb.local","password":"recalldb-demo-password"}' | jq -r .access_token)
WS=$(curl -s localhost:8000/api/v1/workspaces -H "authorization: Bearer $TOKEN" | jq -r '.[0].id')
curl -s localhost:8000/api/v1/workspaces/$WS/questions -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"question":"What is the daily per diem for domestic travel?"}' \
  | jq '.answer | {answer_status, content, conflicts: .evidence.conflicts}'
```
