import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RAUNAK — Portfolio",
  description: "A WebGL-driven personal portfolio scene with motion and interactive shader effects.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full">{children}</body>
    </html>
  );
}
