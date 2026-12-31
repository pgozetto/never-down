import { defineConfig } from "@neon/config/v1";

// Applied with `npx neon deploy --env .env.production`. Creates the private video bucket and the one-minute timer.
export default defineConfig({
  buckets: { videos: { access: "private" } },
  functions: {
    timer: {
      name: "Never Down timer",
      source: "./functions/timer.ts",
      env: {
        APP_URL: { value: process.env.APP_URL, required: true },
        CRON_SECRET: { value: process.env.CRON_SECRET, required: true },
      },
    },
  },
  triggers: { "every-minute": { type: "schedule", function: "timer", cron: "* * * * *" } },
});
