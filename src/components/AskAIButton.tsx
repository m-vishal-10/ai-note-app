"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";

type Props = { user: User | null };

/** "Ask AI" now opens the RAG-powered chat in "Chat with Notes" mode
 *  (replaces the old dialog that pasted every note into the prompt). */
function AskAIButton({ user }: Props) {
  const router = useRouter();
  if (!user) {
    return <Button variant="secondary" onClick={() => router.push("/login")}>Ask AI</Button>;
  }
  return (
    <Button variant="secondary" asChild>
      <Link href="/chat?mode=notes">Ask AI</Link>
    </Button>
  );
}

export default AskAIButton;
