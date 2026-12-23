import { View, type ViewProps } from 'react-native';

// Gesture Handler 3's hooks need its native module and a running reanimated, neither of which exists
// under jest-expo (see reanimatedMock.ts). This stand-in covers the surface the app uses: each gesture
// hook returns its config and records it by `testID` in `mockGestures`, so a test plays a gesture by
// calling that config's callbacks (onActivate, onUpdate, onDeactivate) in order.
// Use with: `jest.mock('react-native-gesture-handler', () => require('<relative path to>/test/gestureHandlerMock'));`

export type MockGestureConfig = {
  testID?: string;
  onActivate?: (event: Record<string, number>) => void;
  onUpdate?: (event: Record<string, number>) => void;
  onDeactivate?: (event: Record<string, number>) => void;
};

export const mockGestures = new Map<string, MockGestureConfig>();

function record(config: MockGestureConfig = {}): MockGestureConfig {
  if (config.testID !== undefined) mockGestures.set(config.testID, config);
  return config;
}

export const usePanGesture = record;
export const usePinchGesture = record;
export const useTapGesture = record;

export function useSimultaneousGestures(...gestures: MockGestureConfig[]): MockGestureConfig[] {
  return gestures;
}

/** Plays one whole gesture: activate, the updates in order, then deactivate. */
export function playGesture(testID: string, updates: readonly Record<string, number>[], activate: Record<string, number> = {}): void {
  const gesture = mockGestures.get(testID);
  if (gesture === undefined) throw new Error(`no gesture recorded with testID ${testID}`);
  gesture.onActivate?.(activate);
  for (const update of updates) gesture.onUpdate?.(update);
  gesture.onDeactivate?.(updates.at(-1) ?? {});
}

export function GestureDetector({ children }: { gesture: unknown; children: React.ReactNode }): React.ReactNode {
  return children;
}

export function GestureHandlerRootView(props: ViewProps): React.JSX.Element {
  return <View {...props} />;
}
