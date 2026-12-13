import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { type WaitlistEntry, waitlist } from "@/db/schema";
import {
  type WaitlistSubmission,
  waitlistEmailSchema,
  waitlistSubmissionSchema,
} from "@/lib/waitlist-schema";

export {
  type WaitlistSubmission,
  waitlistEmailSchema,
  waitlistSubmissionSchema,
};

export async function addToWaitlist(
  input: WaitlistSubmission,
): Promise<{ alreadyJoined: boolean; record: WaitlistEntry }> {
  const db = getDb();

  const [inserted] = await db
    .insert(waitlist)
    .values({
      email: input.email,
      source: input.source,
    })
    .onConflictDoNothing({ target: waitlist.email })
    .returning();

  if (inserted) {
    return { alreadyJoined: false, record: inserted };
  }

  const [existing] = await db
    .select()
    .from(waitlist)
    .where(eq(waitlist.email, input.email))
    .limit(1);

  if (!existing) {
    throw new Error("Waitlist insert conflicted, but existing record was not found.");
  }

  return { alreadyJoined: true, record: existing };
}
