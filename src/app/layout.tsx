import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { AppShell } from "@/components/layout/AppShell";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "HAK — Horse and King",
    template: "%s · HAK",
  },
  description:
    "Play, import, analyse and customise chess games with real Stockfish analysis — and play Ludo, Checkers, UNO, or a private live game of DoodleRush draw-and-guess with friends.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // next-themes' blocking script applies the saved theme (class +
  // color-scheme) to <html> before React hydrates, so the client DOM
  // legitimately differs from the server markup here. suppressHydrationWarning
  // suppresses the diff on this element only — children are unaffected.
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          <TooltipProvider delayDuration={200}>
            <AppShell>{children}</AppShell>
          </TooltipProvider>
          <Toaster position="bottom-right" richColors />
        </ThemeProvider>
      </body>
    </html>
  );
}
