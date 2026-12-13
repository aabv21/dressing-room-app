// The photo editor: crop on a small working copy, then warmth, tint, exposure and auto white balance on
// that crop where the build has them; Done renders the edit once, at full size (docs/app.md#the-photo-editor-srcclosetphotoedit).
import Slider from '@react-native-community/slider';
import { Image } from 'expo-image';
import { Check, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n, type MessageKey } from '../../i18n';
import { announceForAccessibility } from '../../ui/a11y';
import { AnchoredCta } from '../../ui/AnchoredCta';
import { useScreenContentInsets } from '../../ui/Screen';
import { fonts, fontSizes, layout, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';
import { deletePhoto } from '../upload/preparePhoto';
import { Checkerboard } from '../Checkerboard';
import { SegmentTabs } from '../SegmentTabs';
import { adjustPhoto, canFixColor, fromSlider, isNeutral, NEUTRAL_COLOR, sliderValue, type ColorSettings } from './colorFix';
import { CropCanvas } from './CropCanvas';
import { FULL_RECT, isFullRect, type CropRect } from './cropRect';
import type { EditRequest, EditResult } from './editSession';
import { cropPreview, makePreview, renderEdit, type Preview } from './renderEdit';

/** How long the sliders rest before the preview is recolored, so a drag asks for one fix, not dozens. */
const PREVIEW_DELAY_MS = 150;

type Mode = 'crop' | 'color';
type Slide = 'warmth' | 'tint' | 'exposure';

/** What a slider's value is read as, above and below neutral. */
function valueKeys(slide: Slide): { up: MessageKey; down: MessageKey } {
  switch (slide) {
    case 'warmth':
      return { up: 'photoEdit.warmth.up', down: 'photoEdit.warmth.down' };
    case 'tint':
      return { up: 'photoEdit.tint.up', down: 'photoEdit.tint.down' };
    case 'exposure':
      return { up: 'photoEdit.exposure.up', down: 'photoEdit.exposure.down' };
  }
}

function ColorSlider({ slide, value, onChange }: { slide: Slide; value: number; onChange: (next: number) => void }): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const position = sliderValue(value);
  const keys = valueKeys(slide);
  const text =
    position === 0 ? t('photoEdit.neutral') : t(position > 0 ? keys.up : keys.down, { value: Math.abs(position) });
  return (
    <View style={styles.sliderRow}>
      <View style={styles.sliderLabels}>
        <Text style={styles.controlLabel}>{t(`photoEdit.${slide}`)}</Text>
        <Text style={styles.controlValue}>{text}</Text>
      </View>
      <Slider
        accessibilityLabel={t(`photoEdit.${slide}`)}
        accessibilityValue={{ min: -100, max: 100, now: position, text }}
        minimumValue={-100}
        maximumValue={100}
        step={1}
        value={position}
        onValueChange={(next) => {
          onChange(fromSlider(next));
        }}
        // Bipolar: neutral sits in the middle, so neither end is "filled".
        minimumTrackTintColor={c.mutedOnDark}
        maximumTrackTintColor={c.mutedOnDark}
        thumbTintColor={c.onFill}
        tapToSeek={Platform.OS === 'ios'}
        style={styles.slider}
      />
    </View>
  );
}

function SwitchRow({
  label,
  hint,
  value,
  onChange,
  testID,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (next: boolean) => void;
  testID: string;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  // The whole row is the switch: its label toggles it too, and the row is the 44 pt target.
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value }}
      testID={testID}
      onPress={() => {
        onChange(!value);
      }}
      style={styles.switchRow}
    >
      <View style={styles.switchText}>
        <Text style={styles.controlLabel}>{label}</Text>
        <Text style={styles.controlValue}>{hint}</Text>
      </View>
      <Switch
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID={`${testID}-switch`}
        value={value}
        onValueChange={onChange}
        thumbColor={c.surface}
        trackColor={{ true: c.accent, false: c.inkSoft }}
        ios_backgroundColor={c.inkSoft}
      />
    </Pressable>
  );
}

/**
 * Records a working copy this editor made, to delete when it closes (every copy but the result it hands
 * back); one that arrives after it closed is deleted at once. Stable, so effects can depend on it.
 */
function useWorkingFiles(): (uri: string) => void {
  const files = useRef<Set<string> | null>(new Set<string>());
  useEffect(() => {
    const made = files.current;
    return () => {
      files.current = null;
      if (made !== null) for (const uri of made) deletePhoto(uri);
    };
  }, []);
  return useCallback((uri: string) => {
    if (files.current === null) deletePhoto(uri);
    else files.current.add(uri);
  }, []);
}

/**
 * The color preview: the preview cut to the crop, recolored a moment after the settings rest. A result for
 * settings or a crop that have since changed is dropped.
 */
