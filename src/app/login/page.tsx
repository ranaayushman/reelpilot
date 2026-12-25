import { LoginForm } from "./LoginForm";
import { appUrl } from "@/lib/url";

const ERRORS: Record<string, string> = {
  not_allowed: "That email isn't on this app's allowlist (ALLOWED_EMAILS).",
  link_invalid: "That sign-in link was invalid or already used. Request a new one.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-sm">
        <h1 className="text-[28px] font-bold tracking-tight">Reelpilot</h1>
        <p className="mt-1 mb-8 text-muted">Schedule reels. Nothing posts without your approval.</p>
        {error && ERRORS[error] ? <p className="mb-5 rounded-md border border-bad/30 bg-surface p-3 text-sm text-bad">{ERRORS[error]}</p> : null}
        <LoginForm appUrl={appUrl()} />
      </div>
    </main>
  );
}
