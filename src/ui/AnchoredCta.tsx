import { LinearGradient } from 'expo-linear-gradient';
import type { LucideIcon } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAndroidRipple, pressedStyle, tapHaptic } from './feedback';
import { useBottomChrome } from './layout';
import type { ScreenChrome } from './layout';
import { fonts, fontSizes, layout, radii, textScale } from './theme';
import { makeStyles, useTheme } from './useTheme';

export type CtaTone = 'ai' | 'commit' | 'ghost';

export type CtaAction = {
  label: string;
  onPress: () => void;
  tone: CtaTone;
  icon?: LucideIcon;
  disabled?: boolean;
};

function ActionButton({ action, flexBasisPercent, underlay }: { action: CtaAction; flexBasisPercent?: number; underlay: string }) {
  const androidRipple = useAndroidRipple();
  const c = useTheme();
  const styles = useStyles();
  const { label, tone, icon: Icon, disabled = false } = action;
  const onPress = (): void => {
    tapHaptic(tone === 'ghost' ? 'selection' : 'commit');
    action.onPress();
  };
  const pressed = (state: { pressed: boolean }) => state.pressed && Platform.OS === 'ios' && pressedStyle;
  const textStyle = tone === 'ghost' ? styles.labelDark : tone === 'commit' ? styles.labelOnCommit : styles.labelLight;
  const iconColor = tone === 'ghost' ? c.ink : tone === 'commit' ? c.onCommit : c.onFill;

  const content = (
    <View style={styles.contentRow}>
      {Icon ? <Icon size={16} color={iconColor} style={styles.icon} /> : null}
      <Text style={textStyle} numberOfLines={2} maxFontSizeMultiplier={textScale.cta}>
        {label}
      </Text>
    </View>
  );

  const flexStyle =
    flexBasisPercent !== undefined
      ? { flexBasis: `${String(flexBasisPercent)}%`, flexGrow: 0 }
      : styles.flexFill;

  // Content scrolled under the zone would show through a disabled or glass button where the fade isn't solid yet.
  const wrap = (button: React.JSX.Element): React.JSX.Element => (
    <View style={[styles.underlay, flexStyle, { backgroundColor: underlay }]} testID="cta-underlay">
      {button}
    </View>
  );

  if (tone === 'ai') {
    return wrap(
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        // In the foreground: the gradient child would cover a background ripple.
        android_ripple={{ ...androidRipple, foreground: true }}
        style={(state) => [styles.button, disabled ? styles.disabled : null, pressed(state)]}
      >
        <LinearGradient colors={c.gradients.ai} style={styles.fill}>
          {content}
        </LinearGradient>
      </Pressable>,
    );
  }

  return wrap(
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={androidRipple}
      style={(state) => [
        styles.button,
        tone === 'commit' ? styles.commitFill : styles.ghostFill,
        disabled ? styles.disabled : null,
        pressed(state),
      ]}
    >
      {content}
    </Pressable>,
  );
}

export function AnchoredCta(props: {
  primary: CtaAction;
  secondary?: CtaAction;
  chrome?: ScreenChrome;
  /** The screen under the zone: `dark` fades to near-black (the camera). */
  surface?: 'light' | 'dark';
  /** Shown just above the buttons, inside the anchored zone, so it's always on screen (e.g. a save error). */
  notice?: React.ReactNode;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { primary, secondary, chrome = 'tabs', surface = 'light', notice } = props;
  const { ctaBottom } = useBottomChrome(chrome);
  const underlay = surface === 'dark' ? c.night : c.gradients.background[2];

  return (
    <View style={[styles.zone, { bottom: ctaBottom }]} pointerEvents="box-none">
      {/* NOTE: 0-alpha colors, not `transparent` (transparent BLACK, a grey blend); solid from 45% down
          (dark: 40%) so content scrolling under the buttons doesn't show through. */}
      <LinearGradient
        colors={surface === 'dark' ? [c.nightClear, c.night] : [c.fadeClear, c.gradients.background[2]]}
        locations={surface === 'dark' ? [0, 0.4] : [0, 0.45]}
        testID="cta-fade"
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* The solid part of the fade takes the touches that land between or beside the buttons, so
          a tap there never reaches the hidden content scrolled underneath. */}
      <View
        testID="cta-touch-guard"
        style={[styles.touchGuard, { top: surface === 'dark' ? '40%' : '45%' }]}
      />
      {notice === undefined ? null : <View style={styles.notice}>{notice}</View>}
      <View style={styles.row}>
        {secondary ? <ActionButton action={secondary} flexBasisPercent={36} underlay={underlay} /> : null}
        <ActionButton action={primary} underlay={underlay} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    zone: {
      position: 'absolute',
      left: 0,
      right: 0,
      paddingHorizontal: 14,
      paddingTop: layout.ctaZoneTopPadding,
      paddingBottom: layout.ctaZoneBottomPadding,
    },
    touchGuard: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
    },
    notice: {
      marginBottom: 8,
    },
    row: {
      flexDirection: 'row',
      gap: 8,
    },
    flexFill: {
      flex: 1,
    },
    underlay: {
      borderRadius: radii.pill,
    },
    button: {
      flexGrow: 1,
      minHeight: layout.ctaHeight,
      borderRadius: radii.pill,
      overflow: 'hidden',
    },
    fill: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    commitFill: {
      backgroundColor: c.commit,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    ghostFill: {
      backgroundColor: c.glass[75],
      borderWidth: 1,
      borderColor: c.rim,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    disabled: {
      opacity: 0.5,
    },
    contentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
    },
    icon: {
      flexShrink: 0,
    },
    // Centered, so a label that wraps to its second line stays balanced in the pill.
    labelLight: {
      color: c.onFill,
      ...fonts.button,
      fontSize: fontSizes.body,
      textAlign: 'center',
    },
    labelOnCommit: {
      color: c.onCommit,
      ...fonts.button,
      fontSize: fontSizes.body,
      textAlign: 'center',
    },
    labelDark: {
      color: c.ink,
      ...fonts.button,
      fontSize: fontSizes.body,
      textAlign: 'center',
    },
  }),
);
