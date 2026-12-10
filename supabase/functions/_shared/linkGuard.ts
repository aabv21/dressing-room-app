// Which links `import-link` may fetch: the syntax rules (also the app's precheck) and the address
// rules every resolved hop must pass (docs/red-team.md#link-import-ssrf).

export const MAX_LINK_LENGTH = 2048;

export type LinkRefusal = 'invalid' | 'not_https' | 'port' | 'credentials' | 'ip_literal' | 'internal_name';

/** A lookup of the two record types used: `[]` when the name has none of that type; rejects when the lookup fails. */
export type ResolveDns = (host: string, type: 'A' | 'AAAA', options: { signal: AbortSignal }) => Promise<string[]>;

/** `Deno.resolveDns` as a `ResolveDns`: its `NotFound` (no records of that type) is an empty answer; any other failure stays one. */
export function denoResolver(lookup: ResolveDns, isNotFound: (error: unknown) => boolean): ResolveDns {
  return (host, type, options) =>
    lookup(host, type, options).catch((error: unknown) => {
      if (isNotFound(error)) return [];
      throw error;
    });
}

const DOTTED_IPV4 = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

/** Names that only mean something inside a network; a host equal to one or under it is refused. */
const INTERNAL_SUFFIXES = ['localhost', 'local', 'internal', 'intranet', 'lan', 'home', 'corp', 'localdomain', 'svc', 'arpa'];

/**
 * The WHATWG parser has already turned `2130706433`, `0x7f.1` and `127.1` into a dotted IPv4, so one
 * pattern catches every IPv4 form. Every IP literal is refused, public or not: a store has a name.
 */
export function checkLink(raw: string): { ok: true; url: URL } | { ok: false; refusal: LinkRefusal } {
  const text = raw.trim();
  if (text === '' || text.length > MAX_LINK_LENGTH) return { ok: false, refusal: 'invalid' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, refusal: 'invalid' };
  }
  if (url.protocol !== 'https:') return { ok: false, refusal: 'not_https' };
  if (url.username !== '' || url.password !== '') return { ok: false, refusal: 'credentials' };
  // The parser drops a default `:443`, so any port left is another one.
  if (url.port !== '') return { ok: false, refusal: 'port' };
  const host = url.hostname.replace(/\.$/, '');
  if (host.startsWith('[') || DOTTED_IPV4.test(host)) return { ok: false, refusal: 'ip_literal' };
  if (!host.includes('.') || INTERNAL_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
    return { ok: false, refusal: 'internal_name' };
  }
  return { ok: true, url };
}

function ipv4(text: string): number | null {
  if (!DOTTED_IPV4.test(text)) return null;
  const octets = text.split('.').map(Number);
  if (octets.some((octet) => octet > 255)) return null;
  return octets.reduce((value, octet) => value * 256 + octet, 0);
}

/** [first address, prefix length]: loopback, private, CGNAT, link-local (cloud metadata), test, multicast and reserved. */
const BLOCKED_IPV4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function inRange(address: number, [base, bits]: readonly [string, number]): boolean {
  const size = 2 ** (32 - bits);
  const start = ipv4(base) ?? 0;
  return address >= start && address < start + size;
}

/** The eight 16-bit words, or null for anything that isn't a plain IPv6 address (a zone id included). */
function ipv6Words(text: string): number[] | null {
  if (text.includes('%')) return null;
  let hex = text;
  const tailAt = text.lastIndexOf(':');
  const tail = text.slice(tailAt + 1);
  if (tail.includes('.')) {
    const embedded = ipv4(tail);
    if (embedded === null) return null;
    hex = `${text.slice(0, tailAt + 1)}${(embedded >>> 16).toString(16)}:${(embedded & 0xffff).toString(16)}`;
  }
  const halves = hex.split('::');
  if (halves.length > 2) return null;
  const words = (part: string): number[] =>
    part === '' ? [] : part.split(':').map((word) => (/^[0-9a-f]{1,4}$/i.test(word) ? parseInt(word, 16) : Number.NaN));
  const left = words(halves[0] ?? '');
  const right = halves.length === 2 ? words(halves[1] ?? '') : [];
  if ([...left, ...right].some(Number.isNaN)) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - left.length - right.length;
  return missing < 1 ? null : [...left, ...Array<number>(missing).fill(0), ...right];
}

/**
 * Global unicast (`2000::/3`) only, minus the IETF protocol block (Teredo, ORCHID), documentation
 * prefixes and 6to4, whose embedded IPv4 could be private. So `::1`, mapped IPv4, ULA (AWS's
 * `fd00:ec2::254`), link-local and multicast are all refused.
 */
function isPublicIpv6(words: readonly number[]): boolean {
  const [first = 0, second = 0] = words;
  if ((first & 0xe000) !== 0x2000) return false;
  if (first === 0x2001 && (second < 0x0200 || second === 0x0db8)) return false;
  if (first === 0x2002) return false;
  return !(first === 0x3fff && (second & 0xf000) === 0);
}

/** Whether a resolved address is on the public internet; anything unparsable isn't. */
export function isPublicAddress(address: string): boolean {
  const v4 = ipv4(address);
  if (v4 !== null) return !BLOCKED_IPV4.some((range) => inRange(v4, range));
  const v6 = ipv6Words(address);
  return v6 !== null && isPublicIpv6(v6);
}

/**
 * Every A and AAAA answer must be public: one private address among public ones (a rebinding setup)
 * refuses the host. `unresolved` when either lookup fails (it may have hidden a private answer, so the
 * other's public one isn't trusted) or neither has a record.
 */
export async function resolvesPublic(host: string, resolveDns: ResolveDns, signal: AbortSignal): Promise<'public' | 'private' | 'unresolved'> {
  const answers = await Promise.allSettled([resolveDns(host, 'A', { signal }), resolveDns(host, 'AAAA', { signal })]);
  if (answers.some((answer) => answer.status === 'rejected')) return 'unresolved';
  const addresses = answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
  if (addresses.length === 0) return 'unresolved';
  return addresses.every(isPublicAddress) ? 'public' : 'private';
}

// Quotes (ASCII, curly and guillemets), angle brackets and braces can't be in a shared link; parentheses
// can (a product path), so they're balanced afterwards.
const LINK = /https?:\/\/[^\s<>"'«»“”‘’‹›{}[\]]+/iu;
/** What can end a sentence but not a link: punctuation, emoji (with their modifiers and joiners) and symbols. */
const TRAILING = /[.,;:!?…\p{Extended_Pictographic}\p{Emoji_Modifier}\p{So}‍️⃣]$/u;

/** The first web link in a shared text ("Look at this! https://…."), without the sentence's punctuation or emoji. */
export function firstLink(text: string): string | null {
  const match = LINK.exec(text);
  if (match === null) return null;
  let link = match[0];
  for (;;) {
    const opened = link.split('(').length;
    const closed = link.split(')').length;
    if (TRAILING.test(link)) link = Array.from(link).slice(0, -1).join('');
    else if (link.endsWith(')') && closed > opened) link = link.slice(0, -1);
    else return link;
  }
}
