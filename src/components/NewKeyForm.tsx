"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/app/(app)/actions";
import { buttonClass } from "./ActionButton";
import { Icon } from "./Icon";

export function NewKeyForm({ action }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [copied, setCopied] = useState(false);

  if (state?.ok) {
    return (
      <div className="rounded-lg border border-accent/40 bg-surface p-5">
        <p className="font-semibold">Copy this key now. It won't be shown again.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 rounded-md border border-line bg-paper px-3 py-2 text-sm break-all">{state.ok}</code>
          <button
            type="button"
            className={buttonClass("secondary")}
            onClick={async () => {
              await navigator.clipboard.writeText(state.ok!);
              setCopied(true);
            }}
          >
            <Icon name={copied ? "check" : "copy"} /> {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="mt-3 text-sm text-muted">
          Add it in GitHub to your <strong>reelpilot-inbox</strong> repo: Settings, Secrets and variables, Actions, new secret named{" "}
          <code>REELPILOT_API_KEY</code>.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <div className="min-w-56 flex-1">
        <label htmlFor="name" className="mb-1 block text-sm font-medium">
          Key name
        </label>
        <input id="name" name="name" type="text" defaultValue="GitHub inbox" maxLength={60} />
      </div>
      <button type="submit" className={buttonClass("primary")} disabled={pending}>
        {pending ? <Icon name="spinner" /> : <Icon name="key" />} Create key
      </button>
      {state?.error ? <p className="w-full text-sm text-bad">{state.error}</p> : null}
    </form>
  );
}
