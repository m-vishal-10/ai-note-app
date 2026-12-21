"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileUp, LayoutDashboard, MessageSquare, Search, StickyNote } from "lucide-react";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/", label: "My Notes", icon: StickyNote },
  { href: "/chat", label: "AI Chat", icon: MessageSquare },
  { href: "/documents", label: "Documents", icon: FileUp },
  { href: "/search", label: "AI Search", icon: Search },
];

export default function SidebarNav() {
  const pathname = usePathname();
  return (
    <SidebarMenu>
      {ITEMS.map(({ href, label, icon: Icon }) => (
        <SidebarMenuItem key={href}>
          <SidebarMenuButton asChild isActive={href === "/" ? pathname === "/" : pathname.startsWith(href)}>
            <Link href={href}>
              <Icon className="size-4" />
              <span>{label}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
