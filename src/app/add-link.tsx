// "Add from a store link": a pasted or shared link read by the server, then added like any photo, or a
// screenshot instead (docs/app.md#add-from-a-store-link-srclinkimport). Pushed from the closet and by the share sheet.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Camera, Link2, Lock, Plus, RotateCcw, RotateCw, Search } from 'lucide-react-native';
import type { ComponentProps } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { firstLink } from '../../supabase/functions/_shared/linkGuard.ts';
import { formatMoney } from '../closet/price';
import { useGalleryImport } from '../closet/useGalleryImport';
import { useI18n, type MessageKey } from '../i18n';
import type { LinkProduct } from '../linkImport/linkImportClient';
import { useLinkImport, type LinkProblem } from '../linkImport/useLinkImport';
import { QuotaLine } from '../quota/QuotaLine';
import { takeHeldText } from '../share/heldShare';
import type { AnchoredCta, CtaAction } from '../ui/AnchoredCta';
import { BackChevron } from '../ui/BackChevron';
import { Screen } from '../ui/Screen';
import { TextField } from '../ui/TextField';
import { fonts, fontSizes, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

type Cta = ComponentProps<typeof AnchoredCta>;

const PROBLEM_COPY: ReadonlyMap<LinkProblem, MessageKey> = new Map<LinkProblem, MessageKey>([
  ['invalid', 'addLink.error.invalid'],
  ['noLink', 'addLink.error.noLink'],
  ['blocked', 'addLink.error.blocked'],
  ['unreachable', 'addLink.error.unreachable'],
  ['timeout', 'addLink.error.timeout'],
  ['not_a_page', 'addLink.error.not_a_page'],
  ['too_large', 'addLink.error.too_large'],
  ['no_product', 'addLink.error.no_product'],
  ['no_image', 'addLink.error.no_image'],
  ['network', 'addLink.error.network'],
  ['over_quota', 'addLink.error.over_quota'],
  ['photo', 'addLink.error.photo'],
]);

/** Asking again can't help these: the link in the field must change first. */
const NEW_LINK: ReadonlySet<LinkProblem> = new Set<LinkProblem>(['invalid', 'noLink']);

const PHOTO_SIZE = 220;

function ProductCard({ product, photoUri }: { product: LinkProduct; photoUri: string }): React.JSX.Element {
  const styles = useStyles();
  const { t, locale } = useI18n();
  const name = product.name ?? t('addLink.unnamed');
  return (
    <View style={styles.card}>
      <Image source={{ uri: photoUri }} style={styles.photo} contentFit="contain" accessible accessibilityLabel={name} />
      <Text style={product.name === undefined ? styles.muted : styles.name} accessibilityRole="header">
        {name}
      </Text>
      {product.brand === undefined ? null : <Text style={styles.detail}>{product.brand}</Text>}
      {product.price === undefined || product.currency === undefined ? null : (
        <Text style={styles.price}>{formatMoney(product.price, product.currency, locale)}</Text>
      )}
    </View>
  );
}

export default function AddLinkScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { state, find, add, reset, fallbackDetails } = useLinkImport();
  const { pickScreenshot } = useGalleryImport();
  // Only a share the app took itself, never a route param. A shared link only fills the field: another
  // app must never spend a use or start a fetch; "Find it" does.
  const [sharedText] = useState(() => takeHeldText());
  const [field, setField] = useState(() => (sharedText === null ? '' : (firstLink(sharedText) ?? sharedText.trim())));
  const shared = useRef(false);

  // Shared text with no link says so at once, with no request.
  useEffect(() => {
    if (shared.current || sharedText === null || firstLink(sharedText) !== null) return;
    shared.current = true;
    void find(sharedText, 'shared');
  }, [sharedText, find]);

  const findField = (): void => {
    void find(field);
  };
  const toCloset = (): void => {
    router.navigate('/closet');
  };
  const screenshot: CtaAction = {
    label: t('addLink.screenshot'),
    tone: 'commit',
    icon: Camera,
    onPress: () => {
      void pickScreenshot(fallbackDetails).then((queued) => {
        if (queued) toCloset();
      });
    },
  };

  const linkField = (
    <TextField
      label={t('addLink.field')}
      placeholder="https://…"
      value={field}
      onChangeText={setField}
      keyboardType="url"
      autoComplete="url"
      textContentType="URL"
      returnKeyType="go"
      onSubmitEditing={findField}
      leading={<Link2 size={16} color={c.muted} />}
    />
  );
  const intro = (
    <>
      <Text style={styles.intro}>{t('addLink.intro')}</Text>
      {linkField}
      <View style={styles.row}>
        <Lock size={13} color={c.muted} />
        <Text style={styles.muted}>{t('addLink.privacy')}</Text>
      </View>
    </>
  );

  let body: React.ReactNode;
  let cta: Cta | undefined;
  switch (state.step) {
    case 'idle':
      body = (
        <>
          {intro}
          <QuotaLine kind="link_import" />
        </>
      );
      cta = { primary: { label: t('addLink.find'), tone: 'commit', icon: Search, disabled: field.trim() === '', onPress: findField } };
      break;
    case 'finding':
      body = (
        <View style={styles.row} accessible accessibilityLabel={t('addLink.finding')} accessibilityLiveRegion="polite">
          <ActivityIndicator color={c.accent} />
          <Text style={styles.muted}>{t('addLink.finding')}</Text>
        </View>
      );
      break;
    case 'found':
      body = <ProductCard product={state.product} photoUri={state.photoUri} />;
      cta = {
        primary: {
          label: t('addLink.add'),
          tone: 'commit',
          icon: Plus,
          onPress: () => {
            if (add()) toCloset();
          },
        },
        secondary: {
          label: t('addLink.another'),
          tone: 'ghost',
          icon: RotateCcw,
          onPress: () => {
            setField('');
            reset();
          },
        },
      };
      break;
    case 'failed': {
      const keeps = fallbackDetails !== null && (fallbackDetails.price !== null || fallbackDetails.brand !== null);
      body = (
        <>
          {intro}
          <Text style={styles.message} accessibilityRole="alert">
            {t(PROBLEM_COPY.get(state.problem) ?? 'addLink.error.unknown')}
          </Text>
          {keeps ? <Text style={styles.muted}>{t('addLink.keeps')}</Text> : null}
        </>
      );
      // Over the quota nothing can succeed until it resets; the screenshot still can.
      if (state.problem === 'over_quota') cta = { primary: screenshot };
      else if (NEW_LINK.has(state.problem)) cta = { primary: screenshot, secondary: { label: t('addLink.find'), tone: 'ghost', icon: Search, onPress: findField } };
      else cta = { primary: screenshot, secondary: { label: t('addLink.retry'), tone: 'ghost', icon: RotateCw, onPress: findField } };
      break;
    }
  }

  return (
    <Screen
      title={t('addLink.title')}
      chrome="none"
      headerAccessory={
        <BackChevron
          label={t('addLink.back')}
          onPress={() => {
            router.back();
          }}
        />
      }
      {...(cta === undefined ? {} : { cta })}
    >
      {body}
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
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm - 2,
    },
    muted: {
      flexShrink: 1,
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    card: {
      alignItems: 'center',
      backgroundColor: c.glass[75],
      borderWidth: 1,
      borderColor: c.rim,
      borderRadius: radii.card,
      padding: spacing.md,
      gap: spacing.sm - 2,
    },
    photo: {
      width: PHOTO_SIZE,
      height: PHOTO_SIZE,
      borderRadius: radii.cell,
      backgroundColor: c.surface,
    },
    name: {
      color: c.ink,
      fontSize: fontSizes.title,
      ...fonts.heading,
      lineHeight: 24,
      textAlign: 'center',
    },
    detail: {
      color: c.inkSoft,
      fontSize: fontSizes.body,
    },
    price: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    message: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
      lineHeight: 22,
    },
  }),
);
