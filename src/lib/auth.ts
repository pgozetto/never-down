import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { disconnectApps } from "./apps";
import { pool } from "./db";
import { appUrl, env } from "./env";
import { sendLink } from "./mail";

function create() {
  return betterAuth({
    appName: "Never Down",
    baseURL: appUrl(),
    secret: env("AUTH_SECRET"),
    database: pool(),
    telemetry: { enabled: false },
    advanced: { database: { generateId: "uuid" }, useSecureCookies: appUrl().startsWith("https://"), cookiePrefix: "never-down" },
    session: { expiresIn: 14 * 86_400, updateAge: 86_400 },
    emailAndPassword: {
      enabled: true, requireEmailVerification: true, minPasswordLength: 12, maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600, revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => { await disconnectApps(user.id); },
      sendResetPassword: ({ user, token }) =>
        sendLink(user.email, "Reset your Never Down password", "Choose a new password here:", `${appUrl()}/reset?token=${encodeURIComponent(token)}`),
    },
    emailVerification: {
      sendOnSignUp: true, sendOnSignIn: true, autoSignInAfterVerification: false, expiresIn: 3600,
      sendVerificationEmail: ({ user, token }) =>
        sendLink(user.email, "Confirm your Never Down account", "Confirm your email here:", `${appUrl()}/auth/confirm?token=${encodeURIComponent(token)}`),
    },
    // Locks the second step for 15 minutes after 10 wrong codes in a row.
    plugins: [twoFactor({ issuer: "Never Down", accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 900 } }), nextCookies()],
  });
}
let instance: ReturnType<typeof create> | undefined;
/** Used only from server code. Its HTTP endpoints are deliberately not exposed. */
export const auth = () => (instance ??= create());
