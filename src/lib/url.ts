/**
 * The app's public base URL. APP_URL wins if set; on Vercel it falls back to the
 * production domain Vercel provides, so a first deploy works without setting it.
 */
export function appUrl(): string {
  const explicit = process.env.APP_URL?.replace(/\/$/, "");
  if (explicit) return explicit;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}
