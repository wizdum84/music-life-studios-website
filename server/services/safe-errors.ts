/** Never expose upstream exception text to customers in production. */
export function publicServerError(error: unknown, fallback: string): string {
  if (process.env.NODE_ENV === "production") return fallback;
  return error instanceof Error && error.message ? error.message : fallback;
}
