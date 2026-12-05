/**
 * Инициализация базы данных SQLite.
 * Создаёт схему и выполняет инкрементальные миграции при запуске сервера.
 * Все изменения схемы добавляются в виде новых блоков ALTER TABLE —
 * так обеспечивается совместимость с существующими базами данных.
 */

import { DatabaseSync } from "node:sqlite";

/**
 * Создаёт таблицы и индексы, если они ещё не существуют,
 * и применяет все накопленные миграции к существующей БД.
 */
export function initializeDatabase(db: DatabaseSync): void {
  db.exec("PRAGMA journal_mode=WAL; SAVEPOINT base_schema");
  try {
    initializeSchema(db);
    db.exec("RELEASE base_schema");
  } catch (error) {
    db.exec("ROLLBACK TO base_schema; RELEASE base_schema");
    throw error;
  }
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tracks (
      path TEXT PRIMARY KEY,
      parent_path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT,
      album TEXT,
      genre TEXT,
      year INTEGER,
      duration_label TEXT,
      stream_path TEXT,
      artwork_path TEXT,
      start_offset_seconds REAL,
      end_offset_seconds REAL,
      file_size INTEGER NOT NULL,
      mtime_ms INTEGER NOT NULL,
      indexed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tracks_parent_path ON tracks(parent_path);
    CREATE TABLE IF NOT EXISTS scanned_folders (
      path TEXT PRIMARY KEY,
      last_scanned_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS music_roots (
      path TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      added_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      session_version INTEGER NOT NULL DEFAULT 1,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      system_key TEXT UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS collection_tracks (
      collection_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT,
      album TEXT,
      genre TEXT,
      year INTEGER,
      duration_label TEXT,
      stream_path TEXT,
      artwork_path TEXT,
      start_offset_seconds REAL,
      end_offset_seconds REAL,
      PRIMARY KEY (collection_id, position),
      FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_collection_tracks_collection_id ON collection_tracks(collection_id);
    CREATE TABLE IF NOT EXISTS play_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT,
      album TEXT,
      genre TEXT,
      year INTEGER,
      duration_label TEXT,
      stream_path TEXT,
      artwork_path TEXT,
      start_offset_seconds REAL,
      end_offset_seconds REAL,
      context_label TEXT,
      played_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_play_history_played_at ON play_history(played_at DESC);
    CREATE TABLE IF NOT EXISTS user_playback_sessions (
      user_id INTEGER PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      session_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      session_version INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id INTEGER PRIMARY KEY,
      playback_title_template TEXT NOT NULL,
      show_now_playing_in_queue INTEGER NOT NULL DEFAULT 1,
      show_encoding_issue_indicators INTEGER NOT NULL DEFAULT 1,
      persist_folder_tree_state INTEGER NOT NULL DEFAULT 1,
      browser_selected_folder_path TEXT,
      browser_expanded_paths TEXT NOT NULL DEFAULT '[]',
      folder_cover_selections TEXT NOT NULL DEFAULT '{}',
      active_theme_id TEXT NOT NULL DEFAULT 'amber',
      show_remaining_time INTEGER NOT NULL DEFAULT 0,
      show_listening_celebration INTEGER NOT NULL DEFAULT 0,
      left_panel_width INTEGER NOT NULL DEFAULT 248,
      queue_panel_width INTEGER NOT NULL DEFAULT 264,
      search_history TEXT NOT NULL DEFAULT '[]',
      last_route TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS lyrics_cache (
      path TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      provider TEXT,
      provider_track_id TEXT,
      kind TEXT,
      plain_lyrics TEXT,
      synced_lyrics TEXT,
      language TEXT,
      match_confidence REAL,
      fetched_at TEXT,
      expires_at TEXT,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS artist_top_tracks_cache (
      artist_key TEXT PRIMARY KEY,
      artist_name TEXT NOT NULL,
      artist_mbid TEXT,
      status TEXT NOT NULL,
      tracks_json TEXT NOT NULL DEFAULT '[]',
      fetched_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS public_track_shares (
      token TEXT PRIMARY KEY,
      track_path TEXT NOT NULL,
      created_by_user_id INTEGER,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      access_count INTEGER NOT NULL DEFAULT 0,
      last_accessed_at TEXT,
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS public_collection_shares (
      token TEXT PRIMARY KEY,
      collection_id INTEGER NOT NULL,
      created_by_user_id INTEGER,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      access_count INTEGER NOT NULL DEFAULT 0,
      last_accessed_at TEXT,
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS public_folder_shares (
      token TEXT PRIMARY KEY,
      folder_path TEXT NOT NULL,
      created_by_user_id INTEGER,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      access_count INTEGER NOT NULL DEFAULT 0,
      last_accessed_at TEXT,
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  // Уникальные индексы создаём отдельно, чтобы избежать конфликтов при повторном запуске
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(lower(username));
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_lyrics_cache_expires_at ON lyrics_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_artist_top_tracks_cache_expires_at ON artist_top_tracks_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_public_track_shares_expires_at ON public_track_shares(expires_at);
    CREATE INDEX IF NOT EXISTS idx_public_collection_shares_expires_at ON public_collection_shares(expires_at);
    CREATE INDEX IF NOT EXISTS idx_public_folder_shares_expires_at ON public_folder_shares(expires_at);
  `);

  // --- Миграции ---
  // Каждый блок проверяет наличие колонки перед добавлением — идемпотентно.

  migrateTable(db, "music_roots", [
    { column: "label", sql: "ALTER TABLE music_roots ADD COLUMN label TEXT" },
  ]);

  migrateCollections(db);

  migrateTable(db, "tracks", [
    { column: "genre", sql: "ALTER TABLE tracks ADD COLUMN genre TEXT" },
    { column: "year", sql: "ALTER TABLE tracks ADD COLUMN year INTEGER" },
    { column: "stream_path", sql: "ALTER TABLE tracks ADD COLUMN stream_path TEXT" },
    { column: "artwork_path", sql: "ALTER TABLE tracks ADD COLUMN artwork_path TEXT" },
    { column: "start_offset_seconds", sql: "ALTER TABLE tracks ADD COLUMN start_offset_seconds REAL" },
    { column: "end_offset_seconds", sql: "ALTER TABLE tracks ADD COLUMN end_offset_seconds REAL" },
  ]);

  migrateTable(db, "collection_tracks", [
    { column: "genre", sql: "ALTER TABLE collection_tracks ADD COLUMN genre TEXT" },
    { column: "year", sql: "ALTER TABLE collection_tracks ADD COLUMN year INTEGER" },
    { column: "stream_path", sql: "ALTER TABLE collection_tracks ADD COLUMN stream_path TEXT" },
    { column: "artwork_path", sql: "ALTER TABLE collection_tracks ADD COLUMN artwork_path TEXT" },
    { column: "start_offset_seconds", sql: "ALTER TABLE collection_tracks ADD COLUMN start_offset_seconds REAL" },
    { column: "end_offset_seconds", sql: "ALTER TABLE collection_tracks ADD COLUMN end_offset_seconds REAL" },
  ]);

  migrateTable(db, "play_history", [
    { column: "user_id", sql: "ALTER TABLE play_history ADD COLUMN user_id INTEGER" },
    { column: "genre", sql: "ALTER TABLE play_history ADD COLUMN genre TEXT" },
    { column: "year", sql: "ALTER TABLE play_history ADD COLUMN year INTEGER" },
    { column: "stream_path", sql: "ALTER TABLE play_history ADD COLUMN stream_path TEXT" },
    { column: "artwork_path", sql: "ALTER TABLE play_history ADD COLUMN artwork_path TEXT" },
    { column: "start_offset_seconds", sql: "ALTER TABLE play_history ADD COLUMN start_offset_seconds REAL" },
    { column: "end_offset_seconds", sql: "ALTER TABLE play_history ADD COLUMN end_offset_seconds REAL" },
  ]);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_play_history_user_path_played_at
    ON play_history(user_id, path, played_at DESC)
  `);

  migrateTable(db, "user_settings", [
    { column: "show_now_playing_in_queue", sql: "ALTER TABLE user_settings ADD COLUMN show_now_playing_in_queue INTEGER NOT NULL DEFAULT 1" },
    { column: "show_encoding_issue_indicators", sql: "ALTER TABLE user_settings ADD COLUMN show_encoding_issue_indicators INTEGER NOT NULL DEFAULT 1" },
    { column: "persist_folder_tree_state", sql: "ALTER TABLE user_settings ADD COLUMN persist_folder_tree_state INTEGER NOT NULL DEFAULT 1" },
    { column: "browser_selected_folder_path", sql: "ALTER TABLE user_settings ADD COLUMN browser_selected_folder_path TEXT" },
    { column: "browser_expanded_paths", sql: "ALTER TABLE user_settings ADD COLUMN browser_expanded_paths TEXT NOT NULL DEFAULT '[]'" },
    { column: "folder_cover_selections", sql: "ALTER TABLE user_settings ADD COLUMN folder_cover_selections TEXT NOT NULL DEFAULT '{}'" },
    { column: "active_theme_id", sql: "ALTER TABLE user_settings ADD COLUMN active_theme_id TEXT NOT NULL DEFAULT 'amber'" },
    { column: "show_remaining_time", sql: "ALTER TABLE user_settings ADD COLUMN show_remaining_time INTEGER NOT NULL DEFAULT 0" },
    { column: "show_listening_celebration", sql: "ALTER TABLE user_settings ADD COLUMN show_listening_celebration INTEGER NOT NULL DEFAULT 0" },
    { column: "left_panel_width", sql: "ALTER TABLE user_settings ADD COLUMN left_panel_width INTEGER NOT NULL DEFAULT 248" },
    { column: "queue_panel_width", sql: "ALTER TABLE user_settings ADD COLUMN queue_panel_width INTEGER NOT NULL DEFAULT 264" },
    { column: "search_history", sql: "ALTER TABLE user_settings ADD COLUMN search_history TEXT NOT NULL DEFAULT '[]'" },
    { column: "last_route", sql: "ALTER TABLE user_settings ADD COLUMN last_route TEXT" },
  ]);

  // Устанавливаем метки корней, у которых они пустые (для записей, добавленных до миграции label)
  db.exec(`
    UPDATE music_roots
    SET label = COALESCE(NULLIF(label, ''), path)
  `);
}

// --- Вспомогательные функции миграции ---

interface ColumnMigration {
  column: string;
  sql: string;
}

/**
 * Добавляет отсутствующие колонки в указанную таблицу.
 * Безопасно при повторном запуске — пропускает уже существующие колонки.
 */
function migrateTable(db: DatabaseSync, table: string, migrations: ColumnMigration[]): void {
  const existingColumns = db
    .prepare(`PRAGMA table_info(${table})`)
    .all() as Array<{ name: string }>;
  const columnNames = new Set(existingColumns.map((col) => col.name));

  for (const migration of migrations) {
    if (!columnNames.has(migration.column)) {
      db.exec(migration.sql);
    }
  }
}

/**
 * Миграция таблицы collections: добавляет колонку user_id и пересоздаёт структуру,
 * если её ещё нет. Также пересоздаёт уникальный индекс на (user_id, system_key).
 */
function migrateCollections(db: DatabaseSync): void {
  const columns = db
    .prepare(`PRAGMA table_info(collections)`)
    .all() as Array<{ name: string }>;
  const columnNames = new Set(columns.map((col) => col.name));

  if (!columnNames.has("user_id")) {
    // Пересоздаём таблицу с новой структурой, сохраняя существующие данные
    db.exec(`
      CREATE TEMP TABLE saved_collection_tracks AS SELECT * FROM collection_tracks;
      DELETE FROM collection_tracks;
      CREATE TABLE collections_next (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        name TEXT NOT NULL,
        system_key TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      INSERT INTO collections_next (id, user_id, name, system_key, created_at, updated_at)
      SELECT id, NULL, name, system_key, created_at, updated_at
      FROM collections;
      DROP TABLE collections;
      ALTER TABLE collections_next RENAME TO collections;
      INSERT INTO collection_tracks SELECT * FROM saved_collection_tracks;
      DROP TABLE saved_collection_tracks;
    `);
  }

  // Пересоздаём индекс (старый без user_id → новый с user_id)
  db.exec(`
    DROP INDEX IF EXISTS idx_collections_system_key;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_user_system_key
    ON collections(user_id, system_key)
    WHERE system_key IS NOT NULL;
  `);

  if (!columnNames.has("system_key")) {
    db.exec(`ALTER TABLE collections ADD COLUMN system_key TEXT`);
  }
}
