export type ClassValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | ClassValue[]
  | Record<string, boolean | null | undefined>;

function appendClass(out: string[], value: ClassValue): void {
  if (!value && value !== 0) return;
  if (typeof value === "string" || typeof value === "number") {
    const trimmed = String(value).trim();
    if (trimmed) out.push(trimmed);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      appendClass(out, item);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [key, enabled] of Object.entries(value)) {
      if (enabled) out.push(key);
    }
  }
}

export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];
  for (const input of inputs) {
    appendClass(out, input);
  }
  return out.join(" ");
}
