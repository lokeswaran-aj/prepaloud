import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { type WaitlistEntry, waitlist } from "@/db/schema";

export const waitlistEmailSchema = z
  .string({ error: "Please enter a valid email address." })
  .trim()
  .toLowerCase()
  .max(254, "Email address is too long.")
  .pipe(z.email("Please enter a valid email address."))
  .refine(
    (email) => (email.split("@")[0]?.length ?? 0) <= 64,
    "Email address is too long.",
  );

export const waitlistSubmissionSchema = z.object({
  email: waitlistEmailSchema,
  source: z
    .enum(["hero", "cta"], { error: "Invalid signup source." })
    .optional()
    .default("hero"),
});

export type WaitlistSubmission = z.infer<typeof waitlistSubmissionSchema>;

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
