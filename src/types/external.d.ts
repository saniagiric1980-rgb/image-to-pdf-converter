declare module "gifenc" {
  export type GifPalette = number[][];
  export interface GifFrameOptions {
    palette?: GifPalette;
    delay?: number;
    repeat?: number;
    transparent?: boolean;
    transparentIndex?: number;
    first?: boolean;
    dispose?: number;
  }
  export interface GifEncoderInstance {
    writeHeader(): void;
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      opts?: GifFrameOptions,
    ): void;
    finish(): void;
    bytes(): Uint8Array;
    reset(): void;
  }
  export function GIFEncoder(opts?: { auto?: boolean }): GifEncoderInstance;
  export function quantize(
    rgba: Uint8Array,
    maxColors?: number,
    opts?: Record<string, unknown>,
  ): GifPalette;
  export function applyPalette(
    rgba: Uint8Array,
    palette: GifPalette,
    format?: string,
  ): Uint8Array;
}

declare module "turndown" {
  interface TurndownOptions {
    headingStyle?: string;
    codeBlockStyle?: string;
    bulletListMarker?: string;
  }
  class TurndownService {
    constructor(options?: TurndownOptions);
    turndown(html: string): string;
    addRule(key: string, rule: unknown): void;
  }
  export default TurndownService;
}

declare module "qrcode" {
  interface QrOptions {
    width?: number;
    margin?: number;
    errorCorrectionLevel?: string;
    color?: { dark?: string; light?: string };
    type?: string;
  }
  export function toDataURL(text: string, options?: QrOptions): Promise<string>;
  export function toString(text: string, options?: QrOptions): Promise<string>;
}
