import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getAuthEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

function createAuth() {
  const authEnv = getAuthEnv();
  const db = getDb();

  return betterAuth({
    baseURL: authEnv.BETTER_AUTH_URL,
    secret: authEnv.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    emailAndPassword: {
      enabled: false,
    },
    socialProviders: {
      google: {
        clientId: authEnv.GOOGLE_CLIENT_ID,
        clientSecret: authEnv.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (newUser) => {
            const normalizedEmail = newUser.email.trim().toLowerCase();

            if (!authEnv.AUTH_OPEN_SIGNUP) {
              const [waitlistEntry] = await db
                .select({
                  id: schema.waitlist.id,
                  status: schema.waitlist.status,
                })
                .from(schema.waitlist)
                .where(eq(schema.waitlist.email, normalizedEmail))
                .limit(1);

              const isAllowed =
                waitlistEntry?.status === "invited" ||
                waitlistEntry?.status === "joined";

              if (!isAllowed) {
                const emailDomain = normalizedEmail.split("@")[1] ?? "unknown";

                if (!waitlistEntry) {
                  await db
                    .insert(schema.waitlist)
                    .values({
                      email: normalizedEmail,
                      source: "google_login",
                      status: "pending",
                    })
                    .onConflictDoNothing({ target: schema.waitlist.email });
                }

                logger.info("Blocked uninvited Google sign-in and ensured waitlist entry", {
                  event: "auth.signup_waitlisted",
                  emailDomain,
                  alreadyOnWaitlist: Boolean(waitlistEntry),
                });

                // Returning false cleanly aborts OAuth user creation and redirects to
                // errorCallbackURL with ?error=unable_to_create_user.
                return false;
              }
            }

            return {
              data: {
                ...newUser,
                email: normalizedEmail,
              },
            };
          },
          after: async (createdUser) => {
            const normalizedEmail = createdUser.email.trim().toLowerCase();
            try {
              await db
                .update(schema.waitlist)
                .set({ status: "joined" })
                .where(
                  and(
                    eq(schema.waitlist.email, normalizedEmail),
                    eq(schema.waitlist.status, "invited"),
                  ),
                );
            } catch (error) {
              logger.warn("Failed to mark waitlist entry as joined after signup", {
                event: "auth.waitlist_mark_joined_failed",
                userId: createdUser.id,
                error,
              });
            }

            logger.info("New user signed up with Google", {
              event: "auth.user_created",
              userId: createdUser.id,
            });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as {
  __prepaloudAuth?: AuthInstance;
};

export function getAuth(): AuthInstance {
  if (globalForAuth.__prepaloudAuth) {
    return globalForAuth.__prepaloudAuth;
  }

  const instance = createAuth();
  globalForAuth.__prepaloudAuth = instance;
  return instance;
}
