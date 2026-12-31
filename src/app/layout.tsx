import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Loophole: find how your policy will be gamed",
  description:
    "Paste a returns, coupon, referral or expense policy. Loophole proves how people can game it, shows what it costs, and rewrites the clause.",
};

export const viewport: Viewport = {
  themeColor: "#C9D5DC",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} antialiased`}>
      <body className="min-h-dvh bg-desk text-ink">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-sheet focus:px-4 focus:py-2 focus:font-semibold"
        >
          Skip to the policy
        </a>
        <header className="mx-auto flex w-full max-w-[90rem] flex-wrap items-baseline gap-x-4 gap-y-1 px-3 pt-4 pb-3 sm:px-6 sm:pt-6">
          <p className="stretch-expanded text-xl font-black">
            <Link href="/" className="no-underline">
              Loophole
            </Link>
          </p>
          <p className="text-sm">Find out how your policy will be gamed before your customers or staff do.</p>
        </header>
        <main id="main" tabIndex={-1} className="focus:outline-none">
          {children}
        </main>
      </body>
    </html>
  );
}
