// A photo sent as base64 in a JSON body, checked at the trust boundary: the body read through a byte
// cap, then standard base64 of a bounded size whose first bytes match the declared type.

import { EXTRACTION_MEDIA_TYPES, type ExtractionMediaType } from './extraction.ts';

/** Decoded bytes; the app sends a photo of a few hundred KB at most, so this only stops abuse. */
export const MAX_IMAGE_BYTES = 1_500_000;
/** The request body: the image's base64 (4/3 of `MAX_IMAGE_BYTES`) plus room for the other fields. */
export const MAX_BODY_BYTES = 2_100_000;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The decoded size of well-formed base64, or null when it isn't. */
function decodedSize(image: string): number | null {
  if (image.length === 0 || image.length % 4 !== 0 || !BASE64.test(image)) return null;
  const padding = image.endsWith('==') ? 2 : image.endsWith('=') ? 1 : 0;
  return (image.length / 4) * 3 - padding;
}

/** Whether the first bytes are the declared format's: a JPEG's SOI marker or a WebP's RIFF…WEBP header. */
function signatureMatches(image: string, mediaType: ExtractionMediaType): boolean {
  const head = Uint8Array.from(atob(image.slice(0, 16)), (char) => char.charCodeAt(0));
  const text = (from: number, to: number): string => String.fromCharCode(...head.subarray(from, to));
  if (mediaType === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP';
}

/**
 * The JSON body, read through a byte count that stops at `MAX_BODY_BYTES` (a declared length over it
 * is refused unread), so an oversized or endless body never reaches the parser; null when not JSON.
 */
export async function readCappedJson(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return 'too_large';
  const reader = request.body?.getReader();
  if (reader === undefined) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return 'too_large';
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

/** A body's `image` and `mediaType` fields: `too_large` over `MAX_IMAGE_BYTES`, null when malformed. */
export function readImage(image: unknown, mediaType: unknown): { image: string; mediaType: ExtractionMediaType } | 'too_large' | null {
  const knownType = EXTRACTION_MEDIA_TYPES.find((candidate) => candidate === mediaType);
  if (typeof image !== 'string' || knownType === undefined) return null;
  // Checked on the length first, so an oversized body is refused before the regex walks it.
  if (Math.floor(image.length / 4) * 3 - 2 > MAX_IMAGE_BYTES) return 'too_large';
  const size = decodedSize(image);
  if (size === null || size < 12 || !signatureMatches(image, knownType)) return null;
  if (size > MAX_IMAGE_BYTES) return 'too_large';
  return { image, mediaType: knownType };
}
