import type { ActiveSessionInfo, GfnSessionQueueState, SessionInfo } from "@shared/gfn";
import { isGfnSessionInQueue } from "@shared/gfn";
import type { DiscordActivityKind, DiscordActivityUpdate } from "@shared/discord";

export interface DiscordPresenceSessionState extends GfnSessionQueueState {
  appId?: number | string;
  gpuType?: string;
  serverRegion?: string;
}

export type DiscordCurrentActivity = Omit<DiscordActivityUpdate, "startTimestampMs"> & {
  startTimestamp?: Date;
};

export type DiscordMonitorActivityDecision =
  | { action: "none" }
  | { action: "clear" }
  | { action: "set"; activity: DiscordActivityUpdate; startTimestamp?: Date };

export function discordActivityKindForSession(session: DiscordPresenceSessionState): DiscordActivityKind | null {
  if (session.status === 3) {
    return "streaming";
  }
  if (isGfnSessionInQueue(session)) {
    return "queued";
  }
  if (session.status === 1 || session.status === 2) {
    return "starting";
  }
  return null;
}

export function discordActivityFromSession(
  session: (SessionInfo | ActiveSessionInfo) & DiscordPresenceSessionState,
  gameName: string,
  gameImageUrl?: string,
): DiscordActivityUpdate | null {
  const kind = discordActivityKindForSession(session);
  if (!kind) {
    return null;
  }

  const appId = typeof session.appId === "number" ? session.appId.toString() : session.appId;
  return {
    gameName,
    gameImageUrl,
    kind,
    appId,
    queuePosition: session.queuePosition,
    startTimestampMs: kind === "streaming" ? Date.now() : undefined,
    serverRegion: session.serverRegion,
    gpuType: session.gpuType,
    largeImageKey: gameDiscordAssetKey(gameName),
  };
}

const GAME_ASSET_KEYS: Record<string, string> = {
  "nte": "nte",
};

const DEFAULT_ASSET_KEY = "opennow_logo";

export function gameDiscordAssetKey(gameName: string): string {
  return GAME_ASSET_KEYS[gameName.toLowerCase().trim()] ?? DEFAULT_ASSET_KEY;
}

export function isSameDiscordActivity(
  current: DiscordCurrentActivity | null,
  next: DiscordActivityUpdate,
): boolean {
  if (!current || current.kind !== next.kind || current.queuePosition !== next.queuePosition) {
    return false;
  }
  if (current.gameImageUrl !== next.gameImageUrl) {
    return false;
  }
  if (current.appId || next.appId) {
    return current.appId === next.appId;
  }
  return current.gameName === next.gameName;
}

export function discordMonitorActivityDecision(
  current: DiscordCurrentActivity | null,
  activeSession: (ActiveSessionInfo & DiscordPresenceSessionState) | null,
): DiscordMonitorActivityDecision {
  if (!activeSession) {
    return current ? { action: "clear" } : { action: "none" };
  }

  const sessionAppId = activeSession.appId.toString();
  if (current?.kind === "streaming" && current.appId === sessionAppId) {
    return { action: "none" };
  }

  // Never replace a human-readable game title with a numeric appId.
  // When there is no current activity with a valid display name, leave the
  // status as-is — the renderer supplies the correct title via IPC once
  // the session transitions to streaming.
  if (!current?.gameName) {
    return current ? { action: "clear" } : { action: "none" };
  }

  const gameName = current?.appId === sessionAppId ? (current.gameName || sessionAppId) : sessionAppId;
  const nextActivity = discordActivityFromSession(activeSession, gameName, current?.gameImageUrl);
  if (!nextActivity) {
    return { action: "clear" };
  }

  const startTimestamp =
    nextActivity.kind === "streaming" && current?.kind === "streaming" && current.appId === sessionAppId
      ? current.startTimestamp
      : nextActivity.startTimestampMs
        ? new Date(nextActivity.startTimestampMs)
        : undefined;

  if (isSameDiscordActivity(current, nextActivity)) {
    return { action: "none" };
  }

  return { action: "set", activity: nextActivity, startTimestamp };
}
