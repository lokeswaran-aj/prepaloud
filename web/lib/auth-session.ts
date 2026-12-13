import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";

export async function getServerSession() {
  const requestHeaders = await headers();
  return getAuth().api.getSession({
    headers: requestHeaders,
  });
}

export async function requireSession(redirectTo = "/sign-in") {
  const session = await getServerSession();
  if (!session) {
    redirect(redirectTo);
  }
  return session;
}
