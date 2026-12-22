import Link from "next/link";
import { FileUp, MessageSquare, Search, Sparkles, StickyNote, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

const FEATURES = [
  { icon: StickyNote, title: "Smart notes", text: "Write with autosave, then summarise, rewrite or pull key takeaways in one click." },
  { icon: FileUp, title: "Document upload", text: "Drop in PDF, DOCX or TXT files. They are chunked and indexed for retrieval." },
  { icon: MessageSquare, title: "Chat with your data", text: "Ask questions and get answers grounded in your notes and documents, with citations." },
  { icon: Search, title: "Semantic search", text: "Find things by meaning, not just keywords, across everything you have saved." },
  { icon: Sparkles, title: "Open-source AI", text: "Open-weights language model and gte-small embeddings, no API key required." },
  { icon: ShieldCheck, title: "Private by design", text: "Row-level security keeps every note, file and chat visible to you alone." },
];

/** Shown on "/" to visitors who are not signed in. */
export default function Landing() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center py-8 text-center sm:py-14">
      <span className="bg-background/70 text-muted-foreground mb-5 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs shadow-sm">
        <Sparkles className="text-primary size-3.5" /> RAG-powered notes
      </span>
      <h1 className="max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
        Your notes and documents, <span className="text-gradient">answered by AI</span>
      </h1>
      <p className="text-muted-foreground mt-4 max-w-xl text-base sm:text-lg">
        Capture ideas, upload files, and ask questions. AI Notes finds the right passages and answers with sources.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild size="lg" className="shadow-md shadow-indigo-500/20">
          <Link href="/sign-up">Get started free</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/login">I already have an account</Link>
        </Button>
      </div>

      <div className="mt-14 grid w-full gap-4 text-left sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <div key={title} className="bg-card/70 hover:border-primary/40 rounded-2xl border p-5 shadow-sm backdrop-blur transition-colors">
            <span className="bg-primary/10 text-primary mb-3 inline-flex size-9 items-center justify-center rounded-xl">
              <Icon className="size-5" />
            </span>
            <h3 className="font-medium">{title}</h3>
            <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