function useColorPreview(
  preview: Preview | null,
  crop: CropRect,
  color: ColorSettings,
  active: boolean,
  alpha: boolean,
  keep: (uri: string) => void,
): { uri: string | null; failed: boolean } {
  const [base, setBase] = useState<{ crop: CropRect; uri: string } | null>(null);
  const [fixed, setFixed] = useState<{ base: string; color: ColorSettings; uri: string } | null>(null);
  const [failed, setFailed] = useState<{ base: string; color: ColorSettings } | null>(null);

  useEffect(() => {
    if (!active || preview === null || base?.crop === crop) return undefined;
    let current = true;
    void cropPreview(preview, crop, alpha).then(
      (uri) => {
        if (uri !== preview.uri) keep(uri);
        if (current) setBase({ crop, uri });
      },
      () => {
        if (current) setBase({ crop, uri: preview.uri });
      },
    );
    return () => {
      current = false;
    };
  }, [active, preview, crop, base, alpha, keep]);

  const baseUri = base?.crop === crop ? base.uri : null;
  useEffect(() => {
    if (!active || baseUri === null || isNeutral(color)) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      void adjustPhoto(baseUri, color).then(
        (uri) => {
          keep(uri);
          if (current) setFixed({ base: baseUri, color, uri });
        },
        () => {
          if (current) setFailed({ base: baseUri, color });
        },
      );
    }, PREVIEW_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [active, baseUri, color, keep]);

  if (baseUri === null) return { uri: null, failed: false };
  if (isNeutral(color)) return { uri: baseUri, failed: false };
  return {
    uri: fixed?.base === baseUri ? fixed.uri : baseUri,
    failed: failed?.base === baseUri && failed.color === color,
  };
}

