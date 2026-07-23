// _shared/telemetry/logger.ts
// Structured JSON logger. Every line is one JSON object so Supabase log
// explorer + Logflare queries stay uniform across services.

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LoggerContext {
  service: string;
  run_id?: string;
  user_id?: string;
  [k: string]: unknown;
}

export class Logger {
  constructor(private readonly ctx: LoggerContext) {}

  private emit(level: LogLevel, stage: string, data?: Record<string, unknown>) {
    const line = {
      ts: new Date().toISOString(),
      level,
      stage,
      ...this.ctx,
      ...(data ?? {}),
    };
    const out = JSON.stringify(line);
    if (level === "error") console.error(out);
    else if (level === "warn") console.warn(out);
    else console.log(out);
  }

  debug(stage: string, data?: Record<string, unknown>) { this.emit("debug", stage, data); }
  info(stage: string, data?: Record<string, unknown>)  { this.emit("info", stage, data); }
  warn(stage: string, data?: Record<string, unknown>)  { this.emit("warn", stage, data); }
  error(stage: string, data?: Record<string, unknown>) { this.emit("error", stage, data); }

  /** Fork a child logger with additional context bound. */
  child(extra: Record<string, unknown>): Logger {
    return new Logger({ ...this.ctx, ...extra });
  }
}

/**
 * Convenience factory. `service` should match the deployable name so log
 * queries by service group cleanly.
 */
export function createLogger(service: string, extra: Record<string, unknown> = {}): Logger {
  return new Logger({ service, run_id: crypto.randomUUID(), ...extra });
}
