/**
 * Маршруты аутентификации и управления пользователями.
 * Регистрация (bootstrap), вход, выход, смена пароля, CRUD пользователей.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { LibraryActionResponse } from "@shumi/shared";
import type { LibraryIndexService } from "../../library/index.js";
import { createPasswordHash, createSalt, type AuthContext } from "../auth.js";
import { validatePasswordStrength, verifyPassword } from "../auth-helpers.js";
import type {
  AuthStatusResponse,
  BootstrapAuthRequest,
  ChangePasswordRequest,
  CreateUserRequest,
  LoginRequest,
  UpdateUserPasswordRequest,
  UpdateUserRequest,
} from "../types.js";

interface RegisterAuthRoutesOptions {
  app: FastifyInstance;
  libraryIndex: LibraryIndexService;
  auth: AuthContext;
}

export function registerAuthRoutes({ app, libraryIndex, auth }: RegisterAuthRoutesOptions): void {
  let bootstrapToken = libraryIndex.getUserCount() === 0 ? randomBytes(32).toString("hex") : null;
  if (bootstrapToken) console.info(`Shumi bootstrap token: ${bootstrapToken}`);

  // Статус аутентификации (используется при загрузке приложения)
  app.get("/api/auth/status", async (request): Promise<AuthStatusResponse> =>
    auth.buildAuthStatus(request),
  );

  /**
   * Первичная настройка: создаёт первого администратора.
   * Возвращает 409, если пользователи уже существуют.
   */
  app.post(
    "/api/auth/bootstrap",
    async (
      request: FastifyRequest<{ Body: BootstrapAuthRequest }>,
      reply,
    ): Promise<AuthStatusResponse | { error: string }> => {
      if (libraryIndex.getUserCount() > 0) {
        reply.code(409);
        return { error: "Authentication is already configured" };
      }

      const supplied = request.body?.bootstrapToken;
      if (!bootstrapToken || typeof supplied !== "string" || supplied.length !== 64 || !/^[a-f0-9]{64}$/.test(supplied)
          || !timingSafeEqual(Buffer.from(bootstrapToken), Buffer.from(supplied))) {
        reply.code(403);
        return { error: "Invalid bootstrap token" };
      }

      const username = request.body?.username?.trim();
      const password = request.body?.password?.trim();

      if (username === undefined || username.length < 3) {
        reply.code(400);
        return { error: "Username must be at least 3 characters long" };
      }

      const passwordError = validatePasswordStrength(password);
      if (passwordError !== null) {
        reply.code(400);
        return { error: passwordError };
      }

      const salt = createSalt();
      const user = libraryIndex.bootstrapAdmin(username, createPasswordHash(password!, salt), salt);
      bootstrapToken = null;
      if (!user) {
        reply.code(409);
        return { error: "Authentication is already configured" };
      }
      auth.createSession(user, reply);

      return { configured: true, authenticated: true, user: auth.mapAuthUser(user) };
    },
  );

  /** Вход в систему. Возвращает 401 при неверных учётных данных. */
  app.post(
    "/api/auth/login",
    async (
      request: FastifyRequest<{ Body: LoginRequest }>,
      reply,
    ): Promise<AuthStatusResponse | { error: string }> => {
      if (libraryIndex.getUserCount() === 0) {
        reply.code(503);
        return { error: "Authentication is not configured" };
      }

      const username = request.body?.username?.trim();
      const password = request.body?.password?.trim();

      if (username === undefined || username.length === 0) {
        reply.code(400);
        return { error: "Username is required" };
      }

      if (password === undefined || password.length === 0) {
        reply.code(400);
        return { error: "Password is required" };
      }

      const user = libraryIndex.getUserByUsername(username);

      if (user === null || !verifyPassword(user, password)) {
        reply.code(401);
        return { error: "Invalid credentials" };
      }

      auth.createSession(user, reply);
      return { configured: true, authenticated: true, user: auth.mapAuthUser(user) };
    },
  );

  /** Выход из системы. Удаляет текущую сессию. */
  app.post("/api/auth/logout", async (request, reply): Promise<AuthStatusResponse> => {
    auth.destroySession(request, reply);
    return { configured: libraryIndex.getUserCount() > 0, authenticated: false, user: null };
  });

  /**
   * Смена пароля текущего пользователя.
   * После смены инвалидирует все сессии (включая текущую).
   */
  app.post(
    "/api/auth/change-password",
    async (
      request: FastifyRequest<{ Body: ChangePasswordRequest }>,
      reply,
    ): Promise<AuthStatusResponse | { error: string }> => {
      const user = auth.getAuthenticatedUser(request);

      if (user === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      const currentPassword = request.body?.currentPassword?.trim();
      const newPassword = request.body?.newPassword?.trim();

      if (currentPassword === undefined || currentPassword.length === 0) {
        reply.code(400);
        return { error: "Current password is required" };
      }

      const passwordError = validatePasswordStrength(newPassword);
      if (passwordError !== null) {
        reply.code(400);
        return { error: `New ${passwordError.toLowerCase()}` };
      }

      if (!verifyPassword(user, currentPassword)) {
        reply.code(401);
        return { error: "Current password is incorrect" };
      }

      const nextSalt = createSalt();
      const updatedUser = libraryIndex.updateUserPassword(
        user.id,
        createPasswordHash(newPassword!, nextSalt),
        nextSalt,
      );

      if (updatedUser === null) {
        reply.code(404);
        return { error: "User not found" };
      }

      auth.destroyUserSessions(updatedUser.id);
      auth.destroySession(request, reply);
      return { configured: true, authenticated: false, user: null };
    },
  );

  // --- Управление пользователями (только для администраторов) ---

  app.get(
    "/api/auth/users",
    async (
      request,
      reply,
    ): Promise<{ users: ReturnType<AuthContext["mapAuthUser"]>[] } | { error: string }> => {
      const user = auth.getAuthenticatedUser(request);

      if (user === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      if (!user.isAdmin) {
        reply.code(403);
        return { error: "Admin access required" };
      }

      return {
        users: libraryIndex
          .listUsers()
          .map((candidate) => ({ id: candidate.id, username: candidate.username, isAdmin: candidate.isAdmin })),
      };
    },
  );

  app.post(
    "/api/auth/users",
    async (
      request: FastifyRequest<{ Body: CreateUserRequest }>,
      reply,
    ): Promise<{ user: ReturnType<AuthContext["mapAuthUser"]> } | { error: string }> => {
      const currentUser = auth.getAuthenticatedUser(request);

      if (currentUser === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      if (!currentUser.isAdmin) {
        reply.code(403);
        return { error: "Admin access required" };
      }

      const username = request.body?.username?.trim();
      const password = request.body?.password?.trim();

      if (username === undefined || username.length < 3) {
        reply.code(400);
        return { error: "Username must be at least 3 characters long" };
      }

      const passwordError = validatePasswordStrength(password);
      if (passwordError !== null) {
        reply.code(400);
        return { error: passwordError };
      }

      if (libraryIndex.getUserByUsername(username) !== null) {
        reply.code(409);
        return { error: "Username is already taken" };
      }

      const salt = createSalt();
      const user = libraryIndex.createUser(
        username,
        createPasswordHash(password!, salt),
        salt,
        request.body?.isAdmin === true,
      );

      return { user: auth.mapAuthUser(user) };
    },
  );

  app.patch(
    "/api/auth/users",
    async (
      request: FastifyRequest<{ Body: UpdateUserRequest }>,
      reply,
    ): Promise<{ user: ReturnType<AuthContext["mapAuthUser"]> } | { error: string }> => {
      const currentUser = auth.getAuthenticatedUser(request);

      if (currentUser === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      if (!currentUser.isAdmin) {
        reply.code(403);
        return { error: "Admin access required" };
      }

      const userId = request.body?.id;
      const username = request.body?.username?.trim();
      const isAdmin = request.body?.isAdmin === true;

      if (!Number.isInteger(userId) || userId <= 0) {
        reply.code(400);
        return { error: "User id must be a positive integer" };
      }

      if (username === undefined || username.length < 3) {
        reply.code(400);
        return { error: "Username must be at least 3 characters long" };
      }

      const existingUser = libraryIndex.getUserById(userId);

      if (existingUser === null) {
        reply.code(404);
        return { error: "User not found" };
      }

      const conflictingUser = libraryIndex.getUserByUsername(username);

      if (conflictingUser !== null && conflictingUser.id !== userId) {
        reply.code(409);
        return { error: "Username is already taken" };
      }

      const updatedUser = libraryIndex.updateUser(userId, username, isAdmin);

      if (updatedUser === null) {
        reply.code(404);
        return { error: "User not found" };
      }

      return { user: auth.mapAuthUser(updatedUser) };
    },
  );

  /** Сброс пароля пользователя администратором. Инвалидирует все сессии пользователя. */
  app.post(
    "/api/auth/users/password",
    async (
      request: FastifyRequest<{ Body: UpdateUserPasswordRequest }>,
      reply,
    ): Promise<LibraryActionResponse | { error: string }> => {
      const currentUser = auth.getAuthenticatedUser(request);

      if (currentUser === null) {
        reply.code(401);
        return { error: "Authentication required" };
      }

      if (!currentUser.isAdmin) {
        reply.code(403);
        return { error: "Admin access required" };
      }

      const userId = request.body?.id;
      const newPassword = request.body?.newPassword?.trim();

      if (!Number.isInteger(userId) || userId <= 0) {
        reply.code(400);
        return { error: "User id must be a positive integer" };
      }

      const passwordError = validatePasswordStrength(newPassword);
      if (passwordError !== null) {
        reply.code(400);
        return { error: `New ${passwordError.toLowerCase()}` };
      }

      const existingUser = libraryIndex.getUserById(userId);

      if (existingUser === null) {
        reply.code(404);
        return { error: "User not found" };
      }

      const nextSalt = createSalt();
      const updatedUser = libraryIndex.updateUserPassword(
        userId,
        createPasswordHash(newPassword!, nextSalt),
        nextSalt,
      );

      if (updatedUser === null) {
        reply.code(404);
        return { error: "User not found" };
      }

      auth.destroyUserSessions(updatedUser.id);
      return { ok: true };
    },
  );
}
