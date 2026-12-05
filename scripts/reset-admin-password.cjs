#!/usr/bin/env node

const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { randomBytes, scryptSync } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const ADMIN_USERNAME = "admin";

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function getDatabasePath() {
  const dataDirectory = process.env.SHUMI_DATA_DIR?.trim() || join(homedir(), ".local", "share", "shumi");
  return join(dataDirectory, "library.sqlite");
}

function readHiddenLine(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      reject(new Error("This command must be run in an interactive terminal."));
      return;
    }

    let value = "";
    const stdin = process.stdin;

    function cleanup() {
      stdin.off("data", onData);
      if (stdin.isRaw) {
        stdin.setRawMode(false);
      }
      stdin.pause();
    }

    function onData(chunk) {
      const input = chunk.toString("utf8");

      for (const char of input) {
        if (char === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("Cancelled."));
          return;
        }

        if (char === "\r" || char === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(value);
          return;
        }

        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          continue;
        }

        value += char;
      }
    }

    process.stdout.write(prompt);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.on("data", onData);
  });
}

function tableExists(db, tableName) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  return row !== undefined;
}

async function main() {
  const databasePath = getDatabasePath();

  if (!existsSync(databasePath)) {
    fail(`shumi database not found: ${databasePath}`);
    return;
  }

  const password = (await readHiddenLine("Password: ")).trim();
  const confirmation = (await readHiddenLine("Confirm: ")).trim();

  if (password.length === 0) {
    fail("Password must not be empty.");
    return;
  }

  if (password !== confirmation) {
    fail("Password confirmation does not match.");
    return;
  }

  const db = new DatabaseSync(databasePath);

  if (!tableExists(db, "users") || !tableExists(db, "auth_sessions")) {
    fail("shumi auth tables were not found. Start shumi once before resetting the admin password.");
    return;
  }

  const salt = randomBytes(16).toString("hex");
  const passwordHash = scryptSync(password, salt, 64).toString("hex");
  const timestamp = new Date().toISOString();

  let result;

  try {
    db.exec("BEGIN");

    const admin = db
      .prepare("SELECT id FROM users WHERE lower(username) = lower(?)")
      .get(ADMIN_USERNAME);

    if (admin === undefined) {
      db.prepare(`
        INSERT INTO users (username, password_hash, salt, session_version, is_admin, created_at, updated_at)
        VALUES (?, ?, ?, 1, 1, ?, ?)
      `).run(ADMIN_USERNAME, passwordHash, salt, timestamp, timestamp);

      db.prepare("DELETE FROM auth_sessions").run();
      result = "created";
    } else {
      db.prepare(`
        UPDATE users
        SET password_hash = ?, salt = ?, session_version = session_version + 1, is_admin = 1, updated_at = ?
        WHERE id = ?
      `).run(passwordHash, salt, timestamp, admin.id);

      db.prepare("DELETE FROM auth_sessions").run();
      result = "updated";
    }

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  console.log(result === "created" ? "Created admin user." : "Reset admin password.");
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
