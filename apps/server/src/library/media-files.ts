import { constants } from "node:fs";
import { open, readdir, realpath, stat, type FileHandle } from "node:fs/promises";
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { parseStream } from "music-metadata";
import { getDataDirectory } from "./defaults.js";

export const AUDIO_EXTENSIONS = new Set([".aac", ".flac", ".m4a", ".mp3", ".ogg", ".opus", ".wav"]);
export const ARTWORK_FILE_NAMES = ["cover.jpg", "cover.jpeg", "cover.png", "folder.jpg", "folder.jpeg", "folder.png", "front.jpg", "front.jpeg", "front.png"];

export function isInsideRoot(path: string, root: string): boolean {
  const part = relative(root, path);
  return part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part);
}

export async function allowedPath(path: string, roots: string[], kind: "audio" | "cover" | "folder" | "cue") {
  if (typeof path !== "string" || !isAbsolute(path)) return null;
  try {
    const canonical = await realpath(path);
    const privateDir = await realpath(getDataDirectory()).catch(() => resolve(getDataDirectory()));
    if (isInsideRoot(canonical, privateDir)) return null;
    if (kind === "audio" && !AUDIO_EXTENSIONS.has(extname(canonical).toLowerCase())) return null;
    if (kind === "cover" && (!ARTWORK_FILE_NAMES.includes(basename(path)) || !/\.(jpeg|jpg|png)$/i.test(canonical))) return null;
    if (kind === "cue" && extname(canonical).toLowerCase() !== ".cue") return null;
    for (const root of roots) {
      const actualRoot = await realpath(root).catch(() => null);
      if (actualRoot && isInsideRoot(canonical, actualRoot)) return canonical;
    }
  } catch { /* Missing or inaccessible. */ }
  return null;
}

export async function openMedia(path: string, roots: string[], kind: "audio" | "cover" | "cue" | "folder" = "audio") {
  const canonical = await allowedPath(path, roots, kind);
  if (!canonical) return null;
  let handle: FileHandle | undefined;
  try {
    handle = await open(canonical, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const opened = await handle.stat({ bigint: true });
    const current = await stat(canonical, { bigint: true });
    const target = process.platform === "linux" ? await realpath(`/proc/self/fd/${handle.fd}`) : await realpath(canonical);
    const expectedType = kind === "folder" ? opened.isDirectory() : opened.isFile();
    if (expectedType && current.dev === opened.dev && current.ino === opened.ino && target === canonical) {
      return { handle, path: canonical };
    }
  } catch { /* Keep filesystem errors private. */ }
  await handle?.close();
  return null;
}

export async function readOpenedMetadata(handle: FileHandle, path: string) {
  const stream = handle.createReadStream({ autoClose: false });
  try {
    return await parseStream(stream, { path, size: (await handle.stat()).size }, { skipPostHeaders: true });
  } finally { stream.destroy(); }
}

export class FolderUnavailableError extends Error {
  constructor(message = "Folder unavailable") { super(message); }
}

export async function readMediaDirectory(path: string, roots: string[]) {
  const directory = await openMedia(path, roots, "folder");
  if (!directory) throw new FolderUnavailableError();
  try {
    const pinned = process.platform === "linux" ? `/proc/self/fd/${directory.handle.fd}` : directory.path;
    const entries = await readdir(pinned, { withFileTypes: true });
    const dataDir = await realpath(getDataDirectory()).catch(() => resolve(getDataDirectory()));
    return entries.filter(entry => resolve(directory.path, entry.name) !== dataDir);
  } catch {
    throw new FolderUnavailableError();
  } finally { await directory.handle.close(); }
}
