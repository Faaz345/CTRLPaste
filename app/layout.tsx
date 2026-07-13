import type { Metadata } from "next";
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
  title: "CTRLPaste — Ctrl + V across devices",
  description: "Move screenshots, videos, images and text from your phone to your desktop in seconds.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={poppins.variable}>{children}</body>
    </html>
  );
}
