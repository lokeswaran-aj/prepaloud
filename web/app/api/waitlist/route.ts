import { NextResponse } from "next/server";
import { addToWaitlist, waitlistSubmissionSchema } from "@/lib/waitlist";

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400 },
    );
  }

  const parsed = waitlistSubmissionSchema.safeParse(body);

  if (!parsed.success) {
    const firstIssue =
      parsed.error.issues[0]?.message ?? "Please enter a valid email address.";
    return NextResponse.json({ ok: false, error: firstIssue }, { status: 400 });
  }

  try {
    const { alreadyJoined } = await addToWaitlist(parsed.data);

    return NextResponse.json(
      {
        ok: true,
        alreadyJoined,
        message: alreadyJoined
          ? "You're already on the waitlist. Your invite is on the way."
          : "You're on the waitlist. We'll email your invite soon.",
      },
      { status: alreadyJoined ? 200 : 201 },
    );
  } catch (error) {
    console.error("Failed to save waitlist submission:", error);
    return NextResponse.json(
      {
        ok: false,
        error: "Could not save your email right now. Please try again shortly.",
      },
      { status: 500 },
    );
  }
}
