import type { Metadata } from "next";
import Link from "next/link";
import styles from "./privacy.module.css";

export const metadata: Metadata = { title: "Privacy — Canvas Flow" };

export default function PrivacyPage() {
  return (
    <main className={styles.page}>
      <Link href="/">Canvas Flow</Link>
      <h1>Privacy</h1>
      <p>You can use Canvas Flow without an account. This page says what is stored, and where.</p>

      <h2>On every board</h2>
      <p>The server stores what is on the board: drawings, text, images, comments and the title. Anyone with a link to a board can
        see it, or edit it if the link allows that. The name you choose is shown to the people on the board with you. The
        owner can end all links to a board, or delete it, at any time.</p>

      <h2>In your browser</h2>
      <p>Your browser keeps the keys to your boards, your recent boards, your name and your theme. There are no
        advertising or tracking cookies. If you clear the browser’s data without an account, you lose the keys.</p>

      <h2>If you sign in</h2>
      <p>Signing in is optional and uses Google. We store your name, your email address, the id that Google gives your
        account, and which boards are yours. We never see your Google password, and we do not use your email address for
        advertising. A sign-in lasts up to 60 days.</p>
      <p>You can delete your account from the account window. That removes your name, email address and Google id. The
        boards themselves stay until you delete them.</p>

      <h2>Services we use</h2>
      <p>Google provides sign-in and the page’s font. If you generate an image, your prompt and sketch go to Pollinations or
        Hugging Face. Payments for team workspaces go through Stripe, and we never see card details. If a team owner sends
        board content to GitHub, Jira or Slack, that service receives it.</p>

      <h2>Questions</h2>
      <p>Open an issue on <a href="https://github.com/ABHIGYA0205/whiteboard/issues">GitHub</a>. Issues are public, so do
        not include private details.</p>
    </main>
  );
}
