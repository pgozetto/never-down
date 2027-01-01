import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Terms of use | Never Down" };

export default function Terms() {
  const contact = process.env.SUPPORT_EMAIL;
  return (
    <>
      <h1>Terms of use</h1>
      <p className="muted">Last updated January 1, 2027</p>
      <p>By using Never Down you accept these terms and the <Link href="/privacy">privacy policy</Link>.</p>

      <h2>Your account</h2>
      <p>Access is by invitation. Keep your password, authenticator app and backup codes to yourself, and connect only social media accounts that you own or may manage.</p>

      <h2>Your videos</h2>
      <p>Your videos stay yours. You allow Never Down to store them and send them to the platforms you choose. Post only videos, music and images you have the right to use.</p>

      <h2>The platforms&apos; rules</h2>
      <p>What you publish must follow the rules of each platform, including the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>, the <a href="https://www.tiktok.com/legal/terms-of-service">TikTok Terms of Service</a> and the <a href="https://help.instagram.com/581066165581870">Instagram Terms of Use</a>. Never Down is independent and is not run or endorsed by these companies.</p>

      <h2>No guarantee</h2>
      <p>Platforms can refuse, delay or remove posts, and the service can fail. Check your important posts. As far as the law allows, Never Down is provided as it is, without guarantees.</p>

      <h2>Ending use</h2>
      <p>You can stop at any time and ask for your data to be deleted. Access can be ended for anyone who breaks these terms.</p>

      {contact && <><h2>Contact</h2><p><a href={`mailto:${contact}`}>{contact}</a></p></>}
    </>
  );
}
