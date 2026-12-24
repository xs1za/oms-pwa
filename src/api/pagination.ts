export type CursorPage<T> = {
  items: T[];
  nextCursor: string | null;
};

export function readNextCursor(headers: Headers): string | null {
  const cursor = headers.get("X-Next-Cursor");
  return cursor && cursor.length > 0 ? cursor : null;
}

export function resetCursorForFilterChange(): null {
  return null;
}
