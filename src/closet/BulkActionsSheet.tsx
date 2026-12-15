// The actions for the selected garments; Donate, Delete and Share with household ask in the sheet itself, since
// an alert raised while a modal closes can be lost on iOS.
import {
  CircleCheck,
  Eye,
  EyeOff,
  Gift,
  HandHelping,
  Lock,
  Trash2,
  Users,
  WashingMachine,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { pluralKey, useI18n, type MessageKey } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { BottomSheet } from '../ui/BottomSheet';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import type { BulkAction } from './useBulkActions';

const ACTIONS: readonly { action: BulkAction; label: MessageKey; icon: LucideIcon }[] = [
  { action: 'laundry', label: 'closet.bulk.laundry', icon: WashingMachine },
  { action: 'available', label: 'closet.bulk.available', icon: CircleCheck },
  { action: 'lent', label: 'closet.bulk.lent', icon: HandHelping },
  { action: 'exclude', label: 'closet.bulk.exclude', icon: EyeOff },
  { action: 'include', label: 'closet.bulk.include', icon: Eye },
  { action: 'share', label: 'closet.bulk.share', icon: Users },
  { action: 'private', label: 'closet.bulk.private', icon: Lock },
  { action: 'donate', label: 'closet.bulk.donate', icon: Gift },
  { action: 'delete', label: 'closet.bulk.delete', icon: Trash2 },
];

type Question = 'donate' | 'delete' | 'share';
const QUESTIONS: ReadonlySet<BulkAction> = new Set<Question>(['donate', 'delete', 'share']);
const isQuestion = (action: BulkAction): action is Question => QUESTIONS.has(action);
/** Offered only in a household: there's no one to share with outside one. */
const HOUSEHOLD_ACTIONS: ReadonlySet<BulkAction> = new Set(['share', 'private']);

export function BulkActionsSheet({
  count,
  household,
  onChoose,
  onClose,
}: {
  count: number;
  household: boolean;
  onChoose: (action: BulkAction) => void;
  onClose: () => void;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const [asking, setAsking] = useState<Question | null>(null);
  const questionTitle = (question: Question): string =>
    question === 'share'
      ? t('closet.bulk.shareTitle')
      : t(pluralKey(question === 'delete' ? 'closet.bulk.deleteTitle' : 'closet.bulk.donateTitle', count), { count });
  const questionMessage = (question: Question): string => {
    if (question === 'delete') return t(pluralKey('closet.bulk.deleteMessage', count));
    // The same disclosure as a piece's own Share switch: members see more than the photo.
    return t(question === 'share' ? 'closet.bulk.shareMessage' : 'closet.bulk.donateMessage');
  };
  const title = asking === null ? t(pluralKey('closet.select.count', count), { count }) : questionTitle(asking);
  return (
    <BottomSheet visible title={title} onClose={onClose} testID="closet-bulk-sheet">
      {asking === null ? (
        ACTIONS.filter(({ action }) => household || !HOUSEHOLD_ACTIONS.has(action)).map(({ action, label, icon: Icon }) => {
          const danger = action === 'delete';
          return (
            <Pressable
              key={action}
              accessibilityRole="button"
              accessibilityLabel={t(label)}
              onPress={() => {
                if (isQuestion(action)) {
                  setAsking(action);
                  // The title changes in place; iOS wouldn't say so (Android hears the message's live region).
                  announceForAccessibility(questionTitle(action));
                } else {
                  onChoose(action);
                }
              }}
              style={styles.row}
            >
              <Icon size={18} color={danger ? c.error : c.ink} />
              <Text style={[styles.rowText, danger ? styles.danger : null]}>{t(label)}</Text>
            </Pressable>
          );
        })
      ) : (
        <View style={styles.question}>
          <Text style={styles.message} accessibilityLiveRegion="polite">
            {questionMessage(asking)}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onChoose(asking);
            }}
            style={[styles.confirm, asking === 'delete' ? styles.confirmDanger : null]}
          >
            <Text style={[styles.confirmText, asking === 'delete' ? styles.confirmDangerText : null]}>{t(`closet.bulk.${asking}`)}</Text>
          </Pressable>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={styles.cancel}
      >
        <Text style={styles.cancelText}>{t('closet.cancel')}</Text>
      </Pressable>
    </BottomSheet>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    row: {
      minHeight: layout.minHitTarget + 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.divider,
    },
    rowText: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
    },
    danger: {
      color: c.error,
      fontWeight: '700',
    },
    question: {
      gap: spacing.sm + 2,
    },
    message: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
    confirm: {
      minHeight: layout.ctaHeight,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      backgroundColor: c.commit,
    },
    confirmDanger: {
      backgroundColor: c.error,
    },
    confirmDangerText: {
      color: c.onError,
    },
    confirmText: {
      color: c.onCommit,
      fontSize: fontSizes.body,
      ...fonts.button,
    },
    cancel: {
      minHeight: layout.minHitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cancelText: {
      color: c.muted,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
  }),
);
