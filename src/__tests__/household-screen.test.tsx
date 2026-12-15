jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useIsFocused: jest.fn(() => true),
}));
jest.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ userId: 'ana' }) }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
jest.mock('../household/householdRepository', () => ({
  createHousehold: jest.fn(),
  joinHousehold: jest.fn(),
  createInvite: jest.fn(),
  leaveHousehold: jest.fn(),
  removeMember: jest.fn(),
}));

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, Share, type AlertButton } from 'react-native';

import HouseholdScreen from '../app/household';
import type { Household } from '../household/householdModel';
import { createHousehold, createInvite, joinHousehold, leaveHousehold, removeMember } from '../household/householdRepository';
import { translate } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import { kvRemove, kvSet } from '../lib/kv';
import { HOUSEHOLD_OFF, mockHousehold } from '../test/householdProviderMock';

const mockedCreate = jest.mocked(createHousehold);
const mockedJoin = jest.mocked(joinHousehold);
const mockedInvite = jest.mocked(createInvite);
const mockedLeave = jest.mocked(leaveHousehold);
const mockedRemove = jest.mocked(removeMember);

const ANA = { userId: 'ana', displayName: 'Ana', role: 'owner' as const, joinedAt: '2026-12-01T10:00:00Z' };
const BEA = { userId: 'bea', displayName: 'Bea', role: 'member' as const, joinedAt: '2026-12-02T10:00:00Z' };
const OWNED: Household = { id: 'h-1', name: 'Home', role: 'owner', members: [ANA, BEA] };
const refresh = jest.fn(() => Promise.resolve());

let alertSpy: jest.SpiedFunction<typeof Alert.alert>;
let shareSpy: jest.SpiedFunction<typeof Share.share>;
let announceSpy: jest.SpiedFunction<typeof AccessibilityInfo.announceForAccessibility>;

/** Presses the alert's button named `text`. */
function pressAlert(text: string): void {
  const buttons: AlertButton[] = alertSpy.mock.calls.at(-1)?.[2] ?? [];
  buttons.find((button) => button.text === text)?.onPress?.();
}

beforeEach(() => {
  jest.clearAllMocks();
  kvRemove('locale-preference');
  mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: true, refresh };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});

