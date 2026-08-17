import {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  dialog,
  shell,
  screen,
  systemPreferences,
  session,
  protocol,
} from "electron";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as os from "node:os";

// Keyboard shortcuts reference (matching Rust implementation):
// Screenshot keybind - configurable, handled in renderer
// F3  - Toggle stats overlay (handled in renderer)
// Ctrl+Shift+Q - Stop streaming (handled in renderer)
// F8  - Toggle mouse/pointer lock (handled in main process via IPC)

import { IPC_CHANNELS } from "@shared/ipc";
import type { CommunityProxyProvisionResult } from "@shared/communityProxy";
import { provisionZortosCommunityProxy } from "./community/provisionSessionProxy";
import { registerOpenNowMediaProtocol } from "./mediaPaths";
import { initLogCapture, exportLogs, LogCapture } from "@shared/logger";
import { initFileLogging } from "./services/logRotator";
import { registerGlobalHotkeys, unregisterGlobalHotkeys } from "./services/globalHotkeys";

let clearCertificatePinningRef: (() => void) | null = null;
import { cacheManager } from "./services/cacheManager";
import { refreshScheduler, setRefreshSchedulerUseCoalescer } from "./services/refreshScheduler";
import { timerCoalescer } from "./services/timerCoalescer";
import { cacheEventBus } from "./services/cacheEventBus";
import {
  fetchMainGamesUncached,
  fetchLibraryGamesUncached,
  fetchPublicGamesUncached,
} from "./gfn/games";
import type {
  AppUpdaterState,
  SessionConflictChoice,
  Settings,
  DirectLaunchRequest,
  PingResult,
  StreamRegion,
  MicrophonePermissionResult,
  ThankYouContributor,
  ThankYouDataResult,
  ThankYouSupporter,
} from "@shared/gfn";

import { getSettingsManager, type SettingsManager } from "./settings";

import { getActiveSessions } from "./gfn/cloudmatch";
import { AuthService } from "./gfn/auth";
import { initSessionProxyAuth } from "./gfn/proxyFetch";
import {
  connectDiscordRpc,
  setActivity,
  clearActivity,
  destroyDiscordRpc,
  getCurrentActivity,
  isDiscordRpcConnected,
} from "./discordRpc";
import type { DiscordActivityUpdate } from "@shared/discord";
import {
  discordMonitorActivityDecision,
} from "./discordPresence";
import {
  createAppUpdaterController,
  type AppUpdaterController,
} from "./updater";
import { getAppBuildInfo } from "./appBuildInfo";
import { registerAccountCatalogIpcHandlers } from "./ipc/accountCatalogHandlers";
import { registerMediaIpcHandlers } from "./ipc/mediaHandlers";
import {
  getDvrRecordings,
  addDvrRecording,
  deleteDvrRecording,
  getDvrRecordingPath,
  cleanupDvrOldEntries,
} from "./media/recording";
import { registerSessionIpcHandlers } from "./ipc/sessionHandlers";
import {
  registerSignalingIpcHandlers,
  type SignalingCoordinator,
} from "./signaling/signalingCoordinator";
import {
  isSessionConflictError,
  showSessionConflictDialog as showSessionConflictDialogWithDeps,
} from "./session/sessionConflict";
import { fetchWithTimeout, withTimeout } from "./services/requestTimeout";
import {
  fetchPrintedWasteQueue,
  fetchPrintedWasteServerMapping,
} from "./services/printedWaste";
import { pingRegions } from "./services/regionPing";
import {
  buildChromiumCommandLine,
  normalizeBootstrapChromiumPreferences,
  type BootstrapChromiumPreferences,
} from "./chromiumCommandLine";
import {
  nextPointerLockEscapeCaptureUntilMs,
  shouldCaptureEscapeFullscreenInput,
} from "./escapeFullscreenGuard";
import { parseDirectLaunchArgs, parseOpenNowProtocolUrl, type DirectLaunchArgs } from "@shared/directLaunch";
import { getReleaseHighlightsPayload, normalizeReleaseVersion, shouldShowReleaseHighlights } from "./releaseHighlights";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Configure Chromium video, WebRTC, and input behavior before app.whenReady().

function loadBootstrapChromiumPreferences(): BootstrapChromiumPreferences {
  try {
    const settingsPath = join(app.getPath("userData"), "settings.json");
    if (!existsSync(settingsPath)) {
      return normalizeBootstrapChromiumPreferences(null);
    }
    return normalizeBootstrapChromiumPreferences(
      JSON.parse(readFileSync(settingsPath, "utf-8")),
    );
  } catch {
    return normalizeBootstrapChromiumPreferences(null);
  }
}

const bootstrapChromiumPrefs = loadBootstrapChromiumPreferences();
console.log(
  `[Main] Video acceleration preference: decode=${bootstrapChromiumPrefs.decoderPreference}, encode=${bootstrapChromiumPrefs.encoderPreference}`,
);

// Register opennow:// protocol handler
app.setAsDefaultProtocolClient("opennow");

const chromiumCommandLine = buildChromiumCommandLine(
  bootstrapChromiumPrefs,
  process.platform,
  process.arch,
);

app.commandLine.appendSwitch(
  "enable-features",
  [
    ...chromiumCommandLine.enableFeatures,
    "V8VmabAddMemoryReducer",
    "V8CodeBasedCache",
  ].join(","),
);

app.commandLine.appendSwitch(
  "disable-features",
  chromiumCommandLine.disableFeatures.join(","),
);

app.commandLine.appendSwitch(
  "force-fieldtrials",
  [
    // Disable send-side pacing — we are receive-only, pacing adds latency to RTCP feedback
    "WebRTC-Video-Pacing/Disabled/",
  ].join("/"),
);

for (const [name, value] of Object.entries(chromiumCommandLine.switches)) {
  if (value === true) {
    app.commandLine.appendSwitch(name);
  } else {
    app.commandLine.appendSwitch(name, value);
  }
}

