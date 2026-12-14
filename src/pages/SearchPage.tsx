import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { Highlighted, TraceDetails } from "../components/evidence";
import { Badge, Button, Card, Empty, ErrorNote, Input, PageHeader, Select } from "../components/ui";
import { api, type SearchInput } from "../lib/api";
import { formatScore, location, MEDIA_LABEL } from "../lib/format";
import type { Strategy } from "../lib/types";
import { qk, useWorkspaceId } from "../lib/workspace";

export function SearchPage() {
  return (
    <>
      <PageHeader title="Search" description="Find passages by meaning and keywords. Results show where each passage sits in its document and why it matched." />
      <SearchPanel allowScope />
    </>
  );
}

export function SearchPanel({ collectionId, allowScope }: { collectionId?: string; allowScope?: boolean }) {
  const w = useWorkspaceId();
  const [query, setQuery] = useState("");
  const [strategy, setStrategy] = useState<Strategy>("hybrid");
  const [topK, setTopK] = useState(8);
  const [scope, setScope] = useState(collectionId ?? "");
  const [mediaType, setMediaType] = useState("");
  const collections = useQuery({ queryKey: qk.collections(w), queryFn: () => api.collections.list(w), enabled: !!allowScope });
  const search = useMutation({ mutationFn: (body: SearchInput) => api.search(w, body) });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    search.mutate({
      query: query.trim(), strategy, top_k: topK, collection_id: scope || undefined,
      media_types: mediaType ? [mediaType] : undefined,
    });
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} role="search" className="space-y-3">
        <div className="flex gap-2">
          <label className="sr-only" htmlFor="search-q">Search query</label>
          <Input id="search-q" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. how many days of annual leave" maxLength={500} />
          <Button type="submit" busy={search.isPending}>Search</Button>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <label className="flex items-center gap-1.5">Strategy
            <Select className="w-auto py-1" value={strategy} onChange={(e) => setStrategy(e.target.value as Strategy)}>
              <option value="hybrid">Hybrid (vector + keyword)</option>
              <option value="vector">Vector only</option>
              <option value="keyword">Keyword only</option>
            </Select>
          </label>
          <label className="flex items-center gap-1.5">Results
            <Select className="w-auto py-1" value={topK} onChange={(e) => setTopK(Number(e.target.value))}>
              {[4, 8, 12, 20].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
          {allowScope && (
            <>
              <label className="flex items-center gap-1.5">Scope
                <Select className="w-auto py-1" value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="">Whole workspace</option>
                  {(collections.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </label>
              <label className="flex items-center gap-1.5">Type
                <Select className="w-auto py-1" value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
                  <option value="">Any</option>
                  {Object.entries(MEDIA_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </label>
            </>
          )}
        </div>
      </form>
      <ErrorNote error={search.error} />
      {search.data && (
        <section aria-live="polite" className="space-y-3">
          {search.data.results.length === 0 ? (
            <Empty title="No passages are similar enough to this query">
              Results below the similarity threshold ({search.data.retrieval.min_similarity}) are hidden rather than shown as weak matches. Try other words, or check the documents are indexed.
            </Empty>
          ) : (
            <ol className="space-y-3">
              {search.data.results.map((r) => (
                <li key={r.chunk_id}>
                  <Card>
                    <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link to={`/w/${w}/documents/${r.document_id}?chunk=${r.chunk_id}`} className="font-medium text-slate-900 hover:underline">
                          {r.rank}. {r.document_title}
                        </Link>
                        <p className="text-xs text-slate-500">{location(r)}</p>
                      </div>
                      <div className="flex flex-wrap gap-1 text-xs">
                        <Badge>{MEDIA_LABEL[r.media_type]}</Badge>
                        <Badge>similarity {formatScore(r.similarity, 2)}</Badge>
                        {r.keyword_score !== null && <Badge>keyword {formatScore(r.keyword_score, 2)}</Badge>}
                        {r.flags.includes("possible_prompt_injection") && <Badge className="bg-amber-50 text-amber-800 ring-amber-200">instruction-like text</Badge>}
                      </div>
                    </div>
                    <Highlighted segments={r.highlights} />
                  </Card>
                </li>
              ))}
            </ol>
          )}
          <TraceDetails trace={search.data.retrieval} />
        </section>
      )}
    </div>
  );
}
