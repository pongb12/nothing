import { execFile } from "child_process";

let gameModeActive = false;
let previousGameModeState: boolean | null = null;

const POWERSHELL = "powershell.exe";
const GET_GAME_MODE_CMD =
  "-Command (Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\GameBar' -Name 'AutoGameModeEnabled').AutoGameModeEnabled";
const ENABLE_GAME_MODE_CMD =
  "-Command Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\GameBar' -Name 'AutoGameModeEnabled' -Value 1";
const DISABLE_GAME_MODE_CMD =
  "-Command Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\GameBar' -Name 'AutoGameModeEnabled' -Value 0";

function execPowerShell(args: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(POWERSHELL, args.split(" "), { timeout: 5000 }, (err, stdout) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(stdout.trim());
    });
  });
}

export async function enableGameMode(): Promise<void> {
  if (process.platform !== "win32") return;
  if (gameModeActive) return;

  try {
    const current = await execPowerShell(GET_GAME_MODE_CMD);
    previousGameModeState = current === "1";
    if (!previousGameModeState) {
      await execPowerShell(ENABLE_GAME_MODE_CMD);
    }
    gameModeActive = true;
  } catch {
    console.warn("[GameMode] Could not query or enable Windows Game Mode");
  }
}

export async function disableGameMode(): Promise<void> {
  if (process.platform !== "win32") return;
  if (!gameModeActive) return;

  try {
    if (previousGameModeState === false) {
      await execPowerShell(DISABLE_GAME_MODE_CMD);
    }
  } catch {
    console.warn("[GameMode] Could not restore Windows Game Mode");
  } finally {
    gameModeActive = false;
    previousGameModeState = null;
  }
}