// --- Responsiveness flags ---
// Keep default compositor frame pacing (vsync + frame cap) to avoid runaway
// CPU usage from uncapped UI animations.
// Prevent renderer throttling when the window is backgrounded or occluded.
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
// Remove getUserMedia FPS cap (not strictly needed for receive-only but avoids potential limits)
app.commandLine.appendSwitch("max-gum-fps", "999");
// Memory footprint: enable v8 code caching, reduce GPU process memory
app.commandLine.appendSwitch("v8-cache-options", "code");
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=2048 --optimize-for-size");
app.commandLine.appendSwitch("disable-accelerated-2d-canvas");
app.commandLine.appendSwitch("disable-gpu-program-cache");

// file:// in &lt;video&gt; is blocked by Chromium for renderer pages; use a privileged custom scheme.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "opennow-media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let rendererControlledFullscreen = false;
let signalingCoordinator: SignalingCoordinator | null = null;
let authService: AuthService;
let settingsManager: SettingsManager;
let appUpdater: AppUpdaterController | null = null;
const EXPLICIT_SHUTDOWN_FORCE_EXIT_DELAY_MS = 2000;
let isShutdownRequested = false;
let isShutdownCleanupComplete = false;
let isUpdaterInstallQuitInProgress = false;
let explicitShutdownFallbackTimer: NodeJS.Timeout | null = null;
let directLaunchRequestSequence = 0;
let pendingDirectLaunchRequest: DirectLaunchRequest | null = createDirectLaunchRequestFromArgv(process.argv);

// Runtime pointer-lock state (updated by renderer)
let isPointerLockActiveRuntime = false;
let pointerLockEscapeCaptureUntilMs = 0;

function createDirectLaunchRequest(args: DirectLaunchArgs): DirectLaunchRequest {
  return {
    ...args,
    id: `cli-${process.pid}-${Date.now()}-${++directLaunchRequestSequence}`,
    source: "cli",
    receivedAt: Date.now(),
  };
}

function createDirectLaunchRequestFromArgv(argv: readonly string[]): DirectLaunchRequest | null {
  const args = parseDirectLaunchArgs(argv);
  if (args) return createDirectLaunchRequest(args);

  // Check for opennow:// protocol URL in argv
  const protocolArg = argv.find((arg) => arg.startsWith("opennow://"));
  if (protocolArg) {
    const protocolArgs = parseOpenNowProtocolUrl(protocolArg);
    if (protocolArgs) {
      return createDirectLaunchRequest({
        appId: protocolArgs.appId,
        title: protocolArgs.title,
      });
    }
  }

  return null;
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function emitDirectLaunchRequest(request: DirectLaunchRequest): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(IPC_CHANNELS.DIRECT_LAUNCH_REQUEST, request);
}

function enqueueDirectLaunchRequest(request: DirectLaunchRequest): void {
  pendingDirectLaunchRequest = request;
  focusMainWindow();
  // Argument launches always run as a fullscreen console session.
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFullScreen()) {
    mainWindow.setFullScreen(true);
  }
  emitDirectLaunchRequest(request);
}

function clearExplicitShutdownFallback(): void {
  if (explicitShutdownFallbackTimer) {
    clearTimeout(explicitShutdownFallbackTimer);
    explicitShutdownFallbackTimer = null;
  }
}

function runShutdownCleanup(reason = "app-quit"): void {
  if (isShutdownCleanupComplete) {
    return;
  }

  isShutdownCleanupComplete = true;
  console.log(`[Main] Running shutdown cleanup (${reason})`);

  refreshScheduler.stop();
  // Parity with soft-reset behavior: on full app quit, let process teardown close
  // signaling sockets naturally instead of emitting an explicit disconnect event
  // into the renderer during shutdown.
  const shouldSkipExplicitSignalingDisconnect =
    reason === "renderer-explicit-exit" ||
    reason === "app-quit" ||
    reason === "before-quit" ||
    reason === "window-all-closed";
  signalingCoordinator?.disconnectForShutdown({
    emitDisconnectEvent: !shouldSkipExplicitSignalingDisconnect,
    reason,
  });
  signalingCoordinator = null;
  void destroyDiscordRpc();
  appUpdater?.dispose();
  appUpdater = null;

  const windowToClose = mainWindow;
  if (windowToClose && !windowToClose.isDestroyed()) {
    mainWindow = null;
    try {
      windowToClose.close();
    } catch (error) {
      console.warn(
        "[Main] Failed to close main window during shutdown:",
        error,
      );
    }

    if (!windowToClose.isDestroyed()) {
      try {
        windowToClose.destroy();
      } catch (error) {
        console.warn(
          "[Main] Failed to destroy main window during shutdown:",
          error,
        );
      }
    }
  }
}

function scheduleExplicitShutdownFallback(reason: string, exitCode = 0): void {
  if (explicitShutdownFallbackTimer || isUpdaterInstallQuitInProgress) {
    return;
  }

  explicitShutdownFallbackTimer = setTimeout(() => {
    explicitShutdownFallbackTimer = null;
    console.warn(
      `[Main] Explicit shutdown fallback triggered (${reason}); forcing process exit.`,
    );
    app.exit(exitCode);
  }, EXPLICIT_SHUTDOWN_FORCE_EXIT_DELAY_MS);
  explicitShutdownFallbackTimer.unref?.();
}

function requestAppShutdown(
  options: {
    reason?: string;
    forceExitFallback?: boolean;
    exitCode?: number;
  } = {},
): void {
  const {
    reason = "app-quit",
    forceExitFallback = false,
    exitCode = 0,
  } = options;

  if (!isShutdownRequested) {
    isShutdownRequested = true;
    discordMonitor.stop();
    runShutdownCleanup(reason);
  }

  if (forceExitFallback) {
    scheduleExplicitShutdownFallback(reason, exitCode);
  }

  app.quit();
}

/**
 * Periodically verifies that the Discord Rich Presence status accurately
 * reflects the user's actual game session state.
 * Uses the unified timer coalescer instead of owning its own setInterval.
 */
class DiscordStatusMonitor {
  private slotId: string | null = null;
  private readonly intervalMs = 60 * 1000;
  private isSyncing = false;
  private hasPerformedInitialSync = false;

  start(): void {
    if (this.slotId) return;
    this.slotId = timerCoalescer.register({
      id: "discord-monitor",
      periodMs: this.intervalMs,
      callback: () => void this.sync(),
      critical: false,
    });
    void this.sync();
  }

  stop(): void {
    if (this.slotId) {
      timerCoalescer.unregister(this.slotId);
      this.slotId = null;
    }
  }

