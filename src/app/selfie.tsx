// The color palette's optional selfie: the front camera with an oval guide, sampled on the phone and deleted
// at once; only suggested answers go back to the quiz (docs/app.md#the-color-palette-srcpalette).
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { OvalGuide } from '../palette/OvalGuide';
import { captureSuggestions } from '../palette/selfieSampling';
import { currentSelfieRequest, finishSelfie, type SelfieRequest } from '../palette/selfieSession';
import { announceForAccessibility } from '../ui/a11y';
import { fonts, fontSizes, layout, spacing } from '../ui/theme';
import { DarkOnly, makeStyles, useTheme } from '../ui/useTheme';

/** The viewfinder's shape: the photo's own 3:4, so the oval's regions land where they're drawn. */
const VIEWFINDER = { width: 3, height: 4 } as const;
const JPEG_QUALITY = 0.7;
// The title row, the hint and the shutter row with its caption, around the viewfinder.
const CHROME_HEIGHT = 300;

function leaveWith(request: SelfieRequest): void {
  finishSelfie(request, null);
  router.back();
}

function PermissionGate({ request, children }: { request: SelfieRequest; children: React.ReactNode }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraPermissions();

  useEffect(() => {
    if (permission !== null && !permission.granted && permission.canAskAgain) void requestPermission();
  }, [permission, requestPermission]);

  // Undetermined, or mid-request: nothing to show yet.
  if (permission === null || (!permission.granted && permission.canAskAgain)) return <View style={styles.fill} />;
  if (permission.granted) return <>{children}</>;
  return (
    <View style={[styles.fill, styles.centered]}>
      <Text style={styles.deniedText}>{t('selfie.permission.denied')}</Text>
      <Pressable
        accessibilityRole="button"
        style={styles.pill}
        onPress={() => {
          void Linking.openSettings();
        }}
      >
        <Text style={styles.pillLabel}>{t('selfie.permission.openSettings')}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        style={styles.textButton}
        onPress={() => {
          leaveWith(request);
        }}
      >
        <Text style={styles.textButtonLabel}>{t('selfie.permission.quiz')}</Text>
      </Pressable>
    </View>
  );
}

function SelfieCamera({ request }: { request: SelfieRequest }): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const cameraRef = useRef<CameraView>(null);
  const capturing = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // The largest 3:4 box that fits under the title and above the shutter.
  const viewfinderWidth = Math.max(0, Math.min(width - 2 * spacing.md, ((height - insets.top - insets.bottom - CHROME_HEIGHT) * 3) / 4));

  const shoot = useCallback(async () => {
    const camera = cameraRef.current;
    if (capturing.current || camera === null) return;
    capturing.current = true;
    setBusy(true);
    setFailed(false);
    try {
      // The photo is deleted inside, whatever happens, even once this screen is gone.
      const suggestions = await captureSuggestions(() => camera.takePictureAsync({ quality: JPEG_QUALITY }), VIEWFINDER);
      if (!mounted.current) return;
      finishSelfie(request, suggestions);
      router.back();
    } catch {
      if (!mounted.current) return;
      setFailed(true);
      announceForAccessibility(t('selfie.failed'));
    } finally {
      capturing.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [request, t]);

  return (
    <View style={[styles.fill, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + spacing.md }]}>
      <View style={styles.titleRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('selfie.close')}
          onPress={() => {
            leaveWith(request);
          }}
          style={styles.closeButton}
        >
          <X size={20} color={c.onFill} />
        </Pressable>
        <Text style={styles.titleText} accessibilityRole="header">
          {t('selfie.title')}
        </Text>
      </View>
      <Text style={styles.hint}>{t('selfie.hint')}</Text>

      <View style={[styles.viewfinder, { width: viewfinderWidth, height: (viewfinderWidth * 4) / 3 }]}>
        <CameraView ref={cameraRef} style={styles.fill} facing="front" ratio="4:3" animateShutter={false} active={focused} />
        <OvalGuide />
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={c.onFill} />
            <Text style={styles.busyText} accessibilityLiveRegion="polite">
              {t('selfie.reading')}
            </Text>
          </View>
        ) : null}
      </View>

      {failed ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {t('selfie.failed')}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('selfie.shutter')}
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={() => {
          void shoot();
        }}
        style={[styles.shutterRing, busy ? styles.dimmed : null]}
        testID="selfie-shutter"
      >
        <View style={styles.shutterDisc} />
      </Pressable>
      <Text style={styles.caption}>{t('selfie.privacy')}</Text>
    </View>
  );
}

function SelfieScreenBody(): React.JSX.Element {
  const styles = useStyles();
  // Read once: the request this visit serves. Without one (a deep link) there's nothing to hand back to.
  const [request] = useState(currentSelfieRequest);

  useEffect(() => {
    if (request === null) {
      router.back();
      return undefined;
    }
    // Leaving any way (Close, back, a swipe) hands back nothing; a later finish of the same request is ignored.
    return () => {
      finishSelfie(request, null);
    };
  }, [request]);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      {request === null ? null : (
        <PermissionGate request={request}>
          <SelfieCamera request={request} />
        </PermissionGate>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: c.night,
    },
    fill: {
      flex: 1,
    },
    centered: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    deniedText: {
      color: c.onFill,
      fontSize: fontSizes.body,
      textAlign: 'center',
    },
    pill: {
      minHeight: layout.ctaHeight,
      minWidth: 160,
      paddingHorizontal: 20,
      borderRadius: 999,
      backgroundColor: c.onFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pillLabel: {
      color: c.night,
      ...fonts.button,
      fontSize: fontSizes.body,
    },
    textButton: {
      minHeight: layout.minHitTarget,
      paddingHorizontal: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textButtonLabel: {
      color: c.onFill,
      fontWeight: '700',
      fontSize: fontSizes.body,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    closeButton: {
      width: layout.minHitTarget,
      height: layout.minHitTarget,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: -10,
    },
    // Set like `ScreenTitle`, in white on the camera's dark screen.
    titleText: {
      flexShrink: 1,
      color: c.onFill,
      ...fonts.display,
      fontSize: fontSizes.headline,
      letterSpacing: -0.4,
    },
    hint: {
      color: c.mutedOnDark,
      fontSize: fontSizes.bodySmall,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    viewfinder: {
      alignSelf: 'center',
      borderRadius: 22,
      overflow: 'hidden',
      backgroundColor: c.viewfinder,
    },
    busy: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: c.scrimDark,
    },
    busyText: {
      color: c.onFill,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    error: {
      color: c.onFill,
      fontSize: fontSizes.bodySmall,
      textAlign: 'center',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
    },
    shutterRing: {
      alignSelf: 'center',
      marginTop: spacing.md,
      width: 66,
      height: 66,
      borderRadius: 33,
      borderWidth: 4,
      borderColor: c.onFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    shutterDisc: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: c.onFill,
    },
    dimmed: {
      opacity: 0.4,
    },
    caption: {
      color: c.mutedOnDark,
      fontSize: fontSizes.caption,
      textAlign: 'center',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
    },
  }),
);

/** Dark whatever the phone shows, shared controls included, so the photo looks the same in either scheme. */
export default function SelfieScreen(): React.JSX.Element {
  return (
    <DarkOnly>
      <SelfieScreenBody />
    </DarkOnly>
  );
}
