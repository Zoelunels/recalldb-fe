import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { Button, Card, Empty, ErrorNote, PageHeader, Stat, StatusBadge } from "../components/ui";
import { api } from "../lib/api";
import { formatScore, relativeTime } from "../lib/format";
import type { DocStatus } from "../lib/types";
import { can, qk, useWorkspace, useWorkspaceId } from "../lib/workspace";

const ORDER: DocStatus[] = ["indexed", "processing", "queued", "uploaded", "failed"];

export function DashboardPage() {
  const w = useWorkspaceId();
  const { data: ws } = useWorkspace();
  const qc = useQueryClient();
  const recent = useQuery({ queryKey: [...qk.documents(w), "recent"], queryFn: () => api.documents.list(w, { limit: 5 }) });
  const convs = useQuery({ queryKey: [...qk.conversations(w), "recent"], queryFn: () => api.questions.conversations(w, { limit: 5 }) });
  const runs = useQuery({ queryKey: [...qk.runs(w), "latest"], queryFn: () => api.evaluations.runs(w, { limit: 1 }) });
  const ready = useQuery({ queryKey: ["ready"], queryFn: api.ready, staleTime: 60_000 });
  const demo = useMutation({
    mutationFn: () => api.workspaces.loadDemo(w),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ws", w] }),
  });
  if (!ws) return null;
  const s = ws.stats;
  const latest = runs.data?.data[0];

  return (
    <>
      <PageHeader
        title={ws.name}
        description={ws.description || "Workspace overview"}
        actions={<><Link to="upload"><Button>Upload documents</Button></Link><Link to="ask"><Button variant="secondary">Ask a question</Button></Link></>}
      />
      {s.documents === 0 && (
        <Card className="mb-6">
          <Empty
            title="This workspace has no documents yet"
            action={can(ws, "manage_evaluations") && (
              <Button variant="secondary" busy={demo.isPending} onClick={() => demo.mutate()}>Load the demo knowledge base</Button>
            )}
          >
            Upload PDF, TXT or Markdown files. The demo loads seven documents about a fictional company, “Lumen Fieldworks”, plus an evaluation dataset.
          </Empty>
          <ErrorNote error={demo.error} className="mt-3" />
        </Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Documents" value={s.documents} hint={ORDER.filter((k) => s.documents_by_status[k]).map((k) => `${s.documents_by_status[k]} ${k}`).join(" · ") || "none"} />
        <Stat label="Indexed passages" value={s.chunks} hint="Searchable chunks" />
        <Stat label="Collections" value={s.collections} />
        <Stat label="Members" value={s.members} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Recent documents" actions={<Link className="text-sm text-brand-700 hover:underline" to="documents">All documents</Link>}>
          {recent.data?.data.length ? (
            <ul className="divide-y divide-slate-100">
              {recent.data.data.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Link to={`documents/${d.id}`} className="truncate text-slate-800 hover:underline">{d.title}</Link>
                  <StatusBadge status={d.status} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No documents yet.</p>}
        </Card>
        <Card title="Your recent conversations" actions={<Link className="text-sm text-brand-700 hover:underline" to="conversations">History</Link>}>
          {convs.data?.data.length ? (
            <ul className="divide-y divide-slate-100">
              {convs.data.data.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Link to={`ask/${c.id}`} className="truncate text-slate-800 hover:underline">{c.title}</Link>
                  <span className="shrink-0 text-xs text-slate-500">{relativeTime(c.updated_at)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No conversations yet. Conversations are private to you.</p>}
        </Card>
        <Card title="Latest evaluation" actions={<Link className="text-sm text-brand-700 hover:underline" to="evaluations">Evaluation</Link>}>
          {latest?.summary ? (
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div><p className="text-xs text-slate-500">Recall@{String(latest.config.top_k ?? "K")}</p><p className="text-lg font-semibold">{formatScore(latest.summary.metrics.recall_at_k)}</p></div>
              <div><p className="text-xs text-slate-500">MRR</p><p className="text-lg font-semibold">{formatScore(latest.summary.metrics.mrr)}</p></div>
              <div><p className="text-xs text-slate-500">Abstention</p><p className="text-lg font-semibold">{formatScore(latest.summary.metrics.abstention_accuracy)}</p></div>
              <p className="col-span-3 text-xs text-slate-500">{latest.dataset_name} · {String(latest.config.strategy)} · {relativeTime(latest.created_at)}</p>
            </div>
          ) : <p className="text-sm text-slate-500">{latest ? `Latest run is ${latest.status}.` : "No evaluation runs yet."}</p>}
        </Card>
        <Card title="Providers">
          {ready.data ? (
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Embeddings</dt><dd className="font-mono text-xs">{ready.data.providers.embedding}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Answer generation</dt><dd className="font-mono text-xs">{ready.data.providers.llm}</dd></div>
              {ready.data.providers.llm === "extractive-demo" && (
                <p className="pt-2 text-xs text-slate-500">Demo mode: answers quote the retrieved passages verbatim. No language model is called.</p>
              )}
            </dl>
          ) : <p className="text-sm text-slate-500">Provider status unavailable.</p>}
        </Card>
      </div>
    </>
  );
}
