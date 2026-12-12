// A sheet over the bottom of the screen (React Native's `Modal`): a title, the caller's content, and
// a tap outside, the back button or the caller's own button to close it.
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, fontSizes, radii, spacing } from './theme';
import { makeStyles } from './useTheme';

export function BottomSheet({
  visible,
  title,
  subtitle,
  onClose,
  testID,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  testID?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const styles = useStyles();
  const { bottom } = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'fade' : 'slide'}
      onRequestClose={onClose}
      statusBarTranslucent
      {...(testID === undefined ? {} : { testID: `${testID}-modal` })}
    >
      {/* A sheet with a text field (a saved outfit's name) rises above the iOS keyboard; Android resizes the window. */}
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* The scrim closes on a tap; screen readers use the sheet's own Cancel or Close button. */}
        <Pressable style={styles.scrim} onPress={onClose} accessible={false} importantForAccessibility="no" />
        <View
          style={[styles.sheet, { paddingBottom: Math.max(bottom, spacing.md) }]}
          accessibilityViewIsModal
          testID={testID}
        >
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {subtitle === undefined ? null : <Text style={styles.subtitle}>{subtitle}</Text>}
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fill: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    scrim: {
      ...StyleSheet.absoluteFill,
      backgroundColor: c.scrim,
    },
    // A tall sheet stops short of the status bar; its content scrolls instead (ShareImageSheet).
    sheet: {
      maxHeight: '90%',
      gap: spacing.sm,
      paddingTop: spacing.md + 4,
      paddingHorizontal: spacing.md,
      borderTopLeftRadius: radii.card,
      borderTopRightRadius: radii.card,
      backgroundColor: c.surface,
    },
    title: {
      color: c.ink,
      fontSize: fontSizes.title,
      ...fonts.heading,
    },
    subtitle: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      marginTop: -spacing.xs,
    },
  }),
);
