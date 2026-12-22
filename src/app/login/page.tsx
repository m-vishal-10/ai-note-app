import AuthForm from "@/components/AuthForm";
import AuthShell from "@/components/AuthShell";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <AuthShell title="Welcome back" subtitle="Log in to your notes, documents and AI chats">
      <AuthForm type="login" />
    </AuthShell>
  );
}