/** The editor for `request`; `onDone` gets the photo to use, or null when it's closed without one. */
export function PhotoEditor({ request, onDone }: { request: EditRequest; onDone: (result: EditResult | null) => void }): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const contentInsets = useScreenContentInsets('none');
  const colorAvailable = canFixColor();
  const keep = useWorkingFiles();

  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [mode, setMode] = useState<Mode>('crop');
  const [crop, setCrop] = useState<CropRect>(FULL_RECT);
  const [color, setColor] = useState<ColorSettings>(NEUTRAL_COLOR);
  const [cutOut, setCutOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    void makePreview(request.source).then(
      (made) => {
        keep(made.uri);
        if (active.current) setPreview(made);
      },
      () => {
        if (active.current) setLoadFailed(true);
      },
    );
    return () => {
      active.current = false;
    };
  }, [request.source, keep]);

  const colorPreview = useColorPreview(preview, crop, color, mode === 'color', request.source.alpha, keep);
  const changed = !isFullRect(crop) || !isNeutral(color);

  const done = useCallback(async () => {
    if (preview === null) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const edit = { crop, color: colorAvailable ? color : NEUTRAL_COLOR };
      const uri = await renderEdit(request.source, edit, preview.width / preview.height);
      // Left (Cancel, Android's back) while it rendered: nobody takes the edit.
      if (!active.current) {
        if (uri !== null) deletePhoto(uri);
        return;
      }
      onDone({ uri: uri ?? request.source.uri, cutOut });
    } catch {
      if (!active.current) return;
      setSaving(false);
      setSaveFailed(true);
      announceForAccessibility(t('photoEdit.saveFailed'));
    }
  }, [preview, crop, color, colorAvailable, request.source, cutOut, onDone, t]);

  const reset = (): void => {
    setCrop(FULL_RECT);
    setColor(NEUTRAL_COLOR);
  };

  let stage: React.ReactNode;
  if (loadFailed) {
    stage = <Text style={styles.message}>{t('photoEdit.loadFailed')}</Text>;
  } else if (preview === null) {
    stage = (
      <View style={styles.centered}>
        <ActivityIndicator color={c.onFill} />
        <Text style={styles.message}>{t('photoEdit.loading')}</Text>
      </View>
    );
  } else if (mode === 'crop') {
    stage = (
      <CropCanvas
        uri={preview.uri}
        aspect={preview.width / preview.height}
        rect={crop}
        onChange={setCrop}
        transparent={request.source.alpha}
        testID="crop-canvas"
      />
    );
  } else {
    stage =
      colorPreview.uri === null ? (
        <ActivityIndicator style={styles.centered} color={c.onFill} />
      ) : (
        <View style={styles.colorImage}>
          {request.source.alpha ? <Checkerboard testID="color-checkerboard" /> : null}
          <Image
            source={{ uri: colorPreview.uri }}
            style={StyleSheet.absoluteFill}
          contentFit="contain"
          accessible
          accessibilityRole="image"
            accessibilityLabel={t('photoEdit.colorPreview')}
            accessibilityIgnoresInvertColors
          />
        </View>
      );
  }

  const cta = loadFailed
    ? { label: t('photoEdit.close'), tone: 'ai' as const, onPress: () => {
        onDone(null);
      } }
    : {
        label: saving ? t('photoEdit.saving') : t('photoEdit.done'),
        tone: 'ai' as const,
        icon: Check,
        disabled: preview === null || saving,
        onPress: () => {
          void done();
        },
      };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm, paddingBottom: contentInsets.bottom }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('photoEdit.cancel')}
          onPress={() => {
            onDone(null);
          }}
          style={styles.iconButton}
        >
          <X size={20} color={c.onFill} />
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">
          {t('photoEdit.title')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !changed || saving }}
          disabled={!changed || saving}
          onPress={reset}
          style={[styles.textButton, !changed || saving ? styles.dimmed : null]}
        >
          <Text style={styles.textButtonLabel}>{t('photoEdit.reset')}</Text>
        </Pressable>
      </View>
      {colorAvailable && preview !== null ? (
        <SegmentTabs
          options={[
            { value: 'crop', label: t('photoEdit.mode.crop') },
            { value: 'color', label: t('photoEdit.mode.color') },
          ]}
          value={mode}
          onChange={setMode}
          accessibilityLabel={t('photoEdit.modes')}
          tone="dark"
        />
      ) : null}
      <View style={styles.stage}>{stage}</View>
      {mode === 'color' && colorPreview.failed ? (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          {t('photoEdit.previewFailed')}
        </Text>
      ) : null}
      {preview === null ? null : (
        <ScrollView style={styles.controls} contentContainerStyle={styles.controlsContent}>
          {mode === 'color' ? (
            <>
              <ColorSlider
                slide="warmth"
                value={color.warmth}
                onChange={(warmth) => {
                  setColor((current) => ({ ...current, warmth }));
                }}
              />
              <ColorSlider
                slide="tint"
                value={color.tint}
                onChange={(tint) => {
                  setColor((current) => ({ ...current, tint }));
                }}
              />
              <ColorSlider
                slide="exposure"
                value={color.exposure}
                onChange={(exposure) => {
                  setColor((current) => ({ ...current, exposure }));
                }}
              />
            </>
          ) : null}
          {mode === 'color' ? (
            <SwitchRow
              testID="photo-edit-auto"
              label={t('photoEdit.auto')}
              hint={t('photoEdit.autoHint')}
              value={color.auto}
              onChange={(next) => {
                setColor((current) => ({ ...current, auto: next }));
              }}
            />
          ) : null}
          {request.offerCutOut ? (
            <SwitchRow
              testID="photo-edit-cut-out"
              label={t('photoEdit.cutOut')}
              hint={t('photoEdit.cutOutHint')}
              value={cutOut}
              onChange={setCutOut}
            />
          ) : null}
        </ScrollView>
      )}
      <AnchoredCta
        chrome="none"
        surface="dark"
        primary={cta}
        {...(saveFailed
          ? {
              notice: (
                <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
                  {t('photoEdit.saveFailed')}
                </Text>
              ),
            }
          : {})}
      />
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      gap: spacing.sm,
      paddingHorizontal: 14,
      backgroundColor: c.night,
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
    // Set like the camera's title, in white on the dark screen.
    title: {
      flex: 1,
      color: c.onFill,
      ...fonts.display,
      fontSize: fontSizes.headline,
      letterSpacing: -0.3,
    },
    textButton: {
      minHeight: layout.minHitTarget,
      minWidth: layout.minHitTarget,
      paddingHorizontal: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textButtonLabel: {
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    dimmed: {
      opacity: 0.4,
    },
    stage: {
      flex: 1,
      minHeight: 200,
      borderRadius: 16,
      overflow: 'hidden',
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    colorImage: {
      flex: 1,
    },
    message: {
      color: c.mutedOnDark,
      fontSize: fontSizes.body,
      textAlign: 'center',
      padding: spacing.md,
    },
    note: {
      color: c.mutedOnDark,
      fontSize: fontSizes.bodySmall,
      textAlign: 'center',
    },
    controls: {
      flexGrow: 0,
      maxHeight: '42%',
    },
    controlsContent: {
      gap: spacing.xs,
    },
    sliderRow: {
      gap: 2,
    },
    sliderLabels: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    controlLabel: {
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    controlValue: {
      color: c.mutedOnDark,
      fontSize: fontSizes.bodySmall,
    },
    slider: {
      height: layout.minHitTarget,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget,
      paddingVertical: spacing.xs,
    },
    switchText: {
      flex: 1,
      gap: 2,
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
