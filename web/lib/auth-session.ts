import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";

export const getServerSession = cache(async () => {
  const requestHeaders = await headers();
  return getAuth().api.getSession({
    headers: requestHeaders,
  });
});

export async function requireSession(redirectTo = "/sign-in") {
  const session = await getServerSession();
  if (!session) {
    redirect(redirectTo);
  }
  return session;
}
