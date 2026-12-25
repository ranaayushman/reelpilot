"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import type { ActionState } from "@/app/(app)/actions";
import { buttonClass } from "./button";
import { Icon } from "./Icon";

interface AccountOption {
  id: string;
  label: string;
  disabled?: boolean;
}

interface Initial {
  postId?: string;
  title?: string | null;
  caption?: string;
  firstComment?: string | null;
  scheduledAt?: string | null; // ISO
  igAccountId?: string | null;
  aiGenerated?: boolean;
  videoKey?: string | null;
  videoUrl?: string | null; // presigned preview
  videoBytes?: number | null;
}

type Upload =
  | { state: "none" }
  | { state: "uploading"; progress: number; name: string }
  | { state: "done"; key: string; bytes: number; name: string; previewUrl: string }
  | { state: "error"; message: string };


function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function describeWhen(local: string) {
  if (!local) return null;
  const d = new Date(local);
  if (Number.isNaN(d.getTime())) return null;
  const diffMin = Math.round((d.getTime() - Date.now()) / 60_000);
  const when = d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  if (diffMin < 0) return { text: `${when}. That's in the past: it will publish on the worker's next check after you approve.`, warn: true };
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  const rel = h >= 48 ? `${Math.round(h / 24)} days` : h ? `${h} h ${m} min` : `${m} min`;
  return { text: `${when}, in ${rel}. Allow up to 5 minutes for the worker, plus Instagram's processing time.`, warn: false };
}

