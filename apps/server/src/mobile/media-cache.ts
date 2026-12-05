import { readlinkSync, type BigIntStats } from "node:fs";
import { open, mkdtemp, mkdir, stat, rm, readdir, type FileHandle } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import type { LibraryIndexService } from "../library/index.js";
import { openMedia } from "../library/media-files.js";
import { MobileError } from "./repository.js";

interface Frozen { path: string; sha256: string; size: number; refs: number; touched: number }
export interface FrozenLease { path: string; sha256: string; size: number; release(): void }
function fingerprint(stat: BigIntStats) { return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":"); }
// A PID is only meaningful inside its namespace. Sandboxes may share /tmp with the host.
const namespace = (() => {
  if (process.platform !== "linux") return "global";
  try { return createHash("sha256").update(readlinkSync("/proc/self/ns/pid")).digest("hex").slice(0, 16); }
  catch { return randomUUID(); } // Without namespace proof, never sweep another process's cache.
})();
const prefix = `shumi-mobile-cache-${process.getuid?.() ?? "user"}-${namespace}-`;
let swept: Promise<void> | undefined;
async function cacheDirectory() {
  // Remove only this application's private temporary caches left by dead processes.
  swept ??= (async () => {
    for (const entry of await readdir(tmpdir(), { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
      const pid = Number(entry.name.slice(prefix.length).split("-")[0]);
      if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
      try { process.kill(pid, 0); } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") await rm(join(tmpdir(), entry.name), { recursive: true, force: true }).catch(() => {});
      }
    }
  })();
  await swept;
  return mkdtemp(join(tmpdir(), `${prefix}${process.pid}-`));
}

/** Bounded immutable bytes; stat identity only selects a cached SHA-256-verified snapshot. */
export class MediaCache {
  private readonly directory: Promise<string>;
  private readonly entries = new Map<string, Frozen>();
  private readonly building = new Map<string, { promise: Promise<Frozen>; consumers: number }>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private reserved = 0;
  private used = 0;
  private builds = 0;
  private hits = 0;
  private closed = false;
  constructor(readonly budget = 512 * 1024 * 1024) {
    if (!Number.isSafeInteger(budget) || budget <= 0) throw new Error("SHUMI_MEDIA_CACHE_BYTES must be a positive integer");
    this.directory = cacheDirectory();
  }
  stats() { return { bytes: this.used, reserved: this.reserved, entries: this.entries.size, builds: this.builds, hits: this.hits }; }
  async acquire(source: FileHandle): Promise<FrozenLease> {
    if (this.closed) throw new MobileError(503, "UNAVAILABLE", "Media cache is closing");
    const before = await source.stat({ bigint: true });
    if (!before.isFile()) throw new MobileError(404, "NOT_FOUND", "Source is not a regular file");
    if (before.size > BigInt(this.budget)) throw new MobileError(413, "MEDIA_CACHE_LIMIT", "Resource exceeds server media cache budget");
    const key = fingerprint(before);
    let entry = this.entries.get(key);
    if (entry) {
      entry.refs++;
      try { await stat(entry.path); }
      catch (error) {
        entry.refs--;
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        if (this.entries.get(key) === entry) { this.entries.delete(key); this.used -= entry.size; }
        return this.acquire(source);
      }
      entry.touched = Date.now(); this.hits++;
    }
    else {
      let task = this.building.get(key);
      if (task) { task.consumers++; this.hits++; }
      else {
        const consumers = { consumers: 1 };
        const promise = this.freeze(source, before, key, consumers);
        task = Object.assign(consumers, { promise });
        this.building.set(key, task);
        void promise.finally(() => this.building.delete(key)).catch(() => {});
      }
      entry = await task.promise;
    }
    const lease = entry;
    let released = false;
    return { path: lease.path, size: lease.size, sha256: lease.sha256, release: () => { if (!released) { released = true; lease.refs--; lease.touched = Date.now(); } } };
  }
  private async freeze(source: FileHandle, before: BigIntStats, key: string, task: { consumers: number }): Promise<Frozen> {
    if (this.running >= 2) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.running++;
    const size = Number(before.size);
    let reserved = false;
    let file: string | undefined;
    try {
      if (this.closed) throw new MobileError(503, "UNAVAILABLE", "Media cache is closing");
      while (this.used + this.reserved + size > this.budget) {
        const candidate = [...this.entries].filter(([, entry]) => entry.refs === 0).sort((a, b) => a[1].touched - b[1].touched)[0];
        if (!candidate) throw new MobileError(503, "MEDIA_CACHE_BUSY", "Media cache is busy; retry after current streams finish");
        this.entries.delete(candidate[0]); this.used -= candidate[1].size;
        await rm(candidate[1].path, { force: true });
      }
      this.reserved += size; reserved = true;
      const directory = await this.directory;
      await mkdir(directory, { recursive: true, mode: 0o700 });
      file = join(directory, createHash("sha256").update(key).digest("hex"));
      const frozen = await open(file, "wx", 0o600);
      const hash = createHash("sha256");
      let digest: string;
      try {
        const buffer = Buffer.alloc(256 * 1024);
        let position = 0;
        while (position < size) {
          const { bytesRead } = await source.read(buffer, 0, Math.min(buffer.length, size - position), position);
          if (!bytesRead) throw new MobileError(409, "CONTENT_CHANGED", "Source changed while being read");
          hash.update(buffer.subarray(0, bytesRead));
          let written = 0;
          while (written < bytesRead) written += (await frozen.write(buffer, written, bytesRead - written, position + written)).bytesWritten;
          position += bytesRead;
        }
        if (fingerprint(await source.stat({ bigint: true })) !== key) throw new MobileError(409, "CONTENT_CHANGED", "Source changed while being read");
        digest = hash.digest("hex");
      } finally { await frozen.close(); }
      const entry = { path: file, sha256: digest, size, refs: task.consumers, touched: Date.now() };
      this.entries.set(key, entry); this.used += size; this.builds++;
      file = undefined;
      return entry;
    } finally {
      try { if (file) await rm(file, { force: true }); }
      finally {
        if (reserved) this.reserved -= size;
        const next = this.waiting.shift();
        if (next) next(); else this.running--;
      }
    }
  }
  async close() {
    this.closed = true;
    await Promise.allSettled([...this.building.values()].map((task) => task.promise));
    await rm(await this.directory, { recursive: true, force: true });
    this.entries.clear(); this.used = 0;
  }
}
const caches = new WeakMap<LibraryIndexService, MediaCache>();
export function mediaCache(library: LibraryIndexService) {
  let cache = caches.get(library);
  if (!cache) { cache = new MediaCache(Number(process.env.SHUMI_MEDIA_CACHE_BYTES ?? 512 * 1024 * 1024)); caches.set(library, cache); }
  return cache;
}
export async function closeMediaCache(library: LibraryIndexService) { await caches.get(library)?.close(); caches.delete(library); }
export async function frozenResource(library: LibraryIndexService, id: string) {
  const path = library.mobile.resolve("track", id);
  const track = library.getTrackByPath(path);
  if (!track) throw new MobileError(404, "NOT_FOUND", "Track is no longer indexed");
  if (!library.mobile.track(track).supported) throw new MobileError(422, "UNSUPPORTED_TRACK", "Unsupported virtual track");
  const opened = await openMedia(path, library.getMusicRoots().map(root => root.path));
  if (!opened) throw new MobileError(404, "NOT_FOUND", "Source unavailable");
  const source = opened.handle;
  try {
    const lease = await mediaCache(library).acquire(source);
    const mimeType = ({ ".mp3": "audio/mpeg", ".flac": "audio/flac", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav" } as Record<string, string>)[extname(path).toLowerCase()] ?? "application/octet-stream";
    return { ...lease, mimeType, contentRevision: `sha256:${lease.sha256}` };
  } finally { await source.close(); }
}
