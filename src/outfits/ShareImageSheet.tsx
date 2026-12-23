// A sheet that shares a card as an image (an outfit, the recap): the card, with "Share image" capturing it
// and opening the system's share sheet. A failure stays here as a message.
import { Share2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { useI18n, type MessageKey } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { BottomSheet } from '../ui/BottomSheet';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { shareOutfitImage } from './shareOutfit';

const BUTTON_HEIGHT = 48;

/** How long "Share image" waits for the thumbnails before allowing a capture anyway. */
export const IMAGE_WAIT_MS = 3000;

type SheetProps = {
  visible: boolean;
  title: string;
  /** The garments whose thumbnail the card draws; "Share image" waits for each to load or fail. */
  imageIds: readonly string[];
  /** Renders the card, which reports each thumbnail once it loaded or failed. */
  card: (onImageSettled: (garmentId: string) => void) => React.ReactNode;
  onClose: () => void;
  /** The image was created and the system's sheet closed, which doesn't say whether it was sent. */
  onShared?: () => void;
};

/**
 * The sheet's content, mounted each time the sheet opens (a hidden `Modal` renders nothing), so the
 * thumbnail wait starts over. The capture targets the card itself, never the scroll viewport, so a
 * card taller than the screen is still captured whole.
 */
function ShareSheetBody({ title, imageIds, card, onClose, onShared }: Omit<SheetProps, 'visible'>): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const target = useRef<ViewInstance>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  // A capture before the thumbnails draw would share an empty card.
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setTimedOut(true);
    }, IMAGE_WAIT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  const settle = useCallback((garmentId: string) => {
    setSettled((current) => (current.has(garmentId) ? current : new Set(current).add(garmentId)));
  }, []);
  const ready = timedOut || imageIds.every((id) => settled.has(id));
  const disabled = busy || !ready;

  const share = useCallback(async () => {
    setBusy(true);
    setError(null);
    const outcome = await shareOutfitImage(target, title);
    setBusy(false);
    if (outcome === 'shared') {
      onClose();
      onShared?.();
      return;
    }
    const message: MessageKey = outcome === 'unavailable' ? 'share.unavailable' : 'share.error';
    setError(message);
    announceForAccessibility(t(message));
  }, [t, title, onClose, onShared]);

  return (
    <>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} testID="share-sheet-scroll">
        {/* Without `collapsable={false}` Android drops the view the capture needs. */}
        <View ref={target} collapsable={false} style={styles.capture}>
          {card(settle)}
        </View>
      </ScrollView>
      {error === null ? null : (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(error)}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('share.send')}
        accessibilityState={{ disabled, busy }}
        disabled={disabled}
        onPress={() => {
          void share();
        }}
        style={[styles.send, disabled ? styles.dimmed : null]}
      >
        <Share2 size={16} color={c.onCommit} />
        <Text style={styles.sendLabel}>{t('share.send')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('share.close')} onPress={onClose} style={styles.close}>
        <Text style={styles.closeLabel}>{t('share.close')}</Text>
      </Pressable>
    </>
  );
}

export function ShareImageSheet({ visible, ...content }: SheetProps): React.JSX.Element {
  return (
    <BottomSheet visible={visible} title={content.title} onClose={content.onClose} testID="share-sheet">
      {visible ? <ShareSheetBody {...content} /> : null}
    </BottomSheet>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    scroll: {
      flexGrow: 0,
      flexShrink: 1,
    },
    scrollContent: {
      paddingVertical: spacing.xs,
    },
    // Hugs the card, so the image has nothing around it.
    capture: {
      alignSelf: 'center',
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
      textAlign: 'center',
    },
    send: {
      minHeight: BUTTON_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: c.commit,
    },
    sendLabel: {
      color: c.onCommit,
      fontSize: fontSizes.body,
      ...fonts.button,
    },
    dimmed: {
      opacity: 0.5,
    },
    close: {
      minHeight: layout.minHitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeLabel: {
      color: c.muted,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
  }),
);
