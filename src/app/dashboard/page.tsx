import Link from "next/link";
import { redirect } from "next/navigation";
import { FileUp, MessageSquare, Search, StickyNote } from "lucide-react";
import { createClient, getUser } from "@/auth/server";
import { noteTitle } from "@/lib/rag/service";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getUser();
  if (!user) redirect("/login");
  const supabase = await createClient();

  const count = (t: string) => supabase.from(t).select("id", { count: "exact", head: true });

  const [notes, docs, chunks, chats, recentNotes, recentDocs] = await Promise.all([
    count("notes"), count("documents"), count("chunks"), count("chat_sessions"),
    supabase.from("notes").select("id, text, updated_at").order("updated_at", { ascending: false }).limit(5),
    supabase.from("documents").select("id, name, status, created_at").order("created_at", { ascending: false }).limit(5),
  ]);

  const stats = [
    { label: "Notes", value: notes.count ?? 0, href: "/", icon: StickyNote },
    { label: "Documents", value: docs.count ?? 0, href: "/documents", icon: FileUp },
    { label: "Indexed chunks", value: chunks.count ?? 0, href: "/search", icon: Search },
    { label: "Chats", value: chats.count ?? 0, href: "/chat", icon: MessageSquare },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="bg-card/70 relative overflow-hidden rounded-2xl border p-6 shadow-sm">
        <div className="bg-brand-gradient absolute -top-16 -right-16 size-48 rounded-full opacity-20 blur-2xl" />
        <p className="text-muted-foreground text-sm">Welcome back</p>
        <h2 className="text-2xl font-semibold tracking-tight">{user.email?.split("@")[0]}</h2>
        <p className="text-muted-foreground mt-1 text-sm">Here is what is in your workspace.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map(({ label, value, href, icon: Icon }) => (
          <Link key={label} href={href} className="bg-card/70 hover:border-primary/40 rounded-2xl border p-4 shadow-sm transition-colors">
            <span className="bg-primary/10 text-primary mb-3 inline-flex size-9 items-center justify-center rounded-xl">
              <Icon className="size-5" />
            </span>
            <p className="text-2xl font-semibold">{value}</p>
            <p className="text-muted-foreground text-xs">{label}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="bg-card/70 rounded-2xl border p-5 shadow-sm">
          <h3 className="mb-3 text-sm font-semibold">Recent notes</h3>
          {recentNotes.data?.length ? (
            <ul className="space-y-1.5 text-sm">
              {recentNotes.data.map((n) => (
                <li key={n.id}><Link className="hover:underline" href={`/?noteId=${n.id}`}>{n.text?.trim() ? noteTitle(n.text) : "Empty note"}</Link></li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground text-sm">No notes yet. <Link className="underline" href="/">Create one</Link>.</p>}
        </section>
        <section className="bg-card/70 rounded-2xl border p-5 shadow-sm">
          <h3 className="mb-3 text-sm font-semibold">Recent documents</h3>
          {recentDocs.data?.length ? (
            <ul className="space-y-1.5 text-sm">
              {recentDocs.data.map((d) => (
                <li key={d.id} className="flex justify-between gap-2"><span className="truncate">{d.name}</span><span className="text-muted-foreground text-xs">{d.status}</span></li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground text-sm">No documents yet. <Link className="underline" href="/documents">Upload one</Link>.</p>}
        </section>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-3 py-2 text-sm font-medium shadow-sm" href="/chat?mode=notes">Chat with notes</Link>
        <Link className="bg-secondary hover:bg-secondary/80 rounded-md px-3 py-2 text-sm font-medium" href="/chat?mode=documents">Chat with documents</Link>
        <Link className="bg-secondary hover:bg-secondary/80 rounded-md px-3 py-2 text-sm font-medium" href="/search">Semantic search</Link>
      </div>
    </div>
  );
}
