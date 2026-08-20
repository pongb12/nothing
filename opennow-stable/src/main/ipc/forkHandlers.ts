import type { BrowserWindow, IpcMain } from "electron";
import { app } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { totalmem } from "node:os";
import { IPC_CHANNELS } from "@shared/ipc";
import type { SessionHealthEntry } from "@shared/gfn";
import { exportLogs } from "@shared/logger";
import { getAppBuildInfo } from "../appBuildInfo";
import {
  addDvrRecording,
  cleanupDvrOldEntries,
  deleteDvrRecording,
  getDvrRecordingPath,
  getDvrRecordings,
} from "../media/recording";
import { timerCoalescer } from "../services/timerCoalescer";

const SESSION_HEALTH_MAX_ENTRIES = 100;

export interface ForkIpcHandlerDeps {
  ipcMain: IpcMain;
  getMainWindow(): BrowserWindow | null;
  getSettingsSnapshot(): Record<string, unknown>;
  getEnableGameMode(): boolean;
  getEnablePerformanceOptimizer(): boolean;
}

export function registerForkIpcHandlers(deps: ForkIpcHandlerDeps): void {
  const { ipcMain, getMainWindow, getEnableGameMode, getEnablePerformanceOptimizer } = deps;

  const sessionHealthPath = join(app.getPath("userData"), "session-health.json");

  ipcMain.handle(
    IPC_CHANNELS.SESSION_HEALTH_STORE,
    async (_event, entry: SessionHealthEntry): Promise<void> => {
      try {
        let entries: SessionHealthEntry[] = [];
        if (existsSync(sessionHealthPath)) {
          const raw = readFileSync(sessionHealthPath, "utf-8");
          entries = JSON.parse(raw);
        }
        entries.push(entry);
        if (entries.length > SESSION_HEALTH_MAX_ENTRIES) {
          entries = entries.slice(-SESSION_HEALTH_MAX_ENTRIES);
        }
        writeFileSync(sessionHealthPath, JSON.stringify(entries, null, 2), "utf-8");
      } catch (err) {
        console.error("[SessionHealth] Failed to store entry:", err);
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SESSION_HEALTH_LIST,
    async (): Promise<SessionHealthEntry[]> => {
      try {
        if (!existsSync(sessionHealthPath)) {
          return [];
        }
        const raw = readFileSync(sessionHealthPath, "utf-8");
        return JSON.parse(raw);
      } catch (err) {
        console.error("[SessionHealth] Failed to list entries:", err);
        return [];
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.TIMER_COALESCE_REGISTER,
    async (_event, config: { id: string; periodMs: number; critical?: boolean }) => {
      timerCoalescer.register({
        id: `renderer:${config.id}`,
        periodMs: config.periodMs,
        callback: () => {
          const win = getMainWindow();
          if (win && !win.isDestroyed()) {
            win.webContents.send(IPC_CHANNELS.TIMER_COALESCE_TICK, config.id);
          }
        },
        critical: config.critical ?? true,
      });
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.TIMER_COALESCE_UNREGISTER,
    async (_event, id: string) => {
      timerCoalescer.unregister(`renderer:${id}`);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.TIMER_COALESCE_SET_STREAMING,
    async (_event, streaming: boolean) => {
      timerCoalescer.setStreaming(streaming);
    },
  );

  ipcMain.handle(IPC_CHANNELS.DVR_LIST, async (): Promise<import("@shared/gfn").DvrRecordingEntry[]> => {
    return getDvrRecordings();
  });

  ipcMain.handle(
    IPC_CHANNELS.DVR_ADD,
    async (_event, entry: import("@shared/gfn").DvrRecordingEntry): Promise<void> => {
      addDvrRecording(entry);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.DVR_DELETE,
    async (_event, id: string): Promise<boolean> => {
      return deleteDvrRecording(id);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.DVR_GET_PATH,
    async (_event, id: string): Promise<string | null> => {
      return getDvrRecordingPath(id);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.DVR_CLEANUP,
    async (_event, maxEntries: number): Promise<number> => {
      return cleanupDvrOldEntries(maxEntries);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.GAME_MODE_STREAM_STARTED,
    async (): Promise<void> => {
      if (!getEnableGameMode()) {
        return;
      }
      const { enableGameMode } = await import("../services/gameMode");
      void enableGameMode();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.GAME_MODE_STREAM_STOPPED,
    async (): Promise<void> => {
      const { disableGameMode } = await import("../services/gameMode");
      void disableGameMode();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PERF_OPTIMIZER_STREAM_STARTED,
    async (): Promise<void> => {
      if (!getEnablePerformanceOptimizer()) {
        return;
      }
      const { applyPerformanceOptimizations } = await import("../services/performanceOptimizer");
      void applyPerformanceOptimizations();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PERF_OPTIMIZER_STREAM_STOPPED,
    async (): Promise<void> => {
      const { restorePerformanceOptimizations } = await import("../services/performanceOptimizer");
      void restorePerformanceOptimizations();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.LOGS_REPORT_ISSUE,
    async (): Promise<{ url: string }> => {
      const buildInfo = getAppBuildInfo();
      const logs = exportLogs("text");
      const settings = deps.getSettingsSnapshot();
      const redactedSettings: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(settings)) {
        const lower = key.toLowerCase();
        if (
          lower.includes("token") ||
          lower.includes("password") ||
          lower.includes("secret") ||
          lower.includes("key")
        ) {
          redactedSettings[key] = "[Redacted]";
        } else {
          redactedSettings[key] = value;
        }
      }

      const systemInfo = {
        platform: process.platform,
        arch: process.arch,
        version: process.getSystemVersion(),
        totalMemory: `${Math.round(totalmem() / (1024 * 1024 * 1024))} GB`,
        appVersion: buildInfo.version,
        buildNumber: buildInfo.buildNumber || "N/A",
        commit: buildInfo.commit || "N/A",
        electronVersion: process.versions.electron,
        chromeVersion: process.versions.chrome,
        nodeVersion: process.versions.node,
        isPackaged: app.isPackaged,
      };

      const logLines = logs.split("\n").slice(0, 200).join("\n");

      const body = [
        "## Description",
        "",
        "_Please describe the issue you are experiencing._",
        "",
        "",
        "## Steps to Reproduce",
        "",
        "1. ",
        "2. ",
        "3. ",
        "",
        "",
        "## System Information",
        "```",
        `OpenNOW ${systemInfo.appVersion} (build ${systemInfo.buildNumber}, commit ${systemInfo.commit})`,
        `Platform: ${process.platform} ${process.arch} ${systemInfo.version}`,
        `Electron: ${systemInfo.electronVersion} | Chrome: ${systemInfo.chromeVersion} | Node: ${systemInfo.nodeVersion}`,
        `Packaged: ${systemInfo.isPackaged}`,
        "```",
        "",
        "## Settings (redacted)",
        "```json",
        JSON.stringify(redactedSettings, null, 2),
        "```",
        "",
        "## Recent Logs (last 200 lines)",
        "```",
        logLines,
        "```",
      ].join("\n");

      const repoUrl = "https://github.com/pongb12/nothing";
      const url = `${repoUrl}/issues/new?body=${encodeURIComponent(body)}`;

      return { url };
    },
  );
}
