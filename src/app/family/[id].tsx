// A household member's shared piece, read-only: whose it is, its photo, colors, brand and size, who has it, and
// Borrow or Give it back (docs/app.md#household-srchousehold). Pushed from the Closet tab's Family segment.
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { HandHelping, RotateCw, Undo2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { FAMILY_PHOTO_EXPIRY_S } from '../../closet/garmentRepository';
import { GarmentPhoto } from '../../closet/GarmentPhoto';
import { leaveToCloset } from '../../closet/leaveToCloset';
import { nameOf } from '../../household/householdModel';
import { useHousehold } from '../../household/HouseholdProvider';
import { borrowGarment, returnGarment, type FamilyGarment } from '../../household/householdRepository';
import { useI18n } from '../../i18n';
import { announceForAccessibility } from '../../ui/a11y';
import { ActionNotice } from '../../ui/ActionNotice';
import { AnchoredCta } from '../../ui/AnchoredCta';
import { BackChevron } from '../../ui/BackChevron';
import { CtaBackdrop } from '../../ui/CtaBackdrop';
import { ScreenTitle, useScreenContentInsets } from '../../ui/Screen';
import { fonts, fontSizes, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';

type Action = 'borrow' | 'giveBack' | null;
type Message = { tone: 'error' | 'queued'; text: string };

function Fact({ label, value }: { label: string; value: string }): React.JSX.Element {
  const styles = useStyles();
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

function Detail({ garment }: { garment: FamilyGarment }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const insets = useScreenContentInsets('none');
  const { userId } = useAuth();
  const { household, refreshFamily } = useHousehold();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [message, setMessage] = useState<Message | null>(null);

  const owner = nameOf(household, garment.user_id) ?? '';
  const mine = garment.status === 'lent' && garment.lent_to === userId;
  const action: Action = garment.status === 'available' ? 'borrow' : mine ? 'giveBack' : null;
  let note: string | null = null;
  if (mine) note = t('family.youHaveIt');
  else if (garment.status === 'lent') {
    const holder = nameOf(household, garment.lent_to);
    note = holder === null ? t('family.lentOut') : t('family.lentToOther', { name: holder });
  } else if (garment.status !== 'available') {
    note = t('family.notAvailable', { status: t(`garment.status.${garment.status}`).toLocaleLowerCase(locale) });
  }

  const say = (next: Message): void => {
    setMessage(next);
    announceForAccessibility(next.text);
  };
  const outcomeMessage = async (): Promise<Message> => {
    if (action === 'borrow') {
      const outcome = await borrowGarment(garment.id);
      if (outcome === 'lent') return { tone: 'queued', text: t('family.borrowed', { name: owner }) };
      if (outcome === 'unavailable' || outcome === 'not_found') return { tone: 'error', text: t(`family.error.${outcome}`) };
      return { tone: 'error', text: t(outcome === 'network' ? 'household.error.network' : 'household.error.unknown') };
    }
    const outcome = await returnGarment(garment.id);
    if (outcome === 'returned') return { tone: 'queued', text: t('family.returned') };
    if (outcome === 'network' || outcome === 'unknown') return { tone: 'error', text: t(`household.error.${outcome}`) };
    return { tone: 'error', text: t(`family.error.${outcome}`) };
  };
  // Busy until the list is read again: until then the button still offers the old action, and a second tap
  // would borrow (or give back) twice.
  const run = async (): Promise<void> => {
    if (running.current || action === null) return;
    running.current = true;
    setBusy(true);
    setMessage(null);
    const next = await outcomeMessage();
    await refreshFamily();
    say(next);
    running.current = false;
    setBusy(false);
  };

  const title = garment.category === null ? t('garment.unnamed') : t(`garment.category.${garment.category}`);
  const colors = garment.colors.map((color) => t(`garment.color.${color}`)).join(', ');
  return (
    <LinearGradient colors={c.gradients.background} style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={[styles.content, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <BackChevron label={t('family.detail.back')} onPress={leaveToCloset} />
          <View style={styles.headerTitle}>
            <ScreenTitle title={title} />
          </View>
        </View>
        <Text style={styles.owner}>{t('family.detail.owner', { name: owner })}</Text>
        <GarmentPhoto garment={garment} expiresIn={FAMILY_PHOTO_EXPIRY_S} />
        {note === null ? null : <Text style={styles.note}>{note}</Text>}
        <View style={styles.facts}>
          {colors === '' ? null : <Fact label={t('garment.field.colors')} value={colors} />}
          {garment.brand === null ? null : <Fact label={t('garment.brand')} value={garment.brand} />}
          {garment.size === null ? null : <Fact label={t('garment.size')} value={garment.size} />}
        </View>
      </ScrollView>
      {action === null ? null : (
        <>
          <CtaBackdrop />
          <AnchoredCta
            chrome="none"
            {...(message === null ? {} : { notice: <ActionNotice tone={message.tone}>{message.text}</ActionNotice> })}
            primary={{
              label: t(action === 'borrow' ? 'family.borrow' : 'family.giveBack'),
              tone: 'commit',
              icon: action === 'borrow' ? HandHelping : Undo2,
              disabled: busy,
              onPress: () => {
                void run();
              },
            }}
          />
        </>
      )}
      {action === null && message !== null ? (
        <View style={styles.message}>
          <ActionNotice tone={message.tone}>{message.text}</ActionNotice>
        </View>
      ) : null}
    </LinearGradient>
  );
}

/** No piece to show: not shared with the user (anymore), or the list couldn't be read, with a retry. */
function NoPiece({ onRetry }: { onRetry?: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useScreenContentInsets('none');
  return (
    <LinearGradient colors={c.gradients.background} style={styles.fill}>
      <View style={[styles.content, styles.notFound, { paddingTop: insets.top }]}>
        <Text style={styles.notFoundTitle} accessibilityRole="header">
          {t(onRetry === undefined ? 'family.notFound.title' : 'family.offline')}
        </Text>
        {onRetry === undefined ? <Text style={styles.notFoundBody}>{t('family.notFound.body')}</Text> : null}
      </View>
      <AnchoredCta
        chrome="none"
        primary={
          onRetry === undefined
            ? { label: t('family.notFound.back'), tone: 'commit', onPress: leaveToCloset }
            : { label: t('household.retry'), tone: 'commit', icon: RotateCw, onPress: onRetry }
        }
      />
    </LinearGradient>
  );
}

export default function FamilyGarmentScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { status, refresh, family, refreshFamily } = useHousehold();
  const garment = family.garments.find((g) => g.id === id);
  // The household couldn't be read on a cold open, so there's no list to read yet either.
  const offline = family.status === 'offline' || (family.status === 'idle' && status === 'offline');
  const waiting = !offline && (family.status === 'idle' || family.status === 'loading');

  // A cold deep link opens before the Family segment ever read the list, and maybe before the household
  // itself: the list is read once the household is, never called empty before.
  useEffect(() => {
    if (family.status === 'idle' && status === 'ready') void refreshFamily();
  }, [family.status, status, refreshFamily]);

  if (garment !== undefined) return <Detail key={garment.id} garment={garment} />;
  if (waiting) {
    return (
      <LinearGradient colors={c.gradients.background} style={[styles.fill, styles.loading]}>
        <ActivityIndicator color={c.accent} accessibilityLabel={t('family.loading')} />
      </LinearGradient>
    );
  }
  if (offline) {
    return (
      <NoPiece
        onRetry={() => {
          void refresh().then(refreshFamily);
        }}
      />
    );
  }
  return <NoPiece />;
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fill: {
      flex: 1,
    },
    loading: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    content: {
      paddingHorizontal: spacing.md,
      gap: spacing.sm + 2,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    headerTitle: {
      flex: 1,
    },
    owner: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    note: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    facts: {
      borderTopWidth: StyleSheet.hairlineWidth * 2,
      borderTopColor: c.divider,
    },
    fact: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingVertical: spacing.sm + 2,
      borderBottomWidth: StyleSheet.hairlineWidth * 2,
      borderBottomColor: c.divider,
    },
    factLabel: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
    factValue: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
      textAlign: 'right',
    },
    message: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      bottom: spacing.xl,
    },
    notFound: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      gap: spacing.sm,
    },
    notFoundTitle: {
      color: c.ink,
      fontSize: fontSizes.headline,
      ...fonts.heading,
      textAlign: 'center',
    },
    notFoundBody: {
      color: c.muted,
      fontSize: fontSizes.body,
      textAlign: 'center',
    },
  }),
);
