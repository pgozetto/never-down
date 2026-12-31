import "server-only";

/** Sends through Resend. Without a key, the link is written to the server log, which only the app's owner can read. */
export async function sendLink(to: string, subject: string, intro: string, url: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.log(`[no email service] ${subject}: ${url}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.MAIL_FROM, to: [to], subject,
      text: `${intro}\n\n${url}\n\nThe link works for one hour. If you did not ask for this, ignore this email.`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) console.error("email failed", res.status);
}
