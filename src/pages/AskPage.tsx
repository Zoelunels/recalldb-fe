import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { AnswerText, CitationCard, EvidencePanel, TraceDetails } from "../components/evidence";
import { Badge, Button, Card, ConfirmDialog, cx, Empty, ErrorNote, Loading, PageHeader, Pagination, Select, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { relativeTime } from "../lib/format";
import type { Message } from "../lib/types";
import { qk, useWorkspaceId } from "../lib/workspace";

const SUGGESTIONS = [
  "How many days of annual leave do full-time staff get?",
  "What is the daily per diem for domestic travel?",
  "Who is paged for a SEV1 incident?",
];

export function AskPage() {
  const w = useWorkspaceId();
  const { conversationId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [question, setQuestion] = useState("");
  const [collection, setCollection] = useState(params.get("collection") ?? "");
  const [selected, setSelected] = useState<{ messageId: string; marker: number } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const collections = useQuery({ queryKey: qk.collections(w), queryFn: () => api.collections.list(w) });
  const conversation = useQuery({
    queryKey: [...qk.conversations(w), conversationId],
    queryFn: () => api.questions.conversation(w, conversationId ?? ""),
    enabled: !!conversationId,
  });
  const messages = useQuery({
    queryKey: qk.messages(w, conversationId ?? "new"),
    queryFn: () => api.questions.messages(w, conversationId ?? ""),
    enabled: !!conversationId,
  });

  const ask = useMutation({
    mutationFn: (q: string) =>
      api.questions.ask(w, { question: q, conversation_id: conversationId, collection_id: conversationId ? undefined : collection || undefined }),
    onSuccess: (res) => {
      setQuestion("");
      qc.setQueryData<Message[]>(qk.messages(w, res.conversation.id), (prev) => [...(prev ?? []), res.question, res.answer]);
      qc.setQueryData([...qk.conversations(w), res.conversation.id], res.conversation);
      void qc.invalidateQueries({ queryKey: qk.conversations(w), exact: true });
      setSelected(res.answer.citations[0] ? { messageId: res.answer.id, marker: res.answer.citations[0].marker } : null);
      if (res.conversation.id !== conversationId) navigate(`/w/${w}/ask/${res.conversation.id}`, { replace: !!conversationId });
    },
  });

  const list = useMemo(() => (conversationId ? messages.data ?? [] : []), [conversationId, messages.data]);
  const lastAnswer = useMemo(() => [...list].reverse().find((m) => m.role === "assistant"), [list]);
  const active = useMemo(() => {
    const msg = list.find((m) => m.id === selected?.messageId) ?? lastAnswer;
    return msg ? { msg, marker: selected?.messageId === msg.id ? selected.marker : msg.citations[0]?.marker ?? null } : null;
  }, [list, selected, lastAnswer]);

  // Braces matter: newer browsers return a Promise from scrollIntoView, and an effect must return a cleanup or nothing.
  useEffect(() => {
    void bottom.current?.scrollIntoView?.({ block: "end" });
  }, [list.length, ask.isPending]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const q = question.trim();
    if (q.length >= 3 && !ask.isPending) ask.mutate(q);
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
  }
  const scopeName = conversation.data?.collection_name ?? collections.data?.find((c) => c.id === collection)?.name;

  return (
    <>
      <PageHeader
        title={conversation.data?.title ?? "Ask your documents"}
        description={conversationId ? `Scope: ${scopeName ? `“${scopeName}” collection` : "whole workspace"}` : "Answers are built only from retrieved passages, and every claim links to its source. If the documents do not contain the answer, RecallDB says so."}
        actions={conversationId && <Link to={`/w/${w}/ask`}><Button variant="secondary">New conversation</Button></Link>}
      />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="flex min-h-[60vh] flex-col lg:col-span-3">
          <div className="flex-1 space-y-4" aria-live="polite">
            {conversationId && messages.isPending && <Loading />}
            <ErrorNote error={messages.error ?? conversation.error} />
            {!conversationId && (
              <Empty title="Ask a question about this workspace's documents">
                <span className="mt-2 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => <button key={s} type="button" className="rounded-full bg-white px-3 py-1 text-xs text-slate-700 ring-1 ring-slate-200 hover:ring-brand-600" onClick={() => setQuestion(s)}>{s}</button>)}
                </span>
              </Empty>
            )}
            {list.map((m) => m.role === "user" ? (
              <div key={m.id} className="ml-auto max-w-[85%] rounded-lg bg-brand-700 px-4 py-2 text-sm text-white">{m.content}</div>
            ) : (
              <article key={m.id} className={cx("rounded-lg bg-white p-4 shadow-sm ring-1", active?.msg.id === m.id ? "ring-brand-600" : "ring-slate-200")} aria-label="Answer">
                {m.answer_status === "insufficient_evidence" && <Badge className="mb-2 bg-slate-100 text-slate-700 ring-slate-300">Insufficient evidence</Badge>}
                <AnswerText message={m} active={active?.msg.id === m.id ? active.marker : null} onCite={(marker) => setSelected({ messageId: m.id, marker })} />
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  {m.citations.length > 0 && <span>{m.citations.length} source{m.citations.length > 1 ? "s" : ""}</span>}
                  {m.evidence && <span>· {m.evidence.level} evidence</span>}
                  {m.provider && <span>· {m.provider}</span>}
                  <button type="button" className="ml-auto text-brand-700 hover:underline" onClick={() => setSelected({ messageId: m.id, marker: m.citations[0]?.marker ?? 0 })}>Inspect</button>
                </div>
              </article>
            ))}
            {ask.isPending && <p className="text-sm text-slate-500" role="status">Retrieving passages and composing an answer…</p>}
            <div ref={bottom} />
          </div>
          <form onSubmit={submit} className="sticky bottom-0 mt-4 space-y-2 bg-slate-50 pb-2 pt-2">
            <ErrorNote error={ask.error} />
            {!conversationId && (
              <label className="flex items-center gap-2 text-sm text-slate-700">Scope
                <Select className="w-auto py-1" value={collection} onChange={(e) => setCollection(e.target.value)}>
                  <option value="">Whole workspace</option>
                  {(collections.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </label>
            )}
            <div className="flex items-end gap-2">
              <label className="sr-only" htmlFor="question">Question</label>
              <Textarea id="question" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={onKey} placeholder={conversationId ? "Ask a follow-up…" : "Ask a question"} maxLength={2000} />
              <Button type="submit" busy={ask.isPending} disabled={question.trim().length < 3}>Ask</Button>
            </div>
            <p className="text-xs text-slate-500">Enter to send · Shift+Enter for a new line</p>
          </form>
        </div>
        <aside className="space-y-4 lg:col-span-2" aria-label="Sources and evidence">
          {active ? (
            <>
              {active.msg.evidence && <Card title="Evidence"><EvidencePanel evidence={active.msg.evidence} provider={active.msg.provider} /></Card>}
              <Card title="Sources">
                {active.msg.citations.length === 0 ? <p className="text-sm text-slate-500">No passages were cited for this answer.</p> : (
                  <div className="space-y-3">
                    {active.msg.citations.map((c) => (
                      <CitationCard key={c.marker} citation={c} workspaceId={w} active={c.marker === active.marker} onSelect={() => setSelected({ messageId: active.msg.id, marker: c.marker })} />
                    ))}
                  </div>
                )}
              </Card>
              {active.msg.retrieval && <TraceDetails trace={active.msg.retrieval} />}
            </>
          ) : <p className="text-sm text-slate-500">Sources and evidence for the selected answer appear here.</p>}
        </aside>
      </div>
    </>
  );
}

export function ConversationsPage() {
  const w = useWorkspaceId();
  const qc = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const list = useQuery({ queryKey: [...qk.conversations(w), offset], queryFn: () => api.questions.conversations(w, { limit: 20, offset }) });
  const remove = useMutation({
    mutationFn: (id: string) => api.questions.remove(w, id),
    onSuccess: () => { setPending(null); void qc.invalidateQueries({ queryKey: qk.conversations(w) }); },
  });

  return (
    <>
      <PageHeader title="Conversations" description="Your question history in this workspace. Conversations are private: other members cannot see them." actions={<Link to="../ask" relative="path"><Button>New conversation</Button></Link>} />
      <ErrorNote error={remove.error} className="mb-3" />
      {list.isPending ? <Loading /> : list.isError ? <ErrorNote error={list.error} /> : list.data.data.length === 0 ? (
        <Empty title="No conversations yet" action={<Link to="../ask" relative="path"><Button variant="secondary">Ask a question</Button></Link>} />
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          {list.data.data.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <Link to={`/w/${w}/ask/${c.id}`} className="block truncate font-medium text-slate-900 hover:underline">{c.title}</Link>
                <p className="text-xs text-slate-500">{c.message_count / 2} question{c.message_count === 2 ? "" : "s"} · {c.collection_name ? `“${c.collection_name}” collection` : "whole workspace"} · {relativeTime(c.updated_at)}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setPending(c.id)} aria-label={`Delete conversation ${c.title}`}>Delete</Button>
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pagination offset={offset} limit={20} total={list.data.page.total} onChange={setOffset} />}
      <ConfirmDialog open={!!pending} title="Delete this conversation?" danger confirmLabel="Delete" busy={remove.isPending} onClose={() => setPending(null)} onConfirm={() => pending && remove.mutate(pending)}>
        Its questions, answers and saved citations are removed permanently.
      </ConfirmDialog>
    </>
  );
}