describe('outside a household', () => {
  test('starts a household with its name and the user’s own, checking both first', async () => {
    mockedCreate.mockResolvedValue('created');
    await render(<HouseholdScreen />);
    refresh.mockClear();
    expect(screen.getByRole('tab', { name: 'Start one' })).toBeSelected();

    await fireEvent.press(screen.getByRole('button', { name: 'Create household' }));
    expect(screen.getByText('Use 1 to 30 characters.')).toBeTruthy();
    expect(screen.getByText('Use 1 to 40 characters.')).toBeTruthy();
    expect(mockedCreate).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Your name in the household'), ' Ana ');
    await fireEvent.changeText(screen.getByLabelText('Household name'), 'Home');
    await fireEvent.press(screen.getByRole('button', { name: 'Create household' }));
    await waitFor(() => {
      expect(refresh).toHaveBeenCalled();
    });
    expect(mockedCreate).toHaveBeenCalledWith('Home', ' Ana ');
    expect(announceSpy).toHaveBeenCalledWith('Household created.');
  });

  test('joins with a code typed loosely, and says why a code didn’t work', async () => {
    mockedJoin.mockResolvedValueOnce('invalid_code').mockResolvedValueOnce('rate_limited').mockResolvedValueOnce('joined');
    await render(<HouseholdScreen />);
    refresh.mockClear();
    await fireEvent.press(screen.getByRole('tab', { name: 'Join with a code' }));
    await fireEvent.changeText(screen.getByLabelText('Your name in the household'), 'Bea');
    await fireEvent.changeText(screen.getByLabelText('Invite code'), 'abcd-2345');

    await fireEvent.press(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByText("That code doesn't work: it may be used, expired or mistyped. Ask for a new one.")).toBeTruthy();
    expect(mockedJoin).toHaveBeenCalledWith('abcd-2345', 'Bea');
    expect(announceSpy).toHaveBeenLastCalledWith("That code doesn't work: it may be used, expired or mistyped. Ask for a new one.");

    await fireEvent.press(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByText('Too many tries. Wait an hour, then try again.')).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Join' }));
    await waitFor(() => {
      expect(refresh).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(announceSpy).toHaveBeenLastCalledWith('You joined the household.');
    });
  });

  test.each(['en', 'es'] as const)('the whole invite message pasted from a chat (%s) joins, not cut short', async (locale) => {
    mockedJoin.mockResolvedValue('joined');
    const message = translate(locale, 'household.invite.message', { name: 'Strength', code: 'PJ56-XYX7' });
    await render(<HouseholdScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Join with a code' }));
    await fireEvent.changeText(screen.getByLabelText('Your name in the household'), 'Bea');
    const field = screen.getByLabelText('Invite code');
    expect(field.props.maxLength).toBeGreaterThanOrEqual(message.length);
    await fireEvent.changeText(field, message);
    await fireEvent.press(screen.getByRole('button', { name: 'Join' }));
    expect(screen.queryByText('A code has 8 letters and numbers.')).toBeNull();
    await waitFor(() => {
      expect(mockedJoin).toHaveBeenCalledWith(message, 'Bea');
    });
  });

  test('a code of the wrong shape is caught before it costs a try', async () => {
    await render(<HouseholdScreen />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Join with a code' }));
    await fireEvent.changeText(screen.getByLabelText('Your name in the household'), 'Bea');
    await fireEvent.changeText(screen.getByLabelText('Invite code'), 'ABC10');
    await fireEvent.press(screen.getByRole('button', { name: 'Join' }));
    expect(screen.getByText('A code has 8 letters and numbers.')).toBeTruthy();
    expect(mockedJoin).not.toHaveBeenCalled();
  });

  test('while the household loads, the spinner says what it waits for', async () => {
    mockHousehold.current = { ...mockHousehold.current, status: 'loading' };
    await render(<HouseholdScreen />);
    expect(screen.getByLabelText('Loading your household')).toBeTruthy();
  });

  test('a household that couldn’t be read offers a retry, not the setup form', async () => {
    mockHousehold.current = { ...mockHousehold.current, status: 'offline' };
    await render(<HouseholdScreen />);
    refresh.mockClear();
    expect(screen.getByText("Couldn't load your household.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create household' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalled();
  });
});

describe('the owner', () => {
  beforeEach(() => {
    mockHousehold.current = { ...mockHousehold.current, household: OWNED };
  });

  test('sees every member with the owner and "you" marked, and can remove anyone else after a confirm', async () => {
    mockedRemove.mockResolvedValue('removed');
    await render(<HouseholdScreen />);
    refresh.mockClear();
    expect(screen.getByText('2 members')).toBeTruthy();
    expect(screen.getByLabelText('Ana, Owner, You')).toBeTruthy();
    expect(screen.getByLabelText('Bea')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Ana' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Bea' }));
    expect(alertSpy.mock.calls.at(-1)?.slice(0, 2)).toEqual([
      'Remove Bea?',
      "Bea stops seeing what's shared here, and their shared pieces go back to private. Anything lent between them and the household is marked available again.",
    ]);
    pressAlert('Remove');
    await waitFor(() => {
      expect(mockedRemove).toHaveBeenCalledWith('bea');
    });
    await waitFor(() => {
      expect(refresh).toHaveBeenCalled();
    });
  });

  test('invites: a code shown in two halves and sent through the share sheet with how to use it', async () => {
    mockedInvite.mockResolvedValue({ outcome: 'created', code: 'ABCD2345', expiresAt: '2026-12-16T10:00:00Z' });
    await render(<HouseholdScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Invite someone' }));

    expect(await screen.findByText('ABCD-2345')).toBeTruthy();
    expect(screen.getByText('Works once, for 48 hours. Send it over WhatsApp or read it out.')).toBeTruthy();
    expect(shareSpy).toHaveBeenCalledWith({
      message: 'Join the household "Home" on Dressing Room: in Profile, open Household, choose "Join with a code" and enter ABCD-2345. The code works once, for 48 hours.',
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Share again' }));
    expect(shareSpy).toHaveBeenCalledTimes(2);
  });

  test('leaving with members names who takes over', async () => {
    mockedLeave.mockResolvedValue('left');
    await render(<HouseholdScreen />);
    refresh.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Leave household' }));
    expect(alertSpy.mock.calls.at(-1)?.slice(0, 2)).toEqual([
      'Leave Home?',
      "Bea becomes the owner. You'll stop seeing your family's shared pieces. Yours go back to private, and anything lent between you and them is marked available again.",
    ]);
    pressAlert('Leave');
    await waitFor(() => {
      expect(mockedLeave).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(refresh).toHaveBeenCalled();
    });
  });

  test('alone, leaving closes the household', async () => {
    mockHousehold.current = { ...mockHousehold.current, household: { ...OWNED, members: [ANA] } };
    await render(<HouseholdScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Leave household' }));
    expect(alertSpy.mock.calls.at(-1)?.[1]).toBe("You're the only member, so the household closes.");
  });
});

describe('a member', () => {
  beforeEach(() => {
    mockHousehold.current = {
      ...mockHousehold.current,
      household: { ...OWNED, role: 'member', members: [{ ...ANA, userId: 'other' }, { ...BEA, userId: 'ana', displayName: 'Cata' }] },
    };
  });

  test('can’t invite or remove, and is told who can', async () => {
    await render(<HouseholdScreen />);
    expect(screen.queryByRole('button', { name: 'Invite someone' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    expect(screen.getByText('Only Ana, the owner, can invite people.')).toBeTruthy();
  });

  test('leaving says what stops being shared', async () => {
    await render(<HouseholdScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Leave household' }));
    expect(alertSpy.mock.calls.at(-1)?.[1]).toBe(
      "You'll stop seeing your family's shared pieces. Yours go back to private, and anything lent between you and them is marked available again.",
    );
  });
});

test('in Spanish', async () => {
  kvSet('locale-preference', 'es');
  mockHousehold.current = { ...mockHousehold.current, household: OWNED };
  await render(
    <I18nProvider>
      <HouseholdScreen />
    </I18nProvider>,
  );
  expect(screen.getByText('2 integrantes')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Invitar a alguien' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Quitar a Bea' })).toBeTruthy();
});
