import type { Metadata } from "next";
import localFont from "next/font/local";
import SmoothScroll from "@/components/smooth-scroll";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "JKM Growth | Outbound Lead Generation for UK MSPs",
  description:
    "Managed outbound prospecting for UK Managed IT Service Providers: we find the right businesses, contact decision-makers with researched emails and arrange introductory calls in your diary.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-GB" className="dark" style={{ colorScheme: "dark" }}>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <SmoothScroll>{children}</SmoothScroll>
      </body>
    </html>
  );
}
