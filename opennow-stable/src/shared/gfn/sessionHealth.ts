export interface SessionHealthEntry {
  id: string;
  gameTitle: string;
  platformStore: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  avgPingMs: number;
  maxPingMs: number;
  avgJitterMs: number;
  maxJitterMs: number;
  packetLossPercent: number;
  codec: string;
  resolution: string;
  fps: number;
  minFps: number;
  maxFps: number;
  resolutionChanges: number;
  serverRegion: string;
  gpuType: string;
}
