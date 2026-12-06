export type Variant = "primary" | "secondary" | "danger" | "quiet";

const styles: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-ink",
  secondary: "bg-surface border border-line text-ink hover:border-ink",
  danger: "bg-surface border border-line text-bad hover:border-bad",
  quiet: "text-muted hover:text-ink underline-offset-4 hover:underline",
};

export function buttonClass(variant: Variant = "secondary") {
  return `inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-semibold transition-colors disabled:opacity-60 ${styles[variant]}`;
}

