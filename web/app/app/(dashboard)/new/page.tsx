import type { Metadata } from "next";
import { InterviewSetupWizard } from "@/components/dashboard/interview-setup-wizard";

export const metadata: Metadata = {
  title: "Start Interview",
};

export default function NewInterviewPage() {
  return <InterviewSetupWizard />;
}
