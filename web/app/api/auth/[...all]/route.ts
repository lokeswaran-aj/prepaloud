import type { NextRequest } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const { GET: handleGet } = toNextJsHandler(getAuth());
  return handleGet(request);
}

export async function POST(request: NextRequest) {
  const { POST: handlePost } = toNextJsHandler(getAuth());
  return handlePost(request);
}
