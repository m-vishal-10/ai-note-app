"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, Loader2, Sparkles, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/auth/client";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import Markdown from "@/components/Markdown";

type Doc = {
  id: string; name: string; size_bytes: number; status: "uploaded" | "processing" | "ready" | "failed";
  error: string | null; chunk_count: number; created_at: string;
};
type Upload = { key: string; name: string; progress: number; stage: "uploading" | "processing" };

const MAX = 10 * 1024 * 1024;
const MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};
const fmt = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function DocumentsClient() {
  const supabase = useRef(createClient()).current;
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [toDelete, setToDelete] = useState<Doc | null>(null);
  const [takeaways, setTakeaways] = useState<{ name: string; text: string; loading: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("documents")
      .select("id, name, size_bytes, status, error, chunk_count, created_at").order("created_at", { ascending: false });
    if (error) toast.error("Could not load documents.");
    setDocs((data as Doc[]) ?? []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const setUpload = (key: string, patch: Partial<Upload>) =>
    setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const xhrUpload = (path: string, file: File, token: string, onProgress: (p: number) => void) =>
    new Promise<void>((resolve, reject) => {
      const ext = file.name.split(".").pop()!.toLowerCase();
      const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/documents/${path.split("/").map(encodeURIComponent).join("/")}`;
      const xhr = new XMLHttpRequest();
      xhr.open("POST", url);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
      xhr.setRequestHeader("Content-Type", MIME[ext]);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error("Upload to storage failed.")));
      xhr.onerror = () => reject(new Error("Network error during upload."));
      xhr.send(file);
    });

  const uploadFile = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!MIME[ext]) return toast.error(`${file.name}: only PDF, DOCX and TXT files are supported.`);
    if (file.size === 0) return toast.error(`${file.name}: file is empty.`);
    if (file.size > MAX) return toast.error(`${file.name}: file is larger than 10 MB.`);

    const key = crypto.randomUUID();
    setUploads((u) => [...u, { key, name: file.name, progress: 0, stage: "uploading" }]);
    let docId: string | undefined;
    try {
      const reg = await fetch("/api/documents", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, size: file.size, type: file.type }),
      });
      const regData = await reg.json();
      if (!reg.ok) throw new Error(regData.error || "Upload rejected.");
      docId = regData.id;

      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please log in again.");
      await xhrUpload(regData.storagePath, file, session.access_token, (p) => setUpload(key, { progress: p }));

      setUpload(key, { progress: 100, stage: "processing" });
      load();
      const proc = await fetch(`/api/documents/${docId}/process`, { method: "POST" });
      const procData = await proc.json();
      if (!proc.ok) throw new Error(procData.error || "Processing failed.");
      toast.success(`${file.name} is ready (${procData.chunkCount} chunks indexed).`);
    } catch (e) {
      toast.error(`${file.name}: ${e instanceof Error ? e.message : "Upload failed."}`);
      // Row was created but file never made it to storage → clean it up.
      if (docId) {
        const { data } = await supabase.from("documents").select("status").eq("id", docId).maybeSingle();
        if (data?.status === "uploaded") await fetch(`/api/documents/${docId}`, { method: "DELETE" });
      }
    } finally {
      setUploads((u) => u.filter((x) => x.key !== key));
      load();
    }
  };

  const onFiles = (files: FileList | null) => {
    if (!files) return;
    Array.from(files).forEach((f) => void uploadFile(f));
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const res = await fetch(`/api/documents/${toDelete.id}`, { method: "DELETE" });
    if (!res.ok) toast.error("Could not delete document.");
    else toast.success("Document and its embeddings deleted.");
    setToDelete(null);
    load();
  };

  const getTakeaways = async (d: Doc) => {
    setTakeaways({ name: d.name, text: "", loading: true });
    const res = await fetch("/api/ai/transform", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "takeaways", documentId: d.id }),
    });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error || "Failed"); setTakeaways(null); return; }
    setTakeaways({ name: d.name, text: data.result, loading: false });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Documents</h2>
        <p className="text-muted-foreground text-sm">Upload PDF, DOCX or TXT files (max 10 MB). They are private to you, indexed for AI search and available in Chat with Documents.</p>
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
        role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors ${dragging ? "border-blue-500 bg-blue-500/5" : "hover:bg-muted/40"}`}
      >
        <UploadCloud className="text-muted-foreground size-8" />
        <p className="text-sm font-medium">Drag & drop files here, or click to browse</p>
        <p className="text-muted-foreground text-xs">PDF · DOCX · TXT</p>
        <input ref={inputRef} type="file" multiple hidden accept=".pdf,.docx,.txt" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      </div>

      {uploads.map((u) => (
        <div key={u.key} className="rounded-lg border p-3 text-sm">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="truncate font-medium">{u.name}</span>
            <span className="text-muted-foreground flex items-center gap-1 text-xs">
              {u.stage === "uploading" ? `Uploading ${u.progress}%` : <><Loader2 className="size-3 animate-spin" /> Extracting text & generating embeddings…</>}
            </span>
          </div>
          <div className="bg-muted h-1.5 overflow-hidden rounded">
            <div className={`h-full bg-blue-500 transition-all ${u.stage === "processing" ? "animate-pulse" : ""}`} style={{ width: `${u.progress}%` }} />
          </div>
        </div>
      ))}

      <div className="space-y-2">
        {docs === null && [0, 1].map((i) => <div key={i} className="bg-muted h-16 animate-pulse rounded-lg" />)}
        {docs?.length === 0 && uploads.length === 0 && (
          <div className="text-muted-foreground rounded-lg border p-8 text-center text-sm">No documents yet. Upload your first file above.</div>
        )}
        {docs?.map((d) => (
          <div key={d.id} className="flex items-center gap-3 rounded-lg border p-3">
            <FileText className="text-muted-foreground size-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{d.name}</p>
              <p className="text-muted-foreground text-xs">
                {fmt(d.size_bytes)} · {new Date(d.created_at).toLocaleDateString()}
                {d.status === "ready" && ` · ${d.chunk_count} chunks`}
              </p>
              {d.status === "failed" && d.error && <p className="text-xs text-red-500">{d.error}</p>}
            </div>
            <span className={`flex items-center gap-1 text-xs ${d.status === "ready" ? "text-green-600" : d.status === "failed" ? "text-red-500" : "text-amber-600"}`}>
              {d.status === "ready" ? <CheckCircle2 className="size-3.5" /> : d.status === "failed" ? <AlertCircle className="size-3.5" /> : <Loader2 className="size-3.5 animate-spin" />}
              {d.status === "ready" ? "Ready" : d.status === "failed" ? "Failed" : "Processing"}
            </span>
            {d.status === "ready" && (
              <Button size="sm" variant="outline" className="gap-1" onClick={() => getTakeaways(d)}><Sparkles className="size-3.5" /><span className="hidden sm:inline">Key takeaways</span></Button>
            )}
            <Button size="icon" variant="ghost" aria-label={`Delete ${d.name}`} onClick={() => setToDelete(d)}><Trash2 className="size-4" /></Button>
          </div>
        ))}
      </div>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>“{toDelete?.name}” and all of its embeddings will be permanently removed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!takeaways} onOpenChange={(o) => !o && setTakeaways(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Key takeaways</DialogTitle>
            <DialogDescription>{takeaways?.name}</DialogDescription>
          </DialogHeader>
          {takeaways?.loading ? <p className="text-muted-foreground flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" /> Reading the document…</p> : <Markdown>{takeaways?.text ?? ""}</Markdown>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
