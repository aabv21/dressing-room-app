// "Sell it": a drafted listing to edit, share and post on the country's resale sites, and marking the
// piece sold (docs/app.md#resale-srcresale). Pushed from Stats' unused pieces and the garment detail.
import { getLocales } from 'expo-localization';
import { router, useLocalSearchParams } from 'expo-router';
import { PenLine, RotateCw, Share2 } from 'lucide-react-native';
import { useMemo, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Alert, Linking, Share, StyleSheet, Text, View } from 'react-native';

import { TITLE_MAX } from '../../../supabase/functions/_shared/resale.ts';
import { useCloset } from '../../closet/ClosetProvider';
import { donatedLocally } from '../../closet/closetSelectors';
import { updateGarment, type Garment } from '../../closet/garmentRepository';
import { formatMoney } from '../../closet/price';
import { useI18n } from '../../i18n';
import type { RequestError } from '../../lib/requestResult';
import { OutfitStack } from '../../outfits/OutfitStack';
import { sellLinksFor } from '../../outfits/storeLinks';
import { QuotaLine } from '../../quota/QuotaLine';
import { resalePriceRange } from '../../resale/resalePrice';
import { useResaleDraft } from '../../resale/useResaleDraft';
import { announceForAccessibility } from '../../ui/a11y';
import { ActionNotice } from '../../ui/ActionNotice';
import type { AnchoredCta } from '../../ui/AnchoredCta';
import { BackChevron } from '../../ui/BackChevron';
import { Screen } from '../../ui/Screen';
import { SheetChoice } from '../../ui/SheetChoice';
import { TextField } from '../../ui/TextField';
import { fontSizes, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';

type Cta = ComponentProps<typeof AnchoredCta>;

function SellGarment({ garment }: { garment: Garment }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { thumbUrls, replaceLocal } = useCloset();
  const { state, draft, edit } = useResaleDraft();
  const sites = useMemo(() => sellLinksFor(getLocales()[0].regionCode), []);
  const range = resalePriceRange(garment);
  const [marking, setMarking] = useState(false);
  const [markError, setMarkError] = useState<RequestError | null>(null);
  const gone = garment.status === 'donated';

  const markSold = async (): Promise<void> => {
    setMarking(true);
    setMarkError(null);
    // A sold piece is a donated one with a flag (docs/database.md#publicgarments).
    const sold = { status: 'donated', sold: true } as const;
    const result = await updateGarment(garment.id, sold);
    setMarking(false);
    if (result.ok) replaceLocal({ ...garment, ...sold, ...donatedLocally() });
    else setMarkError(result.error);
    announceForAccessibility(result.ok ? t('sell.sold') : t(`closet.error.${result.error}`));
  };
  const confirmSold = (): void => {
    Alert.alert(t('sell.markSoldTitle'), t('sell.markSoldMessage'), [
      { text: t('sell.cancel'), style: 'cancel' },
      { text: t('sell.markSold'), onPress: () => void markSold() },
    ]);
  };

  let body: React.ReactNode = null;
  let cta: Cta | undefined;
  if (gone) {
    body = <ActionNotice tone="queued">{garment.sold ? t('sell.sold') : t('garment.status.donated')}</ActionNotice>;
  } else if (state.step === 'idle') {
    body = (
      <>
        <Text style={styles.intro}>{t('sell.intro')}</Text>
        <Text style={styles.muted}>{t('sell.privacy')}</Text>
        <QuotaLine kind="resale_draft" />
      </>
    );
    cta = { primary: { label: t('sell.write'), tone: 'ai', icon: PenLine, onPress: () => void draft(garment) } };
  } else if (state.step === 'drafting') {
    body = (
      <View style={styles.row} accessible accessibilityLabel={t('sell.writing')} accessibilityLiveRegion="polite">
        <ActivityIndicator color={c.accent} />
        <Text style={styles.muted}>{t('sell.writing')}</Text>
      </View>
    );
  } else if (state.step === 'failed') {
    body = (
      <Text style={styles.intro} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {t(`sell.error.${state.error}`)}
      </Text>
    );
    // Over the quota nothing can succeed until tomorrow.
    if (state.error !== 'over_quota') {
      cta = { primary: { label: t('sell.retry'), tone: 'commit', icon: RotateCw, onPress: () => void draft(garment) } };
    }
  } else {
    const { title, description } = state.listing;
    body = (
      <>
        <TextField
          label={t('sell.titleField')}
          value={title}
          maxLength={TITLE_MAX}
          autoCapitalize="sentences"
          onChangeText={(text) => {
            edit({ title: text });
          }}
        />
        <TextField
          label={t('sell.descriptionField')}
          value={description}
          multiline
          autoCapitalize="sentences"
          onChangeText={(text) => {
            edit({ description: text });
          }}
        />
        <Text style={styles.muted}>
          {range === null
            ? t('sell.noPrice')
            : t('sell.price', { low: formatMoney(range.low, range.currency, locale), high: formatMoney(range.high, range.currency, locale) })}
        </Text>
        {sites.length === 0 ? null : (
          <View style={styles.sites}>
            <Text style={styles.label}>{t('sell.sites')}</Text>
            {sites.map((site) => (
              <SheetChoice
                key={site.id}
                label={site.name}
                tone="plain"
                onPress={() => {
                  Linking.openURL(site.url).catch(() => {
                    Alert.alert(t('sell.error.site'));
                  });
                }}
              />
            ))}
          </View>
        )}
      </>
    );
    cta = {
      primary: {
        label: t('sell.share'),
        tone: 'commit',
        icon: Share2,
        onPress: () => {
          // The system sheet also holds Copy; closing it is no failure.
          void Share.share({ message: `${title.trim()}\n\n${description.trim()}` }).catch(() => undefined);
        },
      },
    };
  }

  return (
    <Screen title={t('sell.title')} chrome="none" headerAccessory={<Back />} {...(cta === undefined ? {} : { cta })}>
      <OutfitStack garments={[garment]} thumbUrls={thumbUrls} compact />
      {body}
      {gone ? null : <SheetChoice label={t('sell.markSold')} tone="plain" disabled={marking || state.step === 'drafting'} onPress={confirmSold} />}
      {markError === null ? null : <ActionNotice tone="error">{t(`closet.error.${markError}`)}</ActionNotice>}
    </Screen>
  );
}

function Back(): React.JSX.Element {
  const { t } = useI18n();
  return (
    <BackChevron
      label={t('sell.back')}
      onPress={() => {
        router.back();
      }}
    />
  );
}

export default function SellScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { garments, status } = useCloset();
  const garment = garments.find((candidate) => candidate.id === id);
  if (garment !== undefined) return <SellGarment key={garment.id} garment={garment} />;
  return (
    <Screen title={t('sell.title')} chrome="none" headerAccessory={<Back />}>
      {status === 'loading' ? <ActivityIndicator color={c.accent} /> : <Text style={styles.intro}>{t('sell.error.not_found')}</Text>}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    intro: {
      color: c.inkSoft,
      fontSize: fontSizes.body,
      lineHeight: 20,
    },
    muted: {
      flexShrink: 1,
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    sites: {
      gap: spacing.sm,
    },
    label: {
      color: c.ink,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
  }),
);
