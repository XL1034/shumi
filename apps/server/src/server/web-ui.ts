/**
 * Раздача веб-интерфейса.
 * Ищет собранный SPA (index.html) по нескольким возможным путям,
 * регистрирует статические файлы и SPA-fallback (все не-API маршруты → index.html).
 */

import fastifyStatic from "@fastify/static";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME } from "@shumi/shared";
import type { FolderTrack } from "@shumi/shared";
import type { LibraryIndexService } from "../library/index.js";
import { getServerSettings } from "./settings.js";
import { pathExists } from "./music-library.js";

function resolveWebDistCandidates(): string[] {
  const moduleDir = dirname(fileURLToPath(import.meta.url));

  return [
    resolve(moduleDir, "../../web"),
    resolve(moduleDir, "../../../../dist/apps/web"),
    resolve(process.cwd(), "dist/apps/web"),
  ];
}

function resolveChangelogCandidates(): string[] {
  const moduleDir = dirname(fileURLToPath(import.meta.url));

  return [
    resolve(process.cwd(), "CHANGELOG.md"),
    resolve(moduleDir, "../../CHANGELOG.md"),
    resolve(moduleDir, "../../../CHANGELOG.md"),
    resolve(moduleDir, "../../../../CHANGELOG.md"),
  ];
}

export async function resolveChangelogPath(): Promise<string | null> {
  for (const candidate of resolveChangelogCandidates()) {
    if (await pathExists(candidate)) {
      return candidate;
    }
  }

  return null;
}

