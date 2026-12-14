// `web/poll/index.html`, the public poll page: its CSP pins its one inline script and style by hash, and its
// script, run here against a fake window and DOM, talks to `poll-public` the way its handler expects.
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const WEB = join(__dirname, '..', '..', '..', 'web');
const html = readFileSync(join(WEB, 'poll', 'index.html'), 'utf8');

const HOSTED = 'https://lkmolwiywnnmzmsarjmb.supabase.co';
const LOCAL_API = 'http://127.0.0.1:54421';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OWNER = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const POLL = '50000000-0000-4000-8000-000000000001';
const TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onPollTurnstileLoad';

const inner = (pattern: RegExp, source: string): string[] => [...source.matchAll(pattern)].map((match) => match[1] ?? '');
const scripts = (source: string): string[] => inner(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi, source);
const styles = (source: string): string[] => inner(/<style\b[^>]*>([\s\S]*?)<\/style\b[^>]*>/gi, source);
const hashOf = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
const cspOf = (source: string): string | undefined => /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(source)?.[1];

/** Just enough DOM for the page's script: elements it creates or finds by id, their text, attributes and clicks. */
class FakeElement {
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, (() => void)[]>();
  readonly style: Record<string, string> = {};
  text = '';
  className = '';
  hidden = false;
  disabled = false;
  src = '';
  alt = '';
  href = '';
  rel = '';
  async = false;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly tagName: string;
  constructor(tagName: string) {
    this.tagName = tagName;
  }
  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join(' ');
  }
  set textContent(value: string) {
    this.text = value;
    this.children.length = 0;
  }
  append(...nodes: (FakeElement | string)[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') {
        const text = new FakeElement('#text');
        text.text = node;
        this.children.push(text);
      } else this.children.push(node);
    }
  }
  appendChild(node: FakeElement): FakeElement {
    this.children.push(node);
    return node;
  }
  replaceChildren(...nodes: (FakeElement | string)[]): void {
    this.text = '';
    this.children.length = 0;
    this.append(...nodes);
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  focus(): void {}
  click(): void {
    if (this.disabled) return;
    for (const listener of this.listeners.get('click') ?? []) listener();
  }
  /** Every element under this one, depth first. */
  all(): FakeElement[] {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }
}

type Answer = { status: number; body: unknown } | 'offline';
type Sent = { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> };

type PageOptions = {
  hash?: string;
  origin?: string;
  languages?: string[];
  storage?: Map<string, string> | 'blocked';
  answers?: Answer[];
};

function openPage({ hash = `#${TOKEN}`, origin = 'https://aabv21.github.io', languages = ['en-US'], storage = new Map(), answers = [] }: PageOptions = {}) {
  const ids = new Map<string, FakeElement>();
  const head = new FakeElement('head');
  const root = new FakeElement('html');
  const sent: Sent[] = [];
  const queue = [...answers];
  const url = new URL(origin);
  const window: Record<string, unknown> = {
    location: { hash, protocol: url.protocol, hostname: url.hostname, origin: url.origin },
    navigator: { languages, language: languages[0] },
    crypto: webcrypto,
    localStorage:
      storage === 'blocked'
        ? {
            getItem: () => {
              throw new Error('SecurityError');
            },
            setItem: () => {
              throw new Error('SecurityError');
            },
          }
        : { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    fetch: (target: string, init: { method: string; headers: Record<string, string>; body: string }) => {
      sent.push({ url: target, method: init.method, headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> });
      const next = queue.shift() ?? { status: 500, body: { error: 'internal' } };
      if (next === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve({ ok: next.status < 300, status: next.status, json: () => Promise.resolve(next.body) });
    },
    setInterval: () => 0,
    clearInterval: () => undefined,
    listeners: new Map<string, () => void>(),
    addEventListener(type: string, listener: () => void) {
      (this.listeners as Map<string, () => void>).set(type, listener);
    },
    reloads: 0,
  };
  (window.location as Record<string, unknown>).reload = () => {
    window.reloads = (window.reloads as number) + 1;
  };
  const document = {
    documentElement: root,
    head,
    title: '',
    getElementById: (id: string): FakeElement => {
      const found = ids.get(id) ?? new FakeElement(`#${id}`);
      ids.set(id, found);
      return found;
    },
    createElement: (tag: string) => new FakeElement(tag),
  };
  const [script = ''] = scripts(html);
  vm.runInContext(script, vm.createContext({ window, document, URL, TextEncoder, Date, Math, JSON, Promise, Number, String, Array }));
  const byId = (id: string): FakeElement => document.getElementById(id);
  const buttons = (): FakeElement[] => byId('options').all().filter((node) => node.tagName === 'button');
  const images = (): FakeElement[] => byId('options').all().filter((node) => node.tagName === 'img');
  const page = (): string => ['title', 'lead', 'when', 'options', 'status', 'retry'].map((id) => (byId(id).hidden ? '' : byId(id).textContent)).join(' | ');
  return { window, document, root, head, sent, queue, byId, buttons, images, page };
}

/** Lets the page's promise chains run out; the SHA-256 digest settles on Node's thread pool, so real time passes too. */
async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setTimeout(resolve, 3));
}

