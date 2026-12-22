import type { Metadata } from "next";
import Header from "@/components/Header";
import AppSidebar from "@/components/AppSideBar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ThemeProvider } from "@/providers/ThemeProvider";
import NoteProvider from "@/providers/NoteProvider";
import { Toaster } from "@/components/ui/sonner";
import "@/app/styles/globals.css";

export const metadata: Metadata = {
  title: "AI Notes App",
  description: "Notes, documents and an AI assistant that answers from them.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <NoteProvider>
            <SidebarProvider>
              <AppSidebar />
              <main className="flex min-h-svh w-full flex-col">
                <Header />
                <div className="flex flex-1 flex-col p-4 sm:p-6">{children}</div>
              </main>
            </SidebarProvider>
            <Toaster />
          </NoteProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
