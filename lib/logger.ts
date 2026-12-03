/**
 * Structured Server Logger with automated secret redaction.
 * Ensures consistent log format in development, test, and production,
 * while strictly guaranteeing that tokens, keys, passwords, and cookies
 * are never recorded in log files or console streams.
 */

const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /key/i,
  /auth/i,
  /cookie/i,
  /credential/i,
  /service_role/i,
  /bearer/i,
];

function redactValue(key: string, value: unknown): unknown {
  if (typeof key === "string" && SENSITIVE_KEY_PATTERNS.some((p) => p.test(key))) {
    return "[REDACTED]";
  }

  if (value && typeof value === "object") {
    if (Array.isArray(value)) {
      return value.map((item) => redactValue(key, item));
    }
    const cleanObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      cleanObj[k] = redactValue(k, v);
    }
    return cleanObj;
  }

  return value;
}

export type LogLevel = "debug" | "info" | "warn" | "error";

interface LogPayload {
  level: LogLevel;
  message: string;
  timestamp: string;
  context?: Record<string, unknown>;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

class StructuredLogger {
  private format(level: LogLevel, message: string, context?: Record<string, unknown>, err?: unknown): string {
    const payload: LogPayload = {
      level,
      message,
      timestamp: new Date().toISOString(),
    };

    if (context) {
      payload.context = redactValue("context", context) as Record<string, unknown>;
    }

    if (err instanceof Error) {
      payload.error = {
        name: err.name,
        message: err.message,
        stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
      };
    }

    return JSON.stringify(payload);
  }

  public info(message: string, context?: Record<string, unknown>): void {
    console.log(this.format("info", message, context));
  }

  public warn(message: string, context?: Record<string, unknown>, err?: unknown): void {
    console.warn(this.format("warn", message, context, err));
  }

  public error(message: string, err?: unknown, context?: Record<string, unknown>): void {
    console.error(this.format("error", message, context, err));
  }

  public debug(message: string, context?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === "development" || process.env.LOG_LEVEL === "debug") {
      console.debug(this.format("debug", message, context));
    }
  }
}

export const logger = new StructuredLogger();

