import { createClient } from "@/auth/server";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
} from "@/components/ui/sidebar";
import type { Note as UINote } from "@/types/ui";
import Link from "next/link";
import SidebarGroupContent from "./SidebarGroupContent";
import ServerAuthWrapper from "./ServerAuthWrapper";
import SidebarNav from "./SidebarNav";

async function AppSidebar() {
  return (
    <Sidebar>
      <SidebarContent className="custom-scrollbar pt-2">
        <SidebarGroup>
          <SidebarGroupLabel className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
            Workspace
          </SidebarGroupLabel>
          <SidebarNav />
        </SidebarGroup>
        <SidebarGroup>
          <ServerAuthWrapper>
            {async (user) => {
              let notes: UINote[] = [];

              if (user) {
                try {
                  const supabase = await createClient();
                  const { data, error } = await supabase
                    .from("notes")
                    .select("id, text, updated_at")
                    .eq("author_id", user.id)
                    .order("updated_at", { ascending: false });

    if (!error && data) {
      notes = data.map((n) => ({ id: n.id, text: n.text, updatedAt: n.updated_at }));
    }
                } catch (error) {
                  console.error("Failed to fetch notes:", error);
                }
              }

              return (
                <>
                  {user ? (
                    <>
                      <SidebarGroupLabel className="text-muted-foreground mb-1 text-xs font-medium tracking-wider uppercase">
                        Your notes
                      </SidebarGroupLabel>
                      <SidebarGroupContent notes={notes} />
                    </>
                  ) : (
                    <div className="bg-background/60 m-1 rounded-xl border p-4 text-sm shadow-sm">
                      <p className="font-medium">Your notes live here</p>
                      <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                        Sign in to write notes, upload documents and chat with them using AI.
                      </p>
                      <div className="mt-3 flex gap-2">
                        <Link href="/sign-up" className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-3 py-1.5 text-xs font-medium">
                          Sign up
                        </Link>
                        <Link href="/login" className="hover:bg-accent rounded-md border px-3 py-1.5 text-xs font-medium">
                          Log in
                        </Link>
                      </div>
                    </div>
                  )}
                </>
              );
            }}
          </ServerAuthWrapper>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}

export default AppSidebar;