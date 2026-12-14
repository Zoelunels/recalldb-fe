import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../../src/lib/auth";
import { routes } from "../../src/router";

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const user = { id: "u1", email: "ada@example.test", display_name: "Ada", created_at: "2026-01-01T00:00:00Z" };
const tokens = { access_token: "a1", token_type: "bearer", expires_at: "", refresh_token: "r".repeat(40), refresh_expires_at: "", user };
const ws = {
  id: "ws1", name: "Knowledge base", description: "", role: "owner", created_at: "", updated_at: "",
  permissions: ["read", "write", "manage_documents", "manage_evaluations", "manage_members", "view_audit", "manage_workspace", "delete_workspace"],
  stats: { documents: 0, documents_by_status: {}, chunks: 0, collections: 0, members: 1, my_conversations: 0, evaluation_runs: 0 },
};
const empty = { data: [], page: { limit: 5, offset: 0, total: 0 } };

function mockApi(handler: Handler) {
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => handler(new URL(input), init));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={qc}><AuthProvider><RouterProvider router={router} /></AuthProvider></QueryClientProvider>);
  return router;
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("auth flow", () => {
  it("redirects anonymous users to sign in", async () => {
    mockApi(() => json(404, {}));
    const router = renderAt("/w/ws1/documents");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("validates the login form before calling the API, then signs in", async () => {
    const fetchMock = mockApi((url) => {
      if (url.pathname.endsWith("/auth/login")) return json(200, tokens);
      if (url.pathname.endsWith("/workspaces")) return json(200, [ws]);
      return json(404, {});
    });
    const router = renderAt("/login");
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter a valid email address")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Email"), "ada@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Your workspaces" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/workspaces");
    expect(localStorage.getItem("recalldb.refresh")).toBe(tokens.refresh_token);
    expect(await screen.findByRole("link", { name: /Knowledge base/ })).toHaveAttribute("href", "/w/ws1");
  });

  it("shows the API's message for wrong credentials", async () => {
    mockApi(() => json(401, { error: { code: "UNAUTHORIZED", message: "Invalid email or password", request_id: "abcdef123456" } }));
    renderAt("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "ada@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("restores a session from the stored refresh token", async () => {
    localStorage.setItem("recalldb.refresh", tokens.refresh_token);
    localStorage.setItem("recalldb.user", JSON.stringify(user));
    const seen: string[] = [];
    mockApi((url, init) => {
      seen.push(`${init.method} ${url.pathname}`);
      if (url.pathname.endsWith("/auth/refresh")) return json(200, { ...tokens, refresh_token: "s".repeat(40) });
      if (url.pathname.endsWith("/workspaces")) return json(200, [ws]);
      return json(404, {});
    });
    renderAt("/workspaces");
    expect(await screen.findByRole("heading", { name: "Your workspaces" })).toBeInTheDocument();
    expect(seen[0]).toBe("POST /api/v1/auth/refresh");
    expect(localStorage.getItem("recalldb.refresh")).toBe("s".repeat(40));
  });
});

describe("workspace pages", () => {
  function signedIn(extra: Handler) {
    localStorage.setItem("recalldb.refresh", tokens.refresh_token);
    localStorage.setItem("recalldb.user", JSON.stringify(user));
    return mockApi(async (url, init) => {
      const p = url.pathname.replace("/api/v1", "");
      if (p === "/auth/refresh") return json(200, tokens);
      if (p === "/workspaces") return json(200, [ws]);
      if (p === "/workspaces/ws1") return json(200, ws);
      if (url.pathname === "/ready") return json(200, { status: "ready", checks: {}, providers: { embedding: "hash-v1-384", llm: "extractive-demo" } });
      return extra(url, init);
    });
  }

  it("dashboard offers the demo knowledge base to an empty workspace", async () => {
    const fetchMock = signedIn((url) => {
      if (url.pathname.endsWith("/demo")) return json(201, { collection_id: "c", dataset_id: "d", document_ids: [] });
      return json(200, empty);
    });
    renderAt("/w/ws1");
    await userEvent.click(await screen.findByRole("button", { name: "Load the demo knowledge base" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/demo") && i?.method === "POST")).toBe(true));
    expect(await screen.findByText("extractive-demo")).toBeInTheDocument();
  });

  it("ask page shows the answer, an inspectable citation and the evidence panel", async () => {
    // Like current Chromium/Edge, which return a Promise here (jsdom returns undefined).
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn(() => Promise.resolve()) });
    const answer = {
      id: "a1", role: "assistant", content: "Full-time staff receive 25 days of paid annual leave. [1]", answer_status: "answered",
      provider: "extractive-demo", created_at: "2026-01-01T00:00:00Z",
      evidence: { level: "strong", basis: "Heuristic. It is not a calibrated probability that the answer is correct.", supporting_passages: 1, distinct_documents: 1, top_similarity: 0.6, retrieved_passages: 3, conflicts: [], flagged_passages: 0, related_documents: [], notes: [] },
      retrieval: null,
      citations: [{ marker: 1, chunk_id: "ch1", document_id: "d1", document_title: "Field Handbook", quote: "Full-time staff receive 25 days of paid annual leave.", passage: "Full-time staff receive 25 days of paid annual leave.", page_start: null, page_end: null, line_start: 4, line_end: 4, section: "Annual leave", similarity: 0.6, source_available: true }],
    };
    const conversation = { id: "conv1", title: "How much leave?", collection_id: null, collection_name: null, message_count: 2, created_at: "", updated_at: "" };
    let asked: unknown;
    signedIn(async (url, init) => {
      if (url.pathname.endsWith("/questions")) {
        asked = JSON.parse(String(init.body));
        return json(200, { conversation, question: { ...answer, id: "q1", role: "user", content: "How much leave?", citations: [], evidence: null }, answer });
      }
      if (url.pathname.endsWith("/conversations/conv1")) return json(200, conversation);
      if (url.pathname.endsWith("/conversations/conv1/messages")) return json(200, [{ ...answer, id: "q1", role: "user", content: "How much leave?", citations: [], evidence: null }, answer]);
      if (url.pathname.endsWith("/collections")) return json(200, []);
      return json(200, empty);
    });
    const router = renderAt("/w/ws1/ask");
    await userEvent.type(await screen.findByLabelText("Question"), "How much leave?{Enter}");
    expect(await screen.findByRole("button", { name: "Source 1: Field Handbook" })).toBeInTheDocument();
    expect(asked).toEqual({ question: "How much leave?" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/w/ws1/ask/conv1"));
    expect(await screen.findByText("Strong evidence")).toBeInTheDocument();
    expect(screen.getAllByText("Full-time staff receive 25 days of paid annual leave.").some((n) => n.tagName === "MARK")).toBe(true);
  });

  it("upload keeps every selected file even though the browser empties the input's live FileList", async () => {
    signedIn(() => json(200, empty));
    renderAt("/w/ws1/upload");
    await screen.findByRole("heading", { name: "Upload documents" });
    const input = document.querySelector<HTMLInputElement>("#file-input")!;
    // Emulate the browser: input.files is live, and setting value = "" empties it in place.
    let live: File[] = [];
    Object.defineProperty(input, "files", { configurable: true, get: () => Object.assign(live, { item: (i: number) => live[i] ?? null }) });
    Object.defineProperty(input, "value", { configurable: true, get: () => "", set: () => { live.length = 0; } });
    const select = (file: File) => { live = [file]; input.dispatchEvent(new Event("change", { bubbles: true })); };
    // Two selections before React renders, so the second state update cannot be computed eagerly.
    act(() => {
      select(new File(["# Notes"], "notes.md", { type: "text/markdown" }));
      select(new File(["MZ"], "malware.exe", { type: "application/octet-stream" }));
    });
    expect(await screen.findByText("notes.md")).toBeInTheDocument();
    expect(screen.getByText("malware.exe")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Only PDF, TXT and Markdown files are supported");
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
  });

  it("a workspace the user cannot access shows the API error instead of data", async () => {
    localStorage.setItem("recalldb.refresh", tokens.refresh_token);
    mockApi((url) => {
      if (url.pathname.endsWith("/auth/refresh")) return json(200, tokens);
      if (url.pathname.endsWith("/workspaces")) return json(200, []);
      return json(404, { error: { code: "NOT_FOUND", message: "Workspace not found" } });
    });
    renderAt("/w/other");
    expect(await screen.findByRole("alert")).toHaveTextContent("Workspace not found");
  });
});
