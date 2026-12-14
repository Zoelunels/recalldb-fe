import { type APIRequestContext, type Browser, type BrowserContext, expect, type Page, request, test } from "@playwright/test";

/**
 * The full RecallDB journey through the real UI, API and background worker:
 * register → workspace → demo knowledge base + own upload → processing → search → cited Q&A
 * (insufficient evidence, conflicting sources, follow-up) → collections → evaluation run →
 * members and permissions → cross-workspace isolation → failed-document diagnostics.
 *
 * All accounts and documents are fictional and generated per run.
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:8000";
const SHOTS = process.env.E2E_SCREENSHOTS;
const run = Date.now().toString(36);
const PASSWORD = `E2e-pass-${run}-1`;
const owner = { name: "Olive Owner", email: `owner-${run}@e2e.test` };
const member = { name: "Milo Member", email: `member-${run}@e2e.test` };
const outsider = { name: "Oscar Outsider", email: `outsider-${run}@e2e.test` };

const NOTES = `# Greenhouse Operations

## Watering schedule

The north greenhouse is watered at 06:30 every day. Seedlings in trays get a second watering at 16:00.

## Temperature

Night temperature must stay above 12 degrees Celsius. The heater switches on automatically at 11 degrees.
`;

let api: APIRequestContext;
let workspaceId = "";
let conversationUrl = "";

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  // Never capture a half-loaded page: wait for session restore, a page heading and any loading spinners.
  await expect(page.getByText("Restoring your session…")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function register(who: { name: string; email: string }) {
  const r = await api.post("/api/v1/auth/register", { data: { email: who.email, password: PASSWORD, display_name: who.name } });
  expect(r.status()).toBe(201);
}

/** Browser contexts opened by signIn; closed after each test so memory does not grow across the journey. */
const openContexts: BrowserContext[] = [];

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  openContexts.push(context);
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Your workspaces" })).toBeVisible();
  return page;
}

/** A one-page PDF with no text layer: what a scanned document looks like to the extractor. */
function imageOnlyPdf(): Buffer {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: API_URL });
  const ready = await api.get("/ready");
  expect(ready.ok(), `recalldb-be must be running at ${API_URL}`).toBeTruthy();
  await register(member);
  await register(outsider);
});

test.afterEach(async () => {
  await Promise.all(openContexts.splice(0).map((c) => c.close()));
});

