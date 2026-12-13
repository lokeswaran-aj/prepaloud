import { z } from "zod";

export const waitlistEmailSchema = z
  .string({ error: "Enter a valid email address to reserve your spot." })
  .trim()
  .toLowerCase()
  .max(254, "Email address is too long.")
  .pipe(z.email("Enter a valid email address to reserve your spot."))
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
