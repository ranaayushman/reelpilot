"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/(app)/actions";
import { buttonClass, type Variant } from "./button";
import { Icon } from "./Icon";

/** A one-click server action with inline result text, e.g. Approve, Retry, Revoke. */
export function ActionButton({
  action,
  fields,
  label,
  pendingLabel,
  variant = "secondary",
  icon,
  confirm,
  showOk = true,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  fields?: Record<string, string>;
  label: string;
  pendingLabel?: string;
  variant?: Variant;
  icon?: Parameters<typeof Icon>[0]["name"];
  confirm?: string;
  showOk?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="inline-flex flex-col gap-1.5"
    >
      {Object.entries(fields ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" disabled={pending} className={buttonClass(variant)}>
        {pending ? <Icon name="spinner" /> : icon ? <Icon name={icon} /> : null}
        {pending ? (pendingLabel ?? label) : label}
      </button>
      {state?.error ? (
        <p role="alert" className="max-w-sm text-sm text-bad">
          {state.error}
        </p>
      ) : null}
      {showOk && state?.ok ? (
        <p role="status" className="max-w-sm text-sm text-ok">
          {state.ok}
        </p>
      ) : null}
    </form>
  );
}
