import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Loading, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { type FieldErrors, validate, workspaceSchema } from "../lib/schemas";
import { qk } from "../lib/workspace";

export function WorkspacesPage() {
  const { user, signOut } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery({ queryKey: qk.workspaces, queryFn: api.workspaces.list });
  const [errors, setErrors] = useState<FieldErrors>({});
  const create = useMutation({
    mutationFn: api.workspaces.create,
    onSuccess: (ws) => {
      void qc.invalidateQueries({ queryKey: qk.workspaces });
      navigate(`/w/${ws.id}`);
    },
  });

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(workspaceSchema, Object.fromEntries(new FormData(e.currentTarget)));
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    create.mutate(v.data);
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-2 text-lg font-semibold"><img src="/favicon.svg" alt="" className="size-7" /> RecallDB</div>
        <div className="text-sm text-slate-600">
          {user?.email} · <button type="button" className="underline" onClick={() => void signOut().then(() => navigate("/login"))}>Sign out</button>
        </div>
      </div>
      <h1 className="mb-4 text-2xl font-semibold">Your workspaces</h1>
      <p className="mb-6 text-sm text-slate-600">A workspace is an isolated knowledge base: its documents, collections, conversations and evaluations are visible only to its members.</p>
      {list.isPending ? <Loading /> : list.isError ? <ErrorNote error={list.error} /> : list.data.length === 0 ? (
        <Empty title="No workspaces yet">Create one below, then upload documents or load the fictional demo knowledge base.</Empty>
      ) : (
        <ul className="mb-8 grid gap-3 sm:grid-cols-2">
          {list.data.map((w) => (
            <li key={w.id}>
              <Link to={`/w/${w.id}`} className="block rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-brand-600">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-slate-900">{w.name}</span>
                  <Badge>{w.role}</Badge>
                </div>
                {w.description && <p className="mt-1 line-clamp-2 text-sm text-slate-600">{w.description}</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Card title="New workspace" className="mt-6">
        <form className="space-y-3" onSubmit={onSubmit} noValidate>
          <ErrorNote error={create.error} />
          <Field label="Name" error={errors.name}>{(id, d) => <Input id={id} name="name" aria-invalid={!!errors.name} aria-describedby={d} />}</Field>
          <Field label="Description (optional)">{(id) => <Textarea id={id} name="description" rows={2} />}</Field>
          <Button type="submit" busy={create.isPending}>Create workspace</Button>
        </form>
      </Card>
    </div>
  );
}
