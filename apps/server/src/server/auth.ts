/**
 * Контекст аутентификации Fastify.
 * Управляет Cookie-сессиями, созданием и инвалидацией токенов,
 * хешированием паролей и guard-мидлварой для защищённых маршрутов.
 */

import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomBytes, scryptSync } from "node:crypto";
import type { AuthSessionRecord, LibraryIndexService, UserAccount } from "../library/index.js";
import type { AuthStatusResponse, AuthUser, LegacyAuthConfig } from "./types.js";
import { getServerSettings } from "./settings.js";
import { MobileError } from "../mobile/repository.js";
import { realpath } from "node:fs/promises";

const AUTH_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const AUTH_COOKIE_NAME = "shumi_session";

export interface AuthContext {
  mapAuthUser(user: UserAccount): AuthUser;
  pruneAuthSessions(): void;
  getAuthenticatedUser(request: FastifyRequest): UserAccount | null;
  createSession(user: { id: number; sessionVersion: number }, reply: FastifyReply): void;
  destroyUserSessions(userId: number): void;
  destroySession(request: FastifyRequest, reply: FastifyReply): void;
  buildAuthStatus(request: FastifyRequest): AuthStatusResponse;
  requireAdmin(request: FastifyRequest, reply: FastifyReply): UserAccount | null;
  registerAuthGuard(app: FastifyInstance): void;
}

export async function registerCookiePlugin(app: FastifyInstance): Promise<void> {
  await app.register(cookie);
}

export function createPasswordHash(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString("hex");
}

export function createSalt(): string {
  return randomBytes(16).toString("hex");
}

export function createSessionId(): string {
  return randomBytes(24).toString("hex");
}

export function parseLegacyAuthConfig(rawValue: string | null): LegacyAuthConfig | null {
  if (rawValue === null) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawValue) as Partial<LegacyAuthConfig>;

    if (
      typeof parsed.passwordHash !== "string" ||
      parsed.passwordHash.length === 0 ||
      typeof parsed.salt !== "string" ||
      parsed.salt.length === 0
    ) {
      return null;
    }

    return {
      passwordHash: parsed.passwordHash,
      salt: parsed.salt,
    };
  } catch (error) {
    console.warn("Failed to parse legacy auth config", error);
    return null;
  }
}

