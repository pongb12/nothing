export interface TimerSlot {
  id: string;
  periodMs: number;
  callback: () => void;
  critical: boolean;
  elapsed: number;
  enabled: boolean;
}

export interface TimerSlotConfig {
  id: string;
  periodMs: number;
  callback: () => void;
  critical?: boolean;
  enabled?: boolean;
}

const TICK_RESOLUTION_MS = 1000;

class TimerCoalescer {
  private tickTimer: NodeJS.Timeout | null = null;
  private slots: Map<string, TimerSlot> = new Map();
  private isStreaming = false;

  register(config: TimerSlotConfig): string {
    const slot: TimerSlot = {
      id: config.id,
      periodMs: config.periodMs,
      callback: config.callback,
      critical: config.critical ?? true,
      elapsed: 0,
      enabled: config.enabled ?? true,
    };
    this.slots.set(slot.id, slot);
    this.ensureRunning();
    return slot.id;
  }

  unregister(id: string): boolean {
    const removed = this.slots.delete(id);
    if (this.slots.size === 0) {
      this.stop();
    }
    return removed;
  }

  setStreaming(streaming: boolean): void {
    this.isStreaming = streaming;
  }

  setEnabled(id: string, enabled: boolean): void {
    const slot = this.slots.get(id);
    if (slot) {
      slot.enabled = enabled;
    }
  }

  private ensureRunning(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.tick(), TICK_RESOLUTION_MS);
    this.tickTimer.unref?.();
  }

  private stop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private tick(): void {
    for (const slot of this.slots.values()) {
      if (!slot.enabled) continue;
      if (!slot.critical && this.isStreaming) continue;

      slot.elapsed += TICK_RESOLUTION_MS;

      if (slot.elapsed >= slot.periodMs) {
        slot.elapsed = 0;
        try {
          slot.callback();
        } catch (err) {
          console.error(`[TimerCoalescer] Slot "${slot.id}" callback error:`, err);
        }
      }
    }
  }

  getSlot(id: string): TimerSlot | undefined {
    return this.slots.get(id);
  }

  getSlots(): TimerSlot[] {
    return Array.from(this.slots.values());
  }

  dispose(): void {
    this.stop();
    this.slots.clear();
  }
}

export const timerCoalescer = new TimerCoalescer();
