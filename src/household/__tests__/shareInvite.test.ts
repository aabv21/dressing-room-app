import { Share } from 'react-native';

import { shareInvite } from '../shareInvite';

test('opens the share sheet with the message as plain text', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await shareInvite('Join the household');
  expect(share).toHaveBeenCalledWith({ message: 'Join the household' });
});

test('a sheet that fails to open never throws: the code stays on screen to share again', async () => {
  jest.spyOn(Share, 'share').mockRejectedValue(new Error('no activity'));
  await expect(shareInvite('Join the household')).resolves.toBeUndefined();
});
