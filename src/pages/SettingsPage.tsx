import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { Badge, Button, Card, ConfirmDialog, ErrorNote, Field, Input, Loading, PageHeader, Select, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { relativeTime } from "../lib/format";
import { type FieldErrors, memberSchema, validate } from "../lib/schemas";
import type { Member } from "../lib/types";
import { can, qk, useWorkspace, useWorkspaceId } from "../lib/workspace";

export function SettingsPage() {
  const w = useWorkspaceId();
  const { data: ws } = useWorkspace();
  const { user, setUser, signOut } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(user?.display_name ?? "");
  const [wsForm, setWsForm] = useState<{ name: string; description: string } | null>(null);
  const [memberErrors, setMemberErrors] = useState<FieldErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);

  const members = useQuery({ queryKey: qk.members(w), queryFn: () => api.members.list(w) });
  const ready = useQuery({ queryKey: ["ready"], queryFn: api.ready });
  const manageWs = can(ws, "manage_workspace");
  const audit = useQuery({ queryKey: qk.audit(w), queryFn: () => api.workspaces.audit(w, { limit: 20 }), enabled: can(ws, "view_audit") });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["ws", w] });

  const profile = useMutation({ mutationFn: () => api.auth.updateMe(name.trim()), onSuccess: (me) => setUser(me) });
  const updateWs = useMutation({
    mutationFn: (b: { name: string; description: string }) => api.workspaces.update(w, b),
    onSuccess: () => { setWsForm(null); refresh(); void qc.invalidateQueries({ queryKey: qk.workspaces }); },
  });
  const addMember = useMutation({ mutationFn: (b: { email: string; role: "admin" | "member" }) => api.members.add(w, b.email, b.role), onSuccess: refresh });
  const setRole = useMutation({ mutationFn: (b: { id: string; role: "admin" | "member" }) => api.members.setRole(w, b.id, b.role), onSuccess: refresh });
  const removeMember = useMutation({
    mutationFn: (m: Member) => api.members.remove(w, m.user_id),
    onSuccess: (_d, m) => {
      setRemoving(null);
      if (m.user_id === user?.id) { void qc.invalidateQueries({ queryKey: qk.workspaces }); navigate("/workspaces"); } else refresh();
    },
  });
  const deleteWs = useMutation({
    mutationFn: () => api.workspaces.remove(w),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: qk.workspaces }); navigate("/workspaces"); },
  });

  function onAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = validate(memberSchema, Object.fromEntries(new FormData(form)));
    if (!v.ok) return setMemberErrors(v.errors);
    setMemberErrors({});
    addMember.mutate(v.data, { onSuccess: () => form.reset() });
  }

  if (!ws) return null;
  const canManageMember = (m: Member) => m.role !== "owner" && m.user_id !== user?.id && (ws.role === "owner" || (ws.role === "admin" && m.role === "member"));

  return (
    <>
      <PageHeader title="Settings" description="Your profile, this workspace and its members." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Profile">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) profile.mutate(); }}>
            <ErrorNote error={profile.error} />
            <p className="text-sm text-slate-600">{user?.email}</p>
            <Field label="Display name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />}</Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" busy={profile.isPending}>Save</Button>
              <Button variant="secondary" onClick={() => void signOut(true).then(() => navigate("/login"))}>Sign out everywhere</Button>
            </div>
            {profile.isSuccess && <p className="text-xs text-emerald-700" role="status">Saved.</p>}
          </form>
        </Card>

        <Card title="Workspace" actions={manageWs && !wsForm && <Button size="sm" variant="secondary" onClick={() => setWsForm({ name: ws.name, description: ws.description })}>Edit</Button>}>
          {wsForm ? (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); updateWs.mutate(wsForm); }}>
              <ErrorNote error={updateWs.error} />
              <Field label="Name">{(id) => <Input id={id} value={wsForm.name} onChange={(e) => setWsForm({ ...wsForm, name: e.target.value })} required maxLength={120} />}</Field>
              <Field label="Description">{(id) => <Textarea id={id} rows={2} value={wsForm.description} onChange={(e) => setWsForm({ ...wsForm, description: e.target.value })} />}</Field>
              <div className="flex gap-2"><Button type="submit" busy={updateWs.isPending}>Save</Button><Button variant="ghost" onClick={() => setWsForm(null)}>Cancel</Button></div>
            </form>
          ) : (
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-slate-500">Name</dt><dd className="text-right">{ws.name}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-slate-500">Your role</dt><dd><Badge>{ws.role}</Badge></dd></div>
              <div className="flex justify-between gap-4"><dt className="text-slate-500">Your permissions</dt><dd className="text-right text-xs text-slate-600">{ws.permissions.join(", ")}</dd></div>
            </dl>
          )}
        </Card>

        <Card title={`Members (${members.data?.length ?? "…"})`} className="lg:col-span-2">
          <ErrorNote error={addMember.error ?? setRole.error ?? removeMember.error} className="mb-3" />
          {members.isPending ? <Loading /> : (
            <ul className="mb-4 divide-y divide-slate-100 text-sm">
              {members.data?.map((m) => (
                <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="font-medium">{m.display_name} {m.user_id === user?.id && <span className="text-xs text-slate-500">(you)</span>}</p>
                    <p className="text-xs text-slate-500">{m.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {canManageMember(m) && ws.role === "owner" ? (
                      <Select aria-label={`Role for ${m.display_name}`} className="w-auto py-1" value={m.role} onChange={(e) => setRole.mutate({ id: m.user_id, role: e.target.value as "admin" | "member" })}>
                        <option value="member">member</option><option value="admin">admin</option>
                      </Select>
                    ) : <Badge>{m.role}</Badge>}
                    {(canManageMember(m) || (m.user_id === user?.id && m.role !== "owner")) && (
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(m)}>{m.user_id === user?.id ? "Leave" : "Remove"}</Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {can(ws, "manage_members") && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={onAdd} noValidate>
              <div className="min-w-56 flex-1">
                <Field label="Add an existing user by email" error={memberErrors.email}>{(id, d) => <Input id={id} name="email" type="email" aria-invalid={!!memberErrors.email} aria-describedby={d} />}</Field>
              </div>
              <label className="text-sm">Role
                <Select name="role" className="mt-1 w-auto" defaultValue="member">
                  <option value="member">member</option>
                  {ws.role === "owner" && <option value="admin">admin</option>}
                </Select>
              </label>
              <Button type="submit" busy={addMember.isPending}>Add member</Button>
            </form>
          )}
        </Card>

        <Card title="Providers">
          {ready.data ? (
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Embeddings</dt><dd className="font-mono text-xs">{ready.data.providers.embedding}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Answer generation</dt><dd className="font-mono text-xs">{ready.data.providers.llm}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">API status</dt><dd>{ready.data.status}</dd></div>
              <p className="pt-2 text-xs text-slate-500">Providers are configured on the server (EMBEDDING_PROVIDER, LLM_PROVIDER). The defaults need no API key and run fully offline.</p>
            </dl>
          ) : <p className="text-sm text-slate-500">API not reachable.</p>}
        </Card>

        {audit.data && (
          <Card title="Recent activity">
            <ul className="space-y-1 text-xs">
              {audit.data.data.map((a) => (
                <li key={a.id} className="flex justify-between gap-2"><span><span className="font-medium">{a.action}</span> by {a.actor_email ?? "system"}</span><span className="shrink-0 text-slate-500">{relativeTime(a.created_at)}</span></li>
              ))}
            </ul>
          </Card>
        )}

        {can(ws, "delete_workspace") && (
          <Card title="Danger zone" className="ring-rose-200 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p className="text-slate-600">Delete this workspace with all its documents, passages, conversations and evaluations.</p>
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>Delete workspace</Button>
            </div>
            <ErrorNote error={deleteWs.error} className="mt-3" />
          </Card>
        )}
      </div>
      <ConfirmDialog open={confirmDelete} title={`Delete “${ws.name}”?`} danger confirmLabel="Delete permanently" busy={deleteWs.isPending} onClose={() => setConfirmDelete(false)} onConfirm={() => deleteWs.mutate()}>
        Everything in this workspace is removed for all {ws.stats.members} member(s). This cannot be undone.
      </ConfirmDialog>
      <ConfirmDialog open={!!removing} title={removing?.user_id === user?.id ? "Leave this workspace?" : `Remove ${removing?.display_name}?`} danger confirmLabel={removing?.user_id === user?.id ? "Leave" : "Remove"} busy={removeMember.isPending} onClose={() => setRemoving(null)} onConfirm={() => removing && removeMember.mutate(removing)}>
        {removing?.user_id === user?.id ? "You will lose access to its documents and your conversations in it." : "They lose access immediately. Documents they uploaded stay in the workspace."}
      </ConfirmDialog>
    </>
  );
}
