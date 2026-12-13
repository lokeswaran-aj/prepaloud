import type { Instrumentation } from "next";
import { extractCloudTraceContext, logger } from "@/lib/logger";
import {
  captureServerException,
  extractPostHogRequestContext,
  flushPostHogServer,
} from "@/lib/posthog-server";

export const onRequestError: Instrumentation.onRequestError = async (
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

  const posthogContext = extractPostHogRequestContext(request.headers);
  captureServerException(error, {
    distinctId: posthogContext.distinctId,
    sessionId: posthogContext.sessionId,
    properties: {
      method: request.method,
      path: request.path,
      router_kind: context.routerKind,
      route_path: context.routePath,
      route_type: context.routeType,
    },
  });
  await flushPostHogServer();
};