  async sync(): Promise<void> {
    if (this.isSyncing) return;
    this.isSyncing = true;

    try {
      if (!settingsManager.get("discordRichPresence")) {
        this.stop();
        void clearActivity();
        return;
      }

      if (!isDiscordRpcConnected()) {
        await connectDiscordRpc().catch(() => {});
      }

      // On first run, always clear regardless of auth state — the app just started
      // and any stale status from the previous session must be wiped.
      if (!this.hasPerformedInitialSync) {
        console.log("[DiscordRPC] Startup: clearing any stale Discord status.");
        await clearActivity().catch(() => {});
        this.hasPerformedInitialSync = true;
      }

      const token = await resolveJwt().catch(() => null);
      if (!token) return;

      const provider = authService.getSelectedProvider();
      const streamingBaseUrl = provider.streamingServiceUrl;
      const activeSessions = await getActiveSessions(
        token,
        streamingBaseUrl,
      ).catch(() => []);

      const activeSession = activeSessions.find((s) =>
        [1, 2, 3].includes(s.status),
      );
      const currentActivity = getCurrentActivity();
      const decision = discordMonitorActivityDecision(currentActivity, activeSession ?? null);

      if (decision.action === "set") {
        void setActivity({
          ...decision.activity,
          startTimestamp: decision.startTimestamp,
        });
      } else if (decision.action === "clear") {
        console.log("[DiscordRPC] Monitor clearing stale status.");
        void clearActivity();
      }
    } catch (err) {
      console.warn("[DiscordRPC] Monitor sync failed:", (err as Error).message);
    } finally {
      this.isSyncing = false;
    }
  }
}

const discordMonitor = new DiscordStatusMonitor();

function emitUpdaterStateToRenderer(state: AppUpdaterState): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.APP_UPDATER_STATE_CHANGED, state);
  }
}

function parseExternalHttpUrl(url: string): URL {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only HTTP(S) external URLs can be opened.");
  }
  return parsed;
}

function isAppNavigationUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (process.env.ELECTRON_RENDERER_URL) {
      return parsed.origin === new URL(process.env.ELECTRON_RENDERER_URL).origin;
    }
    return parsed.toString() === pathToFileURL(join(__dirname, "../../dist/index.html")).toString();
  } catch {
    return false;
  }
}

async function openExternalHttpUrl(url: string): Promise<void> {
  await shell.openExternal(parseExternalHttpUrl(url).toString());
}

async function createMainWindow(): Promise<void> {
  const preloadMjsPath = join(__dirname, "../preload/index.mjs");
  const preloadJsPath = join(__dirname, "../preload/index.js");
  const preloadPath = existsSync(preloadMjsPath)
    ? preloadMjsPath
    : preloadJsPath;

  const settings = settingsManager.getAll();

  // Console mode (big picture): mirror GeForce NOW's TV mode by launching
  // fullscreen with the controller-oriented shell enabled.
  if (settings.launchInConsoleMode && !settings.controllerMode) {
    settingsManager.set("controllerMode", true);
  }

  // Direct-launch arguments always start fullscreen; the renderer applies the
  // console shell for the run without persisting the Controller Mode setting.
  const startFullscreen =
    settings.launchInConsoleMode || pendingDirectLaunchRequest !== null;

  // Multi-monitor support: select target display by id if configured
  let browserWindowOptions: Electron.BrowserWindowConstructorOptions = {
    width: settings.windowWidth || 1400,
    height: settings.windowHeight || 900,
    minWidth: 1024,
    minHeight: 680,
    fullscreen: startFullscreen,
    autoHideMenuBar: true,
    backgroundColor: "#0f172a",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  };

  if (settings.fullscreenMonitorId) {
    try {
      const displays = screen.getAllDisplays();
      const target = displays.find((d) => String(d.id) === settings.fullscreenMonitorId);
      if (target) {
        browserWindowOptions = {
          ...browserWindowOptions,
          x: target.bounds.x,
          y: target.bounds.y,
        };
      }
    } catch {
      console.warn("[Main] Could not resolve fullscreenMonitorId, using default display");
    }
  }

  mainWindow = new BrowserWindow(browserWindowOptions);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalHttpUrl(url).catch((error) => {
      console.warn("Blocked non-external window open:", error instanceof Error ? error.message : error);
    });
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (isAppNavigationUrl(url)) {
      return;
    }

    event.preventDefault();
    void openExternalHttpUrl(url).catch((error) => {
      console.warn("Blocked app window navigation:", error instanceof Error ? error.message : error);
    });
  });

  if (process.platform === "win32") {
    // Keep native window fullscreen in sync with HTML fullscreen so Windows treats
    // stream playback like a real fullscreen window instead of only DOM fullscreen.
    mainWindow.webContents.on("enter-html-full-screen", () => {
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        !mainWindow.isFullScreen()
      ) {
        mainWindow.setFullScreen(true);
      }
    });

    mainWindow.webContents.on("leave-html-full-screen", () => {
      if (rendererControlledFullscreen) {
        return;
      }
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        mainWindow.isFullScreen()
      ) {
        mainWindow.setFullScreen(false);
      }
    });
  }

  // Track pointer-lock state from renderer; used to decide whether to swallow
  // Escape at the native level (before Chromium handles it).
  ipcMain.on(
    IPC_CHANNELS.POINTER_LOCK_CHANGE,
    (_ev, active: boolean, suppressEscapeFullscreenGrace?: boolean) => {
      isPointerLockActiveRuntime = Boolean(active);
      pointerLockEscapeCaptureUntilMs = nextPointerLockEscapeCaptureUntilMs(
        isPointerLockActiveRuntime,
        Boolean(suppressEscapeFullscreenGrace),
        Date.now(),
      );
    },
  );

  // Intercept Escape early to avoid Chromium exiting fullscreen before the
  // renderer can forward the key to the remote session. Keep a short fullscreen
  // grace window after pointer lock drops so rapid repeated Escape presses cannot
  // win the race before the renderer re-locks the pointer.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    try {
      if (shouldCaptureEscapeFullscreenInput(input, {
        allowEscapeToExitFullscreen: Boolean(settingsManager?.get("allowEscapeToExitFullscreen")),
        pointerLockActive: isPointerLockActiveRuntime,
        windowFullscreen: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()),
        pointerLockEscapeCaptureUntilMs,
        nowMs: Date.now(),
      })) {
        event.preventDefault();
        if (mainWindow && mainWindow.webContents) {
          mainWindow.webContents.send(IPC_CHANNELS.EXTERNAL_ESCAPE);
        }
      }
    } catch {
      // ignore errors - interception is best-effort
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    const htmlPath = join(__dirname, "../../dist/index.html");
    console.log("[Main] Loading renderer from:", htmlPath, "exists:", existsSync(htmlPath));
    try {
      await mainWindow.loadFile(htmlPath);
    } catch (err) {
      console.error("[Main] loadFile failed:", err);
    }
  }

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    console.error("[Main] Renderer process gone:", details.reason, details.exitCode);
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    console.error("[Main] Page failed to load:", errorCode, errorDescription, validatedURL);
  });
  if (pendingDirectLaunchRequest) {
    emitDirectLaunchRequest(pendingDirectLaunchRequest);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
    rendererControlledFullscreen = false;
    isPointerLockActiveRuntime = false;
    pointerLockEscapeCaptureUntilMs = 0;
  });
}

