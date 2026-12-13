import type { Instrumentation } from "next";
import { extractCloudTraceContext, logger } from "@/lib/logger";

export const onRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  logger.error("Unhandled Next.js request error", {
    event: "next.request_error",
    method: request.method,
    path: request.path,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    ...(context.renderSource ? { renderSource: context.renderSource } : {}),
    ...(context.revalidateReason
      ? { revalidateReason: context.revalidateReason }
      : {}),
    ...extractCloudTraceContext(request.headers),
    error,
  });
};
