import { safeStorage } from "electron";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

const TOKEN_FILE = "tokens.enc";

function getTokenPath(): string {
  return join(app.getPath("userData"), TOKEN_FILE);
}

export function encryptToken(plaintext: string): string | null {
  if (!safeStorage.isEncryptionAvailable()) {
    return null;
  }
  try {
    const encrypted = safeStorage.encryptString(plaintext);
    return encrypted.toString("base64");
  } catch {
    return null;
  }
}

export function decryptToken(encryptedBase64: string): string | null {
  if (!safeStorage.isEncryptionAvailable()) {
    return null;
  }
  try {
    const buffer = Buffer.from(encryptedBase64, "base64");
    return safeStorage.decryptString(buffer);
  } catch {
    return null;
  }
}

export function saveEncryptedTokens(tokens: Record<string, string>): boolean {
  try {
    const tokenPath = getTokenPath();
    const dir = app.getPath("userData");
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const serialized = JSON.stringify(tokens);
    const encrypted = encryptToken(serialized);
    if (!encrypted) {
      writeFileSync(tokenPath, serialized, "utf-8");
      return true;
    }

    writeFileSync(tokenPath, encrypted, "utf-8");
    return true;
  } catch {
    return false;
  }
}

export function loadEncryptedTokens(): Record<string, string> | null {
  try {
    const tokenPath = getTokenPath();
    if (!existsSync(tokenPath)) {
      return null;
    }

    const content = readFileSync(tokenPath, "utf-8");
    const decrypted = decryptToken(content);
    if (decrypted) {
      return JSON.parse(decrypted) as Record<string, string>;
    }

    return JSON.parse(content) as Record<string, string>;
  } catch {
    return null;
  }
}

export function deleteEncryptedTokens(): void {
  try {
    const tokenPath = getTokenPath();
    if (existsSync(tokenPath)) {
      writeFileSync(tokenPath, "", "utf-8");
    }
  } catch {
  }
}