export function createAuthContext(libraryIndex: LibraryIndexService): AuthContext {
  function getAuthCookieOptions(): { sameSite: "lax" | "none"; secure?: true } {
    if (getServerSettings(libraryIndex).allowIframeEmbedding) {
      return { sameSite: "none", secure: true };
    }

    return { sameSite: "lax" };
  }

  function mapAuthUser(user: UserAccount): AuthUser {
    return {
      id: user.id,
      username: user.username,
      isAdmin: user.isAdmin,
    };
  }

  function pruneAuthSessions(): void {
    libraryIndex.deleteExpiredAuthSessions(Date.now());
  }

  function getAuthenticatedUser(request: FastifyRequest): UserAccount | null {
    pruneAuthSessions();
    const sessionId = request.cookies[AUTH_COOKIE_NAME];

    if (typeof sessionId !== "string" || sessionId.length === 0) {
      return null;
    }

    const session = libraryIndex.getAuthSession(sessionId);

    if (session === null || session.expiresAt <= Date.now()) {
      libraryIndex.deleteAuthSession(sessionId);
      return null;
    }

    const user = libraryIndex.getUserById(session.userId);

    if (user === null || user.sessionVersion !== session.sessionVersion) {
      libraryIndex.mobileAccess.revokeSession(sessionId, "Session credentials changed");
      return null;
    }

    libraryIndex.saveAuthSession({
      ...session,
      expiresAt: Date.now() + AUTH_SESSION_TTL_MS,
    } satisfies AuthSessionRecord);

    return user;
  }

  function createSession(user: { id: number; sessionVersion: number }, reply: FastifyReply): void {
    const sessionId = createSessionId();

    libraryIndex.saveAuthSession({
      sessionId,
      userId: user.id,
      sessionVersion: user.sessionVersion,
      expiresAt: Date.now() + AUTH_SESSION_TTL_MS,
    });

    reply.setCookie(AUTH_COOKIE_NAME, sessionId, {
      path: "/",
      httpOnly: true,
      ...getAuthCookieOptions(),
      maxAge: Math.floor(AUTH_SESSION_TTL_MS / 1000),
    });
  }

  function destroyUserSessions(userId: number): void {
    libraryIndex.mobileAccess.revokeUserSessions(userId, "User sessions ended");
  }

  function destroySession(request: FastifyRequest, reply: FastifyReply): void {
    const sessionId = request.cookies[AUTH_COOKIE_NAME];

    if (typeof sessionId === "string" && sessionId.length > 0) {
      libraryIndex.mobileAccess.revokeSession(sessionId, "Signed out");
    }

    reply.clearCookie(AUTH_COOKIE_NAME, {
      path: "/",
      httpOnly: true,
      ...getAuthCookieOptions(),
    });
  }

  function buildAuthStatus(request: FastifyRequest): AuthStatusResponse {
    const configured = libraryIndex.getUserCount() > 0;
    const user = configured ? getAuthenticatedUser(request) : null;

    return {
      configured,
      authenticated: user !== null,
      user: user === null ? null : mapAuthUser(user),
    };
  }

  function requireAdmin(request: FastifyRequest, reply: FastifyReply): UserAccount | null {
    const user = getAuthenticatedUser(request);

    if (user === null) {
      reply.code(401);
      reply.send({ error: "Authentication required" });
      return null;
    }

    if (!user.isAdmin) {
      reply.code(403);
      reply.send({ error: "Admin access required" });
      return null;
    }

    return user;
  }

  function registerAuthGuard(app: FastifyInstance): void {
    app.addHook("onRequest", async (request, reply) => {
      const requestPath = request.url.split("?", 1)[0] ?? request.url;

      if (!requestPath.startsWith("/api/")) {
        return;
      }

      if (
        requestPath === "/api/health" ||
        requestPath === "/api/mobile/v1/capabilities" ||
        requestPath === "/api/auth/status" ||
        requestPath === "/api/auth/login" ||
        requestPath === "/api/auth/bootstrap" ||
        requestPath === "/api/auth/logout" ||
        requestPath.startsWith("/api/public-shares/")
      ) {
        return;
      }

      if (libraryIndex.getUserCount() === 0) {
        reply.code(503);
        reply.send({ code: "AUTH_NOT_CONFIGURED", error: "Authentication is not configured" });
        return reply;
      }

      const user = getAuthenticatedUser(request);
      const token = request.cookies[AUTH_COOKIE_NAME] ?? "";
      const revoked = libraryIndex.mobileAccess.revoked(token);
      if (revoked) {
        return reply.code(403).send({ code: "ACCESS_REVOKED", error: "Access explicitly revoked", message: "Access explicitly revoked", retryable: false, requestId: request.id, details: revoked });
      }
      if (user === null) {
        reply.code(401);
        reply.send({ code: "SESSION_EXPIRED", error: "Authentication required", message: "Authentication required", retryable: false, requestId: request.id });
        return reply;
      }
      try {
        libraryIndex.mobileAccess.assertSession(token, user.id);
        if (requestPath === "/api/stream/file" || requestPath === "/api/artwork/file") {
          const path = (request.query as { path?: string }).path;
          if (typeof path === "string") {
            const revocations = libraryIndex.mobileAccess.all(user.id).filter(value => value.scope === "tracks");
            if (revocations.length) {
              const canonical = await realpath(path).catch(() => path);
              for (const value of revocations) for (const id of value.trackIds!) {
                const revokedPath = libraryIndex.mobile.resolve("track", id);
                if (canonical === await realpath(revokedPath).catch(() => revokedPath)) libraryIndex.mobileAccess.assertAccess(user.id, undefined, id);
              }
            }
          }
        }
      }
      catch (error) {
        if (error instanceof MobileError) return reply.code(error.statusCode).send({ code: error.code, error: error.message, message: error.message, retryable: false, requestId: request.id, details: error.details });
        throw error;
      }
    });
  }

  return {
    mapAuthUser,
    pruneAuthSessions,
    getAuthenticatedUser,
    createSession,
    destroyUserSessions,
    destroySession,
    buildAuthStatus,
    requireAdmin,
    registerAuthGuard,
  };
}
