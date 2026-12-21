import Link from "next/link";
import { FileText, StickyNote } from "lucide-react";
import type { Source } from "@/lib/rag/prompts";

export type { Source };

export function sourceHref(s: Source) {
  return s.type === "note" ? `/?noteId=${s.noteId}` : `/documents`;
}

/** Retrieved sources; the ones the answer actually cited ([n]) are highlighted. */
export default function SourceList({ sources, cited = [] }: { sources: Source[]; cited?: number[] }) {
  if (!sources.length) return null;
  return (
    <div className="mt-3 space-y-1.5">
      <p className="text-muted-foreground text-xs font-medium">
        Sources ({sources.length} retrieved{cited.length ? `, ${cited.length} cited` : ""})
      </p>
      {sources.map((s) => (
        <details
          key={s.n}
          className={`rounded-md border px-2.5 py-1.5 text-xs ${cited.includes(s.n) ? "border-blue-500/50 bg-blue-500/5" : ""}`}
        >
          <summary className="flex cursor-pointer items-center gap-2">
            <span className="bg-muted rounded px-1.5 font-mono">[{s.n}]</span>
            {s.type === "note" ? <StickyNote className="size-3.5" /> : <FileText className="size-3.5" />}
            <span className="truncate font-medium">{s.title}</span>
            {s.page ? <span className="text-muted-foreground">p.{s.page}</span> : null}
            <span className="text-muted-foreground ml-auto shrink-0">{Math.round(s.similarity * 100)}% match</span>
          </summary>
          <p className="text-muted-foreground mt-1.5 whitespace-pre-wrap">{s.content}</p>
          <Link href={sourceHref(s)} className="mt-1 inline-block text-blue-500 underline">
            Open {s.type}
          </Link>
        </details>
      ))}
    </div>
  );
}
