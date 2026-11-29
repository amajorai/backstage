import type { Metadata } from "next";

import { Geist, Geist_Mono, Inter } from "next/font/google";

import "../index.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Backstage · Record, cut and design in one studio",
  description:
    "Backstage is an open-source desktop studio for the whole production: a screen recorder, a video editor, an image studio, and AI agents that work the same tools you do. Runs on your machine. Pay once.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      className={`dark ${inter.variable}`}
      lang="en"
      suppressHydrationWarning
    >
      <body
        className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
