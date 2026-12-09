/** Detects SQLite uniqueness violations so routes can report a stable 409 response. */
export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Error && /unique constraint failed/i.test(error.message);
}
