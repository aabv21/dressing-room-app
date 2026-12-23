// Today's first line: the day and its weather, which opens the city modal.
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { useI18n } from '../../i18n';
import { fontSizes, layout } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';

const WEATHER_LINE_HEIGHT = 18;
// The weather line is one short text row; the slop tops its tap area up to the 44 pt minimum.
const WEATHER_SLOP = (layout.minHitTarget - WEATHER_LINE_HEIGHT) / 2;

/** The day's weather; with none, why (a city with no weather) or a prompt to add one. */
export function WeatherLine({
  weekday,
  text,
  action,
}: {
  weekday: string;
  text: string | null;
  action: boolean;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  if (text === null) {
    // The day alone while the weather is unknown: the line always names it.
    return (
      <View style={styles.weatherLine}>
        <Text style={styles.weatherText}>{weekday}</Text>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={t('today.weather.hint')}
      onPress={() => {
        router.push('/city');
      }}
      hitSlop={{ top: WEATHER_SLOP, bottom: WEATHER_SLOP, right: WEATHER_SLOP }}
      style={styles.weatherLine}
    >
      <Text style={[styles.weatherText, action ? styles.weatherAction : null]}>{text}</Text>
    </Pressable>
  );
}

/** Null for no city, `undefined` while loading. A failed read counts as no city, so the line offers one. */
export function useProfileCity(): string | null | undefined {
  const { profile, profileStatus } = useAuth();
  if (profileStatus === 'loading') return undefined;
  const name = profile?.city_name?.trim() ?? '';
  return name === '' ? null : name;
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    weatherLine: {
      alignSelf: 'flex-start',
      minHeight: WEATHER_LINE_HEIGHT,
      justifyContent: 'center',
      marginTop: -2,
    },
    weatherText: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    weatherAction: {
      color: c.accentText,
      fontWeight: '700',
    },
  }),
);
