"use client";

import Link from "next/link";
import { Moon, Sun } from "lucide-react";
import { AccountButton } from "@/components/Common/AccountDialog";
import { CanvasFlowLogo } from "@/components/Common/CanvasFlowLogo";
import { useBoardStore } from "@/store/boardStore";
import styles from "@/app/home.module.css";

/** The bar at the top of the home page and of "My boards". */
export function SiteHeader({ page }: { page: "home" | "boards" }) {
  const theme = useBoardStore((state) => state.theme);
  const setTheme = useBoardStore((state) => state.setTheme);
  const themeLabel = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link href="/" className={styles.brand}><CanvasFlowLogo size={30} /> Canvas Flow</Link>
        <nav aria-label="Workspace">
          <Link href="/boards" aria-current={page === "boards" ? "page" : undefined}>My boards</Link>
          <Link href="/teams">Teams</Link>
          {page === "home" && <a href="#templates">Templates</a>}
        </nav>
        <button className={styles.themeButton} type="button" aria-label={themeLabel} title={themeLabel}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <AccountButton className={styles.accountButton} />
      </div>
    </header>
  );
}
