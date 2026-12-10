import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hayat Hospital | People & Leave",
  description: "Annual leave and professional credentials management for Hayat Hospital.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body suppressHydrationWarning>{children}</body></html>;
}
