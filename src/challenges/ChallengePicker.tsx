// Picking a challenge: a kind (each with how it counts, or why the closet can't make it yet), the window and
// the goal, held by the screen. Bounds and suggestions come from challengeRules.ts.
import { Minus, Plus } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Garment } from '../closet/garmentRepository';
import { useI18n } from '../i18n';
import { formatPlanDay } from '../planner/planCache';
import { PlanDayStrip } from '../planner/PlanDayStrip';
import { addDays, endOfWeek } from '../stats/periods';
import type { WearWithItems } from '../stats/wearsRepository';
import { ChipGroup } from '../ui/ChipGroup';
import { pressedStyle, tapHaptic, useAndroidRipple } from '../ui/feedback';
import { fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { challengeTitle, kindHow, kindName, unavailableText } from './challengeCopy';
import { CHALLENGE_KINDS, type ChallengeKind } from './challengeKinds';
import {
  MAX_PICK_DAYS,
  MAX_START_AHEAD_DAYS,
  clampTarget,
  targetBounds,
  windowFor,
  type ChallengeWindow,
  type TargetBounds,
  type Unavailable,
  type WindowChoice,
} from './challengeRules';

/** `target` stays null, following the suggestion, until the goal is stepped. */
export type ChallengePick = { kind: ChallengeKind | null; target: number | null; choice: WindowChoice; customStart: string; customEnd: string };

export function initialPick(today: string): ChallengePick {
  return { kind: null, target: null, choice: 'week', customStart: today, customEnd: endOfWeek(today) };
}

export const isUnavailable = (bounds: TargetBounds | Unavailable): bounds is Unavailable => 'unavailable' in bounds;

/** The window, the chosen kind's bounds and the goal the pick stands for. */
export function resolvePick(
  pick: ChallengePick,
  today: string,
  garments: readonly Garment[],
  wears: readonly WearWithItems[],
): { window: ChallengeWindow; bounds: TargetBounds | Unavailable | null; target: number | null } {
  const window = pick.choice === 'custom' ? customWindow(pick, today) : windowFor(pick.choice, today);
  if (pick.kind === null) return { window, bounds: null, target: null };
  const bounds = targetBounds(pick.kind, window, garments, wears);
  if (isUnavailable(bounds)) return { window, bounds, target: null };
  return { window, bounds, target: clampTarget(pick.target ?? bounds.suggested, bounds) };
}

const days = (from: string, count: number): string[] => Array.from({ length: count }, (_, n) => addDays(from, n));

/** A custom window never starts before today (a screen left open past midnight) or runs past 92 days. */
function customWindow({ customStart, customEnd }: ChallengePick, today: string): ChallengeWindow {
  const startsOn = customStart < today ? today : customStart;
  const last = addDays(startsOn, MAX_PICK_DAYS - 1);
  return { startsOn, endsOn: customEnd < startsOn ? startsOn : customEnd > last ? last : customEnd };
}

function KindOption({
  kind,
  bounds,
  selected,
  onPress,
}: {
  kind: ChallengeKind;
  bounds: TargetBounds | Unavailable;
  selected: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const androidRipple = useAndroidRipple();
  const styles = useStyles();
  const { t } = useI18n();
  const name = kindName(kind, t);
  const disabled = isUnavailable(bounds);
  const detail = disabled ? unavailableText(bounds, t) : kindHow(kind, t);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected, disabled }}
      accessibilityLabel={`${name}. ${detail}`}
      disabled={disabled}
      testID={`challenge-kind-${kind}`}
      onPress={() => {
        tapHaptic('selection');
        onPress();
      }}
      android_ripple={androidRipple}
      style={({ pressed }) => [
        styles.option,
        selected ? styles.optionOn : null,
        disabled ? styles.dimmed : null,
        pressed && Platform.OS === 'ios' && pressedStyle,
      ]}
    >
      <View style={[styles.dot, selected ? styles.dotOn : null]} />
      <View style={styles.optionText}>
        <Text style={styles.optionName}>{name}</Text>
        <Text style={styles.optionDetail}>{detail}</Text>
      </View>
    </Pressable>
  );
}

