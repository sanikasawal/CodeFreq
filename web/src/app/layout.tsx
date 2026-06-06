import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";
import "./globals.css";

// ───────────────────────────────────────────────────────────────────────────
// ⟵ SWAP FONTS HERE.  One clean sans family for the whole app (minimal).
// To change the typeface: swap this single next/font import + call. The CSS var
// (--font-display-family) stays, so globals.css (@theme) + every component keep
// working untouched.
// ───────────────────────────────────────────────────────────────────────────
const appFont = Open_Sans({
  variable: "--font-display-family",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "CodeFreq — Tune into your codebase",
  description:
    "Code Freak FM. Turn a repo into a live radio network: branches are stations, PRs are breaking news, risky changes are alerts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${appFont.variable} h-full antialiased`}>
      {/* suppressHydrationWarning: browser extensions (e.g. ColorZilla's
          cz-shortcut-listen) inject attributes onto <body> before React hydrates. */}
      <body className="min-h-full bg-canvas text-ink" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