test.describe.serial("RecallDB journey", () => {
  test("owner registers and creates a workspace", async ({ page }) => {
    await page.goto("/register");
    await shot(page, "01-register");
    await page.getByLabel("Name").fill(owner.name);
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Confirm password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Your workspaces" })).toBeVisible();
    await page.getByLabel("Name").fill(`Lumen ${run}`);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page.getByRole("heading", { name: `Lumen ${run}` })).toBeVisible();
    workspaceId = page.url().split("/w/")[1]!.split("/")[0]!;
    expect(workspaceId).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("owner loads the demo, uploads a file and watches it get indexed", async ({ browser }) => {
    const page = await signIn(browser, owner.email);
    await page.goto(`/w/${workspaceId}`);
    await page.getByRole("button", { name: "Load the demo knowledge base" }).click();
    await page.goto(`/w/${workspaceId}/upload`);
    await page.locator("#file-input").setInputFiles({ name: "greenhouse-ops.md", mimeType: "text/markdown", buffer: Buffer.from(NOTES) });
    await page.locator("#file-input").setInputFiles({ name: "malware.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
    await expect(page.getByRole("alert")).toHaveText("Only PDF, TXT and Markdown files are supported");
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    await page.getByRole("link", { name: /Uploaded/ }).click();
    await expect(page.getByText("indexed", { exact: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Greenhouse Operations › Watering schedule · line 5")).toBeVisible();
    await expect(page.getByLabel("Processing log")).toContainText("indexed");
    await expect(page.getByLabel("Processing log")).not.toContainText("Invalid Date");
    await shot(page, "05-processing-detail");

    await page.goto(`/w/${workspaceId}/documents`);
    await expect(page.getByRole("row")).toHaveCount(9);
    await expect(page.getByRole("cell", { name: /^(queued|processing)$/ })).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByRole("cell", { name: "indexed", exact: true })).toHaveCount(8);
    await shot(page, "03-document-library");
    await page.goto(`/w/${workspaceId}/upload`);
    await shot(page, "04-upload");
    await page.goto(`/w/${workspaceId}`);
    await expect(page.getByText("Indexed passages")).toBeVisible();
    await shot(page, "02-dashboard");
  });

  test("hybrid search finds and highlights the right passage", async ({ browser }) => {
    const page = await signIn(browser, owner.email);
    await page.goto(`/w/${workspaceId}/search`);
    await page.getByLabel("Search query").fill("how many days of annual leave");
    await page.getByRole("button", { name: "Search" }).click();
    const first = page.getByRole("listitem").first();
    await expect(first).toContainText("Employee Handbook");
    await expect(first.locator("mark").first()).toBeVisible();
    await page.getByText("Retrieval trace").click();
    await expect(page.getByText(/Strategy: hybrid/)).toBeVisible();
    await shot(page, "08-search");

    await page.getByLabel("Search query").fill("volcanic basalt geology");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("No passages are similar enough to this query")).toBeVisible();
  });

  test("questions get cited answers, honest abstentions and conflict warnings", async ({ browser }) => {
    const page = await signIn(browser, owner.email);
    await page.goto(`/w/${workspaceId}/ask`);
    await page.getByLabel("Question").fill("How many days of paid annual leave do full-time employees get?");
    await page.getByRole("button", { name: "Ask" }).click();
    const cite = page.getByRole("button", { name: /^Source 1: Employee Handbook/ });
    await expect(cite).toBeVisible();
    await expect(page.getByRole("article", { name: "Answer" })).toContainText("25 days");
    await cite.click();
    const source = page.locator("#cite-1");
    await expect(source.locator("mark")).toContainText("25 days of paid annual leave");
    await expect(page.getByText(/not a calibrated probability/)).toBeVisible();
    conversationUrl = page.url();
    expect(conversationUrl).toMatch(/\/ask\/[0-9a-f-]{36}$/);

    await page.getByLabel("Question").fill("And how many unused days can be carried over?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByRole("article", { name: "Answer" })).toHaveCount(2);
    await expect(page.getByRole("article", { name: "Answer" }).last()).toContainText("five");
    await shot(page, "09-ask-citations");

    await page.getByRole("link", { name: "Open in document →" }).first().click();
    await expect(page.locator("li.ring-brand-600")).toContainText("annual leave");

    await page.goto(`/w/${workspaceId}/ask`);
    await page.getByLabel("Question").fill("Who founded Lumen Fieldworks and in which year?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByText("Insufficient evidence").first()).toBeVisible();
    await expect(page.getByRole("article", { name: "Answer" })).toContainText("I could not find enough evidence");

    await page.goto(`/w/${workspaceId}/ask`);
    await page.getByLabel("Question").fill("What is the daily per diem for domestic travel?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByRole("note")).toContainText("Sources disagree");
    await expect(page.getByRole("note")).toContainText("Travel Policy (2024) [1] says 60; Travel Policy Update (2025) [2] says 75.");
    await expect(page.getByRole("note")).toContainText("75");
    await shot(page, "09b-ask-conflict");

    await page.goto(`/w/${workspaceId}/conversations`);
    await expect(page.getByRole("listitem")).toHaveCount(3);
    await shot(page, "10-conversations");
  });

  test("collections scope retrieval", async ({ browser }) => {
    const page = await signIn(browser, owner.email);
    await page.goto(`/w/${workspaceId}/collections`);
    await shot(page, "06-collections");
    await page.getByLabel("Name").fill("Greenhouse");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("heading", { name: "Greenhouse" })).toBeVisible();
    await page.getByLabel("Add a document").selectOption({ label: "Greenhouse ops" });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Documents (1)")).toBeVisible();
    await page.getByLabel("Search query").fill("annual leave days");
    await page.getByRole("button", { name: "Search" }).click();
    // Wait for the search to finish, then check its results. (The "Add a document" dropdown on this page
    // legitimately lists the Handbook, which is not in the collection.)
    await expect(page.getByText("Retrieval trace")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Employee Handbook" })).toHaveCount(0);
    await page.getByLabel("Search query").fill("when is the greenhouse watered");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "06:30" }).first()).toBeVisible();
    await shot(page, "07-collection-detail");

    await page.getByRole("link", { name: "Ask this collection" }).click();
    await page.getByLabel("Question").fill("How many days of paid annual leave do full-time employees get?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByRole("article", { name: "Answer" })).toContainText("'Greenhouse' collection");
  });

  test("an evaluation run reports labelled metrics", async ({ browser }) => {
    const page = await signIn(browser, owner.email);
    await page.goto(`/w/${workspaceId}/evaluations`);
    await page.getByRole("button", { name: "Start run" }).click();
    const recall = page.getByRole("row", { name: /^Recall@K/ });
    await expect(recall).toContainText("Deterministic", { timeout: 60_000 });
    await expect(recall).toContainText(/\d\.\d{3}/);
    await expect(page.getByRole("row", { name: /^Judge faithfulness/ })).toContainText("n/a");
    await expect(page.getByRole("row", { name: /^Lexical faithfulness/ })).toContainText("Lexical proxy");
    await shot(page, "11-evaluation");
    await page.getByRole("link", { name: "Case results →" }).click();
    await expect(page.getByText(/1\. How many days of paid annual leave/)).toBeVisible();
  });

  test("members see shared documents but not other people's conversations", async ({ browser }) => {
    const page = await signIn(browser, owner.email);
    await page.goto(`/w/${workspaceId}/settings`);
    await page.getByLabel("Add an existing user by email").fill(member.email);
    await page.getByRole("button", { name: "Add member" }).click();
    await expect(page.getByText(member.email)).toBeVisible();
    await shot(page, "12-settings");

    const m = await signIn(browser, member.email);
    await m.goto(`/w/${workspaceId}/documents`);
    await expect(m.getByText("Employee Handbook")).toBeVisible();
    await m.goto(conversationUrl);
    await expect(m.getByRole("alert").first()).toContainText("not found");
    await m.goto(`/w/${workspaceId}/evaluations`);
    await expect(m.getByText("Only workspace owners and admins can start evaluation runs.")).toBeVisible();
  });

  test("outsiders cannot reach the workspace at all", async ({ browser }) => {
    const page = await signIn(browser, outsider.email);
    await page.goto(`/w/${workspaceId}/documents`);
    await expect(page.getByRole("alert")).toContainText("not found");
    await expect(page.getByText("Employee Handbook")).toHaveCount(0);
  });

  test("an unreadable PDF fails with an inspectable reason", async ({ browser }) => {
    const page = await signIn(browser, owner.email);
    await page.goto(`/w/${workspaceId}/upload`);
    await page.locator("#file-input").setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: imageOnlyPdf() });
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    await page.getByRole("link", { name: /Uploaded/ }).click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("NO_EXTRACTABLE_TEXT", { timeout: 60_000 });
    await expect(alert).toContainText(/OCR/);
  });
});
