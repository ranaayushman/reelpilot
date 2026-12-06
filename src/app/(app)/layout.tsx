import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Nav } from "@/components/Nav";
import { requireUser } from "@/lib/auth";
import { isGlobalDryRun } from "@/lib/env";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const dryRun = isGlobalDryRun();

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
          <Link href="/posts" className="flex items-center gap-2 text-[17px] font-bold tracking-tight">
            <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
              <rect width="32" height="32" rx="7" fill="#17151f" />
              <path d="M12 9.5v13l10.5-6.5z" fill="#f0590a" />
            </svg>
            Reelpilot
          </Link>
          <Nav />
          <div className="ml-auto flex items-center gap-4 text-sm text-muted">
            <span className="hidden sm:inline">{user.email}</span>
            <form action="/auth/signout" method="post">
              <button className="hover:text-ink">Sign out</button>
            </form>
          </div>
        </div>
      </header>

      {dryRun ? (
        <div className="border-b border-wait/25 bg-[#fbf3e3]">
          <p className="mx-auto flex max-w-6xl items-start gap-2 px-5 py-2.5 text-sm text-[#5c3d00]">
            <Icon name="info" className="mt-0.5 size-4" />
            <span>
              <strong>Dry run is on.</strong> Approved posts go through every step, but nothing reaches Instagram. Set{" "}
              <code className="rounded bg-white/70 px-1">DRY_RUN=false</code> in Vercel when you're ready to post for real.
            </span>
          </p>
        </div>
      ) : null}

      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