const signed = (n: number, host = 'http://kong:8000'): string => `${host}/storage/v1/object/sign/garments/${OWNER}/polls/${POLL}/${String(n)}.webp?token=signed`;
const inAnHour = (): string => new Date(Date.now() + 61 * 60 * 1000).toISOString();

const openView = (overrides: Record<string, unknown> = {}) => ({
  status: 200,
  body: {
    question: 'which_one',
    optionCount: 2,
    expiresAt: inAnHour(),
    open: true,
    closed: false,
    myVote: null,
    counts: null,
    options: [
      { position: 1, imageUrl: signed(1) },
      { position: 2, imageUrl: signed(2) },
    ],
    captchaSiteKey: null,
    ...overrides,
  },
});

describe('the page and its CSP', () => {
  test('one inline script and one inline style, no external script tag, no inline handlers or styles, no HTML injection', () => {
    expect(scripts(html)).toHaveLength(1);
    expect(styles(html)).toHaveLength(1);
    expect(html).not.toMatch(/<script[^>]*\bsrc=/);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html).not.toMatch(/\sstyle=/i);
    expect(scripts(html)[0]).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
  });

  test('allows only its own pinned code, the API host (hosted, or the local stack) and Cloudflare challenges', () => {
    const [script = '', style = ''] = [scripts(html)[0], styles(html)[0]];
    expect(cspOf(html)).toBe(
      [
        "default-src 'none'",
        `script-src ${hashOf(script)} https://challenges.cloudflare.com`,
        `style-src ${hashOf(style)}`,
        `img-src ${HOSTED} ${LOCAL_API}`,
        `connect-src ${HOSTED} ${LOCAL_API} https://challenges.cloudflare.com`,
        'frame-src https://challenges.cloudflare.com',
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; '),
    );
  });

  test('is never indexed and never sends a referrer', () => {
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
  });

  test('holds every element the script fills', () => {
    for (const id of ['title', 'lead', 'when', 'options', 'check', 'status', 'retry', 'foot']) expect(html).toContain(`id="${id}"`);
  });
});

describe('opening the link', () => {
  test.each([[''], ['#'], ['#short'], [`#${TOKEN}x`], ['#AbCdEfGhIjKlMnOpQrSt+=']])('a missing or malformed token (%p) says so and calls nothing', async (hash) => {
    const page = openPage({ hash });
    await settle();
    expect(page.sent).toHaveLength(0);
    expect(page.byId('title').textContent).toBe("This link doesn't work");
  });

  test('asks the hosted function, the token only in the POST body, with one voter id kept for this poll', async () => {
    const storage = new Map<string, string>();
    const page = openPage({ storage, answers: [openView()] });
    await settle();
    expect(page.sent).toHaveLength(1);
    const [request] = page.sent;
    expect(request?.url).toBe(`${HOSTED}/functions/v1/poll-public`);
    expect(request?.url).not.toContain(TOKEN);
    expect(request?.method).toBe('POST');
    expect(request?.headers).toEqual({ 'content-type': 'application/json' });
    expect(request?.body).toEqual({ op: 'view', token: TOKEN, voterId: expect.stringMatching(UUID) as unknown });
    const key = `dr-poll-voter-${createHash('sha256').update(TOKEN).digest('hex').slice(0, 16)}`;
    expect(storage.get(key)).toBe(request?.body.voterId);

    const again = openPage({ storage, answers: [openView()] });
    await settle();
    expect(again.sent[0]?.body.voterId).toBe(request?.body.voterId);
  });

  test.each([['http://127.0.0.1:54497'], ['http://localhost:54497']])('served from %s, asks the local stack instead', async (origin) => {
    const page = openPage({ origin, answers: [openView()] });
    await settle();
    expect(page.sent[0]?.url).toBe(`${LOCAL_API}/functions/v1/poll-public`);
  });

  test('still works with storage blocked (a private window), with a voter id for this visit', async () => {
    const page = openPage({ storage: 'blocked', answers: [openView()] });
    await settle();
    expect(page.sent[0]?.body.voterId).toMatch(UUID);
    expect(page.buttons()).toHaveLength(2);
  });
  test('another poll link opened in the same tab loads that poll', async () => {
    const page = openPage({ answers: [openView()] });
    await settle();
    (page.window.listeners as Map<string, () => void>).get('hashchange')?.();
    expect(page.window.reloads).toBe(1);
  });
});

