import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy | Never Down" };

export default function Privacy() {
  const contact = process.env.SUPPORT_EMAIL;
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="muted">Last updated January 1, 2027</p>
      <p>Never Down schedules and publishes your own videos to Instagram, TikTok and YouTube. This page says what it stores and why.</p>

      <h2>What is stored</h2>
      <ul>
        <li><b>Your login:</b> your email, a scrambled (hashed) password and your encrypted two-step login secret. For each sign-in, also the IP address and browser, to protect your account.</li>
        <li><b>Your connected accounts:</b> the account&apos;s ID, name and picture, and the access keys the platform gives us. The keys are encrypted. We never receive your social media passwords.</li>
        <li><b>Your content:</b> the videos and covers you upload, their titles, captions, settings and schedule, and the result of each post.</li>
        <li><b>Auto DM, if you use it:</b> your words and messages, and for each comment that used one of them: the comment&apos;s ID and time, who wrote it, and whether your message was sent. The text of comments is read but not stored.</li>
        <li><b>Your alert devices:</b> if you turn on alerts, the private address your browser gives us for sending them.</li>
        <li><b>An activity list:</b> sign-ins, connections and posts, which you can see on the Security page.</li>
      </ul>

      <h2>What it is used for</h2>
      <p>Only to run the service: to sign you in, to show which accounts are connected, to publish the videos you schedule, and to send the Auto DMs you set up. Your data is not sold, not used for advertising and not used to train AI models.</p>

      <h2>Who receives it</h2>
      <ul>
        <li>The platforms you choose receive the videos and text you schedule for them.</li>
        <li>If you turn on alerts, your browser&apos;s own service (Apple, Google, Mozilla or Microsoft) delivers them. Their text is encrypted on the way.</li>
        <li>Vercel runs the website, and Neon stores the database and videos, in the United States. If email is turned on, Resend delivers confirmation and password messages.</li>
      </ul>

      <h2>YouTube and Google data</h2>
      <p>Never Down uses YouTube API Services. By connecting YouTube you also accept the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>, and the <a href="https://policies.google.com/privacy">Google Privacy Policy</a> applies. We read your channel&apos;s ID, name and picture, and upload the videos you schedule. You can remove access here or in your <a href="https://myaccount.google.com/permissions">Google account permissions</a>.</p>
      <p>Never Down&apos;s use and transfer of information received from Google APIs follows the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>

      <h2>Claude</h2>
      <p>If you connect Claude, it can see your account names, profiles, calendar and waiting videos&apos; details, and it can add, schedule, move and cancel posts for you. What it reads is then handled by Anthropic under its <a href="https://www.anthropic.com/legal/privacy">privacy policy</a>. Claude never receives your password or your platform access keys. Disconnect it on the Claude page and its access ends at once.</p>

      <h2>Cookies</h2>
      <p>Only the cookies needed to sign you in, to connect an account safely and to remember that alerts are on. There is no advertising or tracking.</p>

      <h2 id="delete">How long it is kept, and how to delete it</h2>
      <ul>
        <li>Disconnect an account on the Accounts page and its access keys are deleted at once. Its scheduled posts are cancelled.</li>
        <li>The list of people who received an Auto DM is deleted after 90 days, or at once when you delete the rule.</li>
        <li>Turn off alerts or sign out on a device, and its alert address is deleted.</li>
        <li>A video file and its cover are deleted from Never Down once the video is posted, or cancelled, everywhere you planned it. If a post fails, the file stays until you post or remove it, and for 30 days at most. Uploads you never schedule are deleted after about a day.</li>
        <li>Everything else is kept while you have an account.</li>
        <li>To delete your account with all its videos and data, {contact
          ? <>write to <a href={`mailto:${contact}`}>{contact}</a> from the email you signed up with. It is done within 30 days.</>
          : <>contact the person who gave you access. It is done within 30 days.</>}</li>
        <li>Videos already published stay on the platforms until you delete them there.</li>
      </ul>

      {contact && <><h2>Contact</h2><p>Questions about your data: <a href={`mailto:${contact}`}>{contact}</a></p></>}
    </>
  );
}
