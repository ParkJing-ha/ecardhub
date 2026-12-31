import React from "react";
import { AppPreferencesProvider } from "../components/AppPreferencesProvider";
import { LoaderProvider } from "../components/LoaderProvider";
import "./globals.css";

export const metadata = {
  title: "ApexKadi | Digital Invitations",
  description: "Create and manage digital invitations, guest lists, RSVPs, and event check-ins with ApexKadi.",
  icons: {
    icon: [
      { url: "/logo/icon-gold-navy.svg", type: "image/svg+xml" },
      { url: "/logo/apexecard-icon-gold-navy-192.png", sizes: "192x192", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-touch-icon.png", sizes: "512x512", type: "image/png" },
    ],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head />
      {/* Browser extensions can add attributes to body before React hydrates. */}
      <body suppressHydrationWarning>
        <AppPreferencesProvider><LoaderProvider>{children}</LoaderProvider></AppPreferencesProvider>
      </body>
    </html>
  );
}
