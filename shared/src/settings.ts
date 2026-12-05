/** Типы настроек сервера и запросов к ним. */

export interface HealthResponse {
  name: string;
  ok: boolean;
}

export interface ServerSettingsResponse {
  appDisplayName: string;
  lyricsLookupEnabled: boolean;
  folderTopTracksEnabled: boolean;
  allowIframeEmbedding: boolean;
}

export interface UpdateServerSettingsRequest {
  appDisplayName?: string;
  lyricsLookupEnabled?: boolean;
  folderTopTracksEnabled?: boolean;
  allowIframeEmbedding?: boolean;
}
