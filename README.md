# Never Down

Upload a video once and schedule it for Instagram Reels, TikTok and YouTube from a day, week or month calendar. It publishes by itself on platforms you connect. On the others it alerts your phone, with the video and caption ready to post.

**Stack:** Next.js on Vercel, and Neon for the database, private video storage and the one-minute timer. Login runs inside the app with better-auth, because Neon's managed login has no two-step login yet.

## Setup

You need a domain with HTTPS. In this guide it is `https://YOUR-DOMAIN`.

### 1. Neon
1. Create a project in **AWS US East (N. Virginia)**. Storage and the timer work only in some regions, and São Paulo is not one of them yet. A project's region cannot be changed later.
2. Copy `.env.example` to `.env.production`. Fill in `APP_URL`, the two connection strings and the three generated secrets.
3. Create the tables:
   ```bash
   npm install
   node --env-file=.env.production scripts/migrate.mjs
   ```
4. Create the private `videos` bucket and the timer, both described in `neon.ts`:
   ```bash
   npx neon link
   npx neon deploy --env .env.production
   ```
   This writes the storage keys to `.env.local` or `.env` as `AWS_...`. Copy them to the `STORAGE_...` names in `.env.production`.

**Plan:** the free plan includes 5 GB of stored video and 5 GB of traffic a month. Every platform a video goes to counts as traffic, so a 100 MB video sent to three platforms uses about 300 MB. Above the limit Neon pauses the project and posts stop. For daily posting, use the pay-as-you-go Launch plan.

### 2. Platform apps (optional)
Without these, every platform works by reminder: see "Reminder mode" below. They are needed only for fully automatic posting.

Create a developer app on each platform and register its redirect URL exactly:

| Platform | Where | Redirect URL | Permissions |
|---|---|---|---|
| Instagram | developers.facebook.com, "API setup with Unified login" | `https://YOUR-DOMAIN/connect/instagram/callback` | `instagram_basic`, `instagram_content_publish`, and for Auto DM `instagram_manage_comments` and `instagram_manage_messages` |
| TikTok | developers.tiktok.com, Login Kit + Content Posting API | `https://YOUR-DOMAIN/connect/tiktok/callback` | `user.info.basic`, `video.upload` (`video.publish` for direct posting) |
| YouTube | console.cloud.google.com, enable YouTube Data API v3, OAuth client "Web application" | `https://YOUR-DOMAIN/connect/youtube/callback` | `youtube.upload`, `youtube.readonly` |

The forms also ask for public pages. Use `https://YOUR-DOMAIN/welcome` as the home page, `/privacy` as the privacy policy and `/terms` as the terms, and set `SUPPORT_EMAIL` so they show a contact. Read both texts before you submit them: they describe what this code does, and they are not legal advice.

- **Instagram:** needs a professional (creator or business) account inside a Meta business portfolio, and the Meta app must belong to a business portfolio too. Choose "never" for the token expiry in the configuration, or the login has to be repeated. For your own account, app review is not required. Other people's accounts need app review and business verification.
- **TikTok:** by default each video goes to the TikTok inbox as a draft, and the user finishes the post in the app: TikTok does not accept a caption or cover with a draft, and allows 5 unfinished drafts per 24 hours. Posting directly (`TIKTOK_DIRECT_POST=true`, then connect again) is private-only until TikTok audits the app, and its guidelines exclude tools for private use.
- **YouTube:** move the OAuth consent screen from "Testing" to "In production". In Testing, the login expires every 7 days. Default limit: 100 uploads a day for the whole app.

### 3. Vercel
1. Import the repository and add every variable from `.env.example`, except `DATABASE_URL_UNPOOLED`. Mark the secret ones as Sensitive.
2. Keep a safe copy of `TOKEN_ENCRYPTION_KEY` and `AUTH_SECRET`. Losing the first means connecting every account again. Losing the second locks everyone out of two-step login.
3. Set `ALLOWED_EMAILS` to your own email. Nobody else can sign up.
4. For confirmation and password emails, add a `RESEND_API_KEY` from resend.com and a `MAIL_FROM` on a domain verified there. Without them, the links appear in the Vercel logs, which is enough for one person.

### 4. First run
Sign up, confirm your email, scan the QR code with an authenticator app, save the backup codes, connect one account, and schedule one **private** YouTube video a few minutes ahead as a test.

## Your own server
`deploy/home` runs everything on one Linux machine with Docker: the app, PostgreSQL, the video storage, the timer and https. It needs two addresses that reach the machine on ports 80 and 443, one for the app and one for the videos.

```bash
cd deploy/home
./setup.sh
docker compose up -d --build
```

To try it first without a domain, run `./setup.sh test` instead. The app then opens at `http://app.localhost:8080` on the same computer.

`setup.sh` asks three questions and writes `.env` with new keys. Keep a copy of that file somewhere safe. To update, run `git pull` and the last command again.

