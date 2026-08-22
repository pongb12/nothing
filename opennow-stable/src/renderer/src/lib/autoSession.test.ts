/// <reference types="node" />

import test from "node:test";
import assert from "node:assert/strict";

import {
  computeZoneScore,
  filterZonesByVietnamRule,
  getVietnamLocalHour,
  isJapanOrIndiaZone,
  pickAutoSessionZone,
  pickBestZone,
  type AutoSessionZone,
} from "./autoSession";

function zone(overrides: Partial<AutoSessionZone> & { zoneId: string }): AutoSessionZone {
  return {
    pwRegion: "JP",
    queuePosition: 0,
    routingUrl: `https://${overrides.zoneId.toLowerCase()}.example`,
    pingMs: null,
    ...overrides,
  };
}

/** VN wall-clock time for a given UTC instant label (UTC+7 fixed). */
function vnDate(hour: number, minute = 0): Date {
  // 05:00 UTC == 12:00 ICT; shift so the requested hour lands in VN time.
  const utcHour = (hour - 7 + 24) % 24;
  return new Date(Date.UTC(2026, 7, 22, utcHour, minute));
}

test("isJapanOrIndiaZone detects Tokyo and Mumbai prefixes", () => {
  assert.equal(isJapanOrIndiaZone("NP-TYO-01"), true);
  assert.equal(isJapanOrIndiaZone("NP-BOM-01"), true);
  assert.equal(isJapanOrIndiaZone("np-tyo-04"), true);
  assert.equal(isJapanOrIndiaZone("NP-SJC6-04"), false);
  assert.equal(isJapanOrIndiaZone("NP-LON-07"), false);
});

test("getVietnamLocalHour returns the UTC+7 wall clock hour", () => {
  assert.equal(getVietnamLocalHour(new Date(Date.UTC(2026, 0, 1, 17, 30))), 0);
  assert.equal(getVietnamLocalHour(new Date(Date.UTC(2026, 0, 1, 4, 0))), 11);
  assert.equal(getVietnamLocalHour(vnDate(9, 59)), 9);
  assert.equal(getVietnamLocalHour(vnDate(10, 0)), 10);
});

test("vietnam rule keeps JP/IN zones before 10:00 and drops them from 10:00", () => {
  const zones = [
    zone({ zoneId: "NP-TYO-01", pingMs: 40 }),
    zone({ zoneId: "NP-BOM-01", pingMs: 60 }),
    zone({ zoneId: "NP-SJC6-04", pingMs: 200 }),
  ];

  const beforeCutoff = filterZonesByVietnamRule(zones, vnDate(9, 59));
  assert.equal(beforeCutoff.length, 3);

  const atCutoff = filterZonesByVietnamRule(zones, vnDate(10, 0));
  assert.deepEqual(atCutoff.map((z) => z.zoneId), ["NP-SJC6-04"]);

  const evening = filterZonesByVietnamRule(zones, vnDate(20, 0));
  assert.equal(evening.length, 1);
});

test("weighted scoring prefers low ping with queue as a tiebreaker factor", () => {
  const fastBusy = zone({ zoneId: "A", pingMs: 20, queuePosition: 100 });
  const slowFree = zone({ zoneId: "B", pingMs: 120, queuePosition: 0 });
  const maxPing = 120;
  const maxQueue = 100;

  assert.ok(computeZoneScore(fastBusy, maxPing, maxQueue) < computeZoneScore(slowFree, maxPing, maxQueue));

  const evenQueue = zone({ zoneId: "C", pingMs: null, queuePosition: 50 });
  assert.equal(computeZoneScore(evenQueue, maxPing, maxQueue), 0.25 * 0.5 + 0.75 * 1);
});

test("pickBestZone prefers measured pings over unmeasured zones", () => {
  const winner = pickBestZone([
    zone({ zoneId: "NO-PING", pingMs: null, queuePosition: 0 }),
    zone({ zoneId: "MEASURED", pingMs: 90, queuePosition: 5 }),
  ]);
  assert.equal(winner?.zoneId, "MEASURED");
});

test("pickBestZone breaks score ties by raw ping", () => {
  const winner = pickBestZone([
    zone({ zoneId: "SLOWER", pingMs: 80, queuePosition: 0 }),
    zone({ zoneId: "FASTER", pingMs: 40, queuePosition: 0 }),
  ]);
  assert.equal(winner?.zoneId, "FASTER");
});

test("pickBestZone falls back to queue-only when no pings exist", () => {
  const winner = pickBestZone([
    zone({ zoneId: "BUSY", pingMs: null, queuePosition: 42 }),
    zone({ zoneId: "FREE", pingMs: null, queuePosition: 3 }),
  ]);
  assert.equal(winner?.zoneId, "FREE");
});

test("pickAutoSessionZone applies the vietnam rule before scoring", () => {
  const zones = [
    zone({ zoneId: "NP-TYO-01", pingMs: 30, queuePosition: 0 }),
    zone({ zoneId: "NP-BOM-01", pingMs: 35, queuePosition: 1 }),
    zone({ zoneId: "NP-SJC6-04", pingMs: 180, queuePosition: 2 }),
  ];

  const morning = pickAutoSessionZone(zones, vnDate(8, 0));
  assert.equal(morning?.zoneId, "NP-TYO-01");

  const day = pickAutoSessionZone(zones, vnDate(12, 0));
  assert.equal(day?.zoneId, "NP-SJC6-04");

  const emptyPool = pickAutoSessionZone(
    [zone({ zoneId: "NP-TYO-01", pingMs: 30 })],
    vnDate(15, 0),
  );
  assert.equal(emptyPool, null);
});
