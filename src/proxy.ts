import { NextResponse, type NextRequest } from "next/server";

/** Sets a strict Content-Security-Policy. Access checks live in lib/session.ts. */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const storage = new URL(process.env.STORAGE_ENDPOINT!).origin;
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", `img-src 'self' data: blob: https://*.cdninstagram.com https://*.fbcdn.net ${storage}`, "media-src 'self' blob:",
    `connect-src 'self' ${storage}`, "font-src 'self'", "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|icon.svg|icon-|sw.js|api/cron).*)"] };
