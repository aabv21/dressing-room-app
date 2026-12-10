const mockBuild: { version: string | null; updateId: string | null; channel: string | null; embedded: boolean } = {
  version: '1.2.0',
  updateId: null,
  channel: null,
  embedded: false,
};
jest.mock('../../lib/appVersion', () => ({
  installedVersion: () => mockBuild.version,
  runningUpdate: () => ({ updateId: mockBuild.updateId, channel: mockBuild.channel, embedded: mockBuild.embedded }),
}));

import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, StyleSheet } from 'react-native';

import { I18nProvider } from '../../i18n/I18nProvider';
import { kvRemove, kvSet } from '../../lib/kv';
import { AboutSection } from '../AboutSection';

let openURL: jest.SpyInstance;

beforeEach(() => {
  mockBuild.version = '1.2.0';
  mockBuild.updateId = null;
  mockBuild.channel = null;
  mockBuild.embedded = false;
  kvRemove('locale-preference');
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

afterEach(() => {
  openURL.mockRestore();
});

test('the version alone for a build running what it shipped with', async () => {
  await render(<AboutSection />);

  expect(screen.getByText('Version 1.2.0')).toBeTruthy();
  expect(screen.queryByText(/update/)).toBeNull();
});

test('the channel and a short update id once an update is running', async () => {
  mockBuild.updateId = '3f2a9c1b-0000-4000-8000-000000000000';
  mockBuild.channel = 'preview';
  await render(<AboutSection />);

  expect(screen.getByText('preview · update 3f2a9c1b')).toBeTruthy();
});

test('a release build running its own bundle says built-in, so a later update shows the change', async () => {
  mockBuild.channel = 'preview';
  mockBuild.embedded = true;
  await render(<AboutSection />);
  expect(screen.getByText('preview · built-in')).toBeTruthy();
});

test('an unknown version says so', async () => {
  mockBuild.version = null;
  await render(<AboutSection />);
  expect(screen.getByText('Version not available')).toBeTruthy();
});

test('the privacy policy opens in English, and the contact row writes to the app address', async () => {
  await render(<AboutSection />);

  await fireEvent.press(screen.getByRole('link', { name: 'Privacy policy' }));
  expect(openURL).toHaveBeenCalledWith('https://aabv21.github.io/dressing-room-privacy/');

  await fireEvent.press(screen.getByRole('link', { name: 'Contact, hello.aabv21@gmail.com' }));
  expect(openURL).toHaveBeenCalledWith('mailto:hello.aabv21@gmail.com');
});

test('in Spanish the policy opens in Spanish', async () => {
  kvSet('locale-preference', 'es');
  await render(
    <I18nProvider>
      <AboutSection />
    </I18nProvider>,
  );

  expect(screen.getByText('Versión 1.2.0')).toBeTruthy();
  await fireEvent.press(screen.getByRole('link', { name: 'Política de privacidad' }));
  expect(openURL).toHaveBeenCalledWith('https://aabv21.github.io/dressing-room-privacy/es');
  expect(screen.getByRole('link', { name: 'Contacto, hello.aabv21@gmail.com' })).toBeTruthy();
});

test('each row is a 44 pt link whose text wraps at large sizes instead of being cut', async () => {
  await render(<AboutSection />);

  for (const name of ['Privacy policy', 'Contact, hello.aabv21@gmail.com']) {
    const row = screen.getByRole('link', { name });
    expect(StyleSheet.flatten(row.props.style as object)).toEqual(expect.objectContaining({ minHeight: 44 }));
  }
  for (const text of ['Version 1.2.0', 'Privacy policy', 'Contact', 'hello.aabv21@gmail.com']) {
    expect(screen.getByText(text).props.numberOfLines).toBeUndefined();
  }
});
