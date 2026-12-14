// For you: 3–5 "what you're missing" ideas from `for-you`, each with how many pieces it combines with,
// a line (Claude's or a template) and "Search in stores" (the region's stores, in the system browser).
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { MessageCircle, RotateCw, Search, Shirt, ShoppingBag, Sparkles, TriangleAlert, WifiOff } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { PALETTE_HEX } from '../../closet/catalog';
import { isMessageKey, pluralKey, useI18n } from '../../i18n';
import type { AiError } from '../../outfits/aiClient';
import { pieceLabel } from '../../outfits/outfitDisplay';
import { StoreSheet } from '../../outfits/StoreSheet';
import { storeLinksFor, type StoreLink } from '../../outfits/storeLinks';
import type { ForYouCard } from '../../outfits/types';
import { useForYou } from '../../outfits/useForYou';
import { QuotaLine } from '../../quota/QuotaLine';
import type { CtaAction } from '../../ui/AnchoredCta';
import { Screen } from '../../ui/Screen';
import { useWaitStage } from '../../ui/useWaitStage';
import { ListenButton } from '../../voice/ListenButton';
import { ideaSpeech } from '../../voice/speechText';
import { fonts, fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';

type Translate = ReturnType<typeof useI18n>['t'];

const SEARCH_HEIGHT = 40;
const SWATCH_HEX = new Map(Object.entries(PALETTE_HEX));

/** Claude's line, else the template key rendered here; null for a key this app version doesn't know. */
function lineText(idea: ForYouCard, t: Translate): string | null {
  if (idea.line !== null) return idea.line;
  if (idea.lineKey === null || !isMessageKey(idea.lineKey)) return null;
  return t(idea.lineKey, idea.lineParams);
}

/** The function's errors the screen has copy for; the rest read as "unknown". */
function errorCopy(error: AiError): 'over_quota' | 'network' | 'unavailable' | 'unknown' {
  return error === 'over_quota' || error === 'network' || error === 'unavailable' ? error : 'unknown';
}

function IdeaCard({ idea }: { idea: ForYouCard }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const name = pieceLabel(idea, t);
  const line = lineText(idea, t);
  const swatch = idea.colors[0] === undefined ? undefined : SWATCH_HEX.get(idea.colors[0]);
  const search = t('forYou.search');
  const [storesOpen, setStoresOpen] = useState(false);
  // NOTE: the region is read when the card renders, not on an OS change; upgrade: expo-localization's `useLocales()` if a traveler's stores ever lag.
  const links = useMemo(() => storeLinksFor(getLocales()[0].regionCode, idea.searchQuery, locale), [idea.searchQuery, locale]);
  const open = (link: StoreLink): void => {
    setStoresOpen(false);
    // A device with no browser (or one that refuses) rejects: say so rather than doing nothing.
    Linking.openURL(link.url).catch(() => {
      Alert.alert(t('forYou.openFailed'));
    });
  };
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View
          style={[styles.swatch, swatch === undefined ? null : { backgroundColor: swatch }]}
          importantForAccessibility="no"
          accessibilityElementsHidden
        />
        <Text style={styles.name}>{name}</Text>
        <ListenButton text={ideaSpeech({ name, line })} />
      </View>
      <Text style={styles.combines}>
        {t('forYou.combines', { n: idea.combinesWith })}{' '}
        <Text style={styles.gain}>{t(pluralKey('forYou.outfits', idea.newOutfits), { count: idea.newOutfits })}</Text>
      </Text>
      {line === null ? null : <Text style={styles.line}>{line}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${search}, ${name}`}
        hitSlop={{ top: (layout.minHitTarget - SEARCH_HEIGHT) / 2, bottom: (layout.minHitTarget - SEARCH_HEIGHT) / 2 }}
        onPress={() => {
          setStoresOpen(true);
        }}
        style={({ pressed }) => [styles.search, pressed ? styles.pressed : null]}
      >
        <Search size={14} color={c.accentText} strokeWidth={2.5} />
        <Text style={styles.searchLabel}>{search}</Text>
      </Pressable>
      <StoreSheet
        visible={storesOpen}
        piece={name}
        links={links}
        onPick={open}
        onClose={() => {
          setStoresOpen(false);
        }}
      />
    </View>
  );
}

function LoadingCards(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const stage = useWaitStage(true);
  const label = stage === 'start' ? t('forYou.loading') : t(`wait.${stage}`);
  return (
    <View style={styles.cards} accessible accessibilityLabel={label} accessibilityLiveRegion="polite">
      {stage === 'start' ? null : <Text style={styles.waitText}>{label}</Text>}
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={[styles.swatch, styles.placeholderSwatch]} />
            <View style={[styles.placeholderBar, styles.placeholderWide]} />
          </View>
          <View style={styles.placeholderBar} />
          <View style={[styles.placeholderBar, styles.placeholderFull]} />
        </View>
      ))}
    </View>
  );
}

/** Shown when the cards are the last good ones because the latest fetch failed. */
function Note({ error }: { error: AiError }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  let Icon = TriangleAlert;
  let text = t('forYou.note.failed');
  if (error === 'network') {
    Icon = WifiOff;
    text = t('forYou.offline');
  } else if (error === 'over_quota') {
    Icon = Sparkles;
    text = t('forYou.note.over_quota');
  }
  return (
    <View style={styles.note} accessible accessibilityLiveRegion="polite">
      <Icon size={13} color={c.muted} />
      <Text style={styles.noteText}>{text}</Text>
    </View>
  );
}

/** "Ask your stylist" and "Should I buy it?": reachable whatever state the ideas are in. */
function HeaderEntries(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.headerRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('stylist.entry')}
        onPress={() => {
          router.push('/stylist');
        }}
        style={({ pressed }) => [styles.entry, pressed ? styles.pressed : null]}
      >
        <MessageCircle size={14} color={c.accentText} strokeWidth={2.5} />
        <Text style={styles.searchLabel}>{t('stylist.entry')}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('buyCheck.entry')}
        onPress={() => {
          router.push('/buy-check');
        }}
        style={({ pressed }) => [styles.entry, pressed ? styles.pressed : null]}
      >
        <ShoppingBag size={14} color={c.accentText} strokeWidth={2.5} />
        <Text style={styles.searchLabel}>{t('buyCheck.entry')}</Text>
      </Pressable>
    </View>
  );
}

function Message({ children }: { children: string }): React.JSX.Element {
  const styles = useStyles();
  return (
    <Text style={styles.message} accessibilityRole="alert">
      {children}
    </Text>
  );
}

export default function ForYouScreen(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const forYou = useForYou();

  let body: React.ReactNode;
  let primary: CtaAction | undefined;
  if (forYou.state === 'loading') {
    body = <LoadingCards />;
  } else if (forYou.state === 'error') {
    const error = errorCopy(forYou.error ?? 'unknown');
    body = <Message>{t(`forYou.error.${error}`)}</Message>;
    // Over quota can't succeed again today, so there's no retry.
    if (error !== 'over_quota') {
      primary = { label: t('forYou.retry'), tone: 'commit', icon: RotateCw, onPress: forYou.reload };
    }
  } else if (forYou.state === 'too_small') {
    body = <Message>{t('forYou.tooSmall')}</Message>;
    primary = {
      label: t('forYou.tooSmall.cta'),
      tone: 'commit',
      icon: Shirt,
      onPress: () => {
        router.push('/closet');
      },
    };
  } else if (forYou.ideas.length === 0) {
    body = <Message>{t('forYou.empty')}</Message>;
  } else {
    body = (
      <View style={styles.cards}>
        {forYou.ideas.map((idea) => (
          <IdeaCard key={idea.id} idea={idea} />
        ))}
      </View>
    );
  }

  return (
    <Screen title={t('screen.forYou')} headerAccessory={<HeaderEntries />} {...(primary === undefined ? {} : { cta: { primary } })}>
      <Text style={styles.intro}>{t('forYou.intro')}</Text>
      {forYou.error === 'over_quota' || forYou.failed === 'over_quota' ? null : <QuotaLine kind="for_you" />}
      {forYou.failed === null ? null : <Note error={forYou.failed} />}
      {body}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    waitText: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    intro: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
      marginTop: -2,
    },
    cards: {
      gap: spacing.sm + 2,
    },
    card: {
      backgroundColor: c.glass[85],
      borderWidth: 1,
      borderColor: c.surface,
      borderRadius: radii.cell + 4,
      padding: spacing.sm + 4,
      gap: spacing.sm - 2,
      boxShadow: c.shadows.card,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
    },
    swatch: {
      width: 30,
      height: 30,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: c.swatchEdgeSoft,
      backgroundColor: c.surface,
    },
    name: {
      flex: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    combines: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    gain: {
      color: c.accentText,
      fontWeight: '700',
    },
    line: {
      color: c.inkSoft,
      fontSize: fontSizes.body,
      lineHeight: 19,
    },
    search: {
      minHeight: SEARCH_HEIGHT,
      marginTop: 2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    pressed: {
      backgroundColor: c.tint,
    },
    headerRow: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    entry: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm + 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    searchLabel: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    note: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 2,
    },
    noteText: {
      flex: 1,
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    message: {
      color: c.ink,
      fontSize: fontSizes.title,
      fontWeight: '600',
      lineHeight: 22,
      textAlign: 'center',
      paddingTop: spacing.lg,
      paddingHorizontal: spacing.sm,
    },
    placeholderSwatch: {
      backgroundColor: c.tint,
      borderColor: c.tint,
    },
    placeholderBar: {
      height: 10,
      width: '45%',
      borderRadius: 5,
      backgroundColor: c.track,
    },
    placeholderWide: {
      width: '50%',
      height: 12,
    },
    placeholderFull: {
      width: '90%',
    },
  }),
);
