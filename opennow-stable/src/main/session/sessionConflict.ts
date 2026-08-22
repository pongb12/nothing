import type { BrowserWindow } from "electron";
import { serializeSessionErrorTransport } from "@shared/sessionError";
import type { SessionConflictChoice } from "@shared/gfn";
import { enrichErrorForIpc } from "@shared/networkError";
import { isSessionError, SessionError } from "../platforms/gfn/errorCodes";
import { createMainTranslator } from "../i18n/mainI18n";

export interface SessionConflictDialogDeps {
  dialog: Electron.Dialog;
  getMainWindow(): BrowserWindow | null;
}

export async function showSessionConflictDialog(
  deps: SessionConflictDialogDeps,
  locale?: string | null,
): Promise<SessionConflictChoice> {
  const mainWindow = deps.getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) {
    return "cancel";
  }

  const t = createMainTranslator(locale);
  const result = await deps.dialog.showMessageBox(mainWindow, {
    type: "question",
    buttons: [t("session.resume"), t("session.conflict.startNew"), t("app.actions.cancel")],
    defaultId: 0,
    cancelId: 2,
    title: t("session.conflict.title"),
    message: t("session.conflict.message"),
    detail: t("session.conflict.detail"),
  });

  switch (result.response) {
    case 0:
      return "resume";
    case 1:
      return "new";
    default:
      return "cancel";
  }
}

export function isSessionConflictError(error: unknown): boolean {
  if (isSessionError(error)) {
    return error.isSessionConflict();
  }
  return false;
}

export function rethrowSerializedSessionError(error: unknown): never {
  if (error instanceof SessionError) {
    throw new Error(serializeSessionErrorTransport(error.toJSON()));
  }
  throw enrichErrorForIpc(error);
}