describe('an open poll', () => {
  test('shows the question, each option from the API origin, a vote button each, and no counts', async () => {
    const page = openPage({ answers: [openView()] });
    await settle();
    expect(page.byId('title').textContent).toBe('Which one should I wear?');
    expect(page.images().map((image) => image.src)).toEqual([signed(1, HOSTED), signed(2, HOSTED)]);
    expect(page.images().map((image) => image.alt)).toEqual(['Option 1', 'Option 2']);
    expect(page.buttons().map((button) => button.getAttribute('aria-label'))).toEqual(['Vote for option 1', 'Vote for option 2']);
    expect(page.byId('when').textContent).toBe('Closes in 1 h');
    expect(page.page()).not.toMatch(/%|votes/);
  });

  test('never loads an image from anywhere but a signed Storage path on its own API host', async () => {
    const page = openPage({ answers: [openView({ options: [{ position: 1, imageUrl: 'https://evil.example/storage/v1/object/sign/garments/x.webp' }, { position: 2, imageUrl: 'https://evil.example/a.png' }, { position: 3, imageUrl: 'javascript:alert(1)' }, { position: 4, imageUrl: null }] })] });
    await settle();
    expect(page.images().map((image) => image.src)).toEqual([`${HOSTED}/storage/v1/object/sign/garments/x.webp`]);
    expect(page.byId('options').textContent).toContain('Image unavailable');
  });

  test('a vote sends the option, then shows the counts, the share and the pick', async () => {
    const page = openPage({ answers: [openView(), openView({ myVote: 2, counts: [1, 3] })] });
    await settle();
    page.buttons()[1]?.click();
    await settle();
    expect(page.sent[1]?.body).toEqual({ op: 'vote', token: TOKEN, voterId: page.sent[0]?.body.voterId, option: 2 });
    expect(page.buttons()).toHaveLength(0);
    const results = page.byId('options').textContent;
    expect(results).toContain('1 vote');
    expect(results).toContain('25%');
    expect(results).toContain('3 votes');
    expect(results).toContain('75%');
    expect(results).toContain('Your pick');
    expect(page.byId('lead').textContent).toBe("Thanks for voting. Here's how it's going.");
  });

  test('someone who voted before sees the result straight away', async () => {
    const page = openPage({ answers: [openView({ myVote: 1, counts: [2, 0] })] });
    await settle();
    expect(page.buttons()).toHaveLength(0);
    expect(page.byId('options').textContent).toContain('100%');
  });

  test.each([
    [{ status: 429, body: { error: 'rate_limited' } }, 'Too many votes from your network right now. Try again in a while.'],
    [{ status: 409, body: { error: 'network_limit' } }, 'Enough votes have come from your network for this poll.'],
    [{ status: 409, body: { error: 'full' } }, 'This poll already has all the votes it can take.'],
    [{ status: 403, body: { error: 'captcha' } }, "The check didn't pass. Try voting again."],
    ['offline' as const, "Couldn't reach the poll. Check your connection and try again."],
  ])('a refused or lost vote (%p) says why and leaves the buttons', async (answer, message) => {
    const page = openPage({ answers: [openView(), answer] });
    await settle();
    page.buttons()[0]?.click();
    await settle();
    expect(page.byId('status').textContent).toBe(message);
    expect(page.buttons().every((button) => !button.disabled)).toBe(true);
  });

  test('a vote that lands after the end shows the ended poll', async () => {
    const page = openPage({ answers: [openView(), { status: 410, body: { error: 'closed' } }, openView({ open: false, options: [] })] });
    await settle();
    page.buttons()[0]?.click();
    await settle();
    expect(page.sent.map((request) => request.body.op)).toEqual(['view', 'vote', 'view']);
    expect(page.byId('lead').textContent).toBe('This poll has ended. Results show only to people who voted.');
  });
});

