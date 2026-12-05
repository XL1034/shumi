export function artworkUrl(trackPath: string): string {
  return `/api/artwork/file?path=${encodeURIComponent(trackPath)}`;
}
