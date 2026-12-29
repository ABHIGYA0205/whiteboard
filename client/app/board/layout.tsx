import type { Metadata } from "next";
import type { ReactNode } from "react";

const title = "You’re invited to a board";
const description = "Open the link to see it live. No account needed.";

/** Everyone in a chat sees the preview of a link, so it says nothing about the board itself. */
export const metadata: Metadata = {
  openGraph: { type: "website", siteName: "Canvas Flow", title, description },
  twitter: { card: "summary_large_image", title, description },
  // An invite link is a key. If one ends up on a public page, search engines should leave the board out.
  robots: { index: false }
};

export default function BoardLayout({ children }: { children: ReactNode }) {
  return children;
}
