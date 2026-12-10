/** @jest-environment node */
// supabase/functions/_shared/__tests__/linkGuard.test.ts
import { checkLink, firstLink, isPublicAddress, MAX_LINK_LENGTH, resolvesPublic, type ResolveDns } from '../linkGuard.ts';

describe('checkLink: what is refused before any network use', () => {
  test.each([
    ['http://shop.example/p/1', 'not_https'],
    ['ftp://shop.example/p/1', 'not_https'],
    ['https://shop.example:8443/p/1', 'port'],
    ['https://shop.example:80/p/1', 'port'],
    ['https://user:pass@shop.example/p/1', 'credentials'],
    ['https://user@shop.example/p/1', 'credentials'],
    ['https://127.0.0.1/', 'ip_literal'],
    ['https://2130706433/', 'ip_literal'],
    ['https://0x7f.1/', 'ip_literal'],
    ['https://127.1/', 'ip_literal'],
    ['https://8.8.8.8/', 'ip_literal'],
    ['https://[::1]/', 'ip_literal'],
    ['https://[::ffff:7f00:1]/', 'ip_literal'],
    ['https://[2606:4700:10::ac42:93f3]/', 'ip_literal'],
    ['https://localhost/', 'internal_name'],
    ['https://localhost./', 'internal_name'],
    ['https://%6c%6fcalhost/', 'internal_name'],
    ['https://app.localhost/', 'internal_name'],
    ['https://printer/', 'internal_name'],
    ['https://metadata.google.internal/computeMetadata/v1/', 'internal_name'],
    ['https://host.docker.internal/', 'internal_name'],
    ['https://nas.local/', 'internal_name'],
    ['https://router.lan/', 'internal_name'],
    ['https://box.home.arpa/', 'internal_name'],
    ['https://kubernetes.default.svc/', 'internal_name'],
    ['https://1.0.0.10.in-addr.arpa/', 'internal_name'],
    ['not a url', 'invalid'],
    ['', 'invalid'],
    [`https://shop.example/${'a'.repeat(MAX_LINK_LENGTH)}`, 'invalid'],
  ])('%s is refused as %s', (raw, refusal) => {
    expect(checkLink(raw)).toEqual({ ok: false, refusal });
  });

  test.each([
    ['https://shop.example/p?id=1', 'https://shop.example/p?id=1'],
    ['  https://SHOP.example:443/p  ', 'https://shop.example/p'],
    ['https://tienda.exämple.co/camisa', 'https://tienda.xn--exmple-cua.co/camisa'],
  ])('%s passes as %s', (raw, href) => {
    const result = checkLink(raw);
    expect(result.ok).toBe(true);
    expect(result.ok ? result.url.href : null).toBe(href);
  });
});

describe('isPublicAddress: the resolved addresses a fetch may reach', () => {
  test.each([
    '0.0.0.0',
    '0.250.250.254',
    '10.1.2.3',
    '100.64.0.1',
    '100.100.100.200',
    '127.0.0.1',
    '127.255.0.9',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.0.0.192',
    '192.0.2.10',
    '192.88.99.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:10.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::a00:1',
    'fc00::1',
    'fd00:ec2::254',
    'fe80::1',
    'fec0::1',
    'ff02::1',
    '2001::1',
    '2001:db8::1',
    '2002:a00:1::1',
    '3fff::1',
    'fe80::1%eth0',
    'not-an-address',
    '1.2.3',
    '1.2.3.256',
  ])('%s is not public', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  test.each(['93.184.215.14', '172.66.147.243', '8.8.8.8', '100.63.255.255', '172.32.0.1', '2606:4700:10::ac42:93f3', '2800:3f0:4005:41b::200e'])(
    '%s is public',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe('resolvesPublic', () => {
  const signal = new AbortController().signal;
  const dns =
    (answers: { A?: string[] | Error; AAAA?: string[] | Error }): ResolveDns =>
    (_host, type) => {
      const answer = type === 'A' ? answers.A : answers.AAAA;
      if (answer === undefined) return Promise.reject(new Error('NotFound'));
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    };

  test('every A and AAAA address public: public', async () => {
    await expect(resolvesPublic('shop.example', dns({ A: ['93.184.215.14'], AAAA: ['2606:4700:10::ac42:93f3'] }), signal)).resolves.toBe('public');
  });

  test('one private address among public ones: private', async () => {
    await expect(resolvesPublic('rebind.example', dns({ A: ['93.184.215.14', '127.0.0.1'] }), signal)).resolves.toBe('private');
  });

  test('a private IPv6 answer with a public IPv4 one: private', async () => {
    await expect(resolvesPublic('mixed.example', dns({ A: ['93.184.215.14'], AAAA: ['::1'] }), signal)).resolves.toBe('private');
  });

  test('only an AAAA answer is enough', async () => {
    await expect(resolvesPublic('v6.example', dns({ A: new Error('NotFound'), AAAA: ['2606:4700:10::ac42:93f3'] }), signal)).resolves.toBe('public');
  });

  test('no answer at all: unresolved', async () => {
    await expect(resolvesPublic('gone.example', dns({}), signal)).resolves.toBe('unresolved');
  });

  test('passes the deadline signal to each lookup', async () => {
    const seen: AbortSignal[] = [];
    const recording: ResolveDns = (_host, _type, options) => {
      seen.push(options.signal);
      return Promise.resolve(['93.184.215.14']);
    };
    await resolvesPublic('shop.example', recording, signal);
    expect(seen).toEqual([signal, signal]);
  });
});

describe('firstLink: the link in a shared text', () => {
  test.each([
    ['https://shop.example/p/1', 'https://shop.example/p/1'],
    ['Mira esto! https://shop.example/p/1.', 'https://shop.example/p/1'],
    ['(https://a.example/x)', 'https://a.example/x'],
    ['I found this amazing item on SHEIN! https://api-shein.example/h5/sharejump/appjump?link=AbC12&lan=es, check it', 'https://api-shein.example/h5/sharejump/appjump?link=AbC12&lan=es'],
    ['Title\nhttp://old.example/p?x=1!', 'http://old.example/p?x=1'],
    ['"https://q.example/a"', 'https://q.example/a'],
    ['two https://one.example/a and https://two.example/b', 'https://one.example/a'],
  ])('%j → %s', (text, link) => {
    expect(firstLink(text)).toBe(link);
  });

  test.each(['no link here', '', 'shop.example/p/1', 'mailto:hello@example.com'])('%j has none', (text) => {
    expect(firstLink(text)).toBeNull();
  });
});
