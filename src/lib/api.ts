import type {
  AuditEvent, Chunk, ChunkContext, Collection, CollectionDetail, Conversation, Dataset, DatasetDetail,
  DocumentDetail, DocumentSummary, Job, Me, Member, Message, Page, QuestionResponse, Readiness, Run, RunResult,
  SearchResponse, Strategy, Tokens, Workspace, WorkspaceDetail,
} from "./types";

export const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "http://localhost:8000";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, details?: unknown, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  /** Field messages from a VALIDATION_ERROR, keyed by the last path segment. */
  fieldErrors(): Record<string, string> {
    if (this.code !== "VALIDATION_ERROR" || !Array.isArray(this.details)) return {};
    return Object.fromEntries(
      (this.details as { field: string; message: string }[]).map((d) => [d.field.split(".").pop() ?? d.field, d.message]),
    );
  }
}

/**
 * Session hooks installed by AuthProvider. The access token lives in memory only; refreshing
 * (single-flight) is delegated so concurrent 401s trigger exactly one /auth/refresh call.
 */
interface SessionHooks {
  getToken: () => string | null;
  refresh: () => Promise<string | null>;
  onUnauthorized: () => void;
}
let hooks: SessionHooks = { getToken: () => null, refresh: async () => null, onUnauthorized: () => {} };
export function configureApi(h: SessionHooks) {
  hooks = h;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

export function qs(query?: Query): string {
  if (!query) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

interface RequestOptions {
  body?: unknown;
  form?: FormData;
  query?: Query;
  auth?: boolean;
  signal?: AbortSignal;
}

async function send(method: string, path: string, opts: RequestOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  try {
    return await fetch(`${API_URL}/api/v1${path}${qs(opts.query)}`, { method, headers, body, signal: opts.signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the RecallDB API. Check that it is running and try again.");
  }
}

export async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const useAuth = opts.auth !== false;
  let token = useAuth ? hooks.getToken() : null;
  let res = await send(method, path, opts, token);
  if (res.status === 401 && useAuth && token) {
    token = await hooks.refresh();
    if (token) res = await send(method, path, opts, token);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const json = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = (json as { error?: { code: string; message: string; details?: unknown; request_id?: string } } | null)
      ?.error;
    if (res.status === 401 && useAuth) hooks.onUnauthorized();
    throw new ApiError(
      res.status, err?.code ?? "HTTP_ERROR", err?.message ?? `Request failed (${res.status})`, err?.details,
      err?.request_id,
    );
  }
  return json as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface RetrievalOptions {
  strategy?: Strategy;
  top_k?: number;
  min_similarity?: number;
}
export interface SearchInput extends RetrievalOptions {
  query: string;
  collection_id?: string;
  document_ids?: string[];
  media_types?: string[];
}

const ws = (id: string) => `/workspaces/${id}`;

/** Typed endpoint map; one function per route in recalldb-be docs/API.md. */
export const api = {
  auth: {
    register: (body: { email: string; password: string; display_name: string }) =>
      request<Tokens>("POST", "/auth/register", { body, auth: false }),
    login: (email: string, password: string) =>
      request<Tokens>("POST", "/auth/login", { body: { email, password }, auth: false }),
    refresh: (refresh_token: string) => request<Tokens>("POST", "/auth/refresh", { body: { refresh_token }, auth: false }),
    logout: (refresh_token: string, all_sessions = false) =>
      request<void>("POST", "/auth/logout", { body: { refresh_token, all_sessions }, auth: false }),
    me: () => request<Me>("GET", "/auth/me"),
    updateMe: (display_name: string) => request<Me>("PATCH", "/auth/me", { body: { display_name } }),
  },
  workspaces: {
    list: () => request<Workspace[]>("GET", "/workspaces"),
    create: (body: { name: string; description?: string }) => request<Workspace>("POST", "/workspaces", { body }),
    get: (id: string) => request<WorkspaceDetail>("GET", ws(id)),
    update: (id: string, body: { name?: string; description?: string }) => request<Workspace>("PATCH", ws(id), { body }),
    remove: (id: string) => request<void>("DELETE", ws(id)),
    loadDemo: (id: string) =>
      request<{ collection_id: string; dataset_id: string; document_ids: string[] }>("POST", `${ws(id)}/demo`),
    audit: (id: string, query?: Query) => request<Page<AuditEvent>>("GET", `${ws(id)}/audit-events`, { query }),
  },
  members: {
    list: (w: string) => request<Member[]>("GET", `${ws(w)}/members`),
    add: (w: string, email: string, role: "admin" | "member") =>
      request<Member>("POST", `${ws(w)}/members`, { body: { email, role } }),
    setRole: (w: string, userId: string, role: "admin" | "member") =>
      request<Member>("PATCH", `${ws(w)}/members/${userId}`, { body: { role } }),
    remove: (w: string, userId: string) => request<void>("DELETE", `${ws(w)}/members/${userId}`),
  },
  documents: {
    list: (w: string, query?: Query) => request<Page<DocumentSummary>>("GET", `${ws(w)}/documents`, { query }),
    get: (w: string, id: string) => request<DocumentDetail>("GET", `${ws(w)}/documents/${id}`),
    upload: (w: string, file: File, opts: { title?: string; autoProcess?: boolean } = {}) => {
      const form = new FormData();
      form.append("file", file);
      if (opts.title) form.append("title", opts.title);
      form.append("auto_process", String(opts.autoProcess ?? true));
      return request<DocumentDetail>("POST", `${ws(w)}/documents`, { form });
    },
    addVersion: (w: string, id: string, file: File) => {
      const form = new FormData();
      form.append("file", file);
      return request<DocumentDetail>("POST", `${ws(w)}/documents/${id}/versions`, { form });
    },
    rename: (w: string, id: string, title: string) =>
      request<DocumentDetail>("PATCH", `${ws(w)}/documents/${id}`, { body: { title } }),
    remove: (w: string, id: string) => request<void>("DELETE", `${ws(w)}/documents/${id}`),
    reprocess: (w: string, id: string) => request<DocumentDetail>("POST", `${ws(w)}/documents/${id}/reprocess`),
    jobs: (w: string, id: string) => request<Job[]>("GET", `${ws(w)}/documents/${id}/jobs`),
    chunks: (w: string, id: string, query?: Query) =>
      request<Page<Chunk>>("GET", `${ws(w)}/documents/${id}/chunks`, { query }),
    chunk: (w: string, id: string, chunkId: string) =>
      request<ChunkContext>("GET", `${ws(w)}/documents/${id}/chunks/${chunkId}`),
    fileUrl: (w: string, id: string) => `${API_URL}/api/v1${ws(w)}/documents/${id}/file`,
  },
  collections: {
    list: (w: string) => request<Collection[]>("GET", `${ws(w)}/collections`),
    get: (w: string, id: string) => request<CollectionDetail>("GET", `${ws(w)}/collections/${id}`),
    create: (w: string, body: { name: string; description?: string; document_ids?: string[] }) =>
      request<CollectionDetail>("POST", `${ws(w)}/collections`, { body }),
    update: (w: string, id: string, body: { name?: string; description?: string }) =>
      request<CollectionDetail>("PATCH", `${ws(w)}/collections/${id}`, { body }),
    remove: (w: string, id: string) => request<void>("DELETE", `${ws(w)}/collections/${id}`),
    addDocuments: (w: string, id: string, document_ids: string[]) =>
      request<CollectionDetail>("POST", `${ws(w)}/collections/${id}/documents`, { body: { document_ids } }),
    removeDocument: (w: string, id: string, documentId: string) =>
      request<void>("DELETE", `${ws(w)}/collections/${id}/documents/${documentId}`),
  },
  search: (w: string, body: SearchInput, signal?: AbortSignal) =>
    request<SearchResponse>("POST", `${ws(w)}/search`, { body, signal }),
  questions: {
    ask: (w: string, body: RetrievalOptions & { question: string; conversation_id?: string; collection_id?: string }) =>
      request<QuestionResponse>("POST", `${ws(w)}/questions`, { body }),
    conversations: (w: string, query?: Query) => request<Page<Conversation>>("GET", `${ws(w)}/conversations`, { query }),
    conversation: (w: string, id: string) => request<Conversation>("GET", `${ws(w)}/conversations/${id}`),
    messages: (w: string, id: string) => request<Message[]>("GET", `${ws(w)}/conversations/${id}/messages`),
    remove: (w: string, id: string) => request<void>("DELETE", `${ws(w)}/conversations/${id}`),
  },
  evaluations: {
    datasets: (w: string) => request<Dataset[]>("GET", `${ws(w)}/evaluation-datasets`),
    dataset: (w: string, id: string) => request<DatasetDetail>("GET", `${ws(w)}/evaluation-datasets/${id}`),
    runs: (w: string, query?: Query) => request<Page<Run>>("GET", `${ws(w)}/evaluations`, { query }),
    run: (w: string, id: string) => request<Run>("GET", `${ws(w)}/evaluations/${id}`),
    results: (w: string, id: string) => request<RunResult[]>("GET", `${ws(w)}/evaluations/${id}/results`),
    start: (
      w: string,
      body: { dataset_id: string; collection_id?: string; strategy: Strategy; top_k: number; generate_answers: boolean },
    ) => request<Run>("POST", `${ws(w)}/evaluations`, { body }),
  },
  ready: async (): Promise<Readiness | null> => {
    try {
      const r = await fetch(`${API_URL}/ready`);
      return (await r.json()) as Readiness;
    } catch {
      return null;
    }
  },
};

/** Download an authenticated file (the API needs the bearer header, so a plain link would not work). */
export async function downloadFile(url: string, filename: string) {
  const token = hooks.getToken();
  const res = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError(res.status, "DOWNLOAD_FAILED", "Could not download the file");
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
