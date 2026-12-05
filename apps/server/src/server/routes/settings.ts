/**
 * Маршруты пользовательских и серверных настроек.
 * Чтение и обновление предпочтений пользователя, настроек сервера, чейнджлог.
 */

import { readFile } from "node:fs/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { LibraryActionResponse, ServerSettingsResponse } from "@shumi/shared";
import type { LibraryIndexService } from "../../library/index.js";
import type { AuthContext } from "../auth.js";
import { resolveChangelogPath } from "../web-ui.js";
import { getServerSettings, setServerSettings } from "../settings.js";
import type { UpdateUserSettingsRequest, UserSettingsResponse } from "../types.js";
import type { UpdateServerSettingsRequest } from "@shumi/shared";

interface RegisterSettingsRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

export function registerSettingsRoutes({
  app,
  libraryIndex,
  auth,
}: RegisterSettingsRoutesOptions): void {
  // Healthcheck — не требует аутентификации
  app.get("/api/health", async () => ({ name: "shumi", ok: true }));

  // Содержимое CHANGELOG.md для страницы «О приложении»
  app.get("/api/about/changelog", async (_request, reply): Promise<string | { error: string }> => {
    const changelogPath = await resolveChangelogPath();

    if (changelogPath === null) {
      reply.code(404);
      return { error: "CHANGELOG.md not found" };
    }

    reply.type("text/plain; charset=utf-8");
    return readFile(changelogPath, "utf8");
  });

  // --- Пользовательские настройки ---

  app.get("/api/settings/user", async (request): Promise<UserSettingsResponse> => {
    const user = auth.getAuthenticatedUser(request)!;
    return libraryIndex.getUserSettings(user.id);
  });

  app.put(
    "/api/settings/user",
    async (
      request: FastifyRequest<{ Body: UpdateUserSettingsRequest }>,
    ): Promise<UserSettingsResponse> => {
      const user = auth.getAuthenticatedUser(request)!;
      const currentSettings = libraryIndex.getUserSettings(user.id);

      return libraryIndex.setUserSettings(user.id, {
        playbackTitleTemplate: request.body?.playbackTitleTemplate ?? currentSettings.playbackTitleTemplate,
        showNowPlayingInQueue: request.body?.showNowPlayingInQueue ?? currentSettings.showNowPlayingInQueue,
        showEncodingIssueIndicators:
          request.body?.showEncodingIssueIndicators ?? currentSettings.showEncodingIssueIndicators,
        persistFolderTreeState: request.body?.persistFolderTreeState ?? currentSettings.persistFolderTreeState,
        browserSelectedFolderPath: request.body?.browserSelectedFolderPath ?? currentSettings.browserSelectedFolderPath,
        browserExpandedPaths: request.body?.browserExpandedPaths ?? currentSettings.browserExpandedPaths,
        folderCoverSelections: request.body?.folderCoverSelections ?? currentSettings.folderCoverSelections,
        activeThemeId: request.body?.activeThemeId ?? currentSettings.activeThemeId,
        showRemainingTime: request.body?.showRemainingTime ?? currentSettings.showRemainingTime,
        showListeningCelebration:
          request.body?.showListeningCelebration ?? currentSettings.showListeningCelebration,
        leftPanelWidth: request.body?.leftPanelWidth ?? currentSettings.leftPanelWidth,
        queuePanelWidth: request.body?.queuePanelWidth ?? currentSettings.queuePanelWidth,
        searchHistory: request.body?.searchHistory ?? currentSettings.searchHistory,
        lastRoute: request.body?.lastRoute ?? currentSettings.lastRoute,
      });
    },
  );

  // --- Серверные настройки (только для администраторов) ---

  app.get("/api/settings/server", async (request): Promise<ServerSettingsResponse> => {
    auth.getAuthenticatedUser(request);
    return getServerSettings(libraryIndex);
  });

  app.put(
    "/api/settings/server",
    async (
      request: FastifyRequest<{ Body: UpdateServerSettingsRequest }>,
      reply,
    ): Promise<ServerSettingsResponse | { error: string }> => {
      if (auth.requireAdmin(request, reply) === null) {
        return reply as never;
      }
      return setServerSettings(libraryIndex, request.body ?? {});
    },
  );
}
