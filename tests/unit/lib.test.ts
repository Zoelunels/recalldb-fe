import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, configureApi, qs, request } from "../../src/lib/api";
import { formatBytes, formatDate, formatTime, location, parseAnswer, relativeTime, splitQuote } from "../../src/lib/format";
import { checkFile, loginSchema, registerSchema, validate } from "../../src/lib/schemas";
import type { Citation } from "../../src/lib/types";

const cite = (marker: number, extra: Partial<Citation> = {}): Citation => ({
  marker, chunk_id: "c", document_id: "d", document_title: "Handbook", quote: "q", passage: "p", page_start: null,
  page_end: null, line_start: 3, line_end: 5, section: null, similarity: 0.5, source_available: true, ...extra,
});

function json(status: number, body: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("format", () => {
  it("splits answers into prose and resolved citation markers", () => {
    const parts = parseAnswer("Leave is 25 days [1]. Remote work [2][9].", [cite(1), cite(2)]);
    expect(parts.map((p) => (p.kind === "text" ? p.text : `#${p.marker}${p.citation ? "" : "?"}`))).toEqual([
      "Leave is 25 days ", "#1", ". Remote work ", "#2", "#9?", ".",
    ]);
  });

  it("finds the exact quote inside its passage, or falls back to the whole passage", () => {
    expect(splitQuote("Intro. Staff get 25 days. End.", "Staff get 25 days.")).toEqual(["Intro. ", "Staff get 25 days.", " End."]);
    expect(splitQuote("Some passage", "not present")).toEqual(["Some passage", "", ""]);
  });

  it("never renders \"Invalid Date\" for missing or malformed timestamps", () => {
    expect(formatDate(undefined)).toBe("—");
    expect(formatDate("not a date")).toBe("—");
    expect(formatTime(undefined)).toBe("");
    expect(formatTime("garbage")).toBe("");
    expect(formatTime("2026-12-14T10:00:00+00:00")).not.toBe("");
    expect(formatDate("2026-12-14T10:00:00+00:00")).not.toContain("Invalid");
  });

  it("describes source locations", () => {
    expect(location({ section: "Handbook > Leave", page_start: null, page_end: null, line_start: 3, line_end: 5 })).toBe("Handbook › Leave · lines 3–5");
    expect(location({ section: "Notes", page_start: null, page_end: null, line_start: 5, line_end: 5 })).toBe("Notes · line 5");
    expect(location({ section: null, page_start: 2, page_end: 3, line_start: null, line_end: null })).toBe("pp. 2–3");
    expect(location({ section: null, page_start: 4, page_end: 4, line_start: null, line_end: null })).toBe("p. 4");
    expect(location({ section: null, page_start: null, page_end: null, line_start: null, line_end: null })).toBe("Location unavailable");
  });

  it("formats sizes and relative times", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
    const now = Date.parse("2026-01-01T12:00:00Z");
    expect(relativeTime("2026-01-01T11:59:50Z", now)).toBe("just now");
    expect(relativeTime("2026-01-01T11:30:00Z", now)).toBe("30 min ago");
    expect(relativeTime("2025-12-30T12:00:00Z", now)).toBe("2 d ago");
  });
});

describe("validation", () => {
  it("validates login and registration forms", () => {
    expect(validate(loginSchema, { email: "x", password: "" })).toEqual({ ok: false, errors: { email: "Enter a valid email address", password: "Enter your password" } });
    const r = validate(registerSchema, { display_name: "A", email: "a@b.co", password: "long-enough-1", confirm: "different" });
    expect(r).toEqual({ ok: false, errors: { confirm: "Passwords do not match" } });
    expect(validate(registerSchema, { display_name: "A", email: "a@b.co", password: "short", confirm: "short" }).ok).toBe(false);
  });

  it("pre-checks uploads by extension, emptiness and size", () => {
    expect(checkFile(new File(["x"], "notes.md"))).toBeNull();
    expect(checkFile(new File(["x"], "Report.PDF"))).toBeNull();
    expect(checkFile(new File(["x"], "virus.exe"))).toMatch(/Only PDF/);
    expect(checkFile(new File([], "empty.txt"))).toMatch(/empty/);
    const big = new File(["x"], "big.txt");
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    expect(checkFile(big)).toMatch(/10 MB/);
  });
});

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    configureApi({ getToken: () => null, refresh: async () => null, onUnauthorized: () => {} });
  });

  it("builds query strings without empty values", () => {
    expect(qs({ a: 1, b: "", c: undefined, d: null, e: "x y" })).toBe("?a=1&e=x+y");
    expect(qs({})).toBe("");
  });

  it("maps the error envelope to ApiError with field errors and request id", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(422, { error: { code: "VALIDATION_ERROR", message: "Invalid", request_id: "req-1", details: [{ field: "body.email", message: "bad email" }] } })));
    const err = await request("POST", "/auth/register", { body: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(422);
    expect((err as ApiError).requestId).toBe("req-1");
    expect((err as ApiError).fieldErrors()).toEqual({ email: "bad email" });
  });

  it("reports network failures clearly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(request("GET", "/x")).rejects.toMatchObject({ code: "NETWORK_ERROR", status: 0 });
  });

  it("refreshes once on 401 and retries with the new token", async () => {
    const seen: (string | null)[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).authorization ?? null;
      seen.push(auth);
      return auth === "Bearer new" ? json(200, { ok: true }) : json(401, { error: { code: "UNAUTHORIZED", message: "Token expired" } });
    }));
    const refresh = vi.fn(async () => "new");
    const onUnauthorized = vi.fn();
    configureApi({ getToken: () => "old", refresh, onUnauthorized });
    await expect(request("GET", "/auth/me")).resolves.toEqual({ ok: true });
    expect(seen).toEqual(["Bearer old", "Bearer new"]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("signs out when the refresh fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(401, { error: { code: "UNAUTHORIZED", message: "nope" } })));
    const onUnauthorized = vi.fn();
    configureApi({ getToken: () => "old", refresh: async () => null, onUnauthorized });
    await expect(request("GET", "/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("does not send the bearer token to public auth endpoints and posts uploads as multipart", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return json(200, {}); }));
    configureApi({ getToken: () => "tok", refresh: async () => null, onUnauthorized: () => {} });
    await api.auth.login("a@b.co", "pw");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBeUndefined();
    await api.documents.upload("ws1", new File(["# hi"], "a.md"), { autoProcess: false });
    const up = calls[1]!;
    expect(up.url).toMatch(/\/api\/v1\/workspaces\/ws1\/documents$/);
    expect(up.init.body).toBeInstanceOf(FormData);
    expect((up.init.body as FormData).get("auto_process")).toBe("false");
    expect((up.init.headers as Record<string, string>)["content-type"]).toBeUndefined();
  });
});
