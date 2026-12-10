import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { LAUNDRY_DEFAULTS } from '../../test/profileFixture';
import { LaundrySection } from '../LaundrySection';
import { saveProfile, type ProfilePatch } from '../profileRepository';

const mockAuth: { profile: ProfilePatch; replaceProfileLocal: jest.Mock } = {
  profile: { ...LAUNDRY_DEFAULTS },
  replaceProfileLocal: jest.fn(),
};
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('../profileRepository', () => ({ saveProfile: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- the sheet reads Reduce Motion; see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../../test/reanimatedMock'));

const mockedSave = jest.mocked(saveProfile);

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.profile = { ...LAUNDRY_DEFAULTS };
  mockedSave.mockResolvedValue({ ok: true });
});

const automatic = 'Move worn clothes to the laundry automatically';

test('the switch shows the stored choice and saves a change at once', async () => {
  await render(<LaundrySection userId="user-1" />);
  expect(screen.getByRole('switch', { name: automatic })).toBeChecked();

  await fireEvent(screen.getByRole('switch', { name: automatic }), 'valueChange', false);

  await waitFor(() => {
    expect(mockedSave).toHaveBeenCalledWith('user-1', { laundry_auto: false });
  });
  expect(mockAuth.replaceProfileLocal).toHaveBeenCalledWith({ laundry_auto: false });
});

test('a failed save puts the switch back and says why', async () => {
  mockedSave.mockResolvedValue({ ok: false, error: 'profile.error.network' });
  await render(<LaundrySection userId="user-1" />);

  await fireEvent(screen.getByRole('switch', { name: automatic }), 'valueChange', false);

  expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
  expect(screen.getByRole('switch', { name: automatic })).toBeChecked();
  expect(mockAuth.replaceProfileLocal).not.toHaveBeenCalled();
});

async function openSheet(): Promise<void> {
  await render(<LaundrySection userId="user-1" />);
  await fireEvent.press(screen.getByRole('button', { name: 'Wears before washing' }));
}

const valueOf = (slot: string): string => String(within(screen.getByTestId(`wash-after-${slot}`)).getByTestId('wash-after-value').props.children);

test('the sheet lists every slot with its wears before washing', async () => {
  await openSheet();

  expect(valueOf('top')).toBe('After 2 wears');
  expect(valueOf('bottom')).toBe('After 4 wears');
  expect(valueOf('one_piece')).toBe('After 2 wears');
  expect(valueOf('outerwear')).toBe('After 8 wears');
  for (const slot of ['shoes', 'bag', 'headwear', 'accessory']) expect(valueOf(slot)).toBe('Never');
});

test('fewer from 1 is never, more from never is 1, and 30 is the most', async () => {
  mockAuth.profile = { ...LAUNDRY_DEFAULTS, wash_after_top: 1, wash_after_outerwear: 30 };
  await openSheet();

  await fireEvent.press(screen.getByRole('button', { name: 'Fewer wears for Tops' }));
  expect(valueOf('top')).toBe('Never');
  expect(screen.getByRole('button', { name: 'Fewer wears for Tops' })).toBeDisabled();

  await fireEvent.press(screen.getByRole('button', { name: 'More wears for Shoes' }));
  expect(valueOf('shoes')).toBe('After 1 wear');

  expect(screen.getByRole('button', { name: 'More wears for Outerwear' })).toBeDisabled();
});

test('Done saves only the slots that changed', async () => {
  await openSheet();
  await fireEvent.press(screen.getByRole('button', { name: 'More wears for Tops' }));
  await fireEvent.press(screen.getByRole('button', { name: 'More wears for Shoes' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  await waitFor(() => {
    expect(mockedSave).toHaveBeenCalledWith('user-1', { wash_after_top: 3, wash_after_shoes: 1 });
  });
  expect(mockAuth.replaceProfileLocal).toHaveBeenCalledWith({ wash_after_top: 3, wash_after_shoes: 1 });
});

test('Done with nothing changed saves nothing', async () => {
  await openSheet();

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  expect(mockedSave).not.toHaveBeenCalled();
});

test('each stepper is one adjustable element a screen reader can raise and lower', async () => {
  await openSheet();
  const tops = screen.getByRole('adjustable', { name: 'Tops' });
  expect(tops).toHaveAccessibilityValue({ text: 'After 2 wears' });

  await fireEvent(tops, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(screen.getByRole('adjustable', { name: 'Tops' })).toHaveAccessibilityValue({ text: 'After 3 wears' });

  for (let step = 0; step < 3; step += 1) {
    await fireEvent(screen.getByRole('adjustable', { name: 'Tops' }), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
  }
  expect(screen.getByRole('adjustable', { name: 'Tops' })).toHaveAccessibilityValue({ text: 'Never' });
});
