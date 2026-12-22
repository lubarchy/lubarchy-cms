import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StudioProvider } from "@/components/studio/studio-context";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lubarchy CMS",
  description: "Plugin-first, multi-tenant Headless CMS",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
        <StudioProvider>{children}</StudioProvider>
      </body>
    </html>
  );
}
