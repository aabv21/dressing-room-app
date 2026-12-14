// "Add from…": the closet's other ways in besides the camera, each with a one-line hint.
import { router } from 'expo-router';
import { Images, Link2, ScanSearch, Smartphone, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n, type MessageKey } from '../i18n';
import { BottomSheet } from '../ui/BottomSheet';
import { SheetChoice } from '../ui/SheetChoice';
import { fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { canCropNatively } from './photoEdit/nativeCrop';
import { useGalleryImport } from './useGalleryImport';

type Source = 'gallery' | 'screenshot' | 'link' | 'outfit';

const SOURCES: readonly { source: Source; label: MessageKey; hint: MessageKey; icon: LucideIcon }[] = [
  { source: 'gallery', label: 'closet.addSheet.gallery', hint: 'closet.addSheet.galleryHint', icon: Images },
  { source: 'screenshot', label: 'closet.addSheet.screenshot', hint: 'closet.addSheet.screenshotHint', icon: Smartphone },
  { source: 'link', label: 'closet.addSheet.link', hint: 'closet.addSheet.linkHint', icon: Link2 },
  { source: 'outfit', label: 'closet.addSheet.outfit', hint: 'closet.addSheet.outfitHint', icon: ScanSearch },
];

export function AddSourceSheet({ onClose }: { onClose: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { pickFromGallery, pickScreenshot } = useGalleryImport();

  const choose = (source: Source): void => {
    const page = source === 'link' ? '/add-link' : source === 'outfit' ? '/find-garments' : null;
    if (page !== null) {
      // Closed first, or the sheet would stay over the pushed screen.
      onClose();
      router.push(page);
      return;
    }
    // The picker opens over the sheet, which closes once photos are chosen (or not), as in the Diary.
    void (source === 'gallery' ? pickFromGallery() : pickScreenshot()).finally(onClose);
  };

  return (
    <BottomSheet visible title={t('closet.addSheet.title')} onClose={onClose} testID="closet-add-sheet">
      {/* Several from one photo crops each box with the native region decode, which builds before APK 1.4.0 lack. */}
      {SOURCES.filter(({ source }) => source !== 'outfit' || canCropNatively()).map(({ source, label, hint, icon: Icon }) => (
        <Pressable
          key={source}
          accessibilityRole="button"
          accessibilityLabel={`${t(label)}. ${t(hint)}`}
          onPress={() => {
            choose(source);
          }}
          style={styles.row}
        >
          <Icon size={20} color={c.ink} />
          <View style={styles.text}>
            <Text style={styles.label}>{t(label)}</Text>
            <Text style={styles.hint}>{t(hint)}</Text>
          </View>
        </Pressable>
      ))}
      <SheetChoice label={t('closet.addSheet.close')} tone="quiet" onPress={onClose} />
    </BottomSheet>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    row: {
      minHeight: layout.minHitTarget + 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      borderRadius: radii.cell,
    },
    text: {
      flex: 1,
      gap: 2,
    },
    label: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    hint: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
  }),
);
