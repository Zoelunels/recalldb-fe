// Mirrors the response models in recalldb-be (app/api/schemas.py, docs/openapi.json).

export type Role = "owner" | "admin" | "member";
export type DocStatus = "uploaded" | "queued" | "processing" | "indexed" | "failed";
export type Strategy = "vector" | "keyword" | "hybrid";
export type MediaType = "application/pdf" | "text/plain" | "text/markdown";

export interface PageInfo { limit: number; offset: number; total: number }
export interface Page<T> { data: T[]; page: PageInfo }

export interface User { id: string; email: string; display_name: string; created_at: string }
export interface Me extends User { workspaces: { id: string; name: string; role: Role }[] }
export interface Tokens {
  access_token: string;
  token_type: "bearer";
  expires_at: string;
  refresh_token: string;
  refresh_expires_at: string;
  user: User;
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  role: Role;
  permissions: string[];
  created_at: string;
  updated_at: string;
}
export interface WorkspaceStats {
  documents: number;
  documents_by_status: Partial<Record<DocStatus, number>>;
  chunks: number;
  collections: number;
  members: number;
  my_conversations: number;
  evaluation_runs: number;
}
export interface WorkspaceDetail extends Workspace { stats: WorkspaceStats }
export interface Member { user_id: string; email: string; display_name: string; role: Role; created_at: string }

export interface ProcessingError { code: string; message: string; step?: string; attempt?: number; will_retry?: boolean }
export interface JobLogEntry { at: string; event: string; message: string; [k: string]: unknown }
export interface Job {
  id: string;
  version_id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  attempts: number;
  max_attempts: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  last_error: ProcessingError | null;
  log: JobLogEntry[];
}
export interface Version {
  id: string;
  version_no: number;
  size_bytes: number;
  sha256: string;
  original_filename: string;
  created_at: string;
}
export interface DocumentSummary {
  id: string;
  title: string;
  filename: string;
  media_type: MediaType;
  status: DocStatus;
  chunk_count: number;
  page_count: number | null;
  error: ProcessingError | null;
  uploaded_by: string | null;
  current_version_id: string | null;
  created_at: string;
  updated_at: string;
  indexed_at: string | null;
}
export interface DocumentDetail extends DocumentSummary {
  versions: Version[];
  latest_job: Job | null;
  collections: { id: string; name: string }[];
  can_manage: boolean;
}
export interface Chunk {
  id: string;
  chunk_index: number;
  content: string;
  section: string | null;
  page_start: number | null;
  page_end: number | null;
  line_start: number | null;
  line_end: number | null;
  char_start: number;
  char_end: number;
  flags: string[];
}
export interface ChunkContext { chunk: Chunk; previous: Chunk | null; next: Chunk | null; document: DocumentSummary }

export interface Collection {
  id: string;
  name: string;
  description: string;
  document_count: number;
  created_at: string;
  updated_at: string;
}
export interface CollectionDetail extends Collection { documents: DocumentSummary[] }

export interface HighlightSegment { text: string; match: boolean }
export interface SearchResult {
  rank: number;
  chunk_id: string;
  document_id: string;
  document_title: string;
  media_type: MediaType;
  section: string | null;
  page_start: number | null;
  page_end: number | null;
  line_start: number | null;
  line_end: number | null;
  location: string;
  similarity: number;
  keyword_score: number | null;
  score: number;
  flags: string[];
  highlights: HighlightSegment[];
}
export interface RetrievalTrace {
  strategy: Strategy;
  top_k: number;
  min_similarity: number;
  max_per_document: number;
  embedding_model: string;
  query: string;
  query_terms: string[];
  rewritten_query?: string | null;
  candidates: { vector: number; keyword: number; merged: number; below_threshold: number; duplicates: number; returned: number };
  timings_ms: Record<string, number>;
  results?: {
    rank: number; chunk_id: string; document_id: string; similarity: number; keyword_score: number | null;
    vector_rank: number | null; keyword_rank: number | null; score: number;
  }[];
}
export interface SearchResponse { results: SearchResult[]; retrieval: RetrievalTrace }

export interface Citation {
  marker: number;
  chunk_id: string | null;
  document_id: string | null;
  document_title: string;
  quote: string;
  passage: string;
  page_start: number | null;
  page_end: number | null;
  line_start: number | null;
  line_end: number | null;
  section: string | null;
  similarity: number;
  source_available: boolean;
}
export type EvidenceLevel = "strong" | "moderate" | "weak" | "insufficient";
export interface Conflict { documents: string[]; markers: number[]; values: string[][]; [k: string]: unknown }
export interface Evidence {
  level: EvidenceLevel;
  basis: string;
  supporting_passages: number;
  distinct_documents: number;
  top_similarity: number;
  retrieved_passages: number;
  conflicts: Conflict[];
  flagged_passages: number;
  related_documents: string[];
  notes: string[];
}
export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  answer_status: "answered" | "insufficient_evidence" | null;
  evidence: Evidence | null;
  retrieval: RetrievalTrace | null;
  provider: string | null;
  created_at: string;
  citations: Citation[];
}
export interface Conversation {
  id: string;
  title: string;
  collection_id: string | null;
  collection_name: string | null;
  message_count: number;
  created_at: string;
  updated_at: string;
}
export interface QuestionResponse { conversation: Conversation; question: Message; answer: Message }

export interface EvalCase {
  id: string;
  position: number;
  question: string;
  expected_document_ids: string[];
  expected_answer_contains: string[];
  expect_insufficient: boolean;
}
export interface Dataset { id: string; name: string; description: string; case_count: number; created_at: string }
export interface DatasetDetail extends Dataset { cases: EvalCase[] }
export type MetricType = "deterministic" | "deterministic (lexical proxy)" | "llm_judge";
export interface RunSummary {
  cases: number;
  answerable_cases: number;
  unanswerable_cases: number;
  metrics: Record<string, number | null>;
  metric_types: Record<string, MetricType | string>;
  not_evaluated: string[];
  config?: Record<string, unknown>;
  [k: string]: unknown;
}
export interface Run {
  id: string;
  dataset_id: string;
  dataset_name: string;
  collection_id: string | null;
  status: "queued" | "running" | "completed" | "failed";
  config: Record<string, unknown> & { strategy?: Strategy; top_k?: number; generator?: string; embedding_model?: string };
  summary: RunSummary | null;
  error: ProcessingError | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}
export interface RunResult {
  id: string;
  position: number;
  question: string;
  retrieved: {
    rank: number; chunk_id: string; document_id: string; document_title: string; similarity: number; score: number;
    relevant: boolean;
  }[];
  metrics: Record<string, number | null>;
  answer: string | null;
  answer_status: string | null;
}
export interface AuditEvent {
  id: number;
  action: string;
  entity_type: string;
  entity_id: string | null;
  actor_email: string | null;
  details: Record<string, unknown>;
  created_at: string;
}
export interface Readiness {
  status: string;
  checks: Record<string, string>;
  providers: { embedding: string; llm: string };
}
