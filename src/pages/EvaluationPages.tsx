import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useParams } from "react-router";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loading, PageHeader, Select } from "../components/ui";
import { api } from "../lib/api";
import { formatDate, formatScore, METRIC_INFO, relativeTime } from "../lib/format";
import type { Run, RunSummary, Strategy } from "../lib/types";
import { can, qk, useWorkspace, useWorkspaceId } from "../lib/workspace";

const RUNNING = ["queued", "running"];
const ORDER = ["recall_at_k", "precision_at_k", "mrr", "hit_rate", "abstention_accuracy", "answer_rate", "citation_validity", "citation_precision", "keyword_match", "lexical_faithfulness", "judge_faithfulness"];

function MetricTypeBadge({ type }: { type: string | undefined }) {
  if (type === "llm_judge") return <Badge className="bg-violet-50 text-violet-800 ring-violet-200">LLM judge</Badge>;
  if (type?.includes("proxy")) return <Badge className="bg-amber-50 text-amber-800 ring-amber-200">Lexical proxy</Badge>;
  return <Badge>Deterministic</Badge>;
}

export function MetricsTable({ summary, compare }: { summary: RunSummary; compare?: RunSummary | null }) {
  const keys = ORDER.filter((k) => k in summary.metrics).concat(Object.keys(summary.metrics).filter((k) => !ORDER.includes(k)));
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
          <tr><th className="py-2 pr-4">Metric</th><th className="py-2 pr-4">Type</th><th className="py-2 pr-4 text-right">Value</th>{compare && <th className="py-2 text-right">Δ vs previous</th>}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {keys.map((k) => {
            const v = summary.metrics[k] ?? null;
            const prev = compare?.metrics[k] ?? null;
            const delta = v !== null && prev !== null ? v - prev : null;
            return (
              <tr key={k}>
                <th scope="row" className="py-2 pr-4 text-left font-medium text-slate-900">
                  {METRIC_INFO[k]?.label ?? k}
                  {METRIC_INFO[k] && <p className="max-w-md text-xs font-normal text-slate-500">{METRIC_INFO[k].help}</p>}
                </th>
                <td className="py-2 pr-4"><MetricTypeBadge type={summary.metric_types[k]} /></td>
                <td className="py-2 pr-4 text-right font-mono tabular-nums">{v === null ? <span className="text-slate-400" title="Not evaluated">n/a</span> : v.toFixed(3)}</td>
                {compare && <td className={cx("py-2 text-right font-mono text-xs tabular-nums", delta && delta > 0 ? "text-emerald-700" : delta && delta < 0 ? "text-rose-700" : "text-slate-400")}>{delta === null ? "—" : `${delta > 0 ? "+" : ""}${delta.toFixed(3)}`}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {summary.not_evaluated.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">Not evaluated in this run: {summary.not_evaluated.map((k) => METRIC_INFO[k]?.label ?? k).join(", ")}. LLM-judge metrics need a configured judge model; they are never estimated.</p>
      )}
    </div>
  );
}

export function EvaluationsPage() {
  const w = useWorkspaceId();
  const { data: ws } = useWorkspace();
  const qc = useQueryClient();
  const datasets = useQuery({ queryKey: qk.datasets(w), queryFn: () => api.evaluations.datasets(w) });
  const collections = useQuery({ queryKey: qk.collections(w), queryFn: () => api.collections.list(w) });
  const runs = useQuery({
    queryKey: qk.runs(w),
    queryFn: () => api.evaluations.runs(w, { limit: 50 }),
    refetchInterval: (q) => (q.state.data?.data.some((r) => RUNNING.includes(r.status)) ? 2000 : false),
  });
  const [form, setForm] = useState({ dataset: "", collection: "", strategy: "hybrid" as Strategy, topK: 5, answers: true });
  const start = useMutation({
    mutationFn: () => api.evaluations.start(w, {
      dataset_id: form.dataset || datasets.data?.[0]?.id || "", collection_id: form.collection || undefined,
      strategy: form.strategy, top_k: form.topK, generate_answers: form.answers,
    }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.runs(w) }),
  });
  const manage = can(ws, "manage_evaluations");
  const completed = (runs.data?.data ?? []).filter((r) => r.status === "completed" && r.summary);
  const latest = completed[0];
  const previous = latest ? completed.find((r) => r.id !== latest.id && r.dataset_id === latest.dataset_id) : undefined;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    start.mutate();
  }

  return (
    <>
      <PageHeader title="RAG evaluation" description="Measure retrieval and answer quality against a dataset of questions with known source documents. Deterministic metrics are reproducible; LLM-judge metrics appear only when a judge model is configured." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={latest ? `Latest run: ${latest.dataset_name}` : "Latest run"} actions={latest && <Link className="text-sm text-brand-700 hover:underline" to={latest.id}>Case results →</Link>}>
            {runs.isPending ? <Loading /> : latest?.summary ? (
              <>
                <p className="mb-3 text-xs text-slate-500">
                  {latest.summary.cases} cases ({latest.summary.answerable_cases} answerable, {latest.summary.unanswerable_cases} unanswerable) · {String(latest.config.strategy)} · top {String(latest.config.top_k)} · {String(latest.config.generator ?? "")} · {relativeTime(latest.created_at)}
                </p>
                <MetricsTable summary={latest.summary} compare={previous?.summary} />
              </>
            ) : <Empty title="No completed runs yet">Start a run with the form. With the demo knowledge base loaded, the “Lumen Fieldworks demo” dataset is available.</Empty>}
          </Card>
          <Card title="Run history">
            {runs.data?.data.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="py-2 pr-3">Run</th><th className="py-2 pr-3">Config</th><th className="py-2 pr-3 text-right">Recall@K</th><th className="py-2 pr-3 text-right">MRR</th><th className="py-2 text-right">Abstention</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {runs.data.data.map((r: Run) => (
                      <tr key={r.id}>
                        <td className="py-2 pr-3"><Link to={r.id} className="font-medium hover:underline">{r.dataset_name}</Link><p className="text-xs text-slate-500">{r.status} · {relativeTime(r.created_at)}</p></td>
                        <td className="py-2 pr-3 text-xs text-slate-600">{String(r.config.strategy)} · k={String(r.config.top_k)}{r.collection_id ? " · collection" : ""}</td>
                        <td className="py-2 pr-3 text-right font-mono">{formatScore(r.summary?.metrics.recall_at_k)}</td>
                        <td className="py-2 pr-3 text-right font-mono">{formatScore(r.summary?.metrics.mrr)}</td>
                        <td className="py-2 text-right font-mono">{formatScore(r.summary?.metrics.abstention_accuracy)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-sm text-slate-500">No runs yet.</p>}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Start a run">
            {!manage ? <p className="text-sm text-slate-500">Only workspace owners and admins can start evaluation runs.</p> : datasets.data?.length === 0 ? (
              <p className="text-sm text-slate-500">No datasets in this workspace. Load the demo knowledge base from the dashboard, or create one through the API.</p>
            ) : (
              <form className="space-y-3 text-sm" onSubmit={onSubmit}>
                <ErrorNote error={start.error} />
                <label className="block">Dataset
                  <Select className="mt-1" value={form.dataset} onChange={(e) => setForm({ ...form, dataset: e.target.value })}>
                    {(datasets.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name} ({d.case_count})</option>)}
                  </Select>
                </label>
                <label className="block">Scope
                  <Select className="mt-1" value={form.collection} onChange={(e) => setForm({ ...form, collection: e.target.value })}>
                    <option value="">Whole workspace</option>
                    {(collections.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">Strategy
                    <Select className="mt-1" value={form.strategy} onChange={(e) => setForm({ ...form, strategy: e.target.value as Strategy })}>
                      <option value="hybrid">Hybrid</option><option value="vector">Vector</option><option value="keyword">Keyword</option>
                    </Select>
                  </label>
                  <label className="block">Top K
                    <Select className="mt-1" value={form.topK} onChange={(e) => setForm({ ...form, topK: Number(e.target.value) })}>
                      {[3, 5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                    </Select>
                  </label>
                </div>
                <label className="flex items-center gap-2"><input type="checkbox" checked={form.answers} onChange={(e) => setForm({ ...form, answers: e.target.checked })} /> Generate answers (needed for answer and citation metrics)</label>
                <Button type="submit" busy={start.isPending}>Start run</Button>
              </form>
            )}
          </Card>
          <Card title="How to read these numbers">
            <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
              <li>Scores are measured on this dataset only. A small, hand-written dataset says little about other documents or questions.</li>
              <li>Lexical faithfulness checks word overlap with the cited passages; it does not understand meaning.</li>
              <li>The evidence level shown with answers is a heuristic, not a calibrated probability.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

export function EvaluationRunPage() {
  const w = useWorkspaceId();
  const { runId = "" } = useParams();
  const run = useQuery({
    queryKey: qk.run(w, runId),
    queryFn: () => api.evaluations.run(w, runId),
    refetchInterval: (q) => (q.state.data && RUNNING.includes(q.state.data.status) ? 1500 : false),
  });
  const done = run.data?.status === "completed";
  const results = useQuery({ queryKey: [...qk.run(w, runId), "results"], queryFn: () => api.evaluations.results(w, runId), enabled: done });
  const [filter, setFilter] = useState<"all" | "misses">("all");

  if (run.isPending) return <Loading />;
  if (run.isError) return <ErrorNote error={run.error} />;
  const r = run.data;
  const rows = (results.data ?? []).filter((x) => filter === "all" || (x.metrics.recall_at_k ?? 1) < 1 || x.metrics.abstained_correctly === 0 || x.metrics.answered === 0);

  return (
    <>
      <PageHeader back={{ to: `/w/${w}/evaluations`, label: "Evaluation" }} title={r.dataset_name} description={`${r.status} · ${String(r.config.strategy)} · top ${String(r.config.top_k)} · embeddings ${String(r.config.embedding_model ?? "")} · ${String(r.config.generator ?? "")} · started ${formatDate(r.started_at)}`} />
      {r.error && <ErrorNote error={new Error(`${r.error.code}: ${r.error.message}`)} className="mb-4" />}
      {RUNNING.includes(r.status) && <Loading label="Run in progress…" />}
      {r.summary && <Card title="Summary" className="mb-6"><MetricsTable summary={r.summary} /></Card>}
      {done && (
        <Card title="Per-case results" actions={
          <Select className="w-auto py-1 text-sm" value={filter} onChange={(e) => setFilter(e.target.value as "all" | "misses")} aria-label="Filter cases">
            <option value="all">All cases</option><option value="misses">Misses only</option>
          </Select>
        }>
          {results.isPending ? <Loading /> : (
            <ol className="space-y-4">
              {rows.map((x) => (
                <li key={x.id} className="rounded-md p-3 ring-1 ring-slate-200">
                  <p className="text-sm font-medium text-slate-900">{x.position}. {x.question}</p>
                  <div className="mt-1 flex flex-wrap gap-1 text-xs">
                    {Object.entries(x.metrics).filter(([, v]) => v !== null).map(([k, v]) => <Badge key={k}>{METRIC_INFO[k]?.label ?? k}: {typeof v === "number" ? v.toFixed(2) : String(v)}</Badge>)}
                  </div>
                  <ol className="mt-2 space-y-0.5 text-xs">
                    {x.retrieved.map((h) => (
                      <li key={h.chunk_id} className={h.relevant ? "text-emerald-800" : "text-slate-500"}>
                        {h.rank}. {h.document_title} · sim {h.similarity.toFixed(2)} {h.relevant ? "✓ expected" : ""}
                      </li>
                    ))}
                    {x.retrieved.length === 0 && <li className="text-slate-500">Nothing retrieved above the threshold.</li>}
                  </ol>
                  {x.answer !== null && <p className="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs text-slate-700"><span className="font-medium">{x.answer_status}:</span> {x.answer}</p>}
                </li>
              ))}
              {rows.length === 0 && <p className="text-sm text-slate-500">No cases match this filter.</p>}
            </ol>
          )}
        </Card>
      )}
    </>
  );
}
