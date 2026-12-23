// "Save to wishlist"'s sheet: an optional price, brand and note kept with the check.
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { BRAND_MAX } from '../closet/garmentDetails';
import { currencyChoices, deviceCurrency, parsePrice } from '../closet/price';
import { useI18n } from '../i18n';
import { BottomSheet } from '../ui/BottomSheet';
import { ChipGroup } from '../ui/ChipGroup';
import { SheetChoice } from '../ui/SheetChoice';
import { TextField } from '../ui/TextField';
import { fontSizes, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { NOTE_MAX, type SaveError, type WishlistExtras } from './wishlistRepository';

const textOrNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

export function SaveWishlistSheet({
  busy,
  error,
  onSave,
  onClose,
}: {
  busy: boolean;
  error: SaveError | 'photo' | null;
  onSave: (extras: WishlistExtras) => void;
  onClose: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const device = useMemo(() => deviceCurrency(), []);
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState(device);
  const [brand, setBrand] = useState('');
  const [note, setNote] = useState('');
  const parsed = parsePrice(price);

  return (
    <BottomSheet visible title={t('wishlist.sheet.title')} testID="wishlist-save" onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        <TextField
          label={t('wishlist.sheet.price')}
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          maxLength={16}
          error={parsed === 'invalid' ? t('garment.price.invalid') : undefined}
        />
        <ChipGroup
          multiple={false}
          accessibilityLabel={t('garment.currency')}
          options={currencyChoices(device).map((code) => ({ value: code, label: code }))}
          selected={[currency]}
          onChange={([next]: string[]) => {
            // Tapping the chosen currency again keeps it.
            if (next !== undefined) setCurrency(next);
          }}
        />
        <TextField label={t('wishlist.sheet.brand')} value={brand} onChangeText={setBrand} maxLength={BRAND_MAX} autoCapitalize="words" />
        <TextField
          label={t('wishlist.sheet.note')}
          value={note}
          onChangeText={setNote}
          maxLength={NOTE_MAX}
          autoCapitalize="sentences"
          hint={t('wishlist.sheet.noteHint')}
        />
      </ScrollView>
      {error === null ? null : (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`wishlist.error.${error}`)}
        </Text>
      )}
      <SheetChoice
        label={t('wishlist.sheet.save')}
        tone="commit"
        disabled={busy || parsed === 'invalid'}
        onPress={() => {
          if (parsed === 'invalid') return;
          // No price, no currency: the database keeps the two together.
          onSave({ price: parsed, currency: parsed === null ? null : currency, brand: textOrNull(brand), note: textOrNull(note) });
        }}
      />
      <SheetChoice label={t('wishlist.sheet.cancel')} tone="quiet" onPress={onClose} />
    </BottomSheet>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fields: {
      gap: spacing.sm,
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
    },
  }),
);
