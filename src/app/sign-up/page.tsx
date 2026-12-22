import AuthForm from "@/components/AuthForm";
import AuthShell from "@/components/AuthShell";

export const dynamic = "force-dynamic";

export default function SignUpPage() {
  return (
    <AuthShell title="Create your account" subtitle="Free, private notes with AI search and chat">
      <AuthForm type="signUp" />
    </AuthShell>
  );
}
