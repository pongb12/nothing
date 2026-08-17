import { app } from "electron";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import type { DvrRecordingEntry } from "@shared/gfn";

const RECORDINGS_DIR = "dvr-recordings";

function getRecordingsDir(): string {
  const dir = join(app.getPath("userData"), RECORDINGS_DIR);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getIndexPath(): string {
  return join(getRecordingsDir(), "index.json");
}

function readIndex(): DvrRecordingEntry[] {
  try {
    if (!existsSync(getIndexPath())) return [];
    const raw = readFileSync(getIndexPath(), "utf-8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function writeIndex(entries: DvrRecordingEntry[]): void {
  writeFileSync(getIndexPath(), JSON.stringify(entries, null, 2), "utf-8");
}

export function getDvrRecordings(): DvrRecordingEntry[] {
  return readIndex();
}

export function addDvrRecording(entry: DvrRecordingEntry): void {
  const entries = readIndex();
  entries.push(entry);
  writeIndex(entries);
}

export function deleteDvrRecording(id: string): boolean {
  const entries = readIndex();
  const index = entries.findIndex((e) => e.id === id);
  if (index === -1) return false;

  const entry = entries[index];
  try {
    if (existsSync(entry.filePath)) {
      unlinkSync(entry.filePath);
    }
  } catch (err) {
    console.warn("[DVR] Failed to delete recording file:", err);
  }

  entries.splice(index, 1);
  writeIndex(entries);
  return true;
}

export function getDvrRecordingPath(id: string): string | null {
  const entries = readIndex();
  const entry = entries.find((e) => e.id === id);
  if (!entry) return null;
  if (!existsSync(entry.filePath)) return null;
  return entry.filePath;
}

export function getDvrRecordingCount(): number {
  return readIndex().length;
}

export function getDvrTotalSizeBytes(): number {
  return readIndex().reduce((sum, e) => sum + e.fileSizeBytes, 0);
}

export function cleanupDvrOldEntries(maxEntries: number): number {
  const entries = readIndex();
  if (entries.length <= maxEntries) return 0;

  const sorted = [...entries].sort((a, b) => a.startedAt - b.startedAt);
  const toRemove = sorted.slice(0, sorted.length - maxEntries);
  let removed = 0;

  for (const entry of toRemove) {
    try {
      if (existsSync(entry.filePath)) {
        unlinkSync(entry.filePath);
      }
    } catch { /* ignore */ }
    const idx = entries.findIndex((e) => e.id === entry.id);
    if (idx !== -1) {
      entries.splice(idx, 1);
      removed++;
    }
  }

  writeIndex(entries);
  return removed;
}

export function ensureDvrDirectory(): void {
  getRecordingsDir();
}
