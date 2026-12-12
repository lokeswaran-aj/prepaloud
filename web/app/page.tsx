import type { Metadata } from "next";
import { HeroStage } from "@/components/landing/hero-stage";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  return <HeroStage />;
}
