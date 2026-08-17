export interface AbrConfig {
  jitterThresholdMs: number;
  lossThresholdPercent: number;
  reducePercent: number;
  reduceIntervalMs: number;
  stableDurationMs: number;
  increasePercent: number;
  minBitrateKbps: number;
  maxBitrateKbps: number;
}

export interface AbrMetrics {
  jitterMs: number;
  lossPercent: number;
  rttMs: number;
  packetsReceived: number;
  timestamp: number;
}

export interface AbrState {
  currentBitrateKbps: number;
  lastReduceTime: number;
  lastStableTime: number;
  stableSamples: number;
  consecutiveLossySamples: number;
  isReducing: boolean;
}

export const DEFAULT_ABR_CONFIG: AbrConfig = {
  jitterThresholdMs: 30,
  lossThresholdPercent: 2,
  reducePercent: 10,
  reduceIntervalMs: 2000,
  stableDurationMs: 10000,
  increasePercent: 5,
  minBitrateKbps: 5000,
  maxBitrateKbps: 150000,
};

const STABLE_SAMPLES_REQUIRED = 5;
const MAX_CONSECUTIVE_LOSSY = 3;

export function createAbrState(initialBitrateKbps: number): AbrState {
  return {
    currentBitrateKbps: initialBitrateKbps,
    lastReduceTime: 0,
    lastStableTime: 0,
    stableSamples: 0,
    consecutiveLossySamples: 0,
    isReducing: false,
  };
}

export function evaluateAbr(
  state: AbrState,
  metrics: AbrMetrics,
  config: AbrConfig = DEFAULT_ABR_CONFIG,
): { newBitrate: number; changed: boolean; reason?: string } {
  const { jitterMs, lossPercent } = metrics;
  let newBitrate = state.currentBitrateKbps;
  let reason: string | undefined;
  let changed = false;

  const isUnstable = jitterMs > config.jitterThresholdMs || lossPercent > config.lossThresholdPercent;
  const timeSinceLastReduce = metrics.timestamp - state.lastReduceTime;

  if (isUnstable) {
    state.consecutiveLossySamples++;
    state.stableSamples = 0;
    state.lastStableTime = 0;

    if (
      state.consecutiveLossySamples >= MAX_CONSECUTIVE_LOSSY &&
      timeSinceLastReduce >= config.reduceIntervalMs &&
      newBitrate > config.minBitrateKbps
    ) {
      const reduction = Math.max(
        config.minBitrateKbps,
        Math.round(newBitrate * (1 - config.reducePercent / 100)),
      );
      if (reduction < newBitrate) {
        newBitrate = reduction;
        state.lastReduceTime = metrics.timestamp;
        state.consecutiveLossySamples = 0;
        changed = true;
        reason = `high jitter/loss: reduce ${config.reducePercent}% to ${newBitrate} kbps`;
      }
    }
  } else {
    state.consecutiveLossySamples = 0;
    state.stableSamples++;

    if (state.stableSamples >= STABLE_SAMPLES_REQUIRED) {
      const timeSinceStable = metrics.timestamp - state.lastStableTime;
      if (timeSinceStable >= config.stableDurationMs && newBitrate < config.maxBitrateKbps) {
        const increase = Math.min(
          config.maxBitrateKbps,
          Math.round(newBitrate * (1 + config.increasePercent / 100)),
        );
        if (increase > newBitrate) {
          newBitrate = increase;
          state.lastStableTime = metrics.timestamp;
          state.stableSamples = 0;
          changed = true;
          reason = `network stable: increase ${config.increasePercent}% to ${newBitrate} kbps`;
        }
      }
    }
  }

  state.currentBitrateKbps = newBitrate;
  return { newBitrate, changed, reason };
}

export interface AbrCallback {
  onBitrateChange(kbps: number, reason: string): void;
}

export class AdaptiveBitrateController {
  private state: AbrState;
  private config: AbrConfig;
  private callback: AbrCallback;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private latestMetrics: AbrMetrics | null = null;

  constructor(initialBitrateKbps: number, config: AbrConfig, callback: AbrCallback) {
    this.state = createAbrState(initialBitrateKbps);
    this.config = config;
    this.callback = callback;
  }

  start(): void {
    if (this.intervalId) return;
    this.intervalId = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  updateMetrics(metrics: AbrMetrics): void {
    this.latestMetrics = metrics;
  }

  getCurrentBitrateKbps(): number {
    return this.state.currentBitrateKbps;
  }

  setConfig(config: Partial<AbrConfig>): void {
    this.config = { ...this.config, ...config };
  }

  private tick(): void {
    if (!this.latestMetrics) return;

    const result = evaluateAbr(this.state, this.latestMetrics, this.config);
    if (result.changed && result.reason) {
      this.callback.onBitrateChange(result.newBitrate, result.reason);
    }
  }
}
