import { Suspense } from "react";
import type { Metadata } from "next";
import { requireSession } from "@/lib/auth-session";

export const metadata: Metadata = {
  title: {
    default: "Overview",
    template: "%s — PrepAloud",
  },
  robots: {
    index: false,
    follow: false,
  },
};

async function AuthenticatedAppBoundary({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireSession();
  return <>{children}</>;
}

export default function AppRootLayout({ children }: LayoutProps<"/app">) {
  return (
    <Suspense fallback={<div className="min-h-svh bg-canvas" />}>
      <AuthenticatedAppBoundary>{children}</AuthenticatedAppBoundary>
    </Suspense>
  );
}