## How publishing works
- Every minute a small Neon Function calls `/api/cron/publish`, which leases due jobs. A job cannot be run by two workers at once.
- The time of the next post is kept in a small file in storage, so the database sleeps until something is due. It is also checked once an hour in any case.
- Progress is saved after every step, so a crash resumes instead of restarting.
- If a platform may have received a post but never confirmed it, the post is marked **Check your profile**. It is never sent again automatically.
- Posts more than 6 hours late are marked as missed instead of going out at a strange time.

## Covers and storage
- A cover is a moment picked from the video or an uploaded image. The browser turns it into a JPEG under 2 MB.
- YouTube gets the image (the channel needs a verified phone number). Instagram gets the moment or the image. TikTok accepts only a moment. Reminders show the cover on the post page.
- A problem with a YouTube thumbnail never fails the post: the video is marked published, with a note.
- Once a video is published or cancelled everywhere, its files are deleted. Failed posts and posts waiting for the user keep theirs. Uploads not scheduled within a day are deleted too. **Keep your own originals.**
- Storage is any S3-compatible service, set with the `STORAGE_` variables. To move, the new service must be reachable over public HTTPS, because browsers and Instagram use it directly.

Nothing stays longer than 30 days after its last planned time. If a post failed or was never finished by then, its video is deleted and the calendar says so. A video that is still waiting for its time is kept, however far ahead it is planned.

Long videos (over 15 minutes, or horizontal and over 3 minutes) can only go to YouTube.

## Reminder mode
- A platform without a connected account can still be scheduled. At the planned time the worker sends an alert to the user's devices and marks the post **Time to post**.
- Tapping the alert opens `/post/<id>`: get the video, share it to the platform's app, paste the caption (already copied), and tap "I posted it".
- Alerts are standard Web Push and need no account anywhere. The key pair is derived from `TOKEN_ENCRYPTION_KEY`, so changing that key means turning alerts on again.
- On iPhone and iPad (iOS 16.4 or later), alerts work only after adding the site to the Home Screen.

## Profiles
Accounts can be grouped by person or brand on the Accounts page. New post shows them in these groups, with one tick box for the whole group. A profile is only a name: each post still has its own caption, time and settings per account.

## Security notes

- The owner gets an alert on their phone when someone signs in, changes the password or connects Claude.
- A two-step code works once. Ten wrong codes in a row lock that step for 15 minutes.
- Upload links are signed for the exact file size, and each user can start 60 uploads an hour.
- Messages shown from a link are signed, so nobody can make the app display their text.
- Private answers are marked `no-store`, and only this site's own pages can change data.

## Claude connector

Never Down is also a remote MCP server at `/mcp`, so the user's own Claude can list accounts and posts, add a video, and schedule, move or cancel posts. Setup steps are on the app's Claude page.

- Sign-in is OAuth 2.1 with PKCE, after the normal two-step login and a question on `/connect`. Only Claude's own addresses are accepted (`src/lib/apps.ts`); there is no open registration.
- Access lasts one hour and renews for 90 days of use. Codes and tokens are stored as hashes. Using an old renewal key again closes the connection.
- Disconnect on the Claude page, or by changing the password, or with "Sign out on every device".
- The tools are in `src/lib/tools.ts`. None of them touch passwords, platform logins, accounts, Auto DM or security.
- `add_video_from_link` copies from public https addresses only, checked while connecting, so it cannot reach a home or server network.

## Auto DM
- When someone comments one of your words on Instagram, they get your message privately, and optionally a public answer. TikTok and YouTube offer no such function to apps.
- Comments are read once a minute. Meta sends instant notifications only to apps that passed its review.
- Instagram allows one message per comment, within 7 days of it. The same person gets at most one a day per rule. People who do not follow the account find it under message requests.
- A rule covers one chosen post or the newest 50, and only comments written after it was made. Replies to other comments are not read.
- The account must allow access to messages in Instagram's own settings. For other people's accounts, Meta's review is required.
- The rules and the encrypted login are copied to a private file in storage, so the database can sleep between matches.

## Security
- Alerts are sent only to the browsers' own services, never to another address a client supplies.
- Two-step login is mandatory. A password alone opens nothing, and wrong codes lock the second step for 15 minutes.
- Pages read data through a database role that sees one user's rows and can never open tokens or logins. All writes go through validated server routes.
- Platform tokens are encrypted (AES-256-GCM) with a key that is not in the database, and no browser can read them.
- Videos are private and reachable only through links that expire.
- Official platform logins only, with protection against forged connections.
- Strict Content-Security-Policy, same-origin checks, script-proof session cookies and an activity log.

## Not included yet
Billing, teams, email alerts for failed posts, photo posts.

## Development
```bash
npm install
npm test
npm run typecheck
npm run dev
```
