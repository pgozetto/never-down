// Wakes the publisher every minute. A run that takes longer keeps going while the next ones check again.
const wake = async () => {
  try {
    const res = await fetch("http://app:3000/api/cron/publish", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(300_000) });
    if (!res.ok) console.error("publisher answered", res.status);
    await res.body?.cancel();
  } catch (e) {
    console.error("publisher unreachable", e instanceof Error ? e.message : "unknown");
  }
};
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => process.exit(0));
setTimeout(wake, 5_000);
setInterval(wake, 60_000);
