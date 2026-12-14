// "Several from one photo", pushed from the closet's "Add from…": one mirror or outfit photo, its pieces as
// boxes to check, adjust or draw, then each kept box queued (docs/app.md#several-from-one-photo-srcclosetfindgarments).
import { router, usePreventRemove } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Camera, Check, Images, Lock, Plus, X } from 'lucide-react-native';
import type { ComponentProps } from 'react';
import { useCallback, useEffect } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MAX_BOXES } from '../closet/findGarments/boxes';
import { BoxOverlay, BoxRow } from '../closet/findGarments/FoundBoxes';
import { type FindNotice, useFindGarments } from '../closet/findGarments/useFindGarments';
import { leaveToCloset } from '../closet/leaveToCloset';
import { CropCanvas } from '../closet/photoEdit/CropCanvas';
import { canCropNatively } from '../closet/photoEdit/nativeCrop';
import { pluralKey, useI18n, type MessageKey } from '../i18n';
import { QuotaLine } from '../quota/QuotaLine';
import { AnchoredCta } from '../ui/AnchoredCta';
import { useScreenContentInsets } from '../ui/Screen';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { DarkOnly, makeStyles, useTheme } from '../ui/useTheme';

type Cta = ComponentProps<typeof AnchoredCta>;

/** Why the user draws the boxes: each failure has its own copy. */
function fallbackKey(notice: Exclude<FindNotice, 'found'>): MessageKey {
  switch (notice) {
    case 'none':
      return 'findGarments.fallback.none';
    case 'network':
      return 'findGarments.fallback.network';
    case 'over_quota':
      return 'findGarments.fallback.over_quota';
    case 'unavailable':
      return 'findGarments.fallback.unavailable';
  }
}

