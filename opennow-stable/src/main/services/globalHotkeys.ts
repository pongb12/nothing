import { globalShortcut, BrowserWindow } from "electron";
import { IPC_CHANNELS } from "../../shared/ipc";

export function registerGlobalHotkeys(mainWindow: BrowserWindow): void {
  globalShortcut.register("CommandOrControl+Shift+O", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send(IPC_CHANNELS.GLOBAL_HOTKEY_OPEN_APP);
    }
  });

  globalShortcut.register("CommandOrControl+Shift+R", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.GLOBAL_HOTKEY_RECONNECT);
    }
  });

  globalShortcut.register("CommandOrControl+Shift+M", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.GLOBAL_HOTKEY_TOGGLE_MIC);
    }
  });

  globalShortcut.register("CommandOrControl+Shift+S", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.GLOBAL_HOTKEY_SCREENSHOT);
    }
  });
}

export function unregisterGlobalHotkeys(): void {
  globalShortcut.unregisterAll();
}
