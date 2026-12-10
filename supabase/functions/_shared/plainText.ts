// A model's text as plain text for the app, shared by the stylist's reply and the resale draft
// (docs/red-team.md#enum-bounded-outputs-and-the-sanitizers).

const UUID_ANYWHERE = /[([]?\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\s*[)\]]?/gi;
const LINK = /\b(?:https?:\/\/|www\.)\S+/gi;

/** C0 and C1 controls, zero-width and bidi marks: they'd hide or reorder text in the app. */
function invisible(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

/** `text` on one line without ids, links, Markdown markers or invisible characters. */
export function plainText(text: string): string {
  return Array.from(text, (char) => (invisible(char.codePointAt(0) ?? 0) ? ' ' : char))
    .join('')
    .replace(UUID_ANYWHERE, ' ')
    .replace(LINK, ' ')
    .replace(/[*`#]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}
