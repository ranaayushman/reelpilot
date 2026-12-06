"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useState } from "react";
import { buttonClass } from "@/components/ActionButton";
import { Icon } from "@/components/Icon";

export function LoginForm({ appUrl }: { appUrl: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${appUrl}/auth/callback`, shouldCreateUser: true },
    });
    if (error) {
      setError(error.message);
      setState("error");
    } else {
      setState("sent");
    }
  }

  if (state === "sent") {
    return (
      <p className="text-[15px]">
        Check <strong>{email}</strong> for a sign-in link. It works once and expires in an hour.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="email" className="text-sm font-medium">
        Email
      </label>
      <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button type="submit" className={buttonClass("primary")} disabled={state === "sending"}>
        {state === "sending" ? <Icon name="spinner" /> : null}
        Email me a sign-in link
      </button>
      {state === "error" ? <p className="text-sm text-bad">{error}</p> : null}
    </form>
  );
}