describe('the other states', () => {
  test('an ended poll someone never voted on shows no images and no result', async () => {
    const page = openPage({ answers: [openView({ open: false, options: [] })] });
    await settle();
    expect(page.images()).toHaveLength(0);
    expect(page.byId('when').textContent).toBe('Ended');
  });

  test('a poll closed early says so', async () => {
    const page = openPage({ answers: [openView({ open: false, closed: true, myVote: 1, counts: [1, 1] })] });
    await settle();
    expect(page.byId('when').textContent).toBe('Closed early by the person who asked');
    expect(page.byId('lead').textContent).toBe("This poll has ended. Here's the final result.");
  });

  test('a token no poll has, or polls turned off, reads as a broken link', async () => {
    const page = openPage({ answers: [{ status: 404, body: { error: 'not_found' } }] });
    await settle();
    expect(page.byId('title').textContent).toBe("This link doesn't work");
  });

  test('a failed load offers a retry that loads again', async () => {
    const page = openPage({ answers: ['offline', openView()] });
    await settle();
    expect(page.byId('status').textContent).toBe("Couldn't reach the poll. Check your connection and try again.");
    expect(page.byId('retry').hidden).toBe(false);
    page.byId('retry').click();
    await settle();
    expect(page.buttons()).toHaveLength(2);
    expect(page.byId('retry').hidden).toBe(true);
  });
});

describe('in Spanish', () => {
  test('a Spanish browser gets the Spanish page', async () => {
    const page = openPage({ languages: ['es-CO', 'en'], answers: [openView({ question: 'tonight' })] });
    await settle();
    expect(page.root.getAttribute('lang')).toBe('es');
    expect(page.byId('title').textContent).toBe('¿Cuál para esta noche?');
    expect(page.images().map((image) => image.alt)).toEqual(['Opción 1', 'Opción 2']);
    expect(page.byId('when').textContent).toBe('Cierra en 1 h');
  });

  test('the first supported language wins, English otherwise', async () => {
    const french = openPage({ languages: ['fr-FR', 'es-MX'], answers: [openView()] });
    await settle();
    expect(french.root.getAttribute('lang')).toBe('es');
    const none = openPage({ languages: ['fr-FR'], answers: [openView()] });
    await settle();
    expect(none.root.getAttribute('lang')).toBe('en');
  });
});

describe('the Turnstile check', () => {
  const KEY = '1x00000000000000000000AA';

  test("with the owner's site key, loads Turnstile once and votes with its token", async () => {
    const page = openPage({ answers: [openView({ captchaSiteKey: KEY }), openView({ myVote: 1, counts: [1, 0] })] });
    await settle();
    const added = page.head.children.filter((node) => node.tagName === 'script');
    expect(added.map((node) => node.src)).toEqual([TURNSTILE]);
    const rendered: Record<string, unknown>[] = [];
    page.window.turnstile = {
      render: (_target: unknown, options: Record<string, unknown>) => {
        rendered.push(options);
        return 'widget-1';
      },
      reset: () => undefined,
    };
    (page.window.onPollTurnstileLoad as () => void)();
    expect(rendered[0]).toMatchObject({ sitekey: KEY, action: 'poll_vote', appearance: 'interaction-only' });

    page.buttons()[0]?.click();
    await settle();
    // No token yet: the vote waits for the check.
    expect(page.sent).toHaveLength(1);
    expect(page.byId('status').textContent).toBe("Checking you're not a robot…");
    (rendered[0]?.callback as (token: string) => void)('solved-token');
    await settle();
    expect(page.sent[1]?.body).toMatchObject({ op: 'vote', option: 1, captchaToken: 'solved-token' });
  });

  test('without a site key, or with a malformed one, loads nothing', async () => {
    for (const captchaSiteKey of [null, '"><b>']) {
      const page = openPage({ answers: [openView({ captchaSiteKey })] });
      await settle();
      expect(page.head.children).toHaveLength(0);
    }
  });
});