function GoalStepper({ title, target, bounds, onChange }: { title: string; target: number; bounds: TargetBounds; onChange: (next: number) => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const step = (direction: 1 | -1): void => {
    const next = clampTarget(target + direction * bounds.step, bounds);
    if (next !== target) onChange(next);
  };
  const atMin = target <= bounds.min;
  const atMax = target >= bounds.max;
  return (
    // One adjustable element for a screen reader (swipe up or down); the buttons are for touch.
    <View
      style={styles.stepper}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={t('challenge.goal')}
      accessibilityValue={{ text: title }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment') step(1);
        else if (event.nativeEvent.actionName === 'decrement') step(-1);
      }}
    >
      <Text style={styles.goalText}>{title}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('challenge.goal.fewer')}
        accessibilityState={{ disabled: atMin }}
        disabled={atMin}
        onPress={() => {
          step(-1);
        }}
        style={[styles.stepButton, atMin ? styles.dimmed : null]}
      >
        <Minus size={18} color={c.ink} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('challenge.goal.more')}
        accessibilityState={{ disabled: atMax }}
        disabled={atMax}
        onPress={() => {
          step(1);
        }}
        style={[styles.stepButton, atMax ? styles.dimmed : null]}
      >
        <Plus size={18} color={c.ink} />
      </Pressable>
    </View>
  );
}

export function ChallengePicker({
  pick,
  onChange,
  today,
  garments,
  wears,
}: {
  pick: ChallengePick;
  onChange: (next: ChallengePick) => void;
  today: string;
  garments: readonly Garment[];
  wears: readonly WearWithItems[];
}): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { window, bounds, target } = resolvePick(pick, today, garments, wears);
  const windowOptions = [
    { value: 'week' as const, label: t('challenge.window.week', { date: formatPlanDay(locale, windowFor('week', today).endsOn) }) },
    { value: 'month' as const, label: t('challenge.window.month', { date: formatPlanDay(locale, windowFor('month', today).endsOn) }) },
    { value: 'custom' as const, label: t('challenge.window.custom') },
  ];

  return (
    <View style={styles.body}>
      <Text style={styles.label}>{t('challenge.kinds')}</Text>
      <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={t('challenge.kinds')}>
        {CHALLENGE_KINDS.map((kind) => (
          <KindOption
            key={kind}
            kind={kind}
            bounds={targetBounds(kind, window, garments, wears)}
            selected={pick.kind === kind}
            onPress={() => {
              onChange({ ...pick, kind, target: null });
            }}
          />
        ))}
      </View>

      <Text style={styles.label}>{t('challenge.window')}</Text>
      <ChipGroup
        multiple={false}
        accessibilityLabel={t('challenge.window')}
        options={windowOptions}
        selected={[pick.choice]}
        onChange={([next]) => {
          // Tapping the chosen window would clear a single-select ChipGroup: keep it.
          if (next !== undefined) onChange({ ...pick, choice: next });
        }}
      />
      {pick.choice === 'custom' ? (
        <>
          <Text style={styles.label}>{t('challenge.window.start')}</Text>
          <PlanDayStrip
            days={days(today, MAX_START_AHEAD_DAYS + 1)}
            selected={window.startsOn}
            planned={new Set()}
            label={t('challenge.window.start')}
            onSelect={(start) => {
              const last = addDays(start, MAX_PICK_DAYS - 1);
              const end = pick.customEnd < start ? start : pick.customEnd > last ? last : pick.customEnd;
              onChange({ ...pick, customStart: start, customEnd: end });
            }}
          />
          <Text style={styles.label}>{t('challenge.window.end')}</Text>
          <PlanDayStrip
            days={days(window.startsOn, MAX_PICK_DAYS)}
            selected={window.endsOn}
            planned={new Set()}
            label={t('challenge.window.end')}
            onSelect={(end) => {
              onChange({ ...pick, customEnd: end });
            }}
          />
        </>
      ) : null}

      {pick.kind === null || bounds === null || target === null || isUnavailable(bounds) ? null : (
        <>
          <Text style={styles.label}>{t('challenge.goal')}</Text>
          <GoalStepper
            title={challengeTitle({ kind: pick.kind, target }, t)}
            target={target}
            bounds={bounds}
            onChange={(next) => {
              onChange({ ...pick, target: next });
            }}
          />
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    body: {
      gap: spacing.sm,
    },
    label: {
      marginTop: spacing.sm,
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    options: {
      gap: spacing.sm,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      minHeight: layout.minHitTarget,
      paddingHorizontal: 14,
      paddingVertical: spacing.sm + 4,
      backgroundColor: c.surface,
      borderWidth: 2,
      borderColor: c.hairline,
      borderRadius: 16,
    },
    optionOn: {
      borderColor: c.accent,
      boxShadow: c.selectionRing,
    },
    dimmed: {
      opacity: 0.45,
    },
    dot: {
      width: 18,
      height: 18,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: c.muted,
    },
    dotOn: {
      borderWidth: 6,
      borderColor: c.accent,
    },
    optionText: {
      flex: 1,
      gap: 2,
    },
    optionName: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    optionDetail: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: 14,
      paddingVertical: spacing.sm,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: 16,
    },
    goalText: {
      flex: 1,
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    stepButton: {
      width: layout.minHitTarget,
      height: layout.minHitTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
    },
  }),
);
