import { stopSession, getActiveSessions } from "../platforms/gfn/cloudmatch";
import { isActiveCreateSessionConflict } from "./sessionSelection";

export interface SessionReconnectState {
  sessionId: string;
  serverIp: string;
  zone: string;
  signalingServer: string;
  signalingUrl: string;
  iceServers: Array<{ urls: string; username?: string; credential?: string }>;
}

export async function reconnectWithBackoff(
  connectFn: () => Promise<void>,
  maxAttempts = 5,
  options?: { shouldAbort?: () => boolean },
): Promise<boolean> {
  const delays = [1000, 2000, 4000, 8000, 16000].slice(0, maxAttempts);

  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (options?.shouldAbort?.()) {
      console.log("[Reconnect] Aborting backoff before attempt (superseded by newer connect)");
      return false;
    }
    try {
      await connectFn();
      console.log(`[Reconnect] Successfully reconnected on attempt ${attempt + 1}`);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[Reconnect] Attempt ${attempt + 1}/${delays.length} failed: ${message}`);

      if (attempt < delays.length - 1) {
        console.log(`[Reconnect] Retrying in ${delays[attempt]}ms...`);
        await new Promise(resolve => setTimeout(resolve, delays[attempt]));
        if (options?.shouldAbort?.()) {
          console.log("[Reconnect] Aborting backoff during delay (superseded by newer connect)");
          return false;
        }
      }
    }
  }

  console.error(`[Reconnect] All ${delays.length} attempts exhausted`);
  return false;
}

export async function stopActiveSessionsForCreate(params: {
  token: string;
  streamingBaseUrl: string;
  zone: string;
  appId: string;
}): Promise<void> {
  const { token, streamingBaseUrl, zone, appId } = params;
  const numericAppId = Number.parseInt(appId, 10);
  const activeSessions = await getActiveSessions(token, streamingBaseUrl);
  const sessionsToStop = activeSessions.filter(isActiveCreateSessionConflict);
  if (sessionsToStop.length === 0) {
    return;
  }

  console.log(
    `[CreateSession] Force-new requested; stopping ${sessionsToStop.length} existing active session(s) before create.`,
  );

  for (const activeSession of sessionsToStop) {
    if (!activeSession.serverIp) {
      console.warn(
        `[CreateSession] Cannot stop existing session ${activeSession.sessionId} (appId=${activeSession.appId}, status=${activeSession.status}) because serverIp is missing.`,
      );
      continue;
    }
    console.log(
      `[CreateSession] Stopping existing session id=${activeSession.sessionId}, appId=${activeSession.appId}, status=${activeSession.status}` +
        `${activeSession.appId === numericAppId ? " (same app)" : ""}.`,
    );
    await stopSession({
      token,
      streamingBaseUrl,
      serverIp: activeSession.serverIp,
      zone,
      sessionId: activeSession.sessionId,
    });
  }
}
