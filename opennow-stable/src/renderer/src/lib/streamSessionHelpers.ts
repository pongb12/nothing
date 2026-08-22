import type { SessionInfo } from "@shared/gfn";
import type { StreamStatus } from "./appTypes";
import type { GfnWebRtcClient } from "../platforms/gfn/webrtcClient";

export type SignalingRecoveryState = {
  attemptCount: number;
  inFlight: Promise<boolean> | null;
  explicitShutdown: boolean;
  appId: number | null;
  generation: number;
};

export const RECOVERABLE_STREAM_STATUSES: readonly StreamStatus[] = ["streaming"];
export const SIGNALING_RECOVERY_ATTEMPT_DELAYS_MS = [0, 3000] as const;
export const SIGNALING_RECOVERY_STABLE_RESET_DELAY_MS = 15000;
export const SIGNALING_REMOTE_ICE_GRACE_MS = 5000;
export const ICE_DISCONNECTED_RECOVERY_GRACE_MS = 7000;

/** Upper bound for user-configured reconnect attempts per session. */
export const SIGNALING_RECOVERY_MAX_ATTEMPTS_LIMIT = 5;
/** Delay (ms) used for attempts beyond the hand-tuned base delay schedule. */
const SIGNALING_RECOVERY_BASE_ATTEMPT_DELAY_MS = 3000;

/**
 * Effective reconnect delay schedule for a user-configured attempt budget.
 * The first attempts reuse the hand-tuned base delays; any additional
 * attempts wait the base delay between tries.
 */
export function buildRecoveryDelaySchedule(maxAttempts: number): number[] {
  const clamped = Math.max(0, Math.min(SIGNALING_RECOVERY_MAX_ATTEMPTS_LIMIT, Math.round(maxAttempts)));
  return Array.from(
    { length: clamped },
    (_, index) => SIGNALING_RECOVERY_ATTEMPT_DELAYS_MS[index] ?? SIGNALING_RECOVERY_BASE_ATTEMPT_DELAY_MS,
  );
}

export function isRemoteSessionEndReason(reason: string): boolean {
  const normalized = reason.trim().toLowerCase();
  return normalized === "bye" ||
    normalized === "peerremoved" ||
    normalized === "peer removed";
}

export function remoteSessionEndCode(reason: string): string | undefined {
  const normalized = reason.trim().toLowerCase();
  if (normalized === "bye") {
    return "RemoteSessionEnded (BYE)";
  }
  if (normalized === "peerremoved" || normalized === "peer removed") {
    return "RemoteSessionEnded (PeerRemoved)";
  }
  return undefined;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function disposeSessionCreatedAfterAbort(
  aborted: boolean,
  session: SessionInfo,
  stopSession: (session: SessionInfo) => Promise<boolean>,
): Promise<boolean> {
  if (!aborted) {
    return false;
  }
  try {
    await stopSession(session);
  } catch (error) {
    console.warn("Failed to stop session created after launch cancellation:", error);
  }
  return true;
}

export async function readStreamClipboardText(): Promise<string> {
  try {
    const browserClipboard = navigator.clipboard;
    if (browserClipboard?.readText) {
      const text = await browserClipboard.readText();
      if (text) {
        return text;
      }
    }
  } catch {
    // Electron main-process clipboard is the reliable fallback on Linux.
  }

  return window.openNow.readClipboardText();
}

export async function sendStreamClipboardPaste(
  client: GfnWebRtcClient | null,
): Promise<void> {
  if (!client) {
    return;
  }

  const sentOfficialPaste = await client.pasteClipboardText();
  if (sentOfficialPaste) {
    return;
  }

  try {
    const text = await readStreamClipboardText();
    if (text) {
      client.sendText(text);
    }
    return;
  } catch (error) {
    console.warn("Clipboard read failed, falling back to paste shortcut:", error);
  }

  client.sendPasteShortcut(false);
}
