// The Items view's search field and sort control; the search and sort themselves are
// `closetSearch.ts` and `closetSort.ts`.
import { ArrowUpDown, Check, Search, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useI18n } from '../i18n';
import { BottomSheet } from '../ui/BottomSheet';
import { fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useScheme, useTheme } from '../ui/useTheme';
import { CLOSET_SORTS, type ClosetSort } from './closetSort';

export function ClosetSearchField({ value, onChange }: { value: string; onChange: (next: string) => void }): React.JSX.Element {
  const c = useTheme();
  const scheme = useScheme();
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.search}>
      <Search size={16} color={c.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={t('closet.search')}
        placeholderTextColor={c.muted}
        keyboardAppearance={scheme}
        accessibilityLabel={t('closet.search')}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        clearButtonMode="never"
        style={styles.searchInput}
      />
      {value === '' ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('closet.search.clear')}
          onPress={() => {
            onChange('');
          }}
          style={styles.clear}
        >
          <X size={16} color={c.muted} />
        </Pressable>
      )}
    </View>
  );
}

/** The pill naming the current order; its sheet lists the orders as radio rows. */
export function SortControl({ value, onChange }: { value: ClosetSort; onChange: (next: ClosetSort) => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const label = t('closet.sort.current', { sort: t(`closet.sort.${value}`) });
  const close = (): void => {
    setOpen(false);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => {
          setOpen(true);
        }}
        style={styles.pill}
      >
        <ArrowUpDown size={14} color={c.accentText} />
        <Text style={styles.pillText}>{label}</Text>
      </Pressable>
      {open ? (
        <BottomSheet visible title={t('closet.sort')} onClose={close} testID="closet-sort-sheet">
          <View accessibilityRole="radiogroup" accessibilityLabel={t('closet.sort')}>
            {CLOSET_SORTS.map((sort) => {
              const checked = sort === value;
              return (
                <Pressable
                  key={sort}
                  accessibilityRole="radio"
                  accessibilityState={{ checked }}
                  accessibilityLabel={t(`closet.sort.${sort}`)}
                  onPress={() => {
                    onChange(sort);
                    close();
                  }}
                  style={styles.row}
                >
                  <Text style={[styles.rowText, checked ? styles.rowChecked : null]}>{t(`closet.sort.${sort}`)}</Text>
                  {checked ? <Check size={18} color={c.accentText} /> : null}
                </Pressable>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" onPress={close} style={styles.cancel}>
            <Text style={styles.cancelText}>{t('closet.cancel')}</Text>
          </Pressable>
        </BottomSheet>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    search: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingLeft: 14,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    searchInput: {
      flex: 1,
      minHeight: layout.minHitTarget,
      color: c.ink,
      fontSize: fontSizes.body,
    },
    clear: {
      minWidth: layout.minHitTarget,
      minHeight: layout.minHitTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pill: {
      flexShrink: 1,
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    pillText: {
      flexShrink: 1,
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    row: {
      minHeight: layout.minHitTarget + 4,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.divider,
    },
    rowText: {
      color: c.ink,
      fontSize: fontSizes.body,
    },
    rowChecked: {
      color: c.accentText,
      fontWeight: '700',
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
