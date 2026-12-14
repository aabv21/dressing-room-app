import { forwardRef, useState } from 'react';
import type { KeyboardTypeOptions, TextInputInstance, TextInputProps } from 'react-native';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';

import { useI18n } from '../i18n';
import { fontSizes, layout, radii, spacing } from './theme';
import { makeStyles, useScheme, useTheme } from './useTheme';

const MIN_HIT_TARGET = layout.minHitTarget;

export type TextFieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  /** Defaults to `label`; a placeholder-only field passes its own with `showLabel={false}`. */
  placeholder?: string;
  /** False hides `label`, which stays the accessibility label. */
  showLabel?: boolean;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoComplete?: TextInputProps['autoComplete'];
  textContentType?: TextInputProps['textContentType'];
  maxLength?: number;
  returnKeyType?: TextInputProps['returnKeyType'];
  onSubmitEditing?: () => void;
  onBlur?: () => void;
  /** 'submit' keeps focus after `onSubmitEditing` (focus-chaining fields move it themselves). */
  submitBehavior?: TextInputProps['submitBehavior'];
  error?: string | undefined;
  /** Help shown under the field (e.g. a password rule) until there is an error to show instead. */
  hint?: string | undefined;
  testID?: string;
  /** Default 'none' (emails, codes); free-text fields such as a city name pass 'words'. */
  autoCapitalize?: TextInputProps['autoCapitalize'];
  /** Free text over several lines (a note): the field grows to a few lines and Return breaks the line. */
  multiline?: boolean;
  /** Inside the field's frame, before / after the input, so the field still reads as one box. */
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
};

/** `ref` forwards to the `TextInput` so a screen can chain focus between fields. */
export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField(props, ref) {
  const c = useTheme();
  const scheme = useScheme();
  const styles = useStyles();
  const {
    label,
    value,
    onChangeText,
    placeholder = label,
    showLabel = true,
    secureTextEntry = false,
    keyboardType,
    autoComplete,
    textContentType,
    maxLength,
    returnKeyType,
    onSubmitEditing,
    onBlur,
    submitBehavior,
    error,
    hint,
    testID,
    autoCapitalize = 'none',
    multiline = false,
    leading,
    trailing,
  } = props;
  const { t } = useI18n();
  // Secure fields start masked; the visibility toggle reveals the typed value.
  const [revealed, setRevealed] = useState(false);
  const isPassword = secureTextEntry;
  const framed = leading !== undefined || trailing !== undefined;

  return (
    <View style={styles.container} testID={testID !== undefined ? `${testID}-container` : undefined}>
      {/* `importantForAccessibility="no"` (Android) + `accessibilityElementsHidden` (iOS): the
          TextInput below already carries this same text as its `accessibilityLabel`, so a screen
          reader would otherwise announce the label twice — once as this plain Text, once as the
          input's label — whenever a caller shows the visible label (`showLabel` true, the
          default; every current auth-screen caller sets it false and relies on `placeholder`
          instead, but this guards any future/other caller that doesn't). */}
      {showLabel ? (
        <Text style={styles.label} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {label}
        </Text>
      ) : null}
      <View style={[styles.fieldRow, framed ? styles.frame : null]}>
        {leading}
        <TextInput
          ref={ref}
          testID={testID}
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={isPassword && !revealed}
          keyboardType={keyboardType}
          autoComplete={autoComplete}
          textContentType={textContentType}
          maxLength={maxLength}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          onBlur={onBlur}
          submitBehavior={submitBehavior}
          autoCapitalize={autoCapitalize}
          autoCorrect={multiline}
          multiline={multiline}
          placeholder={placeholder}
          placeholderTextColor={c.muted}
          keyboardAppearance={scheme}
          style={[
            styles.input,
            isPassword ? styles.inputWithToggle : null,
            framed ? styles.inputInFrame : null,
            multiline ? styles.inputMultiline : null,
          ]}
        />
        {trailing}
        {isPassword ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? t('auth.password.hide') : t('auth.password.show')}
            onPress={() => {
              setRevealed((prev) => !prev);
            }}
            style={styles.toggle}
            hitSlop={12}
          >
            {revealed ? <EyeOff size={18} color={c.muted} /> : <Eye size={18} color={c.muted} />}
          </Pressable>
        ) : null}
      </View>
      {error !== undefined ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint !== undefined ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
});

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    // About three lines before it scrolls, starting at the top like a note.
    inputMultiline: {
      minHeight: 88,
      paddingTop: spacing.sm + 2,
      textAlignVertical: 'top',
    },
    container: {
      gap: spacing.xs,
    },
    label: {
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
      color: c.ink,
    },
    fieldRow: {
      position: 'relative',
      justifyContent: 'center',
    },
    input: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: radii.cell,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      fontSize: fontSizes.body,
      color: c.ink,
      minHeight: MIN_HIT_TARGET,
    },
    frame: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: radii.cell,
      paddingHorizontal: spacing.md,
      minHeight: MIN_HIT_TARGET,
    },
    inputInFrame: {
      flex: 1,
      borderWidth: 0,
      paddingHorizontal: 0,
      backgroundColor: 'transparent',
    },
    inputWithToggle: {
      paddingRight: spacing.xl,
    },
    toggle: {
      position: 'absolute',
      right: 0,
      top: 0,
      bottom: 0,
      minWidth: MIN_HIT_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    error: {
      color: c.error,
      fontSize: fontSizes.caption,
      fontWeight: '600',
    },
    hint: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
  }),
);
