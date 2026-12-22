"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  ChevronDown,
  FileUp,
  LayoutDashboard,
  Loader2,
  LogOut,
  MessageSquare,
  Search,
  StickyNote,
} from "lucide-react";
import { logOutAction } from "@/actions/users";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/", label: "My notes", icon: StickyNote },
  { href: "/chat", label: "AI chat", icon: MessageSquare },
  { href: "/documents", label: "Documents", icon: FileUp },
  { href: "/search", label: "AI search", icon: Search },
];

function initials(email: string) {
  const name = email.split("@")[0] ?? "";
  const parts = name.split(/[._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return (letters || "?").toUpperCase();
}

export function Avatar({ email, size = "md" }: { email: string; size?: "md" | "lg" }) {
  const dims = size === "lg" ? "size-10 text-sm" : "size-8 text-xs";
  return (
    <span
      aria-hidden
      className={`bg-brand-gradient inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-sm ring-2 ring-white/70 dark:ring-white/10 ${dims}`}
    >
      {initials(email)}
    </span>
  );
}

export default function UserMenu({ email }: { email: string }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const logOut = async () => {
    setLoggingOut(true);
    const { errorMessage } = await logOutAction();
    if (errorMessage) {
      toast.error("Could not log out", { description: errorMessage });
      setLoggingOut(false);
      return;
    }
    toast.success("Logged out");
    router.push("/?toastType=logOut");
    router.refresh();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="hover:bg-accent focus-visible:ring-ring/50 flex items-center gap-2 rounded-full p-1 pr-2 outline-none transition-colors focus-visible:ring-[3px]"
        aria-label="Open profile menu"
      >
        <Avatar email={email} />
        <span className="hidden max-w-40 truncate text-sm font-medium md:inline">{email.split("@")[0]}</span>
        <ChevronDown className="text-muted-foreground hidden size-4 md:inline" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex items-center gap-3 py-2 font-normal">
          <Avatar email={email} size="lg" />
          <div className="min-w-0">
            <p className="text-muted-foreground text-xs">Signed in as</p>
            <p className="truncate text-sm font-medium">{email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {LINKS.map(({ href, label, icon: Icon }) => (
            <DropdownMenuItem key={href} asChild>
              <Link href={href}>
                <Icon className="size-4" />
                {label}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={loggingOut}
          onSelect={(e) => {
            e.preventDefault();
            void logOut();
          }}
        >
          {loggingOut ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
