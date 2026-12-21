"use client";

import { useState } from "react";
import Link from "next/link";
import { FileText, Loader2, Search, StickyNote } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sourceHref, type Source } from "@/components/SourceList";

const SCOPES = [["all", "Everything"], ["notes", "Notes"], ["documents", "Documents"]] as const;

export default function SearchClient() {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<(typeof SCOPES)[number][0]>("all");
  const [results, setResults] = useState<Source[] | null>(null);
  const [loading, setLoading] = useState(false);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setLoading(true);
    try {
      const res = await fetch("/api/search", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, scope }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Search failed");
      setResults(data.results);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h2 className="text-xl font-semibold">AI Search</h2>
        <p className="text-muted-foreground text-sm">Semantic search finds passages by meaning, not just matching keywords.</p>
      </div>
      <form onSubmit={search} className="space-y-3">
        <div className="flex gap-2">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. what did we decide about the launch date?" maxLength={500} aria-label="Search query" />
          <Button type="submit" disabled={loading || query.trim().length < 2} className="gap-1">
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Search
          </Button>
        </div>
        <div className="flex gap-2">
          {SCOPES.map(([id, label]) => (
            <Button key={id} type="button" size="sm" variant={scope === id ? "default" : "outline"} onClick={() => setScope(id)}>{label}</Button>
          ))}
        </div>
      </form>

      {results?.length === 0 && (
        <div className="text-muted-foreground rounded-lg border p-8 text-center text-sm">No relevant matches found. Try different wording, or add more notes/documents.</div>
      )}
      <div className="space-y-2">
        {results?.map((r) => (
          <Link key={r.n} href={sourceHref(r)} className="hover:bg-muted/40 block rounded-lg border p-3">
            <div className="mb-1 flex items-center gap-2 text-xs">
              {r.type === "note" ? <StickyNote className="size-3.5" /> : <FileText className="size-3.5" />}
              <span className="truncate text-sm font-medium">{r.title}</span>
              {r.page ? <span className="text-muted-foreground">p.{r.page}</span> : null}
              <span className="ml-auto rounded bg-blue-500/10 px-1.5 py-0.5 text-blue-600 dark:text-blue-400">{Math.round(r.similarity * 100)}% match</span>
            </div>
            <p className="text-muted-foreground line-clamp-4 whitespace-pre-wrap text-sm">{r.content}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
