"use client";

import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import Markdown from "@/components/Markdown";
import useNote from "@/hooks/useNote";
import { updateNoteAction } from "@/actions/notes";

type Action = "generate" | "summarize" | "improve" | "takeaways";
const TITLES: Record<Action, string> = {
  generate: "Generate note with AI",
  summarize: "Summary",
  improve: "Improved version",
  takeaways: "Key takeaways",
};

export default function NoteAITools({ noteId, loggedIn }: { noteId: string; loggedIn: boolean }) {
  const { noteText, setNoteText } = useNote();
  const [action, setAction] = useState<Action | null>(null);
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState("");
  const [loading, setLoading] = useState(false);

  const run = async (a: Action, body: Record<string, string>) => {
    setLoading(true);
    setResult("");
    try {
      const res = await fetch("/api/ai/transform", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: a, ...body }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI request failed");
      setResult(data.result);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI request failed");
      setAction(null);
    } finally {
      setLoading(false);
    }
  };

  const start = (a: Action) => {
    if (a !== "generate" && !noteText.trim()) return toast.error("Write something in the note first.");
    setAction(a);
    setResult("");
    if (a === "generate") setPrompt("");
    else run(a, { text: noteText });
  };

  const apply = async (mode: "replace" | "append") => {
    const next = mode === "replace" || !noteText.trim() ? result : `${noteText.trimEnd()}\n\n${result}`;
    setNoteText(next);
    const r = await updateNoteAction(noteId, next);
    if (r.errorMessage) toast.error(r.errorMessage);
    else toast.success("Note updated");
    setAction(null);
  };

  if (!loggedIn) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" className="gap-1"><Sparkles className="size-4" /> AI tools</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => start("generate")}>Generate note from prompt</DropdownMenuItem>
          <DropdownMenuItem onClick={() => start("summarize")}>Summarize note</DropdownMenuItem>
          <DropdownMenuItem onClick={() => start("improve")}>Improve / rewrite</DropdownMenuItem>
          <DropdownMenuItem onClick={() => start("takeaways")}>Key takeaways</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={!!action} onOpenChange={(o) => !o && setAction(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{action && TITLES[action]}</DialogTitle>
            <DialogDescription>AI output can contain mistakes — review before saving.</DialogDescription>
          </DialogHeader>

          {action === "generate" && !result && !loading && (
            <div className="space-y-3">
              <Textarea
                placeholder="e.g. Meeting notes template for a weekly project sync"
                value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} maxLength={2000}
              />
              <Button disabled={prompt.trim().length < 3} onClick={() => run("generate", { prompt })}>Generate</Button>
            </div>
          )}
          {loading && (
            <p className="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Thinking…
            </p>
          )}
          {result && <Markdown>{result}</Markdown>}

          {result && (
            <DialogFooter className="gap-2 sm:gap-2">
              <Button variant="outline" onClick={() => { navigator.clipboard.writeText(result); toast.success("Copied"); }}>Copy</Button>
              <Button variant="secondary" onClick={() => apply("append")}>Append to note</Button>
              {action !== "summarize" && action !== "takeaways" && (
                <Button onClick={() => apply("replace")}>Replace note</Button>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
