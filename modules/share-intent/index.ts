import { requireOptionalNativeModule, type NativeModule } from 'expo';

/** One share at a time: a text (a link, usually inside a sentence) or an image copied into the cache. */
export type PendingShare = { kind: 'text'; text: string } | { kind: 'image'; uri: string };

export declare class ShareIntentNative extends NativeModule<{ onShare: () => void }> {
  /** The share that opened or reached the app, once; null when there is none (or it couldn't be read). */
  takePendingShare(): Promise<PendingShare | null>;
}

// Optional: iOS (no share extension yet), Expo Go and an APK from before the module get `null`.
export default requireOptionalNativeModule<ShareIntentNative>('ShareIntent');
