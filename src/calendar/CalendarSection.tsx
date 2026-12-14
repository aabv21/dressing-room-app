// Profile's "Use my calendar": calendar access is asked only here, when it's turned on, and the events
// stay on the phone (docs/app.md#the-calendar-srccalendar).
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { OpenSettingsLink } from '../ui/OpenSettingsLink';
import { ThemedSwitch } from '../ui/ThemedSwitch';
import { fontSizes, layout, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { askCalendarAccess, hasCalendarAccess } from './calendarAccess';
import { useCalendarSetting, writeCalendarSetting } from './calendarSetting';

export function CalendarSection({ userId }: { userId: string }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const on = useCalendarSetting(userId);
  // The switch shows the requested state while the permission prompt is up.
  const [pending, setPending] = useState<boolean | null>(null);
  // Turning it on was refused, or the access went away while it's on (Today then quietly goes manual).
  const [denied, setDenied] = useState(false);

  // While on, or while the refusal shows: back from Settings, the message goes or comes with the access.
  const watching = on || denied;
  useEffect(() => {
    if (!watching) return undefined;
    let current = true;
    const check = (): void => {
      void hasCalendarAccess().then((granted) => {
        if (current) setDenied(!granted);
      });
    };
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, [watching]);

  async function toggle(next: boolean): Promise<void> {
    if (!next) {
      writeCalendarSetting(userId, false);
      setDenied(false);
      announceForAccessibility(t('calendar.off'));
      return;
    }
    setPending(true);
    const granted = await askCalendarAccess();
    setPending(null);
    setDenied(!granted);
    if (granted) writeCalendarSetting(userId, true);
    announceForAccessibility(t(granted ? 'calendar.on' : 'calendar.denied'));
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.rowLabel}>{t('calendar.switch')}</Text>
        <ThemedSwitch
          accessibilityLabel={t('calendar.switch')}
          accessibilityHint={t('calendar.switch.hint')}
          value={pending ?? on}
          disabled={pending !== null}
          onValueChange={(next) => {
            void toggle(next);
          }}
        />
      </View>
      <Text style={styles.note}>{t('calendar.note')}</Text>
      {denied ? (
        <View style={styles.problem} accessibilityLiveRegion="polite">
          <Text style={styles.error}>{t('calendar.denied')}</Text>
          <OpenSettingsLink />
        </View>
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
    rowLabel: {
      flex: 1,
      color: c.ink,
      fontSize: fontSizes.body,
    },
    note: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
      paddingBottom: 8,
    },
    problem: {
      paddingBottom: 6,
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
  }),
);
