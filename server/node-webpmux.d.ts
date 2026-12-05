declare module 'node-webpmux' {
  export class Image {
    exif: Buffer;
    width: number;
    height: number;
    hasAnim: boolean;
    load(fileOrBuffer: string | Buffer): Promise<void>;
    save(fileOrNull: string | null): Promise<Buffer>;
    static fromBuffer(buffer: Buffer): Promise<Image>;
  }
  const webp: {
    Image: typeof Image;
  };
  export default webp;
}