function FindGarmentsScreenBody(): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const contentInsets = useScreenContentInsets('none');
  const flow = useFindGarments();
  const { phase, preview, boxes, notice, editing, addFailed, hasWork, discard } = flow;
  // Every crop is the native region decode: a build without it would decode the whole photo in JavaScript.
  const supported = canCropNatively();

  useEffect(() => {
    if (!supported) leaveToCloset();
  }, [supported]);

  const confirmDiscard = useCallback(
    (proceed: () => void) => {
      Alert.alert(t('findGarments.discard.title'), t('findGarments.discard.message'), [
        { text: t('findGarments.discard.keep'), style: 'cancel' },
        {
          text: t('findGarments.discard.discard'),
          style: 'destructive',
          onPress: () => {
            discard();
            proceed();
          },
        },
      ]);
    },
    [t, discard],
  );

  // Android's back and the back gesture skip Close: while adjusting they cancel the adjustment, as the X
  // does; otherwise leaving with a photo held asks first.
  const disablePrevention = usePreventRemove(hasWork, ({ repeat }) => {
    if (phase === 'adjust') flow.finishAdjust(false);
    else confirmDiscard(repeat);
  });

  const close = (): void => {
    if (phase === 'adjust') {
      flow.finishAdjust(false);
      return;
    }
    if (!hasWork) {
      router.back();
      return;
    }
    confirmDiscard(() => {
      disablePrevention();
      router.back();
    });
  };

  const add = async (): Promise<void> => {
    if (await flow.add()) {
      disablePrevention();
      router.back();
    }
  };

  const kept = boxes.filter((box) => box.keep).length;
  let body: React.ReactNode = null;
  let cta: Cta | undefined;
  switch (phase) {
    case 'added':
      // Leaving: the queue has the pieces.
      break;
    case 'pick':
      body = (
        <ScrollView contentContainerStyle={styles.intro}>
          <Text style={styles.introText}>{t('findGarments.intro')}</Text>
          <View style={styles.privacy}>
            <Lock size={13} color={c.mutedOnDark} />
            <Text style={styles.muted}>{t('findGarments.privacy')}</Text>
          </View>
          <QuotaLine kind="detection" style={styles.quota} />
        </ScrollView>
      );
      cta = {
        primary: { label: t('findGarments.takePhoto'), tone: 'ai', icon: Camera, onPress: () => void flow.start('camera') },
        secondary: { label: t('findGarments.pickPhoto'), tone: 'ghost', icon: Images, onPress: () => void flow.start('gallery') },
      };
      break;
    case 'opening':
      body = (
        <View style={styles.centered} accessible accessibilityLabel={t('findGarments.opening')} accessibilityLiveRegion="polite">
          <ActivityIndicator color={c.onFill} />
          <Text style={styles.muted}>{t('findGarments.opening')}</Text>
        </View>
      );
      break;
    case 'openFailed':
      body = (
        <Text style={styles.message} accessibilityRole="alert">
          {t('findGarments.openFailed')}
        </Text>
      );
      cta = { primary: { label: t('findGarments.another'), tone: 'ai', icon: Images, onPress: flow.another } };
      break;
    case 'finding':
      body =
        preview === null ? null : (
          <BoxOverlay preview={preview} boxes={[]}>
            <View style={styles.finding} accessible accessibilityLabel={t('findGarments.finding')} accessibilityLiveRegion="polite">
              <ActivityIndicator color={c.onFill} />
              <Text style={styles.findingText}>{t('findGarments.finding')}</Text>
            </View>
          </BoxOverlay>
        );
      break;
    case 'adjust':
      body =
        preview === null || editing === null ? null : (
          <View style={styles.canvas}>
            <CropCanvas uri={preview.uri} aspect={preview.width / preview.height} rect={editing.rect} onChange={flow.setEditingRect} testID="crop-canvas" />
          </View>
        );
      // The header's X is Cancel here, so the anchored zone keeps one button.
      cta = {
        primary: {
          label: t('findGarments.done'),
          tone: 'ai',
          icon: Check,
          onPress: () => {
            flow.finishAdjust(true);
          },
        },
      };
      break;
    case 'review':
    case 'adding': {
      const adding = phase === 'adding';
      body =
        preview === null ? null : (
          <>
            <Text style={styles.notice} accessibilityLiveRegion="polite">
              {notice === 'found' ? t(pluralKey('findGarments.found', flow.found), { count: flow.found }) : notice === null ? '' : t(fallbackKey(notice))}
            </Text>
            <BoxOverlay preview={preview} boxes={boxes} />
            {boxes.length === 0 ? null : <Text style={styles.notice}>{t('findGarments.cutOutNote')}</Text>}
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {boxes.map((box, index) => (
                <BoxRow
                  key={box.id}
                  box={box}
                  index={index}
                  disabled={adding}
                  onToggleKeep={() => {
                    flow.toggleKeep(box.id);
                  }}
                  onToggleCutOut={() => {
                    flow.toggleCutOut(box.id);
                  }}
                  onAdjust={() => {
                    flow.adjust(box.id);
                  }}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: adding || boxes.length >= MAX_BOXES }}
                disabled={adding || boxes.length >= MAX_BOXES}
                onPress={flow.addBox}
                style={[styles.addBox, adding || boxes.length >= MAX_BOXES ? styles.dimmed : null]}
              >
                <Plus size={16} color={c.onFill} />
                <Text style={styles.addBoxLabel}>{t('findGarments.addBox')}</Text>
              </Pressable>
            </ScrollView>
          </>
        );
      cta = {
        primary: {
          label: adding ? t('findGarments.adding') : t('findGarments.add', { count: kept }),
          // The commit tone is the dark fill, which vanishes on this dark screen.
          tone: 'ai',
          icon: Plus,
          disabled: adding || kept === 0,
          onPress: () => void add(),
        },
        ...(addFailed
          ? {
              notice: (
                <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
                  {t('findGarments.addFailed')}
                </Text>
              ),
            }
          : {}),
      };
      break;
    }
  }

  const adjusting = phase === 'adjust';
  return (
    // The screen's own root: the crop canvas's gestures in a modal screen need one (react-native-gesture-handler).
    <GestureHandlerRootView style={styles.screen}>
      <StatusBar style="light" />
      <View style={[styles.content, { paddingTop: insets.top + spacing.sm, paddingBottom: contentInsets.bottom }]}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={adjusting ? t('findGarments.cancel') : t('findGarments.close')}
            onPress={close}
            style={styles.iconButton}
          >
            <X size={20} color={c.onFill} />
          </Pressable>
          <Text style={styles.title} accessibilityRole="header">
            {adjusting ? t('findGarments.adjustTitle') : t('findGarments.title')}
          </Text>
        </View>
        {supported ? body : null}
      </View>
      {supported && cta !== undefined ? <AnchoredCta {...cta} chrome="none" surface="dark" /> : null}
    </GestureHandlerRootView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: c.night,
    },
    content: {
      flex: 1,
      gap: spacing.sm,
      paddingHorizontal: 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    iconButton: {
      width: layout.minHitTarget,
      height: layout.minHitTarget,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: -10,
    },
    // Set like the photo editor's title, in white on the dark screen.
    title: {
      flex: 1,
      color: c.onFill,
      ...fonts.display,
      fontSize: fontSizes.headline,
      letterSpacing: -0.3,
    },
    intro: {
      gap: spacing.sm,
      paddingTop: spacing.sm,
    },
    introText: {
      color: c.onFill,
      fontSize: fontSizes.body,
      lineHeight: 21,
    },
    privacy: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm - 2,
    },
    muted: {
      flexShrink: 1,
      color: c.mutedOnDark,
      fontSize: fontSizes.bodySmall,
    },
    quota: {
      color: c.mutedOnDark,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    message: {
      color: c.mutedOnDark,
      fontSize: fontSizes.body,
      textAlign: 'center',
      padding: spacing.md,
    },
    finding: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: c.scrimDark,
    },
    findingText: {
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    canvas: {
      flex: 1,
      minHeight: 200,
      borderRadius: 16,
      overflow: 'hidden',
    },
    notice: {
      color: c.mutedOnDark,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    list: {
      flexGrow: 0,
      maxHeight: '45%',
    },
    listContent: {
      paddingBottom: spacing.sm,
    },
    addBox: {
      alignSelf: 'flex-start',
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.nightGlass,
    },
    addBoxLabel: {
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    dimmed: {
      opacity: 0.4,
    },
    error: {
      alignSelf: 'center',
      overflow: 'hidden',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 12,
      backgroundColor: c.errorTint,
      textAlign: 'center',
      color: c.error,
      fontSize: fontSizes.body,
    },
  }),
);

/** Dark whatever the phone shows, shared controls included, so the photo looks the same in either scheme. */
export default function FindGarmentsScreen(): React.JSX.Element {
  return (
    <DarkOnly>
      <FindGarmentsScreenBody />
    </DarkOnly>
  );
}
