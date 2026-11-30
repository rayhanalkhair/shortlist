import type { Metadata } from "next";
import type { ReactNode } from "react";
import { APP } from "@/config/app";
import "./globals.css";

export const metadata: Metadata = {
  title: APP.name,
  description: APP.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
