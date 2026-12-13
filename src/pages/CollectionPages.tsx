import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Badge, Button, Card, ConfirmDialog, Empty, ErrorNote, Field, Input, Loading, PageHeader, Select, StatusBadge, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { MEDIA_LABEL, relativeTime } from "../lib/format";
import { collectionSchema, type FieldErrors, validate } from "../lib/schemas";
import { qk, useWorkspaceId } from "../lib/workspace";
import { SearchPanel } from "./SearchPage";

export function CollectionsPage() {
  const w = useWorkspaceId();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery({ queryKey: qk.collections(w), queryFn: () => api.collections.list(w) });
  const [errors, setErrors] = useState<FieldErrors>({});
  const create = useMutation({
    mutationFn: (body: { name: string; description: string }) => api.collections.create(w, body),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ["ws", w] });
      navigate(c.id);
    },
  });

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(collectionSchema, Object.fromEntries(new FormData(e.currentTarget)));
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    create.mutate(v.data);
  }

  return (
    <>
      <PageHeader title="Collections" description="Group documents into named sets. A collection is a retrieval boundary: searches and questions scoped to it only see its documents." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {list.isPending ? <Loading /> : list.isError ? <ErrorNote error={list.error} /> : list.data.length === 0 ? (
            <Empty title="No collections yet">Create one to scope search and Q&A to a subset of documents, such as “HR policies”.</Empty>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {list.data.map((c) => (
                <li key={c.id}>
                  <Link to={c.id} className="block h-full rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-brand-600">
                    <p className="font-medium text-slate-900">{c.name}</p>
                    {c.description && <p className="mt-1 line-clamp-2 text-sm text-slate-600">{c.description}</p>}
                    <p className="mt-2 text-xs text-slate-500">{c.document_count} document{c.document_count === 1 ? "" : "s"} · updated {relativeTime(c.updated_at)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Card title="New collection">
          <form className="space-y-3" onSubmit={onSubmit} noValidate>
            <ErrorNote error={create.error} />
            <Field label="Name" error={errors.name}>{(id, d) => <Input id={id} name="name" aria-invalid={!!errors.name} aria-describedby={d} />}</Field>
            <Field label="Description">{(id) => <Textarea id={id} name="description" rows={3} />}</Field>
            <Button type="submit" busy={create.isPending}>Create</Button>
          </form>
        </Card>
      </div>
    </>
  );
}

export function CollectionDetailPage() {
  const w = useWorkspaceId();
  const { collectionId = "" } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [adding, setAdding] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [edit, setEdit] = useState<{ name: string; description: string } | null>(null);
  const col = useQuery({ queryKey: qk.collection(w, collectionId), queryFn: () => api.collections.get(w, collectionId) });
  const all = useQuery({ queryKey: [...qk.documents(w), "all"], queryFn: () => api.documents.list(w, { limit: 100 }) });

  const refresh = () => void qc.invalidateQueries({ queryKey: ["ws", w] });
  const add = useMutation({ mutationFn: (id: string) => api.collections.addDocuments(w, collectionId, [id]), onSuccess: () => { setAdding(""); refresh(); } });
  const removeDoc = useMutation({ mutationFn: (id: string) => api.collections.removeDocument(w, collectionId, id), onSuccess: refresh });
  const update = useMutation({ mutationFn: (b: { name: string; description: string }) => api.collections.update(w, collectionId, b), onSuccess: () => { setEdit(null); refresh(); } });
  const remove = useMutation({ mutationFn: () => api.collections.remove(w, collectionId), onSuccess: () => { refresh(); navigate(`/w/${w}/collections`); } });

  if (col.isPending) return <Loading />;
  if (col.isError) return <ErrorNote error={col.error} />;
  const c = col.data;
  const memberIds = new Set(c.documents.map((d) => d.id));
  const candidates = (all.data?.data ?? []).filter((d) => !memberIds.has(d.id));

  return (
    <>
      <PageHeader
        back={{ to: `/w/${w}/collections`, label: "Collections" }}
        title={c.name}
        description={c.description || `${c.document_count} documents`}
        actions={<>
          <Link to={`/w/${w}/ask?collection=${c.id}`}><Button>Ask this collection</Button></Link>
          <Button variant="secondary" onClick={() => setEdit({ name: c.name, description: c.description })}>Edit</Button>
          <Button variant="danger" onClick={() => setConfirm(true)}>Delete</Button>
        </>}
      />
      <ErrorNote error={add.error ?? removeDoc.error ?? update.error ?? remove.error} className="mb-4" />
      {edit && (
        <Card title="Edit collection" className="mb-6">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); update.mutate(edit); }}>
            <Field label="Name">{(id) => <Input id={id} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required maxLength={120} />}</Field>
            <Field label="Description">{(id) => <Textarea id={id} value={edit.description} rows={2} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />}</Field>
            <div className="flex gap-2"><Button type="submit" busy={update.isPending}>Save</Button><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
          </form>
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-5">
        <Card title={`Documents (${c.documents.length})`} className="lg:col-span-2">
          <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (adding) add.mutate(adding); }}>
            <label className="sr-only" htmlFor="add-doc">Add a document</label>
            <Select id="add-doc" value={adding} onChange={(e) => setAdding(e.target.value)}>
              <option value="">Add a document…</option>
              {candidates.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </Select>
            <Button type="submit" variant="secondary" disabled={!adding} busy={add.isPending}>Add</Button>
          </form>
          {c.documents.length === 0 ? <p className="text-sm text-slate-500">No documents in this collection.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {c.documents.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link to={`/w/${w}/documents/${d.id}`} className="block truncate font-medium hover:underline">{d.title}</Link>
                    <span className="flex items-center gap-1 text-xs text-slate-500"><Badge>{MEDIA_LABEL[d.media_type]}</Badge> <StatusBadge status={d.status} /></span>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => removeDoc.mutate(d.id)} aria-label={`Remove ${d.title} from collection`}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="lg:col-span-3">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Search within this collection</h2>
          <SearchPanel collectionId={c.id} />
        </div>
      </div>
      <ConfirmDialog open={confirm} title="Delete this collection?" danger confirmLabel="Delete" busy={remove.isPending} onClose={() => setConfirm(false)} onConfirm={() => remove.mutate()}>
        The collection is removed; its documents stay in the workspace.
      </ConfirmDialog>
    </>
  );
}
