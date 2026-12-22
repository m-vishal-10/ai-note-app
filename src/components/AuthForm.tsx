"use client";

import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { CardContent, CardFooter } from "./ui/card";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { useTransition } from "react";
import { Button } from "./ui/button";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { loginAction, signUpAction } from "@/actions/users";

type Props = {
  type: "login" | "signUp";
};

function AuthForm({ type }: Props) {
  const isLoginForm = type === "login";

  const router = useRouter();

  const [isPending, startTransition] = useTransition();

  const handleSubmit = (formData: FormData) => {
    startTransition(async () => {
      const email = formData.get("email") as string;
      const password = formData.get("password") as string;

      let errorMessage;
      if (isLoginForm) {
        errorMessage = (await loginAction(email, password)).errorMessage;
      } else {
        const result = await signUpAction(email, password);
        errorMessage = result.errorMessage;
        if (!errorMessage && "needsConfirmation" in result && result.needsConfirmation) {
          toast.success("Check your email to confirm your account, then log in.");
          router.replace("/login");
          return;
        }
      }

      if (!errorMessage) {
        router.replace(`/?toastType=${type}`);
      } else {
        toast.error(errorMessage);
      }
    });
  };

  return (
    <form action={handleSubmit}>
      <CardContent className="grid w-full items-center gap-4 pt-4">
        <div className="flex flex-col space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            placeholder="Enter your email"
            type="email"
            required
            disabled={isPending}
          />
        </div>
        <div className="flex flex-col space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            placeholder={isLoginForm ? "Enter your password" : "At least 6 characters"}
            type="password"
            minLength={isLoginForm ? undefined : 6}
            autoComplete={isLoginForm ? "current-password" : "new-password"}
            required
            disabled={isPending}
          />
        </div>
      </CardContent>
      <CardFooter className="mt-2 flex flex-col gap-4">
        <Button className="h-10 w-full shadow-sm">
          {isPending ? (
            <Loader2 className="animate-spin" />
          ) : isLoginForm ? (
            "Log in"
          ) : (
            "Create account"
          )}
        </Button>
        <p className="text-muted-foreground text-sm">
          {isLoginForm
            ? "Don't have an account yet?"
            : "Already have an account?"}{" "}
          <Link
            href={isLoginForm ? "/sign-up" : "/login"}
            className={`text-primary font-medium hover:underline ${isPending ? "pointer-events-none opacity-50" : ""}`}
          >
            {isLoginForm ? "Sign up" : "Log in"}
          </Link>
        </p>
      </CardFooter>
    </form>
  );
}

export default AuthForm;