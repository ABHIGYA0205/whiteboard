import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "My boards — Canvas Flow", robots: { index: false } };

export default function BoardsLayout({ children }: { children: ReactNode }) {
  return children;
}
