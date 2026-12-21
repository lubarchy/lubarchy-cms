export function getPreviewSecret(): string {
  const configured = process.env.BETTER_AUTH_SECRET;
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET (min 16 chars) is required in production");
  }
  return "dev-preview-secret-change-in-production-32ch";
}
