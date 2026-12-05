declare module "node-id3" {
  export interface NodeId3Tags {
    title?: string;
    artist?: string;
    album?: string;
    genre?: string;
    year?: string;
  }

  const NodeID3: {
    update(tags: NodeId3Tags, filePath: string): boolean | Error;
    write(tags: NodeId3Tags, filePath: string): boolean | Error;
  };

  export default NodeID3;
}

declare module "flac-tagger" {
  export type FlacTagValue = string | string[];
  export type FlacTagMap = Record<string, FlacTagValue | undefined>;

  export interface FlacTags {
    tagMap: FlacTagMap;
    picture?: unknown;
  }

  export function readFlacTags(filePath: string): Promise<FlacTags>;
  export function writeFlacTags(tags: FlacTags, filePath: string): Promise<void>;
}
