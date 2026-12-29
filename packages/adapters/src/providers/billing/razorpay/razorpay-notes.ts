function readNoteString(notes: unknown, key: string): string | undefined {
  if (!notes || typeof notes !== "object" || Array.isArray(notes)) return undefined;
  const value = (notes as Record<string, unknown>)[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

export { readNoteString };
