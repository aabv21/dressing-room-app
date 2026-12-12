import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentProps } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnchoredCta } from './AnchoredCta';
import { CtaBackdrop } from './CtaBackdrop';
import { useBottomChrome } from './layout';
import type { ScreenChrome } from './layout';
import { colors, fonts, fontSizes, gradients, spacing, textScale } from './theme';
import { makeStyles } from './useTheme';

type ScreenProps = {
  cta?: ComponentProps<typeof AnchoredCta>;
  chrome?: ScreenChrome;
  /** Rendered above the title (e.g. Welcome's LanguageToggle); a `scroll: false` screen renders its own header. */
  headerAccessory?: React.ReactNode;
  /** 'hero': larger, keeps line breaks (Welcome's two-line "Dress\nwithout doubt"). */
  titleVariant?: 'default' | 'hero';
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
  return (
    <Text style={styles.title} accessibilityRole="header">
      {title}
    </Text>
  );
}

export function Screen(props: ScreenProps): React.JSX.Element {
  const styles = useStyles();
  const { cta, chrome = 'tabs', headerAccessory, titleVariant = 'default' } = props;
  const contentInsets = useScreenContentInsets(chrome);
  const { top: statusBar } = useSafeAreaInsets();

  return (
    <LinearGradient colors={gradients.background} style={styles.fill}>
      {props.scroll === false ? (
        <View style={styles.fill}>{props.children}</View>
      ) : (
        // Android draws edge to edge, so the window no longer resizes for the keyboard: the padding
        // behavior shrinks the scroll view instead. iOS insets the scroll view itself (below).
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
          <ScrollView
            style={styles.fill}
            testID="screen-scroll"
            keyboardShouldPersistTaps="handled"
            // The fields below the focused one stay reachable above the keyboard, and a drag dismisses
            // it: a number pad has no return key.
            automaticallyAdjustKeyboardInsets
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            contentContainerStyle={[
              styles.content,
              { paddingTop: contentInsets.top, paddingBottom: contentInsets.bottom },
            ]}
          >
            {headerAccessory ? <View style={styles.headerRow}>{headerAccessory}</View> : null}
            <ScreenTitle title={props.title} variant={titleVariant} />
            {props.children}
          </ScrollView>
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
      {cta && chrome === 'none' ? <CtaBackdrop /> : null}
      {cta ? <AnchoredCta {...cta} chrome={chrome} /> : null}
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
    // Shrinks beside a back chevron or an accessory in a row, so a long title wraps instead of pushing them out.
    title: {
      flexShrink: 1,
      color: c.ink,
      ...fonts.display,
      fontSize: fontSizes.display,
      letterSpacing: -0.5,
    },
    // The catalog's "\n" forces the two-line break; the tracking is the title's, about -0.02em.
    heroTitle: {
      color: c.ink,
      ...fonts.display,
      fontSize: fontSizes.hero,
      lineHeight: 42,
      letterSpacing: -0.7,
    },
    // No justifyContent: callers align their accessory (Welcome's toggle flex-end, a back chevron
    // flex-start) with a full-width row of their own.
    headerRow: {
      flexDirection: 'row',
    },
  }),
);
