import { timingSafeEqual } from "node:crypto";
import { AccessToken, AgentDispatchClient } from "livekit-server-sdk";
import { getAgentInternalSecret, getLiveKitEnv } from "@/lib/env";

export function buildRoomName(sessionId: string): string {
  return `prepaloud-${sessionId}`;
}

function toLiveKitHttpUrl(wsUrl: string): string {
  if (wsUrl.startsWith("wss://")) {
    return `https://${wsUrl.slice("wss://".length)}`;
  }
  if (wsUrl.startsWith("ws://")) {
    return `http://${wsUrl.slice("ws://".length)}`;
  }
  return wsUrl;
}

export async function mintInterviewToken(params: {
  roomName: string;
  userId: string;
  participantName: string;
}): Promise<{ token: string; livekitUrl: string }> {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = getLiveKitEnv();

  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: `candidate-${params.userId}`,
    name: params.participantName || "Candidate",
    ttl: "20m",
  });

  at.addGrant({
    room: params.roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  return {
    token: await at.toJwt(),
    livekitUrl: LIVEKIT_URL,
  };
}

export async function dispatchInterviewAgent(params: {
  roomName: string;
  sessionId: string;
}): Promise<void> {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_AGENT_NAME } =
    getLiveKitEnv();

  const dispatchClient = new AgentDispatchClient(
    toLiveKitHttpUrl(LIVEKIT_URL),
    LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET,
  );

  await dispatchClient.createDispatch(params.roomName, LIVEKIT_AGENT_NAME, {
    metadata: JSON.stringify({ sessionId: params.sessionId }),
  });
}

export function verifyAgentInternalAuth(request: Request): boolean {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return false;
  }

  const provided = authHeader.slice("Bearer ".length).trim();
  if (!provided) {
    return false;
  }

  let expected: string;
  try {
    expected = getAgentInternalSecret();
  } catch {
    return false;
  }

  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(expected);
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}
