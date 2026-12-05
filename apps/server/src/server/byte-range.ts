// undefined: ignore malformed or unsupported ranges; null: valid but unsatisfiable.
export function singleByteRange(header: string, size: number): { start: number; end: number } | null | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return undefined;
  const length = BigInt(size);
  if (!match[1]) {
    const suffix = BigInt(match[2]!);
    if (!suffix) return null;
    if (!size) return undefined;
    return { start: suffix >= length ? 0 : Number(length - suffix), end: size - 1 };
  }
  const start = BigInt(match[1]);
  const end = match[2] ? BigInt(match[2]) : null;
  if (end !== null && end < start) return undefined;
  if (start >= length) return null;
  return { start: Number(start), end: end !== null && end < length ? Number(end) : size - 1 };
}
