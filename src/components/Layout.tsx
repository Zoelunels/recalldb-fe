import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { qk, useWorkspace, useWorkspaceId } from "../lib/workspace";
import { cx, ErrorNote, Loading } from "./ui";

const NAV = [
  { to: "", label: "Dashboard", end: true },
  { to: "documents", label: "Documents" },
  { to: "collections", label: "Collections" },
  { to: "search", label: "Search" },
  { to: "ask", label: "Ask" },
  { to: "conversations", label: "Conversations" },
  { to: "evaluations", label: "Evaluation" },
  { to: "settings", label: "Settings" },
];

export function WorkspaceLayout() {
  const w = useWorkspaceId();
  const ws = useWorkspace();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const all = useQuery({ queryKey: qk.workspaces, queryFn: api.workspaces.list });

  return (
    <div className="min-h-screen lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <aside className="border-b border-slate-200 bg-white lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-4 py-4">
          <NavLink to={`/w/${w}`} className="flex items-center gap-2 font-semibold text-slate-900">
            <img src="/favicon.svg" alt="" className="size-7" /> RecallDB
          </NavLink>
          <button type="button" className="rounded p-1 text-slate-600 lg:hidden" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu((m) => !m)}>
            <span className="sr-only">Toggle navigation</span>☰
          </button>
        </div>
        <div className={cx("px-3 pb-4 lg:block", menu ? "block" : "hidden")} id="nav">
          <label className="sr-only" htmlFor="ws-switch">Workspace</label>
          <select
            id="ws-switch"
            className="mb-4 w-full rounded-md border-0 bg-slate-50 px-2 py-1.5 text-sm ring-1 ring-slate-200"
            value={w}
            onChange={(e) => (e.target.value === "__new" ? navigate("/workspaces") : navigate(`/w/${e.target.value}`))}
          >
            {(all.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            <option value="__new">+ Manage workspaces…</option>
          </select>
          <nav aria-label="Workspace" className="space-y-0.5">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to ? `/w/${w}/${n.to}` : `/w/${w}`}
                end={n.end}
                onClick={() => setMenu(false)}
                className={({ isActive }) => cx("block rounded-md px-3 py-1.5 text-sm", isActive ? "bg-brand-50 font-medium text-brand-800" : "text-slate-700 hover:bg-slate-100")}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="mt-6 border-t border-slate-100 pt-4 text-sm">
            <p className="truncate font-medium text-slate-900">{user?.display_name}</p>
            <p className="truncate text-xs text-slate-500">{user?.email}{ws.data && ` · ${ws.data.role}`}</p>
            <button type="button" className="mt-2 text-xs text-slate-600 underline hover:text-slate-900" onClick={() => void signOut().then(() => navigate("/login"))}>
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-6xl">
          {ws.isPending ? <Loading /> : ws.isError ? <ErrorNote error={ws.error} /> : <Outlet />}
        </div>
      </main>
    </div>
  );
}
