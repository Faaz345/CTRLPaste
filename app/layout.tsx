import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";

const poppins = Poppins({
  subsets: ["latin"],
  variable: "--font-poppins",
  display: "swap",
  weight: ["400", "500", "600", "700"],
  fallback: ["Arial", "sans-serif"],
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://ctrlpaste.up.railway.app"),
  title: "CTRLPaste — Ctrl + V across devices",
  description: "Move screenshots, videos, images and text from your phone to your desktop in seconds.",
  applicationName: "CTRLPaste",
  openGraph: {
    title: "CTRLPaste — Ctrl + V across devices",
    description: "Move screenshots, videos, images and text from your phone to your desktop in seconds. No accounts, nothing left behind.",
    siteName: "CTRLPaste",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "CTRLPaste — Ctrl + V across devices",
    description: "Move screenshots, videos, images and text between your devices in seconds.",
  },
};

export const viewport: Viewport = {
  themeColor: "#7c5cff",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={poppins.variable}>{children}</body>
    </html>
  );
}
