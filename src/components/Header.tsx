import Image from "next/image";
import Link from "next/link";
import { Button } from "./ui/button";
import DarkModeToggle from "./DarkModeToggle";
import UserMenu from "./UserMenu";
import { SidebarTrigger } from "./ui/sidebar";
import ServerAuthWrapper from "./ServerAuthWrapper";

async function Header() {
  return (
    <header className="bg-background/75 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-30 flex h-16 w-full items-center gap-3 border-b px-3 backdrop-blur-md sm:px-6">
      <SidebarTrigger className="-ml-1" />

      <Link href="/" className="flex items-center gap-2.5" aria-label="AI Notes home">
        <Image src="/new_logo.png" height={34} width={34} alt="" className="rounded-xl shadow-sm" priority />
        <span className="text-lg font-semibold tracking-tight">
          AI <span className="text-gradient">Notes</span>
        </span>
      </Link>

      <div className="ml-auto flex items-center gap-2">
        <DarkModeToggle />
        <ServerAuthWrapper>
          {(user) =>
            user ? (
              <UserMenu email={user.email ?? "user"} />
            ) : (
              <div className="flex items-center gap-2">
                <Button asChild variant="ghost" size="sm">
                  <Link href="/login">Log in</Link>
                </Button>
                <Button asChild size="sm" className="shadow-sm">
                  <Link href="/sign-up">Sign up</Link>
                </Button>
              </div>
            )
          }
        </ServerAuthWrapper>
      </div>
    </header>
  );
}

export default Header;
