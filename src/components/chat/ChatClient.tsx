"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUp, Bot, FileText, Loader2, Menu, MessageSquarePlus, StickyNote, Trash2, User as UserIcon, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/auth/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import Markdown from "@/components/Markdown";
import SourceList from "@/components/SourceList";
import { extractCitations, type Source } from "@/lib/rag/prompts";

type Mode = "general" | "notes" | "documents";
type Msg = { id: string; role: "user" | "assistant"; content: string; sources: Source[]; error?: boolean };
type Session = { id: string; title: string; mode: Mode; updated_at: string };
type Doc = { id: string; name: string };

const MODES: { id: Mode; label: string; hint: string; icon: typeof Bot }[] = [
  { id: "general", label: "General AI", hint: "Ask the AI anything", icon: Sparkles },
  { id: "notes", label: "Chat with Notes", hint: "Answers grounded in your notes", icon: StickyNote },
  { id: "documents", label: "Chat with Documents", hint: "Answers grounded in uploaded files", icon: FileText },
];

export default function ChatClient() {
  const supabase = useRef(createClient()).current;
  const params = useSearchParams();
  const initialMode = (["general", "notes", "documents"].includes(params.get("mode") ?? "") ? params.get("mode") : "general") as Mode;

  const [mode, setMode] = useState<Mode>(initialMode);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docFilter, setDocFilter] = useState<string>("");
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadSessions = useCallback(async () => {
    const { data } = await supabase.from("chat_sessions").select("id, title, mode, updated_at").order("updated_at", { ascending: false }).limit(50);
    setSessions((data as Session[]) ?? []);
  }, [supabase]);

  useEffect(() => { loadSessions(); }, [loadSessions]);
  useEffect(() => {
    supabase.from("documents").select("id, name").eq("status", "ready").order("created_at", { ascending: false })
      .then(({ data }) => setDocs((data as Doc[]) ?? []));
  }, [supabase]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const openSession = async (s: Session) => {
    abortRef.current?.abort();
    setSessionId(s.id); setMode(s.mode); setShowSessions(false);
    const { data, error } = await supabase.from("chat_messages").select("id, role, content, sources")
      .eq("session_id", s.id).order("created_at");
    if (error) return toast.error("Could not load this chat.");
    setMessages((data ?? []).map((m) => ({ ...m, sources: m.sources ?? [] })) as Msg[]);
  };

  const newChat = () => { abortRef.current?.abort(); setSessionId(null); setMessages([]); setShowSessions(false); };

  const deleteSession = async (id: string) => {
    const { error } = await supabase.from("chat_sessions").delete().eq("id", id);
    if (error) return toast.error("Could not delete chat.");
    if (id === sessionId) newChat();
    setSessions((s) => s.filter((x) => x.id !== id));
  };

  const send = async () => {
    const text = input.trim();
    if (!text || streaming) return;
    setInput("");
    const aId = crypto.randomUUID();
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "user", content: text, sources: [] }, { id: aId, role: "assistant", content: "", sources: [] }]);
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const patch = (fn: (m: Msg) => Msg) => setMessages((all) => all.map((m) => (m.id === aId ? fn(m) : m)));

    try {
      const res = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
        body: JSON.stringify({ sessionId: sessionId ?? undefined, message: text, mode, documentIds: mode === "documents" && docFilter ? [docFilter] : undefined }),
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Request failed");
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.type === "meta") { setSessionId(ev.sessionId); patch((m) => ({ ...m, sources: ev.sources })); }
          else if (ev.type === "delta") patch((m) => ({ ...m, content: m.content + ev.text }));
          else if (ev.type === "error") { patch((m) => ({ ...m, error: true, content: m.content || ev.message })); toast.error(ev.message); }
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        const msg = e instanceof Error ? e.message : "Request failed";
        patch((m) => ({ ...m, error: true, content: msg }));
        toast.error(msg);
      }
    } finally {
      setStreaming(false);
      loadSessions();
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  };

  const current = MODES.find((m) => m.id === mode)!;

  return (
    <div className="mx-auto flex h-[calc(100vh-9rem)] max-w-6xl gap-4">
      {/* Sessions */}
      <aside className={`${showSessions ? "absolute inset-x-4 z-20 flex" : "hidden"} bg-background h-[calc(100vh-9rem)] w-auto shrink-0 flex-col rounded-lg border p-2 md:static md:flex md:w-64`}>
        <Button onClick={newChat} variant="secondary" className="mb-2 w-full gap-2"><MessageSquarePlus className="size-4" /> New chat</Button>
        <div className="custom-scrollbar flex-1 space-y-1 overflow-y-auto">
          {sessions.length === 0 && <p className="text-muted-foreground p-2 text-xs">No conversations yet.</p>}
          {sessions.map((s) => (
            <div key={s.id} className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-sm ${s.id === sessionId ? "bg-muted" : "hover:bg-muted/60"}`}>
              <button className="min-w-0 flex-1 truncate text-left" onClick={() => openSession(s)} title={s.title}>{s.title}</button>
              <button aria-label="Delete chat" className="opacity-60 hover:opacity-100 md:opacity-0 md:group-hover:opacity-100" onClick={() => deleteSession(s.id)}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Conversation */}
      <section className="flex min-w-0 flex-1 flex-col rounded-lg border">
        <div className="flex flex-wrap items-center gap-2 border-b p-2">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setShowSessions((v) => !v)} aria-label="Chats"><Menu className="size-4" /></Button>
          {MODES.map(({ id, label, icon: Icon }) => (
            <Button key={id} size="sm" variant={mode === id ? "default" : "outline"} onClick={() => setMode(id)} className="gap-1.5" disabled={streaming}>
              <Icon className="size-3.5" /> <span className="hidden sm:inline">{label}</span><span className="sm:hidden">{label.split(" ").pop()}</span>
            </Button>
          ))}
          {mode === "documents" && (
            <select className="bg-background ml-auto max-w-[12rem] rounded-md border px-2 py-1 text-xs" value={docFilter} onChange={(e) => setDocFilter(e.target.value)} aria-label="Document filter">
              <option value="">All documents</option>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
        </div>

        <div className="custom-scrollbar flex-1 space-y-5 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 text-center">
              <current.icon className="size-8" />
              <p className="text-foreground font-medium">{current.label}</p>
              <p className="text-sm">{current.hint}</p>
              {mode === "documents" && docs.length === 0 && <p className="text-xs">You have no processed documents yet — upload one on the Documents page.</p>}
            </div>
          )}
          {messages.map((m) => {
            const cited = m.role === "assistant" ? extractCitations(m.content) : [];
            return (
              <div key={m.id} className={`flex gap-3 ${m.role === "user" ? "flex-row-reverse" : ""}`}>
                <div className="bg-muted flex size-7 shrink-0 items-center justify-center rounded-full">
                  {m.role === "user" ? <UserIcon className="size-4" /> : <Bot className="size-4" />}
                </div>
                <div className={`min-w-0 max-w-[85%] rounded-lg px-3 py-2 ${m.role === "user" ? "bg-primary text-primary-foreground" : m.error ? "border border-red-500/50 bg-red-500/5" : "bg-muted/40"}`}>
                  {m.role === "assistant" && m.sources.length > 0 && (
                    <p className="mb-1 inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      Based on {m.sources.length} retrieved {m.sources[0].type === "note" ? "note" : "document"} excerpt{m.sources.length > 1 ? "s" : ""}
                    </p>
                  )}
                  {m.role === "user" ? <p className="whitespace-pre-wrap text-sm">{m.content}</p>
                    : m.content ? <Markdown>{m.content}</Markdown>
                    : <p className="text-muted-foreground flex items-center gap-2 text-sm"><Loader2 className="size-3.5 animate-spin" /> {mode === "general" ? "Thinking…" : "Searching your sources…"}</p>}
                  {m.role === "assistant" && <SourceList sources={m.sources} cited={cited} />}
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        <div className="border-t p-3">
          <div className="flex items-end gap-2 rounded-lg border p-2">
            <Textarea
              value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} rows={1} maxLength={4000}
              placeholder={mode === "general" ? "Message the AI…" : mode === "notes" ? "Ask about your notes…" : "Ask about your documents…"}
              className="max-h-40 min-h-0 resize-none border-none bg-transparent p-1 shadow-none focus-visible:ring-0"
              aria-label="Message"
            />
            <Button size="icon" className="size-8 shrink-0 rounded-full" onClick={send} disabled={streaming || !input.trim()} aria-label="Send">
              {streaming ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
            </Button>
          </div>
          <p className="text-muted-foreground mt-1 text-center text-[11px]">AI can make mistakes. In notes/documents modes, check the cited sources.</p>
        </div>
      </section>
    </div>
  );
}
