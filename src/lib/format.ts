import type { Citation, Chunk, DocStatus, EvidenceLevel, MediaType } from "./types";

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Date and time, or "—" when the value is missing or not a valid timestamp (never "Invalid Date"). */
export function formatDate(iso: string | null | undefined): string {
  return parseDate(iso)?.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) ?? "—";
}

/** Time of day, or "" when the value is missing or not a valid timestamp. */
export function formatTime(iso: string | null | undefined): string {
  return parseDate(iso)?.toLocaleTimeString() ?? "";
}

export function relativeTime(iso: string, now = Date.now()): string {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : new Date(iso).toLocaleDateString();
}

export function formatScore(n: number | null | undefined, digits = 3): string {
  return n === null || n === undefined ? "n/a" : n.toFixed(digits);
}

export const MEDIA_LABEL: Record<MediaType, string> = {
  "application/pdf": "PDF",
  "text/plain": "Text",
  "text/markdown": "Markdown",
};

export const STATUS_STYLE: Record<DocStatus, string> = {
  uploaded: "bg-slate-100 text-slate-700",
  queued: "bg-amber-50 text-amber-800",
  processing: "bg-sky-50 text-sky-800",
  indexed: "bg-emerald-50 text-emerald-800",
  failed: "bg-rose-50 text-rose-800",
};

export const PROCESSING: DocStatus[] = ["queued", "processing"];

export const EVIDENCE_STYLE: Record<EvidenceLevel, { label: string; className: string }> = {
  strong: { label: "Strong evidence", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  moderate: { label: "Moderate evidence", className: "bg-sky-50 text-sky-800 ring-sky-200" },
  weak: { label: "Weak evidence", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  insufficient: { label: "Insufficient evidence", className: "bg-slate-100 text-slate-700 ring-slate-200" },
};

type Located = Pick<Chunk, "section" | "page_start" | "page_end" | "line_start" | "line_end">;

/** "Section › p. 2" / "lines 4–9": where a passage sits in its source document. */
export function location(c: Located): string {
  const parts: string[] = [];
  if (c.section) parts.push(c.section.replaceAll(" > ", " › "));
  if (c.page_start) parts.push(c.page_end && c.page_end !== c.page_start ? `pp. ${c.page_start}–${c.page_end}` : `p. ${c.page_start}`);
  else if (c.line_start)
    parts.push(c.line_end && c.line_end !== c.line_start ? `lines ${c.line_start}–${c.line_end}` : `line ${c.line_start}`);
  return parts.join(" · ") || "Location unavailable";
}

export type AnswerPart = { kind: "text"; text: string } | { kind: "cite"; marker: number; citation?: Citation };

/** Split answer text into prose and [n] citation markers, resolving each marker to its citation. */
export function parseAnswer(text: string, citations: Citation[]): AnswerPart[] {
  const byMarker = new Map(citations.map((c) => [c.marker, c]));
  const parts: AnswerPart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\[(\d{1,3})\]/g)) {
    const idx = m.index ?? 0;
    if (idx > last) parts.push({ kind: "text", text: text.slice(last, idx) });
    const marker = Number(m[1]);
    parts.push({ kind: "cite", marker, citation: byMarker.get(marker) });
    last = idx + m[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/** Locate a quote inside its passage so the UI can highlight exactly what was cited. */
export function splitQuote(passage: string, quote: string): [string, string, string] {
  const q = quote.trim();
  const i = q ? passage.indexOf(q) : -1;
  if (i < 0) return [passage, "", ""];
  return [passage.slice(0, i), q, passage.slice(i + q.length)];
}

export const METRIC_INFO: Record<string, { label: string; help: string }> = {
  recall_at_k: { label: "Recall@K", help: "Share of expected documents that appear in the top K results (answerable cases)." },
  precision_at_k: { label: "Precision@K", help: "Share of the top K results that come from an expected document." },
  mrr: { label: "MRR", help: "Mean reciprocal rank of the first relevant result." },
  hit_rate: { label: "Hit rate", help: "Share of answerable cases with at least one relevant result in the top K." },
  citation_validity: { label: "Citation validity", help: "Share of citations that point at a passage actually retrieved for the question." },
  citation_precision: { label: "Citation precision", help: "Share of cited passages that come from an expected document." },
  keyword_match: { label: "Answer keyword match", help: "Share of expected phrases present in the answer." },
  answer_rate: { label: "Answer rate", help: "Share of answerable cases where the system gave an answer instead of abstaining." },
  abstention_accuracy: { label: "Abstention accuracy", help: "Share of unanswerable cases where the system correctly reported insufficient evidence." },
  lexical_faithfulness: {
    label: "Lexical faithfulness",
    help: "Share of answer sentences whose content words mostly appear in the cited passages. A deterministic proxy, not a judgement of meaning.",
  },
  judge_faithfulness: {
    label: "Judge faithfulness",
    help: "Share of answer claims an LLM judge found supported. Only computed when a judge model is configured.",
  },
};
