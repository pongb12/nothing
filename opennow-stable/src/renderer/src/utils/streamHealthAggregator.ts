import type { SessionHealthEntry } from "@shared/gfn";
import type { StreamDiagnostics } from "../platforms/gfn/webrtcClient";

export class StreamHealthAggregator {
  private sampleCount = 0;
  private rttSum = 0;
  private rttMin = Infinity;
  private rttMax = 0;
  private jitterSum = 0;
  private jitterMin = Infinity;
  private jitterMax = 0;
  private fpsSum = 0;
  private fpsMin = Infinity;
  private fpsMax = 0;
  private totalPacketsReceived = 0;
  private totalPacketsLost = 0;
  private lastResolution: string | null = null;
  private resolutionChangeCount = 0;
  private lastCodec = "";
  private lastResolutionStr = "";
  private lastGpuType = "";
  private lastServerRegion = "";

  private startedAt = 0;

  constructor() {
    this.startedAt = Date.now();
  }

  update(stats: StreamDiagnostics): void {
    this.sampleCount += 1;

    if (stats.rttMs > 0) {
      this.rttSum += stats.rttMs;
      if (stats.rttMs < this.rttMin) this.rttMin = stats.rttMs;
      if (stats.rttMs > this.rttMax) this.rttMax = stats.rttMs;
    }

    if (stats.jitterMs >= 0) {
      this.jitterSum += stats.jitterMs;
      if (stats.jitterMs < this.jitterMin) this.jitterMin = stats.jitterMs;
      if (stats.jitterMs > this.jitterMax) this.jitterMax = stats.jitterMs;
    }

    if (stats.renderFps > 0) {
      this.fpsSum += stats.renderFps;
      if (stats.renderFps < this.fpsMin) this.fpsMin = stats.renderFps;
      if (stats.renderFps > this.fpsMax) this.fpsMax = stats.renderFps;
    }

    if (stats.packetsReceived > 0 || stats.packetsLost > 0) {
      this.totalPacketsReceived = Math.max(this.totalPacketsReceived, stats.packetsReceived);
      this.totalPacketsLost = Math.max(this.totalPacketsLost, stats.packetsLost);
    }

    if (stats.resolution && stats.resolution !== this.lastResolution) {
      if (this.lastResolution !== null) {
        this.resolutionChangeCount += 1;
      }
      this.lastResolution = stats.resolution;
    }

    if (stats.resolution) this.lastResolutionStr = stats.resolution;
    if (stats.codec) this.lastCodec = stats.codec;
    if (stats.gpuType) this.lastGpuType = stats.gpuType;
    if (stats.serverRegion) this.lastServerRegion = stats.serverRegion;
  }

  finalize(sessionInfo: {
    gameTitle: string;
    platformStore: string;
    startedAt: number;
  }): SessionHealthEntry {
    const now = Date.now();
    const durationMs = now - this.startedAt;

    const packetLossPercent =
      this.totalPacketsReceived + this.totalPacketsLost > 0
        ? (this.totalPacketsLost / (this.totalPacketsReceived + this.totalPacketsLost)) * 100
        : 0;

    return {
      id: crypto.randomUUID(),
      gameTitle: sessionInfo.gameTitle || "Unknown",
      platformStore: sessionInfo.platformStore || "",
      startedAt: sessionInfo.startedAt || this.startedAt,
      endedAt: now,
      durationMs,
      avgPingMs: this.sampleCount > 0 ? this.rttSum / this.sampleCount : 0,
      maxPingMs: this.rttMax,
      avgJitterMs: this.sampleCount > 0 ? this.jitterSum / this.sampleCount : 0,
      maxJitterMs: this.jitterMax,
      packetLossPercent,
      codec: this.lastCodec || "",
      resolution: this.lastResolutionStr || "",
      fps: this.sampleCount > 0 ? Math.round(this.fpsSum / this.sampleCount) : 0,
      minFps: this.fpsMin === Infinity ? 0 : Math.round(this.fpsMin),
      maxFps: Math.round(this.fpsMax),
      resolutionChanges: this.resolutionChangeCount,
      serverRegion: this.lastServerRegion || "",
      gpuType: this.lastGpuType || "",
    };
  }
}