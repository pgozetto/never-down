import Link from "next/link";

export default function Welcome() {
  return (
    <>
      <h1>Plan the week. Then go train.</h1>
      <p>Never Down gets your videos onto Instagram, TikTok and YouTube at the time you choose. Upload a video once, write the text for each platform, and place it on a day, week or month calendar.</p>
      <h2>How it works</h2>
      <ol className="steps">
        <li>Connect your accounts, or just turn on alerts on your phone. To connect, you log in on each platform&apos;s own page, so Never Down never sees your passwords.</li>
        <li>Upload a video and choose where and when it goes out.</li>
        <li>Never Down publishes it on time. For a platform you did not connect, your phone gets an alert with the video and caption ready to post.</li>
      </ol>
      <h2>What it uses your accounts for</h2>
      <p>Only to show which account is connected and to publish the videos you schedule. On YouTube, that means reading your channel&apos;s name and uploading your videos. You can disconnect an account at any time.</p>
      <p><Link className="button" href="/login">Sign in</Link></p>
    </>
  );
}
