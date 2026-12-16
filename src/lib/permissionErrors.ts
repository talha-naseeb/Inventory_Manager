export function extractErrorMessage(error: unknown, fallback = "Operation failed."): string {
  if (error instanceof Error) return error.message || fallback;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message || fallback;
  }
  return fallback;
}

export function isPermissionLimitError(error: unknown): boolean {
  if (error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "PERMISSION_LIMIT") {
    return true;
  }
  const msg = extractErrorMessage(error, "");
  return /\[PERMISSION_LIMIT\]/i.test(msg);
}

export function formatIpcError(error: unknown, fallback = "Operation failed."): string {
  const raw = extractErrorMessage(error, fallback);
  const cleaned = raw
    .replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*|SecurityError:\s*)?/i, "")
    .replace(/\[PERMISSION_LIMIT\]\s*/i, "")
    .trim();
  return cleaned || fallback;
}
