declare module 'music-metadata' {
  export interface IAudioMetadata {
    common: {
      title?: string;
      artist?: string;
      album?: string;
      genre?: string[];
      year?: number;
      date?: string;
      picture?: Array<{
        format?: string;
        data: Uint8Array;
      }>;
    };
    format: {
      duration?: number;
    };
  }

  export interface IParseFileOptions {
    skipPostHeaders?: boolean;
  }

  export function parseStream(stream: import("node:stream").Readable, fileInfo: { path: string; size: number }, options?: IParseFileOptions): Promise<IAudioMetadata>;
  export function parseFile(filePath: string, options?: IParseFileOptions): Promise<IAudioMetadata>;
}
