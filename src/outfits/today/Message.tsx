// Today's one-sentence state in place of the outfit card: an error, an empty list or a small closet.
import { StyleSheet, Text } from 'react-native';

import { fontSizes, spacing } from '../../ui/theme';
import { makeStyles } from '../../ui/useTheme';

export function Message({ children }: { children: string }): React.JSX.Element {
  const styles = useStyles();
  return (
    <Text style={styles.message} accessibilityRole="alert">
      {children}
    </Text>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    message: {
      color: c.ink,
      fontSize: fontSizes.title,
      fontWeight: '600',
      lineHeight: 22,
      textAlign: 'center',
      paddingTop: spacing.lg,
      paddingHorizontal: spacing.sm,
    },
  }),
);
