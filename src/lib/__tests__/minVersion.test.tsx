jest.mock('../supabase', () => ({ supabase: {} }));

import { renderHook, waitFor } from '@testing-library/react-native';

import { DEFAULT_UPDATE_URL, updatePageUrl } from '../links';
import { fetchMinAppVersion, useMinVersionGate, type MinVersionClient } from '../minVersion';

type Answer = { data: unknown; error: { message: string } | null };

function fakeClient(answer: () => Promise<Answer>): { client: MinVersionClient; rpc: jest.Mock } {
  const rpc = jest.fn((name: string) => {
    expect(name).toBe('min_app_version');
    return answer();
  });
  return { client: { rpc } as unknown as MinVersionClient, rpc };
}

const answers = (data: unknown): (() => Promise<Answer>) => () => Promise.resolve({ data, error: null });

describe('fetchMinAppVersion', () => {
  test("the server's version", async () => {
    expect(await fetchMinAppVersion(fakeClient(answers('1.2.0')).client)).toBe('1.2.0');
  });

  test('null on an error answer, a throw or a non-string', async () => {
    expect(await fetchMinAppVersion(fakeClient(() => Promise.resolve({ data: null, error: { message: 'PGRST202' } })).client)).toBeNull();
    expect(await fetchMinAppVersion(fakeClient(() => Promise.reject(new TypeError('Network request failed'))).client)).toBeNull();
    expect(await fetchMinAppVersion(fakeClient(answers(120)).client)).toBeNull();
  });
});

describe('useMinVersionGate', () => {
  test('ok while the answer is pending, blocked once it says this build is too old', async () => {
    let resolve: (answer: Answer) => void = () => undefined;
    const pending = new Promise<Answer>((done) => {
      resolve = done;
    });
    const { client } = fakeClient(() => pending);
    const { result } = await renderHook(() => useMinVersionGate(client, '1.0.0'));

    expect(result.current).toBe('ok');
    resolve({ data: '1.2.0', error: null });
    await waitFor(() => {
      expect(result.current).toBe('blocked');
    });
  });

  test.each([
    ['the same version', answers('1.0.0'), '1.0.0'],
    ['a failed check', () => Promise.reject(new Error('offline')), '1.0.0'],
    ['an unreadable answer', answers('soon'), '1.0.0'],
    ['an unknown installed version', answers('9.0.0'), null],
  ])('%s never blocks', async (_name, answer, installed) => {
    const { client, rpc } = fakeClient(answer);
    const { result } = await renderHook(() => useMinVersionGate(client, installed));

    await waitFor(() => {
      expect(rpc).toHaveBeenCalled();
    });
    expect(result.current).toBe('ok');
  });
});

describe('updatePageUrl', () => {
  const original = process.env.EXPO_PUBLIC_UPDATE_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_UPDATE_URL;
    else process.env.EXPO_PUBLIC_UPDATE_URL = original;
  });

  test('the published privacy site until a store listing exists', () => {
    delete process.env.EXPO_PUBLIC_UPDATE_URL;
    expect(updatePageUrl()).toBe('https://aabv21.github.io/dressing-room-privacy/');
    expect(DEFAULT_UPDATE_URL).toBe('https://aabv21.github.io/dressing-room-privacy/');
  });

  test('EXPO_PUBLIC_UPDATE_URL when it is an https URL', () => {
    process.env.EXPO_PUBLIC_UPDATE_URL = 'https://play.google.com/store/apps/details?id=com.aabv21.dressingroom';
    expect(updatePageUrl()).toBe('https://play.google.com/store/apps/details?id=com.aabv21.dressingroom');
    process.env.EXPO_PUBLIC_UPDATE_URL = 'javascript:alert(1)';
    expect(updatePageUrl()).toBe(DEFAULT_UPDATE_URL);
  });
});
