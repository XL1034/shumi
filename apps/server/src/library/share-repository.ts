import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  PublicCollectionShareRecord,
  PublicFolderShareRecord,
  PublicTrackShareRecord,
} from "./contracts.js";

const TOKEN_BYTES = 18;

interface PublicTrackShareRow {
  token: string;
  track_path: string;
  created_by_user_id: number | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  access_count: number;
  last_accessed_at: string | null;
}

interface PublicCollectionShareRow {
  token: string;
  collection_id: number;
  created_by_user_id: number | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  access_count: number;
  last_accessed_at: string | null;
}

interface PublicFolderShareRow {
  token: string;
  folder_path: string;
  created_by_user_id: number | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  access_count: number;
  last_accessed_at: string | null;
}

function mapShareRow(row: PublicTrackShareRow): PublicTrackShareRecord {
  return {
    token: row.token,
    trackPath: row.track_path,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    accessCount: row.access_count,
    lastAccessedAt: row.last_accessed_at,
  };
}

function mapCollectionShareRow(row: PublicCollectionShareRow): PublicCollectionShareRecord {
  return {
    token: row.token,
    collectionId: row.collection_id,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    accessCount: row.access_count,
    lastAccessedAt: row.last_accessed_at,
  };
}

function mapFolderShareRow(row: PublicFolderShareRow): PublicFolderShareRecord {
  return {
    token: row.token,
    folderPath: row.folder_path,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    accessCount: row.access_count,
    lastAccessedAt: row.last_accessed_at,
  };
}

function createShareToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function createShareRepository(db: DatabaseSync) {
  const insertShare = db.prepare(`
    INSERT INTO public_track_shares (
      token,
      track_path,
      created_by_user_id,
      created_at,
      expires_at
    )
    VALUES (
      @token,
      @trackPath,
      @createdByUserId,
      @createdAt,
      @expiresAt
    )
  `);

  const selectShareByToken = db.prepare(`
    SELECT token, track_path, created_by_user_id, created_at, expires_at, revoked_at, access_count, last_accessed_at
    FROM public_track_shares
    WHERE token = ?
    LIMIT 1
  `);

  const insertCollectionShare = db.prepare(`
    INSERT INTO public_collection_shares (
      token,
      collection_id,
      created_by_user_id,
      created_at,
      expires_at
    )
    VALUES (
      @token,
      @collectionId,
      @createdByUserId,
      @createdAt,
      @expiresAt
    )
  `);

  const selectCollectionShareByToken = db.prepare(`
    SELECT token, collection_id, created_by_user_id, created_at, expires_at, revoked_at, access_count, last_accessed_at
    FROM public_collection_shares
    WHERE token = ?
    LIMIT 1
  `);

  const insertFolderShare = db.prepare(`
    INSERT INTO public_folder_shares (
      token,
      folder_path,
      created_by_user_id,
      created_at,
      expires_at
    )
    VALUES (
      @token,
      @folderPath,
      @createdByUserId,
      @createdAt,
      @expiresAt
    )
  `);

  const selectFolderShareByToken = db.prepare(`
    SELECT token, folder_path, created_by_user_id, created_at, expires_at, revoked_at, access_count, last_accessed_at
    FROM public_folder_shares
    WHERE token = ?
    LIMIT 1
  `);

  const touchShare = db.prepare(`
    UPDATE public_track_shares
    SET access_count = access_count + 1,
        last_accessed_at = @accessedAt
    WHERE token = @token
  `);

  const touchCollectionShare = db.prepare(`
    UPDATE public_collection_shares
    SET access_count = access_count + 1,
        last_accessed_at = @accessedAt
    WHERE token = @token
  `);

  const touchFolderShare = db.prepare(`
    UPDATE public_folder_shares
    SET access_count = access_count + 1,
        last_accessed_at = @accessedAt
    WHERE token = @token
  `);

  function createTrackShare(trackPath: string, userId: number, ttlHours: number): PublicTrackShareRecord {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + ttlHours * 60 * 60 * 1000);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = createShareToken();

      try {
        insertShare.run({
          token,
          trackPath,
          createdByUserId: userId,
          createdAt: createdAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
        });

        return {
          token,
          trackPath,
          createdByUserId: userId,
          createdAt: createdAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
          revokedAt: null,
          accessCount: 0,
          lastAccessedAt: null,
        };
      } catch (error) {
        if (attempt === 2) {
          throw error;
        }
      }
    }

    throw new Error("Failed to create share token");
  }

  function createCollectionShare(collectionId: number, userId: number, ttlHours: number): PublicCollectionShareRecord {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + ttlHours * 60 * 60 * 1000);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = createShareToken();

      try {
        insertCollectionShare.run({
          token,
          collectionId,
          createdByUserId: userId,
          createdAt: createdAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
        });

        return {
          token,
          collectionId,
          createdByUserId: userId,
          createdAt: createdAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
          revokedAt: null,
          accessCount: 0,
          lastAccessedAt: null,
        };
      } catch (error) {
        if (attempt === 2) {
          throw error;
        }
      }
    }

    throw new Error("Failed to create share token");
  }

  function createFolderShare(folderPath: string, userId: number, ttlHours: number): PublicFolderShareRecord {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + ttlHours * 60 * 60 * 1000);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = createShareToken();

      try {
        insertFolderShare.run({
          token,
          folderPath,
          createdByUserId: userId,
          createdAt: createdAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
        });

        return {
          token,
          folderPath,
          createdByUserId: userId,
          createdAt: createdAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
          revokedAt: null,
          accessCount: 0,
          lastAccessedAt: null,
        };
      } catch (error) {
        if (attempt === 2) {
          throw error;
        }
      }
    }

    throw new Error("Failed to create share token");
  }

  function getTrackShare(token: string): PublicTrackShareRecord | null {
    const row = selectShareByToken.get(token) as PublicTrackShareRow | undefined;
    return row === undefined ? null : mapShareRow(row);
  }

  function getCollectionShare(token: string): PublicCollectionShareRecord | null {
    const row = selectCollectionShareByToken.get(token) as PublicCollectionShareRow | undefined;
    return row === undefined ? null : mapCollectionShareRow(row);
  }

  function getFolderShare(token: string): PublicFolderShareRecord | null {
    const row = selectFolderShareByToken.get(token) as PublicFolderShareRow | undefined;
    return row === undefined ? null : mapFolderShareRow(row);
  }

  function recordTrackShareAccess(token: string): void {
    touchShare.run({
      token,
      accessedAt: new Date().toISOString(),
    });
  }

  function recordCollectionShareAccess(token: string): void {
    touchCollectionShare.run({
      token,
      accessedAt: new Date().toISOString(),
    });
  }

  function recordFolderShareAccess(token: string): void {
    touchFolderShare.run({
      token,
      accessedAt: new Date().toISOString(),
    });
  }

  return {
    createTrackShare,
    getTrackShare,
    recordTrackShareAccess,
    createCollectionShare,
    getCollectionShare,
    recordCollectionShareAccess,
    createFolderShare,
    getFolderShare,
    recordFolderShareAccess,
  };
}