async function resolveWebEntryPoint(): Promise<string | null> {
  for (const webDistDir of resolveWebDistCandidates()) {
    const candidates = [
      join(webDistDir, "index.html"),
      join(webDistDir, "spa", "index.html"),
    ];

    for (const candidate of candidates) {
      if (await pathExists(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function getRequestOrigin(request: FastifyRequest): string {
  const forwardedProto = request.headers["x-forwarded-proto"];
  const proto = typeof forwardedProto === "string"
    ? forwardedProto.split(",", 1)[0]?.trim() || "http"
    : "http";

  return `${proto}://${request.headers.host ?? "localhost"}`;
}

function toTrackTitle(track: FolderTrack): string {
  return track.artist !== null && track.artist.length > 0
    ? `${track.artist} - ${track.title}`
    : track.title;
}

function injectOpenGraph(indexHtml: string, meta: {
  title: string;
  description: string;
  url: string;
  imageUrl?: string;
  audioUrl?: string;
}): string {
  const htmlWithoutStaticShareMeta = indexHtml
    .replace(/<title>[\s\S]*?<\/title>/i, "")
    .replace(/\s*<meta\s+(?:name|property)=["'](?:description|og:[^"']+|twitter:[^"']+)["'][^>]*>/gi, "");

  const tags = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}">`,
    `<meta property="og:type" content="${meta.audioUrl === undefined ? "website" : "music.song"}">`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}">`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}">`,
    `<meta property="og:url" content="${escapeHtml(meta.url)}">`,
    ...(meta.imageUrl === undefined ? [] : [
      `<meta property="og:image" content="${escapeHtml(meta.imageUrl)}">`,
      `<meta name="twitter:image" content="${escapeHtml(meta.imageUrl)}">`,
    ]),
    ...(meta.audioUrl === undefined ? [] : [
      `<meta property="og:audio" content="${escapeHtml(meta.audioUrl)}">`,
    ]),
    `<meta name="twitter:card" content="${meta.imageUrl === undefined ? "summary" : "summary_large_image"}">`,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}">`,
  ].join("\n    ");

  return htmlWithoutStaticShareMeta.replace("</head>", `    ${tags}\n  </head>`);
}

async function sendSpaWithOpenGraph(
  indexHtmlPath: string,
  reply: FastifyReply,
  meta: Parameters<typeof injectOpenGraph>[1],
): Promise<FastifyReply> {
  const indexHtml = await readFile(indexHtmlPath, "utf8");
  reply.type("text/html; charset=utf-8");
  reply.header("Cache-Control", "no-store");
  return reply.send(injectOpenGraph(indexHtml, meta));
}

export async function registerWebUi(app: FastifyInstance, libraryIndex: LibraryIndexService): Promise<void> {
  const indexHtmlPath = await resolveWebEntryPoint();

  app.get("/", async (_request: FastifyRequest, reply: FastifyReply) => {
    if (indexHtmlPath === null) {
      return {
        name: APP_NAME,
        message: "shumi server scaffold is running",
      };
    }

    return reply.sendFile("index.html");
  });

  if (indexHtmlPath === null) {
    app.get("/*", async (request, reply) => {
      if (request.url.startsWith("/api/")) {
        reply.code(404);
        return { error: "Not Found" };
      }

      reply.code(404);
      return { error: "Web UI build not found" };
    });
    return;
  }

  const entryPointRoot = dirname(indexHtmlPath);

  await app.register(fastifyStatic, {
    root: entryPointRoot,
    wildcard: false,
    serve: false,
  });

  app.get(
    "/s/t/:token",
    async (
      request: FastifyRequest<{ Params: { token: string } }>,
      reply: FastifyReply,
    ) => {
      const share = libraryIndex.getTrackShare(request.params.token);
      const origin = getRequestOrigin(request);

      if (share === null || share.revokedAt !== null || Date.parse(share.expiresAt) <= Date.now()) {
        return sendSpaWithOpenGraph(indexHtmlPath, reply, {
          title: getServerSettings(libraryIndex).appDisplayName,
          description: "Shared music link",
          url: `${origin}/s/t/${encodeURIComponent(request.params.token)}`,
        });
      }

      const track = libraryIndex.getTrackByPath(share.trackPath);
      const appDisplayName = getServerSettings(libraryIndex).appDisplayName;

      return sendSpaWithOpenGraph(indexHtmlPath, reply, {
        title: track === null ? appDisplayName : toTrackTitle(track),
        description: `Listen via ${appDisplayName}`,
        url: `${origin}/s/t/${encodeURIComponent(share.token)}`,
        imageUrl: `${origin}/api/public-shares/tracks/${encodeURIComponent(share.token)}/artwork`,
        audioUrl: `${origin}/api/public-shares/tracks/${encodeURIComponent(share.token)}/stream`,
      });
    },
  );

  app.get(
    "/s/c/:token",
    async (
      request: FastifyRequest<{ Params: { token: string } }>,
      reply: FastifyReply,
    ) => {
      const share = libraryIndex.getCollectionShare(request.params.token);
      const origin = getRequestOrigin(request);
      const appDisplayName = getServerSettings(libraryIndex).appDisplayName;

      if (
        share === null ||
        share.revokedAt !== null ||
        share.createdByUserId === null ||
        Date.parse(share.expiresAt) <= Date.now()
      ) {
        return sendSpaWithOpenGraph(indexHtmlPath, reply, {
          title: appDisplayName,
          description: "Shared music collection",
          url: `${origin}/s/c/${encodeURIComponent(request.params.token)}`,
        });
      }

      const collection = libraryIndex.getCollection(share.createdByUserId, share.collectionId);
      const firstTrackIndex = collection?.tracks[0] === undefined ? null : 0;

      return sendSpaWithOpenGraph(indexHtmlPath, reply, {
        title: collection?.name ?? appDisplayName,
        description: collection === null
          ? `Shared music collection via ${appDisplayName}`
          : `${collection.trackCount} tracks shared via ${appDisplayName}`,
        url: `${origin}/s/c/${encodeURIComponent(share.token)}`,
        imageUrl: firstTrackIndex === null
          ? undefined
          : `${origin}/api/public-shares/collections/${encodeURIComponent(share.token)}/tracks/${firstTrackIndex}/artwork`,
      });
    },
  );

  app.get(
    "/*",
    async (
      request: FastifyRequest<{ Params: { "*": string } }>,
      reply: FastifyReply,
    ) => {
      if (request.url.startsWith("/api/")) {
        reply.code(404);
        return { error: "Not Found" };
      }

      const requestedPath = request.params["*"];
      const safeRelativePath = requestedPath.replace(/^\/+/, "");
      const assetPath = join(entryPointRoot, safeRelativePath);
      const assetExists = safeRelativePath.length > 0 && (await pathExists(assetPath));

      if (assetExists) {
        return reply.sendFile(safeRelativePath);
      }

      return reply.sendFile("index.html");
    },
  );
}
