import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { AnswerText, CitationCard, EvidencePanel, Highlighted } from "../../src/components/evidence";
import { MetricsTable } from "../../src/pages/EvaluationPages";
import type { Citation, Evidence, Message, RunSummary } from "../../src/lib/types";

const citation: Citation = {
  marker: 1, chunk_id: "chunk-1", document_id: "doc-1", document_title: "Field Handbook",
  quote: "Full-time staff receive 25 days of paid annual leave.",
  passage: "## Annual leave\nFull-time staff receive 25 days of paid annual leave. Unused days expire.",
  page_start: null, page_end: null, line_start: 7, line_end: 9, section: "Field Handbook > Annual leave", similarity: 0.61,
  source_available: true,
};

const message: Message = {
  id: "m1", role: "assistant", content: "Staff receive 25 days [1]. Something else [7].", answer_status: "answered",
  evidence: null, retrieval: null, provider: "extractive-demo", created_at: "2026-01-01T00:00:00Z", citations: [citation],
};

const evidence: Evidence = {
  level: "moderate", basis: "Heuristic based on retrieval similarity. It is not a calibrated probability that the answer is correct.",
  supporting_passages: 2, distinct_documents: 2, top_similarity: 0.42, retrieved_passages: 6, flagged_passages: 0,
  related_documents: [], notes: ["Extractive demonstration mode: the answer quotes passages verbatim."],
  conflicts: [{ documents: ["Travel policy 2024", "Travel policy 2025"], markers: [1, 2], values: [["60"], ["75"]] }],
};

describe("AnswerText", () => {
  it("renders citation markers as buttons and flags unresolved ones", async () => {
    const onCite = vi.fn();
    render(<AnswerText message={message} active={null} onCite={onCite} />);
    const btn = screen.getByRole("button", { name: "Source 1: Field Handbook" });
    await userEvent.click(btn);
    expect(onCite).toHaveBeenCalledWith(1);
    expect(screen.getByTitle(/Citation removed/)).toHaveTextContent("[7?]");
  });
});

describe("CitationCard", () => {
  it("highlights the exact quote and links to the source passage", () => {
    render(<MemoryRouter><CitationCard citation={citation} workspaceId="ws1" /></MemoryRouter>);
    expect(screen.getByText(citation.quote).tagName).toBe("MARK");
    expect(screen.getByText(/Field Handbook › Annual leave · lines 7–9/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open in document/ })).toHaveAttribute("href", "/w/ws1/documents/doc-1?chunk=chunk-1");
  });

  it("explains when the source is no longer available", () => {
    render(<MemoryRouter><CitationCard citation={{ ...citation, source_available: false, chunk_id: null, document_id: null }} workspaceId="ws1" /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(/Source deleted or reprocessed/)).toBeInTheDocument();
  });
});

describe("EvidencePanel", () => {
  it("shows the heuristic label with its inputs, the not-a-probability basis and conflicts", () => {
    render(<EvidencePanel evidence={evidence} provider="extractive-demo" />);
    expect(screen.getByText("Moderate evidence")).toBeInTheDocument();
    expect(screen.getByText("Extractive demo mode")).toBeInTheDocument();
    expect(screen.getByText(/not a calibrated probability/)).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Travel policy 2024 [1] says 60; Travel policy 2025 [2] says 75.");
    expect(screen.queryByText(/%/)).toBeNull();
  });
});

describe("Highlighted", () => {
  it("marks matched segments without interpreting HTML", () => {
    const { container } = render(<Highlighted segments={[{ text: "<b>bold</b> ", match: false }, { text: "leave", match: true }]} />);
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("leave").tagName).toBe("MARK");
  });
});

describe("MetricsTable", () => {
  it("labels metric types and shows n/a for metrics that were not evaluated", () => {
    const summary: RunSummary = {
      cases: 3, answerable_cases: 2, unanswerable_cases: 1, not_evaluated: ["judge_faithfulness"],
      metrics: { recall_at_k: 0.5, lexical_faithfulness: 1, judge_faithfulness: null },
      metric_types: { recall_at_k: "deterministic", lexical_faithfulness: "deterministic (lexical proxy)", judge_faithfulness: "llm_judge" },
    };
    const previous = { ...summary, metrics: { recall_at_k: 0.25, lexical_faithfulness: 1, judge_faithfulness: null } };
    render(<MetricsTable summary={summary} compare={previous} />);
    const recall = screen.getByRole("row", { name: /Recall@K/ });
    expect(recall).toHaveTextContent("Deterministic");
    expect(recall).toHaveTextContent("0.500");
    expect(recall).toHaveTextContent("+0.250");
    expect(screen.getByRole("row", { name: /Lexical faithfulness/ })).toHaveTextContent("Lexical proxy");
    const judge = screen.getByRole("row", { name: /Judge faithfulness/ });
    expect(judge).toHaveTextContent("LLM judge");
    expect(judge).toHaveTextContent("n/a");
    expect(screen.getByText(/never estimated/)).toBeInTheDocument();
  });
});
