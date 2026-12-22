import { getUser } from "@/auth/server";
import type { User } from "@supabase/supabase-js";
import { ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";

interface ServerAuthWrapperProps {
  children: (user: User | null) => ReactNode;
  fallback?: ReactNode;
}

export default async function ServerAuthWrapper({ 
  children, 
  fallback = null 
}: ServerAuthWrapperProps) {
  let user: User | null = null;
  
  try {
    user = await getUser();
  } catch (error) {
    unstable_rethrow(error);
    // Silently handle auth errors on server side
    console.debug("Auth session not available on server side");
  }

  return <>{children(user)}</>;
}