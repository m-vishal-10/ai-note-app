import Image from "next/image";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Shared frame for the login and sign-up pages. */
export default function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-10 sm:py-16">
      <Card className="bg-card/80 w-full max-w-md border shadow-xl shadow-indigo-500/5 backdrop-blur">
        <CardHeader className="items-center pb-2 text-center">
          <Image src="/new_logo.png" width={48} height={48} alt="" className="mx-auto mb-2 rounded-2xl shadow" />
          <CardTitle className="text-2xl font-semibold tracking-tight">{title}</CardTitle>
          <CardDescription>{subtitle}</CardDescription>
        </CardHeader>
        {children}
      </Card>
    </div>
  );
}
