import { join } from "node:path";
import { existsSync, readdirSync, createWriteStream } from "node:fs";
import { mkdir, readdir, unlink, stat } from "node:fs/promises";
import type { LogEntry, StructuredLogEntry, LogRotatorOptions } from "@shared/logger";

export { type LogRotatorOptions };

export class LogRotator {
  private options: LogRotatorOptions;
  private currentSize: number = 0;
  private currentDate: string = "";
  private writeStream: import("node:fs").WriteStream | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(options?: Partial<LogRotatorOptions>) {
    const appData = process.env.APPDATA || "";
    this.options = {
      maxSizeBytes: options?.maxSizeBytes ?? 10 * 1024 * 1024,
      maxFiles: options?.maxFiles ?? 5,
      logDir: options?.logDir || join(appData, "OpenNOW", "logs"),
    };
    this.currentDate = this.todayDate();
  }

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    const { logDir } = this.options;
    try {
      await mkdir(logDir, { recursive: true });
      await this.rotateIfNeeded(true);
    } catch {
      console.error("[LogRotator] Failed to initialize log directory");
    }
  }

  async write(entry: LogEntry | StructuredLogEntry): Promise<void> {
    if (this.initPromise) {
      await this.initPromise;
    }
    if (!this.writeStream) return;

    const line = JSON.stringify(entry) + "\n";
    const lineBytes = Buffer.byteLength(line);

    if (this.currentDate !== this.todayDate()) {
      this.currentDate = this.todayDate();
      await this.rotateIfNeeded();
    }

    if (this.currentSize + lineBytes > this.options.maxSizeBytes) {
      await this.rotateIfNeeded();
    }

    try {
      this.writeStream.write(line);
      this.currentSize += lineBytes;
    } catch {
      console.error("[LogRotator] Write failed");
    }
  }

  private todayDate(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  private async rotateIfNeeded(initial = false): Promise<void> {
    this.closeStream();
    const { logDir, maxFiles } = this.options;
    const basePath = join(logDir, `opennow-${this.currentDate}`);

    let index = 0;
    let targetPath = `${basePath}.log`;
    while (existsSync(targetPath)) {
      index++;
      targetPath = `${basePath}.${index}.log`;
    }

    this.writeStream = createWriteStream(targetPath, { flags: "a" });
    this.currentSize = 0;

    if (this.writeStream) {
      try {
        const st = await stat(targetPath);
        this.currentSize = st.size;
      } catch {
        this.currentSize = 0;
      }
    }

    if (!initial) {
      await this.cleanOldLogs(maxFiles);
    }
  }

  private async cleanOldLogs(maxFiles: number): Promise<void> {
    try {
      const files = await readdir(this.options.logDir);
      const logFiles = files
        .filter((f) => f.startsWith("opennow-") && f.endsWith(".log"))
        .sort()
        .reverse();
      if (logFiles.length > maxFiles) {
        for (const oldFile of logFiles.slice(maxFiles)) {
          try {
            await unlink(join(this.options.logDir, oldFile));
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }
  }

  closeStream(): void {
    if (this.writeStream) {
      try {
        this.writeStream.end();
      } catch {
        // ignore
      }
      this.writeStream = null;
    }
  }

  getLogDir(): string {
    return this.options.logDir;
  }

  getLogFiles(): string[] {
    try {
      return readdirSync(this.options.logDir)
        .filter((f) => f.startsWith("opennow-") && f.endsWith(".log"))
        .sort()
        .reverse();
    } catch {
      return [];
    }
  }
}

let globalLogRotator: LogRotator | null = null;

export async function initFileLogging(options?: Partial<LogRotatorOptions>): Promise<LogRotator> {
  if (!globalLogRotator) {
    globalLogRotator = new LogRotator(options);
    await globalLogRotator.init();
  }
  return globalLogRotator;
}

export function getLogRotator(): LogRotator | null {
  return globalLogRotator;
}

export function setLogRotator(rotator: LogRotator | null): void {
  globalLogRotator = rotator;
}
