import "server-only";

export function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const appUrl = () => env("APP_URL").replace(/\/$/, "");

/** Empty = nobody can sign up; "*" = anyone. */
export function emailAllowed(email: string): boolean {
  const list = (process.env.ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.includes("*") || list.includes(email.trim().toLowerCase());
}
