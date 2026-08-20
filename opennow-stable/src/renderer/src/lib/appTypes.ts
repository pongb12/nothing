import type { StreamTimeWarning } from "../platforms/gfn/webrtcClient";

export type StreamStatus = "idle" | "queue" | "setup" | "starting" | "connecting" | "streaming";
export type StreamLoadingStatus = "queue" | "setup" | "starting" | "connecting";

export type StreamWarningState = {
  code: StreamTimeWarning["code"];
  message: string;
  tone: "warn" | "critical";
  secondsLeft?: number;
};

export type LocalSessionTimerWarningState = {
  stage: "free-tier-30m" | "free-tier-15m" | "free-tier-final-minute";
  shownAtMs: number;
};

export type ErrorAction = "persistent-storage-settings" | "switch-region" | "lower-resolution" | "disable-native-streamer" | "open-settings";

export type LaunchErrorState = {
  stage: StreamLoadingStatus;
  title: string;
  description: string;
  codeLabel?: string;
  action?: ErrorAction;
  actionLabel?: string;
};
