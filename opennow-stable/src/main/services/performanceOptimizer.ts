import { execFile } from "node:child_process";

const POWERSHELL = "powershell.exe";

const HIGH_PERFORMANCE_POWER_GUID = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";

const GAME_DVR_CONFIG_KEY = "HKCU:\\System\\GameConfigStore";
const GAME_DVR_CONFIG_VALUE = "GameDVR_Enabled";
const GAME_DVR_APP_KEY = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR";
const GAME_DVR_APP_VALUE = "AppCaptureEnabled";

interface PerformanceOptimization {
  name: string;
  apply: () => Promise<void>;
  restore: () => Promise<void>;
}

let active = false;
let applied: PerformanceOptimization[] = [];

function runPowerShell(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL,
      ["-NoProfile", "-NonInteractive", "-Command", command],
      { timeout: 10000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
}

export function parseActiveSchemeGuid(output: string): string | null {
  const match = output.match(/GUID:\s*([a-f0-9-]+)/i);
  return match ? match[1] : null;
}

export async function isProcessElevated(): Promise<boolean> {
  if (process.platform !== "win32") return false;
  try {
    const out = await runPowerShell(
      "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
    );
    return out === "True";
  } catch {
    return false;
  }
}

async function readRegistryValue(key: string, name: string): Promise<string | null> {
  try {
    const out = await runPowerShell(
      `(Get-ItemProperty -Path '${key}' -Name '${name}' -ErrorAction SilentlyContinue).${name}`,
    );
    return out === "" ? null : out;
  } catch {
    return null;
  }
}

async function writeRegistryValue(key: string, name: string, value: number | string): Promise<void> {
  await runPowerShell(`Set-ItemProperty -Path '${key}' -Name '${name}' -Value ${value}`);
}

// ── Optimizations ─────────────────────────────────────────────────────────────

function createProcessPriorityOptimization(): PerformanceOptimization {
  let previous: string | null = null;
  return {
    name: "process-priority",
    apply: async () => {
      try {
        const out = await runPowerShell(`(Get-Process -Id ${process.pid}).PriorityClass`);
        previous = out === "" ? null : out;
      } catch {
        previous = null;
      }
      await runPowerShell(`(Get-Process -Id ${process.pid}).PriorityClass = 'High'`);
    },
    restore: async () => {
      await runPowerShell(
        `(Get-Process -Id ${process.pid}).PriorityClass = '${previous === null ? "Normal" : previous}'`,
      );
    },
  };
}

function createPowerPlanOptimization(): PerformanceOptimization {
  let previousScheme: string | null = null;
  return {
    name: "power-plan",
    apply: async () => {
      const current = await runPowerShell("powercfg /getactivescheme");
      previousScheme = parseActiveSchemeGuid(current);
      await runPowerShell(`powercfg /setactive ${HIGH_PERFORMANCE_POWER_GUID}`);
    },
    restore: async () => {
      if (previousScheme) {
        await runPowerShell(`powercfg /setactive ${previousScheme}`);
      }
    },
  };
}

function createGameDvrOptimization(): PerformanceOptimization {
  let previousConfig: string | null = null;
  let previousAppCapture: string | null = null;
  return {
    name: "game-dvr",
    apply: async () => {
      previousConfig = await readRegistryValue(GAME_DVR_CONFIG_KEY, GAME_DVR_CONFIG_VALUE);
      previousAppCapture = await readRegistryValue(GAME_DVR_APP_KEY, GAME_DVR_APP_VALUE);
      await writeRegistryValue(GAME_DVR_CONFIG_KEY, GAME_DVR_CONFIG_VALUE, 0);
      await writeRegistryValue(GAME_DVR_APP_KEY, GAME_DVR_APP_VALUE, 0);
    },
    restore: async () => {
      if (previousConfig !== null) {
        await writeRegistryValue(GAME_DVR_CONFIG_KEY, GAME_DVR_CONFIG_VALUE, previousConfig);
      }
      if (previousAppCapture !== null) {
        await writeRegistryValue(GAME_DVR_APP_KEY, GAME_DVR_APP_VALUE, previousAppCapture);
      }
    },
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function applyPerformanceOptimizations(): Promise<void> {
  if (process.platform !== "win32") return;
  if (active) return;

  const elevated = await isProcessElevated();
  const candidates: PerformanceOptimization[] = [
    createGameDvrOptimization(),
    createProcessPriorityOptimization(),
  ];
  // Switching power plans usually requires elevation; skip silently if we cannot.
  if (elevated) {
    candidates.push(createPowerPlanOptimization());
  }

  const newlyApplied: PerformanceOptimization[] = [];
  for (const optimization of candidates) {
    try {
      await optimization.apply();
      newlyApplied.push(optimization);
      console.log(`[PerfOptimizer] Applied ${optimization.name}`);
    } catch (error) {
      console.warn(
        `[PerfOptimizer] Skipped ${optimization.name}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  applied = newlyApplied;
  active = true;
}

export async function restorePerformanceOptimizations(): Promise<void> {
  if (process.platform !== "win32") return;
  if (!active) return;

  for (const optimization of [...applied].reverse()) {
    try {
      await optimization.restore();
      console.log(`[PerfOptimizer] Restored ${optimization.name}`);
    } catch (error) {
      console.warn(
        `[PerfOptimizer] Failed to restore ${optimization.name}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  applied = [];
  active = false;
}