// Saved's "Rename" sheet: a saved outfit's name and the occasion it's for, both optional.
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { useI18n } from '../i18n';
import type { RequestError } from '../lib/requestResult';
import { outfitName, SAVED_NAME_MAX } from '../outfits/savedList';
import { renameSavedOutfit, type SavedOutfit } from '../outfits/savedOutfits';
import { BottomSheet } from '../ui/BottomSheet';
import { ChipGroup } from '../ui/ChipGroup';
import { SheetChoice } from '../ui/SheetChoice';
import { TextField } from '../ui/TextField';
import { fontSizes } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { OCCASIONS, type Occasion } from './catalog';

/** Mount it per outfit (keyed by id): the fields start from that outfit. */
export function SavedNameSheet({
  outfit,
  onClose,
  onSaved,
}: {
  outfit: SavedOutfit;
  onClose: () => void;
  onSaved: (outfit: SavedOutfit) => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const [name, setName] = useState(outfit.name ?? '');
  const [occasion, setOccasion] = useState<Occasion | null>(outfit.occasion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RequestError | null>(null);

  async function save(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    const details = { name: outfitName(name), occasion };
    const result = await renameSavedOutfit(outfit.id, details);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved({ ...outfit, ...details });
  }

  return (
    <BottomSheet visible title={t('saved.edit.title')} testID="saved-edit" onClose={onClose}>
      <TextField
        label={t('rate.save.name')}
        placeholder={t('rate.save.namePlaceholder')}
        value={name}
        onChangeText={setName}
        maxLength={SAVED_NAME_MAX}
        autoCapitalize="sentences"
        returnKeyType="done"
      />
      <Text style={styles.label}>{t('saved.edit.occasion')}</Text>
      <ChipGroup
        multiple={false}
        accessibilityLabel={t('saved.edit.occasion')}
        options={OCCASIONS.map((value) => ({ value, label: t(`occasion.${value}`) }))}
        selected={occasion === null ? [] : [occasion]}
        onChange={([next]: Occasion[]) => {
          setOccasion(next ?? null);
        }}
      />
      {error === null ? null : (
        <Text style={styles.error} accessibilityRole="alert">
          {t(`saved.edit.error.${error}`)}
        </Text>
      )}
      <SheetChoice
        label={t('saved.edit.save')}
        tone="commit"
        disabled={busy}
        onPress={() => {
          void save();
        }}
      />
      <SheetChoice label={t('saved.edit.cancel')} tone="quiet" onPress={onClose} />
    </BottomSheet>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    label: {
      color: c.ink,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
    },
  }),
);
