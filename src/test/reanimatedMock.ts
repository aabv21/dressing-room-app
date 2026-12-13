import { useEffect, useState } from 'react';
import { View } from 'react-native';

// Reanimated 4's own `react-native-reanimated/mock` re-exports its real `./index`, which at
// module scope reaches into `react-native-worklets`' native TurboModule and crashes under
// jest-expo (same class of problem as FlashList's native binding — see `flashListMock.tsx`'s
// module doc). Reanimated's packaged Jest *resolver* fix (`react-native-reanimated/jest/resolver.js`)
// needs Jest's legacy default resolver and destabilizes unrelated `.ios.tsx` resolution under
// Jest 30's `unrs-resolver` default (verified: wiring it broke `expo-glass-effect`'s screen
// resolution across the whole suite). This hand-rolled stand-in instead implements only the
// surface the app's chart components use, modeling the real on-device split between the UI
// thread (shared values) and the JS/React thread (everything that re-renders):
//
// - `useSharedValue`: a mutable box whose `.value` writes are invisible to a plain render — a
//   component that reads `.value` straight into a style object only ever sees the value from
//   its own render pass, never a later mutation, exactly like reanimated's real shared values
//   (UI-thread state that never triggers a React re-render on write — see `mutablesCommon.js`).
//   This is deliberate: it's what makes this mock able to catch a component that does exactly
//   that, a bug that once froze every Stats bar at 0% on a real device. Internally each
//   box also keeps a tiny listener set so `useAnimatedStyle` (below) can re-render when the
//   value it's reading changes — there is no UI thread here to push the update straight to a
//   native view, so a React re-render is the only way this mock can make a later write visible
//   at all, and only through `useAnimatedStyle`, never through a plain style read.
// - `useAnimatedStyle`: records which shared values its factory reads (as reanimated's Babel plugin
//   finds a worklet's shared values on a device) and re-renders whenever one of them changes,
//   re-invoking the factory with the latest values. Callers pass no deps array: on native,
//   reanimated ignores it and warns. NOTE: a factory that reads shared values conditionally changes
//   how many it subscribes to between renders, which React warns about; none does today. On a device, reanimated's real
//   `useAnimatedStyle` instead runs the worklet on the UI thread and pushes the result to the
//   native view directly, bypassing React — this mock's re-render is the nearest JS-only
//   equivalent of "the latest value becomes visible without the owning component re-rendering
//   for any other reason". The caller must call this hook before any effect in the same
//   component that writes to one of `deps` (`HorizontalBars.tsx`'s `Bar` does), since React runs
//   same-component effects in hook-declaration order and a write that fires before this
//   subscribes would otherwise be missed.
// - `withTiming`: returns the target value synchronously (matching reanimated's own mock
//   behavior for `withTiming` — see `react-native-reanimated/mock`'s module doc) — there is no
//   animation driver under Jest, so a timing animation settles instantly rather than over time.
// - `useReducedMotion`: defaults to `false`.
//
// Use with: `jest.mock('react-native-reanimated', () => require('<relative path to>/test/reanimatedMock'));`
// (the path depth depends on the test file's own location, as with `flashListMock.tsx` above).
export function useReducedMotion(): boolean {
  return false;
}

type Listener = () => void;
type SharedValueBox<T> = { value: T; get: () => T; set: (next: T) => void; _listeners: Set<Listener> };
/** What a factory's read records: only the listeners, so a box of any type fits. */
type Tracked = { _listeners: Set<Listener> };

// The boxes a `useAnimatedStyle` factory reads while it runs; null outside a factory.
const tracker: { reading: Set<Tracked> | null } = { reading: null };

export function useSharedValue<T>(initial: T): { value: T; get: () => T; set: (next: T) => void } {
  const [box] = useState<SharedValueBox<T>>(() => {
    const listeners = new Set<Listener>();
    let current = initial;
    return {
      _listeners: listeners,
      get value() {
        tracker.reading?.add(this);
        return current;
      },
      set value(next: T) {
        current = next;
        for (const listener of listeners) {
          listener();
        }
      },
      // Reanimated 4's React Compiler-friendly accessors, the same box as `.value`.
      get() {
        return this.value;
      },
      set(next: T) {
        this.value = next;
      },
    };
  });
  return box;
}

export function useAnimatedStyle<T>(factory: () => T): T {
  const [, forceRender] = useState(0);
  const previous = tracker.reading;
  const read = new Set<Tracked>();
  // A test mock standing in for reanimated's Babel plugin, which finds a worklet's shared values
  // at build time; recording them while the factory runs is the nearest runtime equivalent.
  // eslint-disable-next-line react-hooks/immutability
  tracker.reading = read;
  let style: T;
  try {
    style = factory();
  } finally {
    tracker.reading = previous;
  }
  const boxes = [...read];

  // Subscribes once per box identity. The caller must declare this hook before any effect that
  // writes to one of the boxes in the same component (`HorizontalBars.tsx`'s `Bar` does), so this
  // effect's subscription is in place before that write fires — React runs same-component effects
  // in hook-declaration order.
  useEffect(() => {
    const onChange = () => {
      forceRender((tick) => tick + 1);
    };
    for (const box of boxes) {
      box._listeners.add(onChange);
    }
    return () => {
      for (const box of boxes) {
        box._listeners.delete(onChange);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, boxes);

  return style;
}

export function withTiming<T>(toValue: T): T {
  return toValue;
}

export default { View };
