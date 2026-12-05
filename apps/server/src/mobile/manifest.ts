import type { LibraryIndexService } from "../library/index.js";
import { frozenResource } from "./media-cache.js";

export async function describeResource(library: LibraryIndexService, trackId: string) {
  const resource = await frozenResource(library, trackId);
  try { return { contentRevision: resource.contentRevision, sha256: resource.sha256, sizeBytes: resource.size, mimeType: resource.mimeType }; }
  finally { resource.release(); }
}
