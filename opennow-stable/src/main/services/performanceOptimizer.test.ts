import { test } from "node:test";
import assert from "node:assert/strict";
import { parseActiveSchemeGuid } from "./performanceOptimizer";

test("parseActiveSchemeGuid extracts the GUID from powercfg output", () => {
  const output = "Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)";
  assert.equal(parseActiveSchemeGuid(output), "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c");
});

test("parseActiveSchemeGuid returns null when no GUID is present", () => {
  assert.equal(parseActiveSchemeGuid("No active power scheme"), null);
  assert.equal(parseActiveSchemeGuid(""), null);
});