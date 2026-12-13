import { Link } from "react-router";
import { EVIDENCE_STYLE, formatScore, location, parseAnswer, splitQuote } from "../lib/format";
import type { Citation, Evidence, HighlightSegment, Message, RetrievalTrace } from "../lib/types";
import { Badge, cx } from "./ui";

/** Answer prose with [n] markers rendered as buttons that open the cited source. */
export function AnswerText({ message, active, onCite }: { message: Message; active?: number | null; onCite: (marker: number) => void }) {
  const parts = parseAnswer(message.content, message.citations);
  return (
    <div className="whitespace-pre-wrap text-sm leading-6 text-slate-800">
      {parts.map((p, i) =>
        p.kind === "text" ? (
          <span key={i}>{p.text}</span>
        ) : p.citation ? (
          <button
            key={i}
            type="button"
            onClick={() => onCite(p.marker)}
            aria-label={`Source ${p.marker}: ${p.citation.document_title}`}
            aria-pressed={active === p.marker}
            className={cx(
              "mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded px-1 align-text-top text-[11px] font-semibold ring-1 ring-inset",
              active === p.marker ? "bg-brand-700 text-white ring-brand-700" : "bg-brand-50 text-brand-800 ring-brand-100 hover:bg-brand-100",
            )}
          >
            {p.marker}
          </button>
        ) : (
          <span key={i} className="text-slate-400" title="Citation removed: it did not match a retrieved passage">[{p.marker}?]</span>
        ),
      )}
    </div>
  );
}

export function EvidenceBadge({ level }: { level: Evidence["level"] }) {
  const s = EVIDENCE_STYLE[level];
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", s.className)}>{s.label}</span>;
}

/** Evidence indicator: a heuristic label with its inputs shown, never a probability. */
export function EvidencePanel({ evidence, provider }: { evidence: Evidence; provider?: string | null }) {
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <EvidenceBadge level={evidence.level} />
        {provider && <Badge>{provider === "extractive-demo" ? "Extractive demo mode" : provider}</Badge>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-4">
        <div><dt className="text-slate-500">Cited passages</dt><dd className="font-medium text-slate-900">{evidence.supporting_passages}</dd></div>
        <div><dt className="text-slate-500">Source documents</dt><dd className="font-medium text-slate-900">{evidence.distinct_documents}</dd></div>
        <div><dt className="text-slate-500">Top similarity</dt><dd className="font-medium text-slate-900">{formatScore(evidence.top_similarity, 2)}</dd></div>
        <div><dt className="text-slate-500">Retrieved</dt><dd className="font-medium text-slate-900">{evidence.retrieved_passages}</dd></div>
      </dl>
      <p className="text-xs text-slate-500">{evidence.basis}</p>
      {evidence.conflicts.length > 0 && (
        <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200" role="note">
          <p className="font-semibold">Sources disagree</p>
          <ul className="mt-1 list-disc pl-4">
            {evidence.conflicts.map((c, i) => (
              <li key={i}>
                {c.documents[0]} [{c.markers[0]}] says {c.values[0]?.join(", ")}; {c.documents[1]} [{c.markers[1]}] says {c.values[1]?.join(", ")}.
              </li>
            ))}
          </ul>
        </div>
      )}
      {evidence.notes.length > 0 && (
        <ul className="space-y-1 text-xs text-slate-600">
          {evidence.notes.map((n, i) => <li key={i} className="flex gap-1.5"><span aria-hidden="true">•</span>{n}</li>)}
        </ul>
      )}
      {evidence.related_documents.length > 0 && (
        <p className="text-xs text-slate-600">Loosely related documents: {evidence.related_documents.join(", ")}</p>
      )}
    </div>
  );
}

/** One cited source: the exact quote highlighted inside the stored passage, plus its location. */
export function CitationCard({ citation, workspaceId, active, onSelect }: { citation: Citation; workspaceId: string; active?: boolean; onSelect?: () => void }) {
  const [before, quote, after] = splitQuote(citation.passage, citation.quote);
  return (
    <article
      id={`cite-${citation.marker}`}
      className={cx("rounded-md p-3 text-sm ring-1 transition-colors", active ? "bg-brand-50 ring-brand-600" : "bg-white ring-slate-200")}
      aria-current={active || undefined}
      onClick={onSelect}
    >
      <header className="flex items-start gap-2">
        <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded bg-brand-700 text-[11px] font-semibold text-white">{citation.marker}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-900">{citation.document_title}</p>
          <p className="text-xs text-slate-500">{location(citation)} · similarity {formatScore(citation.similarity, 2)}</p>
        </div>
      </header>
      <blockquote className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap border-l-2 border-slate-200 pl-3 text-xs leading-5 text-slate-700">
        {before}
        {quote && <mark>{quote}</mark>}
        {after}
      </blockquote>
      <footer className="mt-2 text-xs">
        {citation.source_available && citation.document_id && citation.chunk_id ? (
          <Link className="text-brand-700 hover:underline" to={`/w/${workspaceId}/documents/${citation.document_id}?chunk=${citation.chunk_id}`}>
            Open in document →
          </Link>
        ) : (
          <span className="text-slate-500">Source deleted or reprocessed: showing the passage saved with this answer.</span>
        )}
      </footer>
    </article>
  );
}

export function Highlighted({ segments }: { segments: HighlightSegment[] }) {
  return (
    <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">
      {segments.map((s, i) => (s.match ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
    </p>
  );
}

/** Collapsible retrieval trace: strategy, candidate counts, thresholds and timings. */
export function TraceDetails({ trace }: { trace: RetrievalTrace }) {
  const c = trace.candidates;
  return (
    <details className="rounded-md bg-slate-50 p-3 text-xs text-slate-600 ring-1 ring-slate-200">
      <summary className="cursor-pointer font-medium text-slate-700">Retrieval trace</summary>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        <div><dt className="inline text-slate-500">Strategy: </dt><dd className="inline">{trace.strategy}</dd></div>
        <div><dt className="inline text-slate-500">Top K: </dt><dd className="inline">{trace.top_k}</dd></div>
        <div><dt className="inline text-slate-500">Min similarity: </dt><dd className="inline">{trace.min_similarity}</dd></div>
        <div><dt className="inline text-slate-500">Embedding model: </dt><dd className="inline">{trace.embedding_model}</dd></div>
        <div><dt className="inline text-slate-500">Per-document cap: </dt><dd className="inline">{trace.max_per_document}</dd></div>
        <div><dt className="inline text-slate-500">Total time: </dt><dd className="inline">{trace.timings_ms.total ?? 0} ms</dd></div>
      </dl>
      {c && (
        <p className="mt-2">
          Candidates: {c.vector} vector, {c.keyword} keyword → {c.merged} merged, {c.below_threshold} below threshold, {c.duplicates} duplicates → {c.returned} returned
        </p>
      )}
      <p className="mt-1">Query terms: {trace.query_terms.length ? trace.query_terms.join(", ") : "none"}</p>
      {trace.rewritten_query && <p className="mt-1">Follow-up resolved as: “{trace.rewritten_query}”</p>}
    </details>
  );
}
