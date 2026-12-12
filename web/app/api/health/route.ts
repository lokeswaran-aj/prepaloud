import { NextResponse } from "next/server";
import { z } from "zod";

const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("web"),
});

export function GET() {
  const payload = healthResponseSchema.parse({
    status: "ok",
    service: "web",
  });

  return NextResponse.json(payload);
}
