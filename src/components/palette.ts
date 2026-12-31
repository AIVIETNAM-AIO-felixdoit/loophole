/** Mirrors the @theme colours in globals.css. Motion needs literal values to animate between. */
export const PALETTE = {
  desk: "#C9D5DC",
  sheet: "#FFFFFF",
  canary: "#FFE680",
  pink: "#F6B8C6",
  ink: "#1B2A80",
  stamp: "#C2182B",
} as const;

/** Same bounds as the request schema in /api/runs. Copied so the client bundle does not pull in zod. */
export const MAX_ATTEMPTS = 1_000_000;
export const MIN_POLICY_CHARS = 20;
export const MAX_POLICY_CHARS = 8000;

/** Parses the attempts field. Empty or invalid input counts as zero. */
export function parseAttempts(text: string): number {
  const n = Number.parseInt(text.replace(/[^\d]/g, ""), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_ATTEMPTS);
}
