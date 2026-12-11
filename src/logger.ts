/**
 * Minimal structured logger. Logs go to stdout/stderr so Docker and
 * `docker compose logs` pick them up without any extra setup.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVELS: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export class Logger {
  private readonly level: number;

  constructor(level: LogLevel = "info") {
    this.level = LEVELS[level];
  }

  private write(level: LogLevel, message: string, meta?: unknown): void {
    if (LEVELS[level] < this.level) return;
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      msg: message,
      ...(meta !== undefined ? { meta } : {}),
    });
    if (level === "error" || level === "warn") {
      console.error(line);
    } else {
      console.log(line);
    }
  }

  debug(message: string, meta?: unknown): void {
    this.write("debug", message, meta);
  }

  info(message: string, meta?: unknown): void {
    this.write("info", message, meta);
  }

  warn(message: string, meta?: unknown): void {
    this.write("warn", message, meta);
  }

  error(message: string, meta?: unknown): void {
    this.write("error", message, meta);
  }
}
