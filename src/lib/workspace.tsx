import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { api } from "./api";
import type { WorkspaceDetail } from "./types";

export const qk = {
  workspaces: ["workspaces"] as const,
  workspace: (w: string) => ["ws", w] as const,
  documents: (w: string) => ["ws", w, "documents"] as const,
  document: (w: string, id: string) => ["ws", w, "documents", id] as const,
  collections: (w: string) => ["ws", w, "collections"] as const,
  collection: (w: string, id: string) => ["ws", w, "collections", id] as const,
  conversations: (w: string) => ["ws", w, "conversations"] as const,
  messages: (w: string, id: string) => ["ws", w, "conversations", id, "messages"] as const,
  datasets: (w: string) => ["ws", w, "datasets"] as const,
  runs: (w: string) => ["ws", w, "runs"] as const,
  run: (w: string, id: string) => ["ws", w, "runs", id] as const,
  members: (w: string) => ["ws", w, "members"] as const,
  audit: (w: string) => ["ws", w, "audit"] as const,
};

/** The workspace named in the URL (/w/:workspaceId/...). Every page below it requires one. */
export function useWorkspaceId(): string {
  const { workspaceId } = useParams();
  if (!workspaceId) throw new Error("useWorkspaceId used outside a workspace route");
  return workspaceId;
}

export function useWorkspace() {
  const w = useWorkspaceId();
  return useQuery<WorkspaceDetail>({ queryKey: qk.workspace(w), queryFn: () => api.workspaces.get(w) });
}

export function can(ws: { permissions: string[] } | undefined, perm: string): boolean {
  return !!ws?.permissions.includes(perm);
}
