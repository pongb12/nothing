import type { PrintedWasteQueueData, PrintedWasteServerMapping } from "@shared/gfn";

export function isStandardPrintedWasteZone(zoneId: string): boolean {
  return zoneId.startsWith("NP-") && !zoneId.startsWith("NPA-");
}

export function isAllianceStreamingBaseUrl(streamingBaseUrl: string): boolean {
  if (!streamingBaseUrl.trim()) return false;
  try {
    const { hostname } = new URL(streamingBaseUrl);
    return !hostname.endsWith(".nvidiagrid.net");
  } catch {
    return false;
  }
}

export function hasAnyEligiblePrintedWasteZone(
  queueData: PrintedWasteQueueData,
  mapping: PrintedWasteServerMapping,
): boolean {
  return Object.keys(queueData).some((zoneId) => (
    isStandardPrintedWasteZone(zoneId) && mapping[zoneId]?.nuked !== true
  ));
}

/** Zone IDs flagged as decommissioned by PrintedWaste metadata. */
export function collectNukedZoneIds(mapping: PrintedWasteServerMapping): Set<string> {
  const nuked = new Set<string>();
  for (const [zoneId, meta] of Object.entries(mapping)) {
    if (isStandardPrintedWasteZone(zoneId) && meta.nuked === true) {
      nuked.add(zoneId);
    }
  }
  return nuked;
}
