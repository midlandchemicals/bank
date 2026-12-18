import type { Metadata, Viewport } from "next";
import { Public_Sans } from "next/font/google";
import "./globals.css";

const publicSans = Public_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-public-sans" });

export const metadata: Metadata = {
  title: "Anaesthetics Bank Claims",
  description: "Claim and verify anaesthetics bank (additional hours) work.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f5f0e6" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={publicSans.variable}>
      <body>{children}</body>
    </html>
  );
}
