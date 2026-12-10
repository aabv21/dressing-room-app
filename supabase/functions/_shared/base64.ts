// Bytes as base64, for photos sent to Claude or answered to the app.

// Base64 of every 3-byte-aligned chunk concatenates into the base64 of the whole buffer; chunking
// keeps `String.fromCharCode(...)` under the engine's argument limit.
const BASE64_CHUNK = 3 * 8192;

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + BASE64_CHUNK))));
  }
  return parts.join('');
}
