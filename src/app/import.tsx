// "Import a closet", pushed from Profile: choose an export's ZIP, see what it holds, import it into this
// account (docs/app.md#account-privacy-srcaccount).
import { router, usePreventRemove } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { ImportReport } from '../account/closetImport';
import type { PreviewCounts } from '../account/importManifest';
import { useClosetImport, type ImportPhase } from '../account/useClosetImport';
import { pluralKey, useI18n, type PluralBase } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import type { AnchoredCta } from '../ui/AnchoredCta';
import { BackChevron } from '../ui/BackChevron';
import { Screen } from '../ui/Screen';
import { fontSizes, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

type Cta = React.ComponentProps<typeof AnchoredCta>;
type Translate = ReturnType<typeof useI18n>['t'];

const COUNT_ROWS: readonly [keyof PreviewCounts, PluralBase][] = [
  ['garments', 'import.count.garments'],
  ['outfits', 'import.count.outfits'],
  ['wears', 'import.count.wears'],
  ['plans', 'import.count.plans'],
  ['trips', 'import.count.trips'],
  ['wishlist', 'import.count.wishlist'],
  ['photos', 'import.count.photos'],
];

function leave(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/profile');
}

/** One line per non-zero count, in the preview's order. */
function countLines(counts: Readonly<Record<string, number>>, t: Translate): string[] {
  const value = new Map(Object.entries(counts));
  return COUNT_ROWS.flatMap(([key, base]) => {
    const count = value.get(key) ?? 0;
    return count === 0 ? [] : [t(pluralKey(base, count), { count })];
  });
}

const reportCounts = (report: ImportReport): Readonly<Record<string, number>> => ({ ...report.added, photos: 0 });

function ctaFor(phase: ImportPhase, flow: ReturnType<typeof useClosetImport>, t: Translate): Cta | undefined {
  const another = { label: t('import.chooseAnother'), tone: 'ghost' as const, onPress: flow.choose };
  switch (phase.kind) {
    case 'idle':
      return { primary: { label: t('import.choose'), tone: 'commit', onPress: flow.choose }, chrome: 'none' };
    case 'preview': {
      const empty = countLines(phase.counts, t).length === 0;
      return empty
        ? { primary: { ...another, tone: 'commit' }, chrome: 'none' }
        : { primary: { label: t('import.start'), tone: 'commit', onPress: flow.start }, secondary: another, chrome: 'none' };
    }
    case 'done':
      return { primary: { label: t('security.done'), tone: 'commit', onPress: leave }, chrome: 'none' };
    case 'error':
      return phase.canRetry
        ? { primary: { label: t('import.again'), tone: 'commit', onPress: flow.start }, secondary: another, chrome: 'none' }
        : { primary: { ...another, tone: 'commit' }, chrome: 'none' };
    default:
      return undefined;
  }
}

export default function ImportScreen(): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const flow = useClosetImport();
  const { phase } = flow;
  const cta = ctaFor(phase, flow, t);
  const importing = phase.kind === 'importing';
  // Leaving mid-run would close the file under it, so the back gesture and hardware back wait too.
  usePreventRemove(importing, () => {
    announceForAccessibility(t('import.wait'));
  });

  let content: React.ReactNode;
  switch (phase.kind) {
    case 'idle':
      content = (
        <>
          <Text style={styles.body}>{t('import.body')}</Text>
          <Text style={styles.muted}>{t('import.which')}</Text>
        </>
      );
      break;
    case 'reading':
    case 'importing':
      content = (
        <View style={styles.waiting} accessibilityLiveRegion="polite">
          <ActivityIndicator color={c.accent} />
          <Text style={styles.body}>
            {phase.kind === 'reading' || phase.total === 0 ? t('import.reading') : t('import.progress', { done: phase.done, total: phase.total })}
          </Text>
        </View>
      );
      break;
    case 'preview': {
      const lines = countLines(phase.counts, t);
      content =
        lines.length === 0 ? (
          <Text style={styles.body}>{t('import.empty')}</Text>
        ) : (
          <>
            <Text style={styles.body}>{t('import.preview')}</Text>
            <View style={styles.list}>
              {lines.map((line) => (
                <Text key={line} style={styles.item}>
                  {line}
                </Text>
              ))}
            </View>
            {phase.invalid === 0 ? null : <Text style={styles.muted}>{t(pluralKey('import.invalid', phase.invalid), { count: phase.invalid })}</Text>}
          </>
        );
      break;
    }
    case 'done': {
      const { alreadyThere, skipped } = phase.report;
      content = (
        <View accessibilityLiveRegion="polite">
          <Text style={styles.body}>{t('import.done')}</Text>
          <View style={styles.list}>
            {countLines(reportCounts(phase.report), t).map((line) => (
              <Text key={line} style={styles.item}>
                {line}
              </Text>
            ))}
          </View>
          {alreadyThere === 0 ? null : <Text style={styles.muted}>{t(pluralKey('import.report.alreadyThere', alreadyThere), { count: alreadyThere })}</Text>}
          {skipped === 0 ? null : <Text style={styles.muted}>{t(pluralKey('import.report.skipped', skipped), { count: skipped })}</Text>}
        </View>
      );
      break;
    }
    case 'error':
      content = (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {t(phase.message)}
        </Text>
      );
      break;
  }

  return (
    <Screen title={t('import.title')} chrome="none" headerAccessory={<BackChevron label={t('import.back')} onPress={leave} disabled={importing} />} {...(cta === undefined ? {} : { cta })}>
      <View style={styles.content}>{content}</View>
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    content: {
      gap: spacing.md,
    },
    body: {
      color: c.ink,
      fontSize: fontSizes.body,
      lineHeight: 22,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
      marginTop: spacing.sm,
    },
    list: {
      gap: spacing.xs,
      marginTop: spacing.sm,
    },
    item: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    waiting: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    error: {
      color: c.error,
      fontSize: fontSizes.body,
      fontWeight: '600',
      lineHeight: 22,
    },
  }),
);
