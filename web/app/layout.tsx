import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "PrepAloud — Practice Interviews Out Loud",
  description:
    "Practice technical and behavioral interviews in a live voice call with an AI interviewer. Join the waitlist for early access.",
  openGraph: {
    title: "PrepAloud — Practice Interviews Out Loud",
    description:
      "Practice technical and behavioral interviews in a live voice call with an AI interviewer. Join the waitlist for early access.",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-canvas text-ink font-sans">
        {children}
      </body>
    </html>
  );
}
