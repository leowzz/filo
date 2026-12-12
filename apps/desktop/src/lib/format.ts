// Module-level cached Intl formatters — never construct per-row during render.
const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dateOnlyFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeOnlyFormatter = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const numberFormatter = new Intl.NumberFormat("zh-CN");

const relativeTimeFormatter = new Intl.RelativeTimeFormat("zh-CN", {
  numeric: "auto",
});

const BINARY_UNITS = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"] as const;
const STANDARD_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

export type FormatBytesOptions = {
  /** When true, label units with IEC suffixes (KiB/MiB/GiB) instead of KB/MB/GB. */
  binary?: boolean;
  /** Decimal digits for values >= 1024 B. Defaults to 1. */
  decimals?: number;
};

export function formatBytes(
  bytes: number | null | undefined,
  options: FormatBytesOptions = {},
): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return "—";
  }
  const safe = Math.max(0, bytes);
  const units = options.binary ? BINARY_UNITS : STANDARD_UNITS;
  if (safe < 1024) {
    return `${Math.round(safe)} B`;
  }
  const decimals = options.decimals ?? 1;
  const exponent = Math.min(
    Math.floor(Math.log(safe) / Math.log(1024)),
    units.length - 1,
  );
  const value = safe / 1024 ** exponent;
  const formatted =
    exponent === 0
      ? String(Math.round(value))
      : value >= 100
        ? value.toFixed(0)
        : value.toFixed(decimals);
  return `${formatted} ${units[exponent]}`;
}

export function formatSpeed(
  bytesPerSecond: number | null | undefined,
  options?: FormatBytesOptions,
): string {
  if (
    bytesPerSecond === null ||
    bytesPerSecond === undefined ||
    !Number.isFinite(bytesPerSecond) ||
    bytesPerSecond < 0
  ) {
    return "—";
  }
  return `${formatBytes(Math.round(bytesPerSecond), options)}/s`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (
    seconds === null ||
    seconds === undefined ||
    !Number.isFinite(seconds) ||
    seconds < 0
  ) {
    return "—";
  }
  if (seconds < 1) return "< 1 秒";
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours} 小时 ${minutes} 分` : `${hours} 小时`;
  }
  if (minutes > 0) {
    return secs > 0 ? `${minutes} 分 ${secs} 秒` : `${minutes} 分`;
  }
  return `${secs} 秒`;
}

function toValidDate(
  input: string | number | Date | null | undefined,
): Date | null {
  if (input === null || input === undefined || input === "") return null;
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(
  input: string | number | Date | null | undefined,
): string {
  const date = toValidDate(input);
  return date ? dateTimeFormatter.format(date) : "—";
}

export function formatDate(
  input: string | number | Date | null | undefined,
): string {
  const date = toValidDate(input);
  return date ? dateOnlyFormatter.format(date) : "—";
}

export function formatTime(
  input: string | number | Date | null | undefined,
): string {
  const date = toValidDate(input);
  return date ? timeOnlyFormatter.format(date) : "—";
}

export function formatRelativeTime(
  input: string | number | Date | null | undefined,
  nowMs: number = Date.now(),
): string {
  const date = toValidDate(input);
  if (!date) return "—";
  const diffSeconds = Math.round((date.getTime() - nowMs) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 45) return diffSeconds <= 0 ? "刚刚" : "即将";
  if (abs < 3600) {
    return relativeTimeFormatter.format(Math.round(diffSeconds / 60), "minute");
  }
  if (abs < 86_400) {
    return relativeTimeFormatter.format(Math.round(diffSeconds / 3600), "hour");
  }
  if (abs < 86_400 * 30) {
    return relativeTimeFormatter.format(Math.round(diffSeconds / 86_400), "day");
  }
  if (abs < 86_400 * 365) {
    return relativeTimeFormatter.format(
      Math.round(diffSeconds / (86_400 * 30)),
      "month",
    );
  }
  return relativeTimeFormatter.format(
    Math.round(diffSeconds / (86_400 * 365)),
    "year",
  );
}

export function formatCount(count: number, unit?: string): string {
  const safe = Number.isFinite(count) ? count : 0;
  const formatted = numberFormatter.format(safe);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function normalizeDisplayPath(path: string): string {
  if (!path) return "";
  const isWindowsDrive = /^[A-Za-z]:[\\/]/.test(path);
  const isUnc = path.startsWith("\\\\");
  if (isWindowsDrive || isUnc) {
    const normalized = path.replace(/[\\/]+/g, "\\");
    if (isWindowsDrive && normalized.length === 3) return normalized;
    return normalized.replace(/\\+$/, "");
  }
  const isRooted = path.startsWith("/");
  const cleaned = path
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned) return isRooted ? "/" : "";
  return isRooted ? `/${cleaned}` : cleaned;
}

export function parentPath(path: string): string {
  const cleaned = path
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned) return "";
  const idx = cleaned.lastIndexOf("/");
  return idx <= 0 ? "" : cleaned.slice(0, idx);
}

export function joinPath(...segments: string[]): string {
  const parts: string[] = [];
  for (const segment of segments) {
    const trimmed = segment
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");
    if (!trimmed) continue;
    for (const part of trimmed.split("/")) {
      if (part && part !== ".") parts.push(part);
    }
  }
  return parts.join("/");
}

export function baseName(path: string): string {
  const cleaned = path
    .replace(/\\/g, "/")
    .replace(/\/+$/g, "");
  if (!cleaned) return "";
  const idx = cleaned.lastIndexOf("/");
  return idx < 0 ? cleaned : cleaned.slice(idx + 1);
}

export function fileExtension(name: string): string {
  const leaf = baseName(name);
  const dot = leaf.lastIndexOf(".");
  // Leading dot alone (e.g. ".gitignore", ".env") is not an extension.
  if (dot <= 0 || dot === leaf.length - 1) return "";
  return leaf.slice(dot + 1).toLowerCase();
}
