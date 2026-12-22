"use server"

import { headers } from "next/headers";
import { createClient } from "@/auth/server";
import { handleError } from "@/lib/utils";

export const loginAction = async (email: string, password: string) => {
  try{
    const supabase = await createClient();
    const {error} = await supabase.auth.signInWithPassword({
      email,password
    });
    if(error) throw error;
    return {errorMessage: null};
  }catch(error){
    return handleError(error);
  }
};

export const signUpAction = async (email: string, password: string) => {
    try {
      const supabase = await createClient();
      
      // The confirmation email links back to this deployment's /auth/callback.
      const origin = (await headers()).get("origin");
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: origin ? { emailRedirectTo: `${origin}/auth/callback` } : undefined,
      });
      
      if (error) {
        throw error;
      }
      
      if (!data.user?.id) {
        throw new Error("User ID not found");
      }

      // The public.users profile row is created by the on_auth_user_created trigger.
      // No session yet means the project requires email confirmation first.
      return { errorMessage: null, needsConfirmation: !data.session };
    } catch (error) {
      return handleError(error);
    }
  };

export const logOutAction = async () => {
  try {
    const supabase = await createClient();

    const { error } = await supabase.auth.signOut();
    if (error) throw error;

    return { errorMessage: null };
  } catch (error) {
    return handleError(error);
  }
};
