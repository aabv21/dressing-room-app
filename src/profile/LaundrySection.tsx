// Profile's "Laundry": the automatic move and, in a sheet, each slot's wears before washing. The
// values and their defaults live on the profile row (docs/database.md#laundry).
import { ChevronRight, Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { SLOTS, type Slot } from '../closet/catalog';
import { pluralKey, useI18n, type MessageKey } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { BottomSheet } from '../ui/BottomSheet';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { saveProfile, type ProfilePatch } from './profileRepository';

/** The profile's CHECK allows 1–30 wears; null is "never". */
export const WASH_AFTER_MAX = 30;

type WashAfter = number | null;
type Thresholds = ReadonlyMap<Slot, WashAfter>;

function washAfterOf(profile: ProfilePatch, slot: Slot): WashAfter {
  switch (slot) {
    case 'top':
      return profile.wash_after_top ?? null;
    case 'bottom':
      return profile.wash_after_bottom ?? null;
    case 'one_piece':
      return profile.wash_after_one_piece ?? null;
    case 'outerwear':
      return profile.wash_after_outerwear ?? null;
    case 'shoes':
      return profile.wash_after_shoes ?? null;
    case 'bag':
      return profile.wash_after_bag ?? null;
    case 'headwear':
      return profile.wash_after_headwear ?? null;
    case 'accessory':
      return profile.wash_after_accessory ?? null;
  }
}

function thresholdsOf(profile: ProfilePatch): Thresholds {
  return new Map(SLOTS.map((slot) => [slot, washAfterOf(profile, slot)]));
}

/** The columns that differ from what is stored. */
function changedColumns(stored: Thresholds, draft: Thresholds): ProfilePatch {
  const patch: ProfilePatch = {};
  for (const slot of SLOTS) {
    const next = draft.get(slot) ?? null;
    if (next !== (stored.get(slot) ?? null)) Object.assign(patch, { [`wash_after_${slot}`]: next });
  }
  return patch;
}

const fewer = (value: WashAfter): WashAfter => (value === null || value <= 1 ? null : value - 1);
const more = (value: WashAfter): WashAfter => (value === null ? 1 : Math.min(value + 1, WASH_AFTER_MAX));

function washAfterText(value: WashAfter, t: (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string): string {
  return value === null ? t('laundry.wears.never') : t(pluralKey('laundry.wears.after', value), { count: value });
}

/** Mounted only while open, so each opening starts from the saved values. */
function WashAfterSheet({
  stored,
  onDone,
  onClose,
}: {
  stored: Thresholds;
  onDone: (draft: Thresholds) => void;
  onClose: () => void;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const [draft, setDraft] = useState(stored);
  const step = (slot: Slot, next: WashAfter): void => {
    setDraft((current) => new Map(current).set(slot, next));
  };
  return (
    <BottomSheet visible title={t('laundry.wears')} onClose={onClose} testID="wash-after-sheet">
      {SLOTS.map((slot) => {
        const value = draft.get(slot) ?? null;
        const label = t(`garment.slot.${slot}`);
        const text = washAfterText(value, t);
        return (
          // One adjustable element for a screen reader (swipe up or down); the buttons are for touch.
          <View
            key={slot}
            style={styles.stepRow}
            testID={`wash-after-${slot}`}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={label}
            accessibilityValue={{ text }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'increment') step(slot, more(value));
              else if (event.nativeEvent.actionName === 'decrement') step(slot, fewer(value));
            }}
          >
            <View style={styles.stepText}>
              <Text style={styles.rowLabel}>{label}</Text>
              <Text style={styles.stepValue} testID="wash-after-value">
                {text}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('laundry.wears.fewer', { slot: label })}
              accessibilityState={{ disabled: value === null }}
              disabled={value === null}
              onPress={() => {
                step(slot, fewer(value));
              }}
              style={[styles.stepButton, value === null ? styles.dimmed : null]}
            >
              <Minus size={18} color={c.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('laundry.wears.more', { slot: label })}
              accessibilityState={{ disabled: value === WASH_AFTER_MAX }}
              disabled={value === WASH_AFTER_MAX}
              onPress={() => {
                step(slot, more(value));
              }}
              style={[styles.stepButton, value === WASH_AFTER_MAX ? styles.dimmed : null]}
            >
              <Plus size={18} color={c.ink} />
            </Pressable>
          </View>
        );
      })}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          onDone(draft);
        }}
        style={styles.done}
      >
        <Text style={styles.doneLabel}>{t('laundry.wears.done')}</Text>
      </Pressable>
    </BottomSheet>
  );
}

export function LaundrySection({ userId }: { userId: string }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { profile, replaceProfileLocal } = useAuth();
  const stored = profile ?? {};
  // The switch shows the asked-for state while its save runs.
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  async function save(patch: ProfilePatch): Promise<boolean> {
    setError(null);
    const result = await saveProfile(userId, patch);
    if (!result.ok) {
      setError(result.error);
      announceForAccessibility(t(result.error));
      return false;
    }
    replaceProfileLocal(patch);
    return true;
  }

  async function toggle(next: boolean): Promise<void> {
    setPending(next);
    await save({ laundry_auto: next });
    setPending(null);
  }

  function done(draft: Thresholds): void {
    setSheetOpen(false);
    const patch = changedColumns(thresholdsOf(stored), draft);
    if (Object.keys(patch).length > 0) void save(patch);
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.switchText}>
          <Text style={styles.rowLabel}>{t('laundry.auto')}</Text>
          <Text style={styles.hint}>{t('laundry.auto.hint')}</Text>
        </View>
        <Switch
          accessibilityLabel={t('laundry.auto')}
          accessibilityHint={t('laundry.auto.hint')}
          value={pending ?? stored.laundry_auto ?? true}
          disabled={pending !== null}
          trackColor={{ true: c.accent, false: c.track }}
          onValueChange={(next) => {
            void toggle(next);
          }}
        />
      </View>
      <View style={styles.divider} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('laundry.wears')}
        onPress={() => {
          setSheetOpen(true);
        }}
        style={styles.row}
      >
        <Text style={styles.rowLabel}>{t('laundry.wears')}</Text>
        <ChevronRight size={16} color={c.muted} />
      </Pressable>
      {error === null ? null : (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {t(error)}
        </Text>
      )}
      {sheetOpen ? (
        <WashAfterSheet
          stored={thresholdsOf(stored)}
          onDone={done}
          onClose={() => {
            setSheetOpen(false);
          }}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      minHeight: layout.minHitTarget + 8,
    },
    switchText: {
      flex: 1,
      gap: 2,
      paddingVertical: spacing.sm,
    },
    rowLabel: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
    },
    hint: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    divider: {
      height: 1,
      backgroundColor: c.hairline,
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
      paddingBottom: 6,
    },
    stepRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget + 4,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.divider,
    },
    stepText: {
      flex: 1,
    },
    stepValue: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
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
    dimmed: {
      opacity: 0.4,
    },
    done: {
      minHeight: layout.ctaHeight,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      backgroundColor: c.commit,
      marginTop: spacing.sm,
    },
    doneLabel: {
      color: c.onCommit,
      fontSize: fontSizes.body,
      ...fonts.button,
    },
  }),
);
