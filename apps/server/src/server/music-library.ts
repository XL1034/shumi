/**
 * Утилиты работы с музыкальной библиотекой на уровне файловой системы.
 * Резолвинг путей, построение дерева папок, проверка доступности корней.
 */

import { access, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import type {
  FolderNode,
  FolderTracksResponse,
  FolderTreeResponse,
  MusicRoot,
  MusicRootsResponse,
} from "@shumi/shared";
import { fileURLToPath } from "node:url";
import { FolderUnavailableError, allowedPath, AUDIO_EXTENSIONS, isInsideRoot, readMediaDirectory } from "../library/media-files.js";
export { isInsideRoot } from "../library/media-files.js";
import { readTrackMetadata } from "../library/track-metadata.js";
import type { LibraryIndexService } from "../library/index.js";

const demoFolder = fileURLToPath(new URL("../../../../assets/demo", import.meta.url));

async function demoFiles(): Promise<string[]> {
  const entries = await readdir(demoFolder, { withFileTypes: true });
  return entries.filter(entry => entry.isFile() && extname(entry.name) === ".mp3")
    .map(entry => entry.name).sort();
}

export function playbackRoots(path: string, library: LibraryIndexService): string[] {
  return dirname(path) === demoFolder ? [demoFolder] : library.getMusicRoots().map(root => root.path);
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function getConfiguredMusicRoots(): string[] {
  const configured = process.env.SHUMI_MUSIC_ROOTS?.split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

  if (configured !== undefined && configured.length > 0) {
    return configured;
  }

  return [resolve(homedir(), "Music")];
}

export async function resolveAvailableRoots(candidates: string[]): Promise<string[]> {
  const resolved: string[] = [];

  for (const candidate of candidates) {
    if (await pathExists(candidate)) {
      resolved.push(candidate);
    }
  }

  return resolved;
}

export async function resolveMusicRoots(libraryIndex: LibraryIndexService): Promise<MusicRoot[]> {
  const configuredRoots = libraryIndex.getMusicRoots();
  const availablePaths = await resolveAvailableRoots(
    configuredRoots.map((root) => root.path),
  );
  const availablePathSet = new Set(availablePaths);

  return configuredRoots.filter((root) => availablePathSet.has(root.path));
}

export async function resolveFolderPath(path: string, library: LibraryIndexService): Promise<string | null> {
  const roots = library.getMusicRoots().map(root => root.path);
  const canonical = await allowedPath(path, roots, "folder");
  if (!canonical || !(await stat(canonical).catch(() => null))?.isDirectory()) return null;
  // Preserve the configured spelling used as a database key for a symlinked root.
  return roots.some(root => isInsideRoot(path, root)) ? resolve(path) : canonical;
}

export async function readFolderTree(path: string, displayName?: string, onAudio?: () => void, root = path, onUnavailable?: () => void): Promise<FolderNode> {
  const node: FolderNode = {
    name: displayName ?? (basename(path) || path),
    path,
    children: [],
    hasChildren: false,
    truncated: false,
  };

  let entries: Awaited<ReturnType<typeof readMediaDirectory>>;
  try {
    entries = await readMediaDirectory(path, [root]);
  } catch (error) {
    if (!(error instanceof FolderUnavailableError)) throw error;
    onUnavailable?.();
    return { ...node, unavailable: true };
  }

  if (onAudio && entries.some(entry => entry.isFile() && AUDIO_EXTENSIONS.has(extname(entry.name).toLowerCase()))) {
    onAudio();
  }

  const directories = entries
    .filter((entry) => entry.isDirectory())
    .sort((left, right) => left.name.localeCompare(right.name, "en"));

  node.hasChildren = directories.length > 0;
  node.children = await Promise.all(
    directories.map(async (directory) => readFolderTree(join(path, directory.name), undefined, onAudio, root, onUnavailable)),
  );

  return node;
}

export async function getFolderTreeResponse(
  libraryIndex: LibraryIndexService,
): Promise<FolderTreeResponse> {
  const configured = libraryIndex.getMusicRoots();
  let unavailable = false;
  let hasAudio = false;
  const roots = await Promise.all(configured.map(root =>
    readFolderTree(root.path, root.label, () => { hasAudio = true; }, root.path, () => { unavailable = true; }),
  ));
  if (!hasAudio && !unavailable && await pathExists(demoFolder) && (await demoFiles()).length) {
    roots.unshift(await readFolderTree(demoFolder, "Демо Shumi"));
  }
  return { roots };
}

export async function getMusicRootsResponse(
  libraryIndex: LibraryIndexService,
): Promise<MusicRootsResponse> {
  return {
    roots: await resolveMusicRoots(libraryIndex),
  };
}

export async function getFolderTracksResponse(
  folderPath: string,
  libraryIndex: LibraryIndexService,
  recursive = false,
  indexedOnly = false,
): Promise<FolderTracksResponse | null> {
  if (folderPath === demoFolder && await pathExists(demoFolder)) {
    const files = await demoFiles();
    return { folderPath, tracks: await Promise.all(files.map(name => readTrackMetadata(join(folderPath, name), name, [demoFolder]))) };
  }
  const resolvedFolderPath = await resolveFolderPath(folderPath, libraryIndex);

  if (resolvedFolderPath === null) {
    return null;
  }

  const unavailable: string[] = [];
  const tracks = recursive
    ? await libraryIndex.ensureFolderTreeIndexed(resolvedFolderPath, unavailable)
    : indexedOnly
      ? libraryIndex.getIndexedTracksByFolder(resolvedFolderPath)
      : await libraryIndex.ensureFolderIndexed(resolvedFolderPath);
  return {
    folderPath: resolvedFolderPath,
    tracks,
    ...(unavailable.length ? { unavailableFolders: unavailable } : {}),
  };
}
