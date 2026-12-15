// The system share sheet with an invite's code and how to use it, as plain text for WhatsApp or anywhere else.
// Never throws: a dismissed or failed sheet leaves the code on screen, and "Share again" tries again.
import { Share } from 'react-native';

export async function shareInvite(message: string): Promise<void> {
  try {
    await Share.share({ message });
  } catch {
    // The invite exists either way.
  }
}
