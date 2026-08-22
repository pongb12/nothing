/**
 * Auto-session zone selection.
 *
 * Single owner of the weighted zone scoring shared by the manual
 * QueueServerSelectModal and the automatic (no-modal) launch path, plus the
 * Vietnam time rule that excludes Japan/India zones during VN daytime hours.
 */

import {
  buildGfnZoneStreamingBaseUrl,
  isStandardGfnZone,
  type PrintedWasteQueueData,
} from "@shared/gfn";

export interface AutoSessionZone {
  zoneId: string;
  pwRegion: string;
  queuePosition: number;
  etaMs?: number;
  routingUrl: string;
  pingMs: number | null;
}

export const AUTO_PING_WEIGHT = 0.75;
export const AUTO_QUEUE_WEIGHT = 0.25;

/** Vietnam is UTC+7 year-round (no DST). */
const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";

/** At and after this VN local hour, JP/IN zones are excluded from auto selection. */
const VIETNAM_EXCLUSION_START_HOUR = 10;

/** GFN datacenter zone prefixes for Tokyo (Japan) and Mumbai (India). */
const JAPAN_INDIA_ZONE_PREFIXES = ["NP-TYO", "NP-BOM"] as const;

export function isJapanOrIndiaZone(zoneId: string): boolean {
  const upper = zoneId.toUpperCase();
  return JAPAN_INDIA_ZONE_PREFIXES.some((prefix) => upper.startsWith(prefix));
}

/**
 * Current wall-clock hour in Vietnam regardless of the OS timezone.
 */
export function getVietnamLocalHour(now: Date = new Date()): number {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: VIETNAM_TIME_ZONE,
      hour: "numeric",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(now);
    const hourPart = parts.find((part) => part.type === "hour");
    const hour = hourPart ? Number.parseInt(hourPart.value, 10) : Number.NaN;
    return Number.isFinite(hour) ? hour : now.getUTCHours() + 7;
  } catch {
    return (now.getUTCHours() + 7) % 24;
  }
}

/**
 * Vietnam daytime rule: after 10:00 VN time, Japan and India zones are dropped
 * from the candidate pool entirely. Before 10:00 they are scored normally.
 */
export function filterZonesByVietnamRule<T extends AutoSessionZone>(
  zones: readonly T[],
  now: Date = new Date(),
): T[] {
  if (getVietnamLocalHour(now) < VIETNAM_EXCLUSION_START_HOUR) {
    return [...zones];
  }
  return zones.filter((zone) => !isJapanOrIndiaZone(zone.zoneId));
}

/**
 * Weighted score with strict ping preference (75% ping + 25% queue), matching
 * the historical QueueServerSelectModal behavior. Lower is better. Ping-less
 * zones normalize to the worst ping so measured zones always win.
 */
export function computeZoneScore(
  zone: AutoSessionZone,
  maxPing: number,
  maxQueue: number,
): number {
  return (
    ((zone.pingMs ?? maxPing) / maxPing) * AUTO_PING_WEIGHT
    + (zone.queuePosition / maxQueue) * AUTO_QUEUE_WEIGHT
  );
}

/**
 * Pick the best-scoring zone. Falls back to a queue-only comparison when no
 * zone has ping data yet; ties on raw ping prefer the lower raw latency.
 */
export function pickBestZone<T extends AutoSessionZone>(zones: readonly T[]): T | null {
  if (zones.length === 0) return null;
  const withPing = zones.filter((zone) => zone.pingMs !== null);
  const pool = withPing.length > 0 ? withPing : zones;
  const maxPing = Math.max(...pool.map((zone) => zone.pingMs ?? 999), 1);
  const maxQueue = Math.max(...pool.map((zone) => zone.queuePosition), 1);

  let best = pool[0]!;
  let bestScore = computeZoneScore(best, maxPing, maxQueue);
  for (const zone of pool.slice(1)) {
    const score = computeZoneScore(zone, maxPing, maxQueue);
    if (score === bestScore && zone.pingMs !== null && best.pingMs !== null) {
      best = zone.pingMs < best.pingMs ? zone : best;
      bestScore = computeZoneScore(best, maxPing, maxQueue);
      continue;
    }
    if (score < bestScore) {
      best = zone;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Full auto-selection pipeline: apply the Vietnam rule, then pick the winner.
 */
export function pickAutoSessionZone<T extends AutoSessionZone>(
  zones: readonly T[],
  now: Date = new Date(),
): T | null {
  return pickBestZone(filterZonesByVietnamRule(zones, now));
}

/**
 * Build the auto-session candidate pool from PrintedWaste queue data,
 * mirroring the QueueServerSelectModal's standard-zone filtering.
 */
export function buildAutoSessionZones(
  queueData: PrintedWasteQueueData,
  nukedZoneIds: ReadonlySet<string> | null,
): AutoSessionZone[] {
  return Object.entries(queueData)
    .filter(([zoneId]) => isStandardGfnZone(zoneId) && !(nukedZoneIds?.has(zoneId) ?? false))
    .map(([zoneId, zone]) => ({
      zoneId,
      pwRegion: zone.Region,
      queuePosition: zone.QueuePosition,
      etaMs: zone.eta,
      routingUrl: buildGfnZoneStreamingBaseUrl(zoneId),
      pingMs: null,
    }));
}

/** Attach TCP ping results (ms) to candidate zones by routing URL. */
export function applyPingResults<T extends AutoSessionZone>(
  zones: readonly T[],
  pings: ReadonlyMap<string, number | null>,
): T[] {
  return zones.map((zone) => ({
    ...zone,
    pingMs: pings.has(zone.routingUrl) ? (pings.get(zone.routingUrl) ?? null) : zone.pingMs,
  }));
}
