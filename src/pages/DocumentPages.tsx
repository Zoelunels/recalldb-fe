import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type DragEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import {
  Badge, Button, Card, ConfirmDialog, cx, Empty, ErrorNote, Input, Loading, PageHeader, Pagination, Select,
  StatusBadge,
} from "../components/ui";
import { api, downloadFile } from "../lib/api";
import { formatBytes, formatDate, formatTime, location, MEDIA_LABEL, PROCESSING, relativeTime } from "../lib/format";
import { checkFile } from "../lib/schemas";
import type { DocumentDetail, DocStatus } from "../lib/types";
import { qk, useWorkspaceId } from "../lib/workspace";

const PAGE = 20;

// ---------------------------------------------------------------- library
export function DocumentsPage() {
  const w = useWorkspaceId();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const mediaType = params.get("media_type") ?? "";
  const q = params.get("q") ?? "";
  const offset = Number(params.get("offset") ?? 0);
  const [text, setText] = useState(q);

  const list = useQuery({
    queryKey: [...qk.documents(w), { status, mediaType, q, offset }],
    queryFn: () => api.documents.list(w, { status, media_type: mediaType, q, limit: PAGE, offset }),
    // Poll while anything on screen is still being processed.
    refetchInterval: (query) => (query.state.data?.data.some((d) => PROCESSING.includes(d.status)) ? 2000 : false),
  });

  function set(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "offset") next.delete("offset");
    setParams(next, { replace: true });
  }

  return (
    <>
      <PageHeader title="Documents" description="Every document in this workspace, its processing state and how many passages are searchable." actions={<Link to="../upload" relative="path"><Button>Upload</Button></Link>} />
      <form className="mb-4 flex flex-wrap gap-2" role="search" onSubmit={(e) => { e.preventDefault(); set("q", text.trim()); }}>
        <label className="sr-only" htmlFor="doc-q">Filter by title or filename</label>
        <Input id="doc-q" className="max-w-xs" placeholder="Filter by title or filename" value={text} onChange={(e) => setText(e.target.value)} />
        <label className="sr-only" htmlFor="doc-status">Status</label>
        <Select id="doc-status" className="w-auto" value={status} onChange={(e) => set("status", e.target.value)}>
          <option value="">All statuses</option>
          {(["uploaded", "queued", "processing", "indexed", "failed"] satisfies DocStatus[]).map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
        <label className="sr-only" htmlFor="doc-type">Type</label>
        <Select id="doc-type" className="w-auto" value={mediaType} onChange={(e) => set("media_type", e.target.value)}>
          <option value="">All types</option>
          {Object.entries(MEDIA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>
      {list.isPending ? <Loading /> : list.isError ? <ErrorNote error={list.error} /> : list.data.data.length === 0 ? (
        <Empty title={q || status || mediaType ? "No documents match these filters" : "No documents yet"} action={<Link to="../upload" relative="path"><Button variant="secondary">Upload a document</Button></Link>} />
      ) : (
        <div className="overflow-x-auto rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Title</th><th className="px-4 py-2">Type</th><th className="px-4 py-2">Status</th><th className="px-4 py-2 text-right">Passages</th><th className="px-4 py-2">Updated</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.data.data.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="max-w-sm px-4 py-2">
                    <Link to={d.id} className="block truncate font-medium text-slate-900 hover:underline">{d.title}</Link>
                    <span className="block truncate text-xs text-slate-500">{d.filename}</span>
                    {d.error && <span className="block truncate text-xs text-rose-700">{d.error.message}</span>}
                  </td>
                  <td className="px-4 py-2"><Badge>{MEDIA_LABEL[d.media_type]}</Badge></td>
                  <td className="px-4 py-2"><StatusBadge status={d.status} /></td>
                  <td className="px-4 py-2 text-right tabular-nums">{d.chunk_count}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-500">{relativeTime(d.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && <Pagination offset={offset} limit={PAGE} total={list.data.page.total} onChange={(o) => set("offset", String(o))} />}
    </>
  );
}

// ---------------------------------------------------------------- upload
interface UploadItem { file: File; state: "pending" | "uploading" | "done" | "error"; error?: string; doc?: DocumentDetail }

export function UploadPage() {
  const w = useWorkspaceId();
  const qc = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [autoProcess, setAutoProcess] = useState(true);
  const [dragging, setDragging] = useState(false);
  const busy = items.some((i) => i.state === "uploading");

  function add(files: FileList | null) {
    if (!files) return;
    // Copy now: a FileList is live. Resetting the input (done right after this call) empties it, and a
    // drop's dataTransfer is cleared after the event, while React may run a state updater later.
    const added = Array.from(files, (file): UploadItem => {
      const err = checkFile(file);
      return err ? { file, state: "error", error: err } : { file, state: "pending" };
    });
    if (added.length > 0) setItems((prev) => [...prev, ...added]);
  }

  async function uploadAll() {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || item.state !== "pending") continue;
      setItems((prev) => prev.map((x, j) => (j === i ? { ...x, state: "uploading" } : x)));
      try {
        const doc = await api.documents.upload(w, item.file, { autoProcess });
        setItems((prev) => prev.map((x, j) => (j === i ? { ...x, state: "done", doc } : x)));
      } catch (e) {
        setItems((prev) => prev.map((x, j) => (j === i ? { ...x, state: "error", error: (e as Error).message } : x)));
      }
    }
    void qc.invalidateQueries({ queryKey: ["ws", w] });
  }

  return (
    <>
      <PageHeader title="Upload documents" description="PDF, TXT and Markdown files up to 10 MB. Files are validated, then text is extracted, split into passages and indexed in the background." back={{ to: `/w/${w}/documents`, label: "Documents" }} />
      <Card>
        <label
          htmlFor="file-input"
          onDragOver={(e: DragEvent) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e: DragEvent) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files); }}
          className={cx("flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center", dragging ? "border-brand-600 bg-brand-50" : "border-slate-300 hover:border-slate-400")}
        >
          <span className="text-sm font-medium text-slate-900">Drop files here or choose files</span>
          <span className="mt-1 text-xs text-slate-500">.pdf, .txt, .md · scanned PDFs without a text layer cannot be indexed (no OCR)</span>
          <input id="file-input" type="file" multiple accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown" className="sr-only" onChange={(e: ChangeEvent<HTMLInputElement>) => { add(e.target.files); e.target.value = ""; }} />
        </label>
        <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={autoProcess} onChange={(e) => setAutoProcess(e.target.checked)} className="rounded border-slate-300" />
          Process immediately after upload
        </label>
        {items.length > 0 && (
          <ul className="mt-4 divide-y divide-slate-100 text-sm" aria-live="polite">
            {items.map((it, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{it.file.name}</p>
                  <p className="text-xs text-slate-500">{formatBytes(it.file.size)}</p>
                </div>
                <div className="shrink-0 text-right text-xs">
                  {it.state === "pending" && <span className="text-slate-500">Ready</span>}
                  {it.state === "uploading" && <span className="text-sky-700">Uploading…</span>}
                  {it.state === "done" && it.doc && <Link className="text-emerald-700 hover:underline" to={`/w/${w}/documents/${it.doc.id}`}>Uploaded · {it.doc.status} →</Link>}
                  {it.state === "error" && <span role="alert" className="text-rose-700">{it.error}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex gap-2">
          <Button onClick={() => void uploadAll()} busy={busy} disabled={!items.some((i) => i.state === "pending")}>Upload</Button>
          {items.length > 0 && <Button variant="ghost" disabled={busy} onClick={() => setItems([])}>Clear</Button>}
        </div>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- processing detail
export function DocumentDetailPage() {
  const w = useWorkspaceId();
  const { documentId = "" } = useParams();
  const [params] = useSearchParams();
  const focusChunk = params.get("chunk");
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const [chunkOffset, setChunkOffset] = useState(0);

  const doc = useQuery({
    queryKey: qk.document(w, documentId),
    queryFn: () => api.documents.get(w, documentId),
    refetchInterval: (q) => (q.state.data && PROCESSING.includes(q.state.data.status) ? 1500 : false),
  });
  const indexed = doc.data?.status === "indexed";
  const chunks = useQuery({
    queryKey: [...qk.document(w, documentId), "chunks", chunkOffset],
    queryFn: () => api.documents.chunks(w, documentId, { limit: 50, offset: chunkOffset }),
    enabled: indexed,
  });
  const focused = useQuery({
    queryKey: [...qk.document(w, documentId), "chunk", focusChunk],
    queryFn: () => api.documents.chunk(w, documentId, focusChunk ?? ""),
    enabled: !!focusChunk,
    retry: false,
  });
  const jobs = useQuery({ queryKey: [...qk.document(w, documentId), "jobs", doc.data?.latest_job?.status], queryFn: () => api.documents.jobs(w, documentId), enabled: !!doc.data });

  useEffect(() => {
    if (focused.data) document.getElementById(`chunk-${focused.data.chunk.id}`)?.scrollIntoView({ block: "center" });
  }, [focused.data]);

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["ws", w] });
  const reprocess = useMutation({ mutationFn: () => api.documents.reprocess(w, documentId), onSuccess: invalidate });
  const rename = useMutation({ mutationFn: (t: string) => api.documents.rename(w, documentId, t), onSuccess: () => { setTitle(null); invalidate(); } });
  const remove = useMutation({ mutationFn: () => api.documents.remove(w, documentId), onSuccess: () => { invalidate(); navigate(`/w/${w}/documents`); } });
  const version = useMutation({ mutationFn: (f: File) => api.documents.addVersion(w, documentId, f), onSuccess: invalidate });

  if (doc.isPending) return <Loading />;
  if (doc.isError) return <ErrorNote error={doc.error} />;
  const d = doc.data;
  const job = d.latest_job;

  return (
    <>
      <PageHeader
        back={{ to: `/w/${w}/documents`, label: "Documents" }}
        title={title === null ? d.title : (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) rename.mutate(title.trim()); }}>
            <label className="sr-only" htmlFor="doc-title">Title</label>
            <Input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={200} />
            <Button type="submit" busy={rename.isPending}>Save</Button>
            <Button variant="ghost" onClick={() => setTitle(null)}>Cancel</Button>
          </form>
        )}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} /> {d.filename} · {MEDIA_LABEL[d.media_type]}{d.page_count ? ` · ${d.page_count} pages` : ""}</span>}
        actions={
          <>
            <Button variant="secondary" onClick={() => void downloadFile(api.documents.fileUrl(w, d.id), d.filename)}>Download</Button>
            {d.can_manage && (
              <>
                {title === null && <Button variant="secondary" onClick={() => setTitle(d.title)}>Rename</Button>}
                <Button variant="secondary" busy={reprocess.isPending} disabled={PROCESSING.includes(d.status)} onClick={() => reprocess.mutate()}>Reprocess</Button>
                <label className="inline-flex cursor-pointer items-center rounded-md bg-white px-3.5 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                  New version
                  <input type="file" className="sr-only" accept=".pdf,.txt,.md,.markdown" onChange={(e) => { const f = e.target.files?.[0]; if (f) version.mutate(f); e.target.value = ""; }} />
                </label>
                <Button variant="danger" onClick={() => setConfirm(true)}>Delete</Button>
              </>
            )}
          </>
        }
      />
      <ErrorNote error={reprocess.error ?? rename.error ?? version.error ?? remove.error} className="mb-4" />
      {d.error && (
        <div role="alert" className="mb-4 rounded-md bg-rose-50 p-4 text-sm text-rose-900 ring-1 ring-rose-200">
          <p className="font-semibold">Processing failed{d.error.step ? ` at “${d.error.step}”` : ""}: {d.error.code}</p>
          <p className="mt-1">{d.error.message}</p>
          {d.error.will_retry && <p className="mt-1 text-xs">This was a transient error; it will be retried automatically.</p>}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={`Passages (${d.chunk_count})`}>
            {!indexed ? (
              <p className="text-sm text-slate-500">{PROCESSING.includes(d.status) ? "Passages appear once processing finishes." : d.status === "uploaded" ? "Not processed yet. Use Reprocess to start." : "No passages: this version could not be indexed."}</p>
            ) : chunks.isPending ? <Loading /> : chunks.isError ? <ErrorNote error={chunks.error} /> : (
              <>
                <ol className="space-y-3">
                  {chunks.data.data.map((c) => (
                    <li key={c.id} id={`chunk-${c.id}`} className={cx("rounded-md p-3 ring-1", c.id === focusChunk ? "bg-brand-50 ring-brand-600" : "ring-slate-200")}>
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-medium text-slate-700">#{c.chunk_index + 1}</span>
                        <span>{location(c)}</span>
                        {c.flags.includes("possible_prompt_injection") && <Badge className="bg-amber-50 text-amber-800 ring-amber-200">instruction-like text</Badge>}
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-6 text-slate-800">{c.content}</p>
                    </li>
                  ))}
                </ol>
                <Pagination offset={chunkOffset} limit={50} total={chunks.data.page.total} onChange={setChunkOffset} />
              </>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Processing">
            {job ? (
              <>
                <dl className="mb-3 space-y-1 text-sm">
                  <div className="flex justify-between"><dt className="text-slate-500">Job</dt><dd className="capitalize">{job.status}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Attempts</dt><dd>{job.attempts} / {job.max_attempts}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Started</dt><dd>{formatDate(job.started_at)}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-500">Finished</dt><dd>{formatDate(job.finished_at)}</dd></div>
                </dl>
                <ol className="space-y-1.5 border-l border-slate-200 pl-3 text-xs" aria-label="Processing log">
                  {job.log.map((e, i) => (
                    <li key={i}>
                      <span className={cx("font-medium", e.event === "failed" ? "text-rose-700" : e.event === "retry_scheduled" ? "text-amber-700" : "text-slate-800")}>{e.event}</span>
                      {formatTime(e.at) && <span className="text-slate-500"> · {formatTime(e.at)}</span>}
                      <p className="text-slate-600">{e.message}</p>
                    </li>
                  ))}
                </ol>
              </>
            ) : <p className="text-sm text-slate-500">Not processed yet.</p>}
          </Card>
          <Card title="Versions">
            <ul className="space-y-2 text-sm">
              {d.versions.map((v) => (
                <li key={v.id} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">v{v.version_no} {v.id === d.current_version_id && <Badge className="ml-1 bg-brand-50 text-brand-800 ring-brand-100">current</Badge>}</p>
                    <p className="truncate text-xs text-slate-500">{v.original_filename} · {formatBytes(v.size_bytes)}</p>
                    <p className="font-mono text-[11px] text-slate-400" title={v.sha256}>sha256 {v.sha256.slice(0, 12)}…</p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-500">{relativeTime(v.created_at)}</span>
                </li>
              ))}
            </ul>
          </Card>
          {jobs.data && jobs.data.length > 1 && (
            <Card title="Job history">
              <ul className="space-y-1 text-xs">
                {jobs.data.map((j) => <li key={j.id} className="flex justify-between"><span className="capitalize">{j.status}</span><span className="text-slate-500">{j.attempts} attempt(s) · {relativeTime(j.created_at)}</span></li>)}
              </ul>
            </Card>
          )}
          <Card title="Collections">
            {d.collections.length ? (
              <ul className="flex flex-wrap gap-2">{d.collections.map((c) => <li key={c.id}><Link to={`/w/${w}/collections/${c.id}`}><Badge>{c.name}</Badge></Link></li>)}</ul>
            ) : <p className="text-sm text-slate-500">Not in any collection.</p>}
          </Card>
        </div>
      </div>
      <ConfirmDialog open={confirm} title="Delete this document?" danger confirmLabel="Delete" busy={remove.isPending} onClose={() => setConfirm(false)} onConfirm={() => remove.mutate()}>
        “{d.title}”, all its versions and its indexed passages will be removed permanently. Answers that cited it keep their saved quotes but can no longer link to the source.
      </ConfirmDialog>
    </>
  );
}

