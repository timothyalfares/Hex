import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hex — Client Hub & Billing Platform",
  description:
    "Bookings, proposals, invoices, branded client portal, and future milestone change orders.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
