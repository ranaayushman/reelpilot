type Name =
  | "check"
  | "clock"
  | "alert"
  | "upload"
  | "spinner"
  | "pencil"
  | "plus"
  | "link"
  | "play"
  | "key"
  | "user"
  | "github"
  | "refresh"
  | "trash"
  | "copy"
  | "arrowLeft"
  | "info";

const paths: Record<Name, React.ReactNode> = {
  check: <path d="M4 10.5l3.5 3.5L16 5.5" />,
  clock: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4l2.5 2" />
    </>
  ),
  alert: (
    <>
      <path d="M10 3l7.5 13h-15z" />
      <path d="M10 8v3.5M10 14v.01" />
    </>
  ),
  upload: <path d="M10 13V4M6.5 7.5L10 4l3.5 3.5M4 13v3h12v-3" />,
  spinner: <path d="M10 3a7 7 0 1 1-7 7" />,
  pencil: <path d="M4 16l1-4 8-8 3 3-8 8zM11.5 5.5l3 3" />,
  plus: <path d="M10 4v12M4 10h12" />,
  link: <path d="M8.5 11.5l3-3M7 9l-2 2a2.5 2.5 0 0 0 3.5 3.5l2-2M13 11l2-2a2.5 2.5 0 0 0-3.5-3.5l-2 2" />,
  play: <path d="M7 5v10l8-5z" />,
  key: (
    <>
      <circle cx="7" cy="10" r="3" />
      <path d="M10 10h7M14 10v3M16.5 10v2" />
    </>
  ),
  user: (
    <>
      <circle cx="10" cy="7" r="3" />
      <path d="M4 16.5c1-3 3.5-4.5 6-4.5s5 1.5 6 4.5" />
    </>
  ),
  github: (
    <path d="M7.5 16.5c-3 1-3-1.5-4.5-2M12.5 18v-3c0-1 .1-1.4-.5-2 2.5-.3 5-1.2 5-5.5a4.3 4.3 0 0 0-1.2-3c.1-.3.5-1.5-.1-3 0 0-1-.3-3.2 1.2a11 11 0 0 0-5.8 0C4.5 1.2 3.5 1.5 3.5 1.5c-.6 1.5-.2 2.7-.1 3a4.3 4.3 0 0 0-1.2 3c0 4.3 2.5 5.2 5 5.5-.6.6-.6 1.2-.5 2v3" />
  ),
  refresh: <path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3h-3" />,
  trash: <path d="M4.5 6h11M8 6V4h4v2M6 6l.7 10h6.6L14 6" />,
  copy: (
    <>
      <rect x="7" y="7" width="9" height="9" rx="1.5" />
      <path d="M4 13V5.5A1.5 1.5 0 0 1 5.5 4H13" />
    </>
  ),
  arrowLeft: <path d="M16 10H4M8.5 5.5L4 10l4.5 4.5" />,
  info: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 9v5M10 6.5v.01" />
    </>
  ),
};

export function Icon({ name, className = "size-4", label }: { name: Name; className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} ${name === "spinner" ? "animate-spin" : ""} shrink-0`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {paths[name]}
    </svg>
  );
}