async function resolveJwt(token?: string): Promise<string> {
  return authService.resolveJwtToken(token);
}

async function showSessionConflictDialog(): Promise<SessionConflictChoice> {
  return showSessionConflictDialogWithDeps({
    dialog,
    getMainWindow: () => mainWindow,
  });
}

const THANKS_CONTRIBUTORS_URL =
  "https://api.github.com/repos/OpenCloudGaming/OpenNOW/contributors?per_page=100";
const THANKS_SUPPORTERS_URL = "https://github.com/sponsors/zortos293";
const THANKS_REQUEST_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "OpenNOW-DesktopClient",
} as const;
const THANKS_EXCLUDED_PATTERN = /(copilot|claude|cappy)/i;
const THANKS_FETCH_TIMEOUT_MS = 8000;
const THANKS_CUSTOM_SUPPORTERS: readonly ThankYouSupporter[] = [
  {
    name: "DarkevilPT",
    avatarUrl: "https://github.com/DarkevilPT.png?size=96",
    profileUrl: "https://github.com/DarkevilPT",
    isPrivate: false,
    source: "custom",
  },
] as const;

interface GitHubContributorResponse {
  login?: string;
  avatar_url?: string;
  html_url?: string;
  contributions?: number;
  type?: string;
  name?: string | null;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function stripHtml(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const decoded = decodeHtmlEntities(value.trim());
  if (!decoded) return undefined;
  if (decoded.startsWith("//")) return `https:${decoded}`;
  if (decoded.startsWith("/")) return `https://github.com${decoded}`;
  return decoded;
}

function shouldExcludeContributor(
  contributor: GitHubContributorResponse,
): boolean {
  const login = contributor.login?.trim() ?? "";
  const name = contributor.name?.trim() ?? "";
  if (!login || !contributor.avatar_url || !contributor.html_url) return true;
  if (contributor.type === "Bot") return true;
  if (/\[bot\]$/i.test(login)) return true;
  if (THANKS_EXCLUDED_PATTERN.test(login) || THANKS_EXCLUDED_PATTERN.test(name))
    return true;
  return false;
}

async function fetchThanksContributors(): Promise<ThankYouContributor[]> {
  const response = await fetchWithTimeout(
    THANKS_CONTRIBUTORS_URL,
    { headers: THANKS_REQUEST_HEADERS },
    THANKS_FETCH_TIMEOUT_MS,
    "GitHub contributors request",
  );
  if (!response.ok) {
    throw new Error(`GitHub contributors request failed (${response.status})`);
  }

  const payload = (await withTimeout(
    response.json() as Promise<GitHubContributorResponse[]>,
    THANKS_FETCH_TIMEOUT_MS,
    "GitHub contributors response",
  )) as GitHubContributorResponse[];
  if (!Array.isArray(payload)) {
    throw new Error("GitHub contributors response was not an array");
  }

  const contributors = payload
    .filter((contributor) => !shouldExcludeContributor(contributor))
    .map((contributor) => ({
      login: contributor.login!.trim(),
      avatarUrl: contributor.avatar_url!,
      profileUrl: contributor.html_url!,
      contributions:
        typeof contributor.contributions === "number"
          ? contributor.contributions
          : 0,
    }))
    .sort(
      (a, b) =>
        b.contributions - a.contributions || a.login.localeCompare(b.login),
    );
  return contributors;
}

function parseSupporterName(entryHtml: string): {
  name: string;
  isPrivate: boolean;
} {
  const privateHrefMatch = entryHtml.match(
    /href="https:\/\/docs\.github\.com\/sponsors\/sponsoring-open-source-contributors\/managing-your-sponsorship#managing-the-privacy-setting-for-your-sponsorship"/i,
  );
  const privateTooltipMatch = entryHtml.match(
    /<tool-tip[^>]*>\s*Private Sponsor\s*<\/tool-tip>/i,
  );
  const privateAriaMatch = entryHtml.match(/aria-label="Private Sponsor"/i);
  if (privateHrefMatch || privateTooltipMatch || privateAriaMatch) {
    return { name: "Private", isPrivate: true };
  }

  const altMatch = entryHtml.match(/<img[^>]+alt="([^"]+)"/i);
  const altText = altMatch ? stripHtml(altMatch[1]) : "";
  const normalizedAlt = altText.replace(/^@/, "").trim();
  if (normalizedAlt) {
    return { name: normalizedAlt, isPrivate: false };
  }

  const ariaMatch = entryHtml.match(/aria-label="([^"]+)"/i);
  const ariaText = ariaMatch ? stripHtml(ariaMatch[1]) : "";
  const normalizedAria = ariaText.replace(/^@/, "").trim();
  if (normalizedAria && !/private sponsor/i.test(normalizedAria)) {
    return { name: normalizedAria, isPrivate: false };
  }

  const hrefMatch = entryHtml.match(/<a[^>]+href="\/([^"/?#]+)"/i);
  const normalizedHref = hrefMatch
    ? decodeHtmlEntities(hrefMatch[1]).trim()
    : "";
  if (normalizedHref && !/sponsors/i.test(normalizedHref)) {
    return { name: normalizedHref.replace(/^@/, ""), isPrivate: false };
  }

  return { name: "Private", isPrivate: true };
}

