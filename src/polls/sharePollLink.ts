// The system share sheet with a poll's question and link. Never throws: a dismissed or failed sheet leaves the
// poll as it is, and its screen's "Share link" tries again.
import { Share } from 'react-native';

export async function sharePollLink(message: string): Promise<void> {
  try {
    await Share.share({ message });
  } catch {
    // The poll exists either way.
  }
}