export function PostForm({
  action,
  accounts,
  initial = {},
  submitLabel,
  locked,
  timezoneLabel,
  maxVideoMb = 50,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  accounts: AccountOption[];
  initial?: Initial;
  submitLabel: string;
  locked?: string;
  timezoneLabel: string;
  maxVideoMb?: number;
}) {
  const MAX_BYTES = maxVideoMb * 1024 * 1024;
  const [state, formAction, pending] = useActionState(action, undefined);
  const [caption, setCaption] = useState(initial.caption ?? "");
  const [when, setWhen] = useState("");
  const [upload, setUpload] = useState<Upload>({ state: "none" });
  const [tzLabel, setTzLabel] = useState(timezoneLabel);
  const fileRef = useRef<HTMLInputElement>(null);

  // Set after mount so the value uses the browser's timezone without a hydration mismatch.
  useEffect(() => {
    if (initial.scheduledAt) setWhen(toLocalInput(initial.scheduledAt));
    // The picker uses this device's timezone, so label it with that.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setTzLabel(tz === "Asia/Calcutta" || tz === "Asia/Kolkata" ? "IST" : tz);
  }, [initial.scheduledAt]);

  const hashtags = useMemo(() => (caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length, [caption]);
  const whenInfo = describeWhen(when);
  const disabled = Boolean(locked) || pending || upload.state === "uploading";

  async function onFile(file: File) {
    if (!["video/mp4", "video/quicktime"].includes(file.type)) {
      setUpload({ state: "error", message: "Use an MP4 (H.264) or MOV file." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setUpload({ state: "error", message: `That file is over ${maxVideoMb} MB. Export it at a lower bitrate (8–10 Mbps is plenty for a reel).` });
      return;
    }
    setUpload({ state: "uploading", progress: 0, name: file.name });
    try {
      const res = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, contentType: file.type, size: file.size }),
      });
      const presign = (await res.json()) as { key?: string; url?: string; headers?: Record<string, string>; error?: string };
      if (!res.ok || !presign.url || !presign.key) throw new Error(presign.error ?? "Could not start the upload.");

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", presign.url!);
        for (const [k, v] of Object.entries(presign.headers ?? { "Content-Type": file.type })) xhr.setRequestHeader(k, v);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setUpload({ state: "uploading", progress: e.loaded / e.total, name: file.name });
        };
        xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Storage rejected the upload (HTTP ${xhr.status}).`)));
        xhr.onerror = () => reject(new Error("Upload failed (network error). Check your connection and try again."));
        xhr.send(file);
      });
      setUpload({ state: "done", key: presign.key, bytes: file.size, name: file.name, previewUrl: URL.createObjectURL(file) });
    } catch (err) {
      setUpload({ state: "error", message: (err as Error).message });
    }
  }

  const previewUrl = upload.state === "done" ? upload.previewUrl : initial.videoUrl;
  const hasVideo = upload.state === "done" || Boolean(initial.videoKey);

  return (
    <form action={formAction} className="grid gap-8 md:grid-cols-[240px_1fr]">
      {initial.postId ? <input type="hidden" name="postId" value={initial.postId} /> : null}
      <input type="hidden" name="scheduledAt" value={when ? new Date(when).toISOString() : ""} />
      {upload.state === "done" ? (
        <>
          <input type="hidden" name="videoKey" value={upload.key} />
          <input type="hidden" name="videoBytes" value={upload.bytes} />
        </>
      ) : null}

      {/* Video column: 9:16 like the reel itself */}
      <div>
        <div className="relative aspect-[9/16] w-full overflow-hidden rounded-lg bg-ink">
          {previewUrl ? (
            <video src={previewUrl} controls playsInline className="size-full object-contain" />
          ) : (
            <div className="grid size-full place-items-center p-6 text-center text-sm text-paper/70">
              {initial.videoKey ? "Video stored. Preview unavailable." : "No video yet"}
            </div>
          )}
        </div>
        {!locked ? (
          <div className="mt-3">
            <input
              ref={fileRef}
              type="file"
              accept="video/mp4,video/quicktime"
              className="sr-only"
              id="video"
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            />
            <button type="button" onClick={() => fileRef.current?.click()} className={`${buttonClass("secondary")} w-full`} disabled={upload.state === "uploading"}>
              <Icon name={upload.state === "uploading" ? "spinner" : "upload"} />
              {hasVideo ? "Replace video" : "Upload video"}
            </button>
            {upload.state === "uploading" ? (
              <div className="mt-2" role="status">
                <div className="h-1.5 overflow-hidden rounded bg-line">
                  <div className="h-full bg-accent" style={{ width: `${Math.round(upload.progress * 100)}%` }} />
                </div>
                <p className="mt-1 text-sm text-muted tnum">Uploading {Math.round(upload.progress * 100)}%</p>
              </div>
            ) : null}
            {upload.state === "done" ? <p className="mt-2 text-sm text-ok">Uploaded {upload.name}. Save to keep it.</p> : null}
            {upload.state === "error" ? <p className="mt-2 text-sm text-bad">{upload.message}</p> : null}
            <p className="mt-2 text-xs text-muted">MP4 or MOV up to {maxVideoMb} MB. 9:16, 3 to 90 seconds works best for reels.</p>
          </div>
        ) : null}
      </div>

      <fieldset disabled={Boolean(locked)} className="flex min-w-0 flex-col gap-6">
        {locked ? <p className="rounded-md border border-line bg-surface p-3 text-sm text-muted">{locked}</p> : null}

        <div>
          <label htmlFor="title" className="mb-1 block text-sm font-medium">
            Name <span className="font-normal text-muted">(only you see this)</span>
          </label>
          <input id="title" name="title" type="text" defaultValue={initial.title ?? ""} placeholder="e.g. Placement season, ep 3" maxLength={200} />
        </div>

        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <label htmlFor="caption" className="text-sm font-medium">
              Caption
            </label>
            <span className={`text-xs ${caption.length > 2200 || hashtags > 30 ? "text-bad" : "text-muted"}`}>
              {caption.length}/2200 characters, {hashtags}/30 hashtags
            </span>
          </div>
          <textarea id="caption" name="caption" rows={7} value={caption} onChange={(e) => setCaption(e.target.value)} />
        </div>

        <div>
          <label htmlFor="firstComment" className="mb-1 block text-sm font-medium">
            First comment <span className="font-normal text-muted">(optional)</span>
          </label>
          <textarea id="firstComment" name="firstComment" rows={2} defaultValue={initial.firstComment ?? ""} placeholder="Posted from your account right after the reel goes live" />
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label htmlFor="when" className="mb-1 block text-sm font-medium">
              Publish at <span className="font-normal text-muted">({tzLabel})</span>
            </label>
            <input id="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            {whenInfo ? <p className={`mt-1.5 text-sm ${whenInfo.warn ? "text-wait" : "text-muted"}`}>{whenInfo.text}</p> : null}
          </div>
          <div>
            <label htmlFor="igAccountId" className="mb-1 block text-sm font-medium">
              Instagram account
            </label>
            <select id="igAccountId" name="igAccountId" defaultValue={initial.igAccountId ?? accounts.find((a) => !a.disabled)?.id ?? ""}>
              <option value="">Choose an account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id} disabled={a.disabled}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-start gap-3">
          <input type="checkbox" name="aiGenerated" defaultChecked={initial.aiGenerated ?? true} className="mt-1 size-4 accent-[var(--color-accent)]" />
          <span>
            <span className="block text-sm font-medium">Label as AI-generated</span>
            <span className="block text-sm text-muted">Instagram shows an "AI info" label. Keep this on for reels made with AI images, video or voice.</span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-4 border-t border-line pt-5">
          <button type="submit" className={buttonClass("primary")} disabled={disabled}>
            {pending ? <Icon name="spinner" /> : null}
            {submitLabel}
          </button>
          <p className="text-sm text-muted">Saving never publishes. Approval is a separate step.</p>
        </div>
        {state?.error ? (
          <p role="alert" className="text-sm text-bad">
            {state.error}
          </p>
        ) : null}
        {state?.ok ? (
          <p role="status" className="text-sm text-ok">
            {state.ok}
          </p>
        ) : null}
      </fieldset>
    </form>
  );
}
