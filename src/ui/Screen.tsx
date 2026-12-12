import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentProps, useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnchoredCta } from './AnchoredCta';
import { CtaBackdrop } from './CtaBackdrop';
import { useBottomChrome } from './layout';
import type { ScreenChrome } from './layout';
import { colors, fontSizes, gradients, spacing, textScale } from './theme';
import { makeStyles } from './useTheme';

type ScreenProps = {
  cta?: ComponentProps<typeof AnchoredCta>;
  chrome?: ScreenChrome;
  /** Rendered above the title (e.g. Welcome's LanguageToggle); a `scroll: false` screen renders its own header. */
  headerAccessory?: React.ReactNode;
  /** 'hero': larger, not uppercased, keeps line breaks (Welcome's two-line "DRESS\nWITHOUT DOUBT"). */
  titleVariant?: 'default' | 'hero';
  /**
   * Android, no tab bar: the anchored button rides above the keyboard, and the content ends above it while
   * the keyboard is up. For short forms near the top (the sign-in screens); a long form keeps the default.
   */
  ctaAboveKeyboard?: boolean;
} & (
  | {
      scroll?: true;
      title: string;
      children: React.ReactNode;
    }
  | {
      /**
       * Content that is its own scroll container (a virtualized list, which a ScrollView would defeat).
       * Children render `ScreenTitle` themselves and pad with `useScreenContentInsets()`.
       */
      scroll: false;
      children: React.ReactNode;
    }
);

/** Top/bottom content padding that clears the status bar, the anchored CTA and the tab bar. */
export function useScreenContentInsets(chrome: ScreenChrome = 'tabs'): { top: number; bottom: number } {
  const insets = useSafeAreaInsets();
  const { contentPaddingBottom } = useBottomChrome(chrome);
  return { top: insets.top + spacing.md, bottom: contentPaddingBottom };
}

export function ScreenTitle({
  title,
  variant = 'default',
}: {
  title: string;
  variant?: 'default' | 'hero';
}): React.JSX.Element {
  const styles = useStyles();
  if (variant === 'hero') {
    return (
      <Text style={styles.heroTitle} accessibilityRole="header" maxFontSizeMultiplier={textScale.hero}>
        {title}
      </Text>
    );
  }
  // Shown upper-cased, read as written: VoiceOver can spell a short all-caps word letter by letter.
  return (
    <Text style={styles.title} accessibilityRole="header" accessibilityLabel={title}>
      {title.toUpperCase()}
    </Text>
  );
}

/** Whether the keyboard is up, listened to only while `enabled`. */
function useKeyboardShown(enabled: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    const show = Keyboard.addListener('keyboardDidShow', () => {
      setShown(true);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setShown(false);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);
  return enabled && shown;
}

export function Screen(props: ScreenProps): React.JSX.Element {
  const styles = useStyles();
  const { cta, chrome = 'tabs', headerAccessory, titleVariant = 'default', ctaAboveKeyboard = false } = props;
  const contentInsets = useScreenContentInsets(chrome);
  const { top: statusBar } = useSafeAreaInsets();
  // Only the avoiding view shrinks for the Android keyboard, so a button anchored outside it stays under
  // the keyboard; inside it, the button rides above. iOS's auth screens lift the whole screen instead.
  const ctaRidesKeyboard = Platform.OS === 'android' && chrome === 'none' && ctaAboveKeyboard && props.scroll !== false;
  const keyboardShown = useKeyboardShown(ctaRidesKeyboard);
  const anchored = cta ? (
    <>
      {chrome === 'none' ? <CtaBackdrop /> : null}
      <AnchoredCta {...cta} chrome={chrome} />
    </>
  ) : null;
  const scroll =
    props.scroll === false ? null : (
      <ScrollView
        // While the keyboard is up, a focused field Android scrolls to the bottom edge stays above the button.
        style={[styles.fill, keyboardShown ? { marginBottom: contentInsets.bottom } : null]}
        testID="screen-scroll"
        keyboardShouldPersistTaps="handled"
        // The fields below the focused one stay reachable above the keyboard, and a drag dismisses
        // it: a number pad has no return key.
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        contentContainerStyle={[styles.content, { paddingTop: contentInsets.top, paddingBottom: contentInsets.bottom }]}
      >
        {headerAccessory ? <View style={styles.headerRow}>{headerAccessory}</View> : null}
        <ScreenTitle title={props.title} variant={titleVariant} />
        {props.children}
      </ScrollView>
    );

  return (
    <LinearGradient colors={gradients.background} style={styles.fill}>
      {props.scroll === false ? (
        <View style={styles.fill}>{props.children}</View>
      ) : (
        // Android draws edge to edge, so the window no longer resizes for the keyboard: the padding
        // behavior shrinks the scroll view instead. iOS insets the scroll view itself (automaticallyAdjustKeyboardInsets).
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={Platform.OS === 'android' ? 'padding' : undefined}
          testID="screen-keyboard-avoider"
        >
          {ctaRidesKeyboard ? (
            // The padding moves in-flow children only; the absolute anchored button needs a box that shrinks.
            <View style={styles.fill}>
              {scroll}
              {anchored}
            </View>
          ) : (
            scroll
          )}
        </KeyboardAvoidingView>
      )}
      {props.scroll === false ? null : (
        // Scrolled content fades out under the status bar instead of running into its icons.
        <LinearGradient
          colors={[gradients.background[0], colors.glass[0]]}
          style={[styles.scrim, { height: statusBar }]}
          pointerEvents="none"
          testID="status-scrim"
        />
      )}
      {ctaRidesKeyboard ? null : anchored}
    </LinearGradient>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fill: {
      flex: 1,
    },
    scrim: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
    },
    content: {
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
    },
    title: {
      color: c.ink,
      fontWeight: '900',
      fontSize: fontSizes.title,
      letterSpacing: 1,
    },
    // No uppercase: the catalog's "\n" forces the two-line break. `letterSpacing` is 0.05em at 22pt.
    heroTitle: {
      color: c.ink,
      fontWeight: '900',
      fontSize: fontSizes.headline,
      lineHeight: 26,
      letterSpacing: 1.1,
    },
    // No justifyContent: callers align their accessory (Welcome's toggle flex-end, a back chevron
    // flex-start) with a full-width row of their own.
    headerRow: {
      flexDirection: 'row',
    },
  }),
);
