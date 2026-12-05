export interface AuthUser {
  id: number;
  username: string;
  isAdmin: boolean;
}

export interface AdminSessionEntry {
  sessionId: string;
  userId: number;
  username: string;
  isAdmin: boolean;
  sessionVersion: number;
  expiresAt: number;
  updatedAt: string;
}

export interface AdminListenerEntry {
  userId: number;
  username: string;
  isAdmin: boolean;
  updatedAt: string;
  isPlaying: boolean;
  contextLabel: string;
  currentTrack: {
    title: string;
    artist: string | null;
  } | null;
}
