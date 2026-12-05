/**
 * Вспомогательные функции аутентификации.
 * Содержит переиспользуемые проверки пароля, которые дублировались
 * в нескольких обработчиках маршрутов.
 */

import { timingSafeEqual } from "node:crypto";
import { createPasswordHash } from "./auth.js";
import type { UserAccount } from "../library/index.js";

/**
 * Проверяет минимальную длину пароля.
 * @returns сообщение об ошибке или null, если пароль допустим
 */
export function validatePasswordStrength(password: string | undefined | null): string | null {
  if (password === undefined || password === null || password.trim().length < 8) {
    return "Password must be at least 8 characters long";
  }
  return null;
}

/**
 * Проверяет пароль пользователя с защитой от timing-атак.
 * Использует crypto.timingSafeEqual для сравнения хэшей.
 * @param user — учётная запись с сохранённым хэшем и солью
 * @param submittedPassword — пароль из запроса (в открытом виде)
 */
export function verifyPassword(user: UserAccount, submittedPassword: string): boolean {
  const submittedHash = createPasswordHash(submittedPassword, user.salt);
  const expectedHashBuffer = Buffer.from(user.passwordHash, "hex");
  const submittedHashBuffer = Buffer.from(submittedHash, "hex");
  return (
    expectedHashBuffer.length === submittedHashBuffer.length &&
    timingSafeEqual(expectedHashBuffer, submittedHashBuffer)
  );
}
