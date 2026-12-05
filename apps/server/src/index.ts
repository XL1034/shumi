import Fastify from "fastify";
import { DEFAULT_PORT } from "@shumi/shared";
import { createLibraryIndexService } from "./library/index.js";
import {
  createAuthContext,
  parseLegacyAuthConfig,
  registerCookiePlugin,
} from "./server/auth.js";
import { getConfiguredMusicRoots } from "./server/music-library.js";
import { registerWebUi } from "./server/web-ui.js";
import { registerAuthRoutes } from "./server/routes/auth.js";
import { registerCollectionRoutes } from "./server/routes/collections.js";
import { registerPlaybackRoutes } from "./server/routes/playback.js";
import { registerContentRoutes } from "./server/routes/content.js";
import { registerMediaRoutes } from "./server/routes/media.js";
import { registerSettingsRoutes } from "./server/routes/settings.js";
import { registerShareRoutes } from "./server/routes/shares.js";
import { registerAdminRoutes } from "./server/routes/admin.js";
import { registerSecurityHeaders } from "./server/security-headers.js";
import { registerMobileRoutes } from "./mobile/routes.js";
import type { StartedServer, StartServerOptions } from "./server/types.js";

const LEGACY_AUTH_CONFIG_KEY = "auth_config";
const LEGACY_MIGRATED_ADMIN_USERNAME = "admin";

export async function startServer(options: StartServerOptions = {}): Promise<StartedServer> {
  const host = options.host ?? "0.0.0.0";
  const port = options.port ?? DEFAULT_PORT;
  const libraryIndex = await createLibraryIndexService();
  libraryIndex.initializeMusicRoots(getConfiguredMusicRoots());

  const legacyAuthConfig = parseLegacyAuthConfig(
    libraryIndex.getAppStateValue(LEGACY_AUTH_CONFIG_KEY),
  );

  if (libraryIndex.getUserCount() === 0 && legacyAuthConfig !== null) {
    const migratedUser = libraryIndex.createUser(
      LEGACY_MIGRATED_ADMIN_USERNAME,
      legacyAuthConfig.passwordHash,
      legacyAuthConfig.salt,
      true,
    );
    libraryIndex.assignUnownedDataToUser(migratedUser.id);
    libraryIndex.setAppStateValue(LEGACY_AUTH_CONFIG_KEY, "");
  }

  const app = Fastify({
    logger: false,
    bodyLimit: 20 * 1024 * 1024,
  });

  // A disconnected socket can outlive its async route handler. Drain the handlers
  // before plugin cleanup and SQLite shutdown.
  const handlers = new Set<Promise<unknown>>();
  app.addHook("onRoute", route => {
    const original = route.handler;
    route.handler = function (request, reply) {
      const result = original.call(this, request, reply);
      if (result instanceof Promise) {
        handlers.add(result);
        void result.finally(() => handlers.delete(result)).catch(() => {});
      }
      return result;
    };
  });
  app.addHook("preClose", async () => {
    libraryIndex.stopRescan();
    await Promise.allSettled(handlers);
  });
  app.addHook("onClose", async () => libraryIndex.close());
  app.setErrorHandler((error: NodeJS.ErrnoException, _request, reply) => {
    if (error.syscall) {
      console.error("Filesystem request failed", error);
      return reply.code(500).send({ error: "Filesystem request failed" });
    }
    return reply.send(error);
  });

  await registerCookiePlugin(app);

  registerSecurityHeaders(app, libraryIndex);

  const auth = createAuthContext(libraryIndex);
  auth.registerAuthGuard(app);

  registerAuthRoutes({ app, libraryIndex, auth });
  registerSettingsRoutes({ app, libraryIndex, auth });
  registerAdminRoutes({ app, libraryIndex, auth });
  registerPlaybackRoutes({ app, libraryIndex, auth });
  registerContentRoutes({ app, libraryIndex, auth });
  registerMediaRoutes({ app, libraryIndex, auth });
  registerCollectionRoutes({ app, libraryIndex, auth });
  registerShareRoutes({ app, libraryIndex, auth });
  registerMobileRoutes({ app, libraryIndex, auth });

  await registerWebUi(app, libraryIndex);

  await app.listen({
    host,
    port,
  });

  const roots = libraryIndex.getMusicRoots();
  libraryIndex.startBackgroundScan(roots.map((root) => root.path));

  let stopping: Promise<void> | undefined;
  return { host, port, close() {
    if (!stopping) {
      // Allow ordinary responses to finish; long audio streams must not hold shutdown.
      const interruptStreams = setTimeout(() => app.server.closeAllConnections(), 750);
      stopping = app.close().finally(() => clearTimeout(interruptStreams));
    }
    return stopping;
  } };
}