function parseSupportersFromHtml(html: string): ThankYouSupporter[] {
  const sponsorsSectionMatch = html.match(
    /<div class="tmp-mt-3 tmp-pb-4" id="sponsors">([\s\S]*?)<\/remote-pagination>/i,
  );
  if (!sponsorsSectionMatch) {
    return [];
  }

  const listHtml = sponsorsSectionMatch[1];
  const entryMatches =
    listHtml.match(/<div class="d-flex mb-1 mr-1"[^>]*>[\s\S]*?<\/div>/gi) ??
    [];
  const supporters: ThankYouSupporter[] = [];
  const seenKeys = new Set<string>();

  for (const entryHtml of entryMatches) {
    const { name, isPrivate } = parseSupporterName(entryHtml);
    const hrefMatch = entryHtml.match(/<a[^>]+href="([^"]+)"/i);
    const profileUrl = isPrivate ? undefined : normalizeUrl(hrefMatch?.[1]);
    const avatarMatch = entryHtml.match(/<img[^>]+src="([^"]+)"/i);
    const avatarUrl = normalizeUrl(avatarMatch?.[1]);
    const dedupeKey = `${name}|${profileUrl ?? ""}|${avatarUrl ?? ""}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    supporters.push({
      name: name || "Private",
      avatarUrl,
      profileUrl,
      isPrivate: isPrivate || !name,
      source: isPrivate || !name ? "private" : "github",
    });
  }

  return supporters;
}

function getSupporterDedupeKey(supporter: ThankYouSupporter): string {
  const profileUrl = supporter.profileUrl?.trim().toLowerCase();
  if (profileUrl) return `profile:${profileUrl}`;
  return `name:${supporter.name.trim().toLowerCase()}|private:${supporter.isPrivate}`;
}

function mergeThanksSupporters(
  ...supporterGroups: readonly (readonly ThankYouSupporter[])[]
): ThankYouSupporter[] {
  const supporters: ThankYouSupporter[] = [];
  const seenKeys = new Set<string>();

  for (const group of supporterGroups) {
    for (const supporter of group) {
      const dedupeKey = getSupporterDedupeKey(supporter);
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      supporters.push({ ...supporter });
    }
  }

  return supporters;
}

async function fetchThanksSupporters(): Promise<ThankYouSupporter[]> {
  const response = await fetchWithTimeout(
    THANKS_SUPPORTERS_URL,
    {
      headers: {
        ...THANKS_REQUEST_HEADERS,
        Accept: "text/html,application/xhtml+xml",
      },
    },
    THANKS_FETCH_TIMEOUT_MS,
    "GitHub sponsors request",
  );
  if (!response.ok) {
    throw new Error(`GitHub sponsors page request failed (${response.status})`);
  }

  const html = await withTimeout(
    response.text(),
    THANKS_FETCH_TIMEOUT_MS,
    "GitHub sponsors response",
  );
  const supporters = parseSupportersFromHtml(html);
  return supporters;
}

async function fetchThanksData(): Promise<ThankYouDataResult> {
  const result: ThankYouDataResult = {
    contributors: [],
    supporters: [],
  };

  const [contributorsResult, supportersResult] = await Promise.allSettled([
    fetchThanksContributors(),
    fetchThanksSupporters(),
  ]);

  if (contributorsResult.status === "fulfilled") {
    result.contributors = contributorsResult.value;
  } else {
    result.contributorsError =
      contributorsResult.reason instanceof Error
        ? contributorsResult.reason.message
        : "Unable to load contributors right now.";
  }

  if (supportersResult.status === "fulfilled") {
    result.supporters = mergeThanksSupporters(
      THANKS_CUSTOM_SUPPORTERS,
      supportersResult.value,
    );
    if (result.supporters.length === 0) {
      result.supportersError =
        "No public supporters were found on GitHub Sponsors.";
    }
  } else {
    result.supporters = mergeThanksSupporters(THANKS_CUSTOM_SUPPORTERS);
    result.supportersError =
      supportersResult.reason instanceof Error
        ? supportersResult.reason.message
        : "Unable to load supporters right now.";
  }

  return result;
}

function registerIpcHandlers(): void {
  registerAccountCatalogIpcHandlers({
    ipcMain,
    authService,
    resolveJwt,
    refreshScheduler,
  });

  registerSessionIpcHandlers({
    ipcMain,
    dialog,
    authService,
    settingsManager,
    resolveJwt,
    setActivity,
    clearActivity,
    getMainWindow: () => mainWindow,
  });

  signalingCoordinator = registerSignalingIpcHandlers({
    ipcMain,
    mainDir: __dirname,
    settingsManager,
    getMainWindow: () => mainWindow,
  });

  ipcMain.handle(IPC_CHANNELS.DISCORD_CLEAR_ACTIVITY, async () => {
    void clearActivity();
  });

  ipcMain.handle(IPC_CHANNELS.DISCORD_SET_ACTIVITY, async (_event, activity: DiscordActivityUpdate) => {
    if (!settingsManager.get("discordRichPresence")) {
      return;
    }

    void setActivity({
      ...activity,
      startTimestamp: activity.startTimestampMs ? new Date(activity.startTimestampMs) : undefined,
    });
  });

  // Toggle fullscreen via IPC (for completeness)
  ipcMain.handle(IPC_CHANNELS.TOGGLE_FULLSCREEN, async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const isFullScreen = mainWindow.isFullScreen();
      const nextFullscreen = !isFullScreen;
      mainWindow.setFullScreen(nextFullscreen);
      rendererControlledFullscreen = nextFullscreen;
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.SET_FULLSCREEN,
    async (_event, value: boolean) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          const nextFullscreen = Boolean(value);
          mainWindow.setFullScreen(nextFullscreen);
          rendererControlledFullscreen = nextFullscreen;
        } catch (err) {
          console.warn("Failed to set fullscreen:", err);
        }
      }
    },
  );

  // Toggle pointer lock via IPC (F8 shortcut)
  ipcMain.handle(IPC_CHANNELS.TOGGLE_POINTER_LOCK, async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app:toggle-pointer-lock");
    }
  });

  ipcMain.handle(IPC_CHANNELS.QUIT_APP, async () => {
    requestAppShutdown({
      reason: "renderer-explicit-exit",
      forceExitFallback: true,
    });
  });

  ipcMain.handle(IPC_CHANNELS.OPEN_EXTERNAL_URL, async (_event, url: string): Promise<void> => {
    await openExternalHttpUrl(url);
  });

  ipcMain.handle(
    IPC_CHANNELS.DIRECT_LAUNCH_GET_PENDING,
    async (): Promise<DirectLaunchRequest | null> => {
      const request = pendingDirectLaunchRequest;
      pendingDirectLaunchRequest = null;
      return request;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.APP_UPDATER_GET_STATE,
    async (): Promise<AppUpdaterState> => {
      const buildInfo = getAppBuildInfo();
      return (
        appUpdater?.getState() ?? {
          status: "disabled",
          currentVersion: buildInfo.version,
          currentDisplayVersion: buildInfo.displayVersion,
          currentBuildNumber: buildInfo.buildNumber,
          updateSource: "github-releases",
          canCheck: false,
          canDownload: false,
          canInstall: false,
          isPackaged: app.isPackaged,
          message: "Updater is unavailable.",
        }
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.APP_UPDATER_CHECK,
    async (): Promise<AppUpdaterState> => {
      const buildInfo = getAppBuildInfo();
      return (
        appUpdater?.checkForUpdates("manual") ?? {
          status: "disabled",
          currentVersion: buildInfo.version,
          currentDisplayVersion: buildInfo.displayVersion,
          currentBuildNumber: buildInfo.buildNumber,
          updateSource: "github-releases",
          canCheck: false,
          canDownload: false,
          canInstall: false,
          isPackaged: app.isPackaged,
          message: "Updater is unavailable.",
        }
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.APP_UPDATER_DOWNLOAD,
    async (): Promise<AppUpdaterState> => {
      const buildInfo = getAppBuildInfo();
      return (
        appUpdater?.downloadUpdate() ?? {
          status: "disabled",
          currentVersion: buildInfo.version,
          currentDisplayVersion: buildInfo.displayVersion,
          currentBuildNumber: buildInfo.buildNumber,
          updateSource: "github-releases",
          canCheck: false,
          canDownload: false,
          canInstall: false,
          isPackaged: app.isPackaged,
          message: "Updater is unavailable.",
        }
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.APP_UPDATER_INSTALL,
    async (): Promise<AppUpdaterState> => {
      const buildInfo = getAppBuildInfo();
      return (
        appUpdater?.quitAndInstall() ?? {
          status: "disabled",
          currentVersion: buildInfo.version,
          currentDisplayVersion: buildInfo.displayVersion,
          currentBuildNumber: buildInfo.buildNumber,
          updateSource: "github-releases",
          canCheck: false,
          canDownload: false,
          canInstall: false,
          isPackaged: app.isPackaged,
          message: "Updater is unavailable.",
        }
      );
    },
  );

  // Settings IPC handlers
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async (): Promise<Settings> => {
    return settingsManager.getAll();
  });

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_READ_TEXT, async (): Promise<string> => {
    return clipboard.readText();
  });

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_SET,
    async <K extends keyof Settings>(
      _event: Electron.IpcMainInvokeEvent,
      key: K,
      value: Settings[K],
    ) => {
      settingsManager.set(key, value);
      const appliedValue = settingsManager.get(key);
      // React to certain setting changes immediately in main process
      try {
        if (key === "autoCheckForUpdates") {
          appUpdater?.setAutomaticChecksEnabled(appliedValue as boolean);
        }
        signalingCoordinator?.applySettingsChange(key, appliedValue);
        if (key === "discordRichPresence") {
          if (appliedValue) {
            void connectDiscordRpc().then(() => discordMonitor.start());
          } else {
            discordMonitor.stop();
            void destroyDiscordRpc();
          }
        }
      } catch (err) {
        console.warn("Failed to apply setting change in main process:", err);
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.SETTINGS_RESET, async (): Promise<Settings> => {
    const resetSettings = settingsManager.reset();
    appUpdater?.setAutomaticChecksEnabled(resetSettings.autoCheckForUpdates);
    signalingCoordinator?.stopNativeStreamer("settings reset");
    signalingCoordinator?.resetNativeStreamerContext();
    return resetSettings;
  });

  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_SELECT_NATIVE_STREAMER_EXECUTABLE,
    async (): Promise<string | null> => {
      const filters =
        process.platform === "win32"
          ? [
              { name: "Executable", extensions: ["exe"] },
              { name: "All Files", extensions: ["*"] },
            ]
          : [{ name: "All Files", extensions: ["*"] }];

      const options: Electron.OpenDialogOptions = {
        title: "Select OpenNOW streamer executable",
        properties: ["openFile"],
        filters,
      };
      const result =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options);

      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0] ?? null;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.MICROPHONE_PERMISSION_GET,
    async (): Promise<MicrophonePermissionResult> => {
      if (process.platform !== "darwin") {
        return {
          platform: process.platform,
          isMacOs: false,
          status: "not-applicable",
          granted: false,
          canRequest: false,
          shouldUseBrowserApi: true,
        };
      }

      const currentStatus =
        systemPreferences.getMediaAccessStatus("microphone");
      console.log("[Main] macOS microphone permission status:", currentStatus);

      if (currentStatus === "granted") {
        return {
          platform: process.platform,
          isMacOs: true,
          status: "granted",
          granted: true,
          canRequest: false,
          shouldUseBrowserApi: true,
        };
      }

      if (currentStatus === "not-determined") {
        const granted = await systemPreferences.askForMediaAccess("microphone");
        const nextStatus = systemPreferences.getMediaAccessStatus("microphone");
        console.log(
          "[Main] Requested macOS microphone permission:",
          granted,
          nextStatus,
        );
        return {
          platform: process.platform,
          isMacOs: true,
          status: nextStatus,
          granted,
          canRequest: nextStatus === "not-determined",
          shouldUseBrowserApi: granted,
        };
      }

      return {
        platform: process.platform,
        isMacOs: true,
        status: currentStatus,
        granted: false,
        canRequest: false,
        shouldUseBrowserApi: false,
      };
    },
  );

  // Logs export IPC handler
  ipcMain.handle(
    IPC_CHANNELS.LOGS_EXPORT,
    async (_event, format: "text" | "json" = "text"): Promise<string> => {
      return exportLogs(format);
    },
  );

  // Session health storage IPC handlers
  const sessionHealthPath = join(app.getPath("userData"), "session-health.json");

  ipcMain.handle(
    IPC_CHANNELS.SESSION_HEALTH_STORE,
    async (_event, entry: import("@shared/gfn").SessionHealthEntry): Promise<void> => {
      try {
        let entries: import("@shared/gfn").SessionHealthEntry[] = [];
        if (existsSync(sessionHealthPath)) {
          const raw = readFileSync(sessionHealthPath, "utf-8");
          entries = JSON.parse(raw);
        }
        entries.push(entry);
        // Keep max 100 entries
        if (entries.length > 100) {
          entries = entries.slice(-100);
        }
        writeFileSync(sessionHealthPath, JSON.stringify(entries, null, 2), "utf-8");
      } catch (err) {
        console.error("[SessionHealth] Failed to store entry:", err);
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SESSION_HEALTH_LIST,
    async (): Promise<import("@shared/gfn").SessionHealthEntry[]> => {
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

  // Report issue handler — collects logs, config, screenshot, system info, generates GitHub URL
  ipcMain.handle(
    IPC_CHANNELS.LOGS_REPORT_ISSUE,
    async (): Promise<{ url: string }> => {
      const buildInfo = getAppBuildInfo();
      const logs = exportLogs("text");
      const settings = settingsManager.getAll();
      const redactedSettings: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(settings)) {
        if (key.toLowerCase().includes("token") || key.toLowerCase().includes("password") || key.toLowerCase().includes("secret") || key.toLowerCase().includes("key")) {
          redactedSettings[key] = "[Redacted]";
        } else {
          redactedSettings[key] = value;
        }
      }

      const systemInfo = {
        platform: process.platform,
        arch: process.arch,
        version: process.getSystemVersion(),
        hostname: os.hostname(),
        totalMemory: `${Math.round(os.totalmem() / (1024 * 1024 * 1024))} GB`,
        freeMemory: `${Math.round(os.freemem() / (1024 * 1024 * 1024))} GB`,
        cpus: os.cpus().length,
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
        `Platform: ${systemInfo.platform} ${systemInfo.arch} ${systemInfo.version}`,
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

      const repoUrl = "https://github.com/OpenCloudGaming/OpenNOW";
      const url = `${repoUrl}/issues/new?body=${encodeURIComponent(body)}`;

      return { url };
    },
  );

  // Timer coalescer IPC — register a renderer-side slot
  ipcMain.handle(
    IPC_CHANNELS.TIMER_COALESCE_REGISTER,
    async (_event, config: { id: string; periodMs: number; critical?: boolean }) => {
      timerCoalescer.register({
        id: `renderer:${config.id}`,
        periodMs: config.periodMs,
        callback: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(IPC_CHANNELS.TIMER_COALESCE_TICK, config.id);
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

  ipcMain.handle(IPC_CHANNELS.GAME_MODE_STREAM_STARTED, async () => {
    if (settingsManager.get("enableGameMode")) {
      const { enableGameMode } = await import("./services/gameMode");
      void enableGameMode();
    }
  });

  ipcMain.handle(IPC_CHANNELS.GAME_MODE_STREAM_STOPPED, async () => {
    const { disableGameMode } = await import("./services/gameMode");
    void disableGameMode();
  });

  registerMediaIpcHandlers({
    ipcMain,
    dialog,
    shell,
    getMainWindow: () => mainWindow,
  });

  ipcMain.handle(IPC_CHANNELS.CACHE_REFRESH_MANUAL, async (): Promise<void> => {
    await refreshScheduler.manualRefresh();
  });

  ipcMain.handle(IPC_CHANNELS.CACHE_DELETE_ALL, async (): Promise<void> => {
    await cacheManager.deleteAll();
    console.log("[IPC] Cache deletion completed successfully");
  });

  ipcMain.handle(
    IPC_CHANNELS.COMMUNITY_GET_THANKS,
    async (): Promise<ThankYouDataResult> => {
      return fetchThanksData();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.COMMUNITY_PROVISION_SESSION_PROXY,
    async (): Promise<CommunityProxyProvisionResult> => {
      return provisionZortosCommunityProxy();
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.PING_REGIONS,
    async (_event, regions: StreamRegion[]): Promise<PingResult[]> => {
      return pingRegions(regions);
    },
  );

  // PrintedWaste queue API — fetched from main process so User-Agent can be set
  ipcMain.handle(IPC_CHANNELS.PRINTEDWASTE_QUEUE_FETCH, async () => {
    return fetchPrintedWasteQueue(app.getVersion());
  });

  ipcMain.handle(IPC_CHANNELS.PRINTEDWASTE_SERVER_MAPPING_FETCH, async () => {
    return fetchPrintedWasteServerMapping(app.getVersion());
  });

  // Release highlights IPC handlers
  ipcMain.handle(
    IPC_CHANNELS.RELEASE_HIGHLIGHTS_GET,
    async (_event, version?: string): Promise<import("@shared/gfn").ReleaseHighlightsPayload> => {
      const appVersion = normalizeReleaseVersion(app.getVersion()) ?? "0.0.0";
      const targetVersion = normalizeReleaseVersion(version ?? appVersion) ?? appVersion;
      return getReleaseHighlightsPayload(targetVersion);
    },
  );

  ipcMain.handle(IPC_CHANNELS.RELEASE_HIGHLIGHTS_ACK, async (): Promise<void> => {
    settingsManager.set("lastSeenReleaseHighlightsVersion", app.getVersion().replace(/^v/, ""));
  });

  // DVR IPC handlers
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

  // Save window size when it changes (skip fullscreen so the saved size
  // stays meaningful for windowed launches, e.g. after console mode)
  mainWindow?.on("resize", () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFullScreen()) {
      const [width, height] = mainWindow.getSize();
      settingsManager.set("windowWidth", width);
      settingsManager.set("windowHeight", height);
    }
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const request = createDirectLaunchRequestFromArgv(argv);
    if (request) {
      enqueueDirectLaunchRequest(request);
      return;
    }

    // Handle opennow:// protocol URLs from second instance
    const protocolArg = argv.find((arg) => arg.startsWith("opennow://"));
    if (protocolArg) {
      const protocolArgs = parseOpenNowProtocolUrl(protocolArg);
      if (protocolArgs) {
        const protocolRequest = createDirectLaunchRequest({
          appId: protocolArgs.appId,
          title: protocolArgs.title,
        });
        enqueueDirectLaunchRequest(protocolRequest);
        return;
      }
    }

    focusMainWindow();
  });
}

if (gotSingleInstanceLock) {
app.whenReady().then(async () => {
  // Initialize log capture first to capture all console output
  initLogCapture("main");

  // Initialize file logging and wire it into LogCapture for persistent logs
  void initFileLogging().then((rotator) => {
    LogCapture.setFileLogRotator(rotator);
  });
  initSessionProxyAuth();

  await cacheManager.initialize();

  authService = new AuthService(
    join(app.getPath("userData"), "auth-state.json"),
  );
  await authService.initialize();

  settingsManager = getSettingsManager();
  appUpdater = createAppUpdaterController({
    onStateChanged: emitUpdaterStateToRenderer,
    automaticChecksEnabled: settingsManager.get("autoCheckForUpdates"),
    onBeforeQuitAndInstall: () => {
      isUpdaterInstallQuitInProgress = true;
      clearExplicitShutdownFallback();
    },
    onQuitAndInstallError: () => {
      isUpdaterInstallQuitInProgress = false;
    },
  });

  // Connect and start Discord Rich Presence monitor if the user has opted in
  if (settingsManager.get("discordRichPresence")) {
    void connectDiscordRpc().then(() => discordMonitor.start());
  }

  // Set up permission handlers for getUserMedia, fullscreen, pointer lock
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      const allowedPermissions = new Set([
        "media",
        "microphone",
        "fullscreen",
        "automatic-fullscreen",
        "pointerLock",
        "keyboardLock",
        "speaker-selection",
      ]);

      if (allowedPermissions.has(permission)) {
        callback(true);
        return;
      }

      callback(false);
    },
  );

  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission, _requestingOrigin) => {
      const allowedPermissions = new Set([
        "media",
        "microphone",
        "fullscreen",
        "automatic-fullscreen",
        "pointerLock",
        "keyboardLock",
        "speaker-selection",
      ]);

      return allowedPermissions.has(permission);
    },
  );

  registerOpenNowMediaProtocol();
  registerIpcHandlers();

  refreshScheduler.initialize(
    fetchMainGamesUncached,
    fetchLibraryGamesUncached,
    fetchPublicGamesUncached,
  );

  cacheEventBus.on("cache:refresh-start", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.CACHE_STATUS_UPDATE, {
        event: "refresh-start",
      });
    }
  });

  cacheEventBus.on("cache:refresh-success", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.CACHE_STATUS_UPDATE, {
        event: "refresh-success",
      });
    }
  });

  cacheEventBus.on(
    "cache:refresh-error",
    (details: { key: string; error: string }) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.CACHE_STATUS_UPDATE, {
          event: "refresh-error",
          ...details,
        });
      }
    },
  );

  // Switch refreshScheduler to use external coalescer trigger
  setRefreshSchedulerUseCoalescer(true);
  refreshScheduler.start();

  // Register refresh scheduler slot in the timer coalescer
  timerCoalescer.register({
    id: "cache-refresh",
    periodMs: 12 * 60 * 60 * 1000,
    callback: () => void refreshScheduler.performRefresh(),
    critical: false,
  });

  // Register updater periodic check slot in the timer coalescer
  timerCoalescer.register({
    id: "updater-periodic-check",
    periodMs: 6 * 60 * 60 * 1000,
    callback: () => void appUpdater?.checkForUpdates("auto"),
    critical: false,
  });

  // Mark coalescer slots as non-critical during streaming
  timerCoalescer.setStreaming(false);

  await createMainWindow();
  appUpdater.initialize();

  // Register global hotkeys (Ctrl+Shift+O/R/M/S)
  if (mainWindow) {
    registerGlobalHotkeys(mainWindow);
  }

  // Initialise certificate pinning for GFN API endpoints
  const { initCertificatePinning, clearCertificatePinning } = await import("./services/certPinning");
  clearCertificatePinningRef = clearCertificatePinning;
  initCertificatePinning();

  // Fire-and-forget: check if we should show release highlights after the window loads
  void (async () => {
    try {
      if (!app.isPackaged) return;
      const current = app.getVersion().replace(/^v/, "");
      const lastSeen = settingsManager.get("lastSeenReleaseHighlightsVersion") ?? "";
      if (!shouldShowReleaseHighlights(current, lastSeen)) return;

      // Fetch payload (may take up to 8s for GitHub, graceful fallback if offline)
      const payload = await getReleaseHighlightsPayload(current);

      // Wait for the renderer to finish loading before sending
      const win = mainWindow;
      if (!win || win.isDestroyed()) return;

      if (win.webContents.isLoading()) {
        await new Promise<void>((resolve) => win.webContents.once("did-finish-load", resolve));
      }

      if (!win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.RELEASE_HIGHLIGHTS_SHOW, payload);
      }
    } catch (error) {
      console.warn("[ReleaseHighlights] Startup check failed:", error);
    }
  })();

  app.on("activate", async () => {
    if (isShutdownRequested) {
      return;
    }
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });
}).catch((err) => {
  console.error("[Main] App startup failed:", err);
});
}

app.on("window-all-closed", () => {
  requestAppShutdown({ reason: "window-all-closed" });
});

app.on("before-quit", () => {
  isShutdownRequested = true;
  runShutdownCleanup(
    isUpdaterInstallQuitInProgress
      ? "before-quit-updater-install"
      : "before-quit",
  );
});

app.on("will-quit", () => {
  clearExplicitShutdownFallback();
  unregisterGlobalHotkeys();
  clearCertificatePinningRef?.();
});

app.on("quit", () => {
  clearExplicitShutdownFallback();
});

// Export for use by other modules
export { showSessionConflictDialog, isSessionConflictError };
