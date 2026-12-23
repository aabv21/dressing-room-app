// The Diary's outfit-photo sheet: where a photo comes from, the photo larger with Replace and Remove,
// and Remove's question, as steps of one sheet (a second modal or alert can be lost on iOS).
import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n';
import { wearPhotoPath } from '../stats/wearsRepository';
import { BottomSheet } from '../ui/BottomSheet';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';
import { signedPhotoUrls } from './garmentRepository';
import type { PhotoSource } from './useWearPhotos';

export type PhotoStep = 'source' | 'view' | 'confirmRemove';

/** The full photo's signed URL, null until signed (or offline). */
function useFullPhoto(wearId: string | null, photoAt: string | null): string | null {
  const { userId } = useAuth();
  const [signed, setSigned] = useState<{ key: string; url: string } | null>(null);
  const key = `${wearId ?? ''}|${photoAt ?? ''}`;
  useEffect(() => {
    if (userId === null || wearId === null || photoAt === null) return undefined;
    let current = true;
    const path = wearPhotoPath(userId, wearId, 'full');
    signedPhotoUrls([path]).then(
      (urls) => {
        const url = urls.get(path);
        if (current && url !== undefined) setSigned({ key, url });
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [userId, wearId, photoAt, key]);
  return signed?.key === key ? signed.url : null;
}

function Choice({
  label,
  tone = 'plain',
  disabled = false,
  onPress,
}: {
  label: string;
  tone?: 'commit' | 'plain' | 'danger' | 'quiet';
  disabled?: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.choice, tone === 'commit' ? styles.commit : tone === 'quiet' ? null : styles.outlined, disabled ? styles.dimmed : null]}
    >
      <Text style={[styles.choiceLabel, tone === 'commit' ? styles.onCommit : tone === 'danger' ? styles.danger : null]}>{label}</Text>
    </Pressable>
  );
}

export function WearPhotoSheet({
  wearId,
  photoAt,
  step,
  saving,
  onStep,
  onPick,
  onRemove,
  onClose,
}: {
  /** The wear the sheet is for; null closes it. */
  wearId: string | null;
  photoAt: string | null;
  step: PhotoStep;
  /** The wear's photo is being saved or removed: it can be looked at, not changed. */
  saving: boolean;
  onStep: (step: PhotoStep) => void;
  onPick: (source: PhotoSource) => void;
  onRemove: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const fullUrl = useFullPhoto(step === 'view' ? wearId : null, photoAt);
  const source = useMemo(
    () => (fullUrl === null || wearId === null || photoAt === null ? null : { uri: fullUrl, cacheKey: `${wearId}:full:${photoAt}` }),
    [fullUrl, wearId, photoAt],
  );
  const title = step === 'source' ? t('diary.photo.add') : step === 'view' ? t('diary.photo.title') : t('diary.photo.removeTitle');
  return (
    <BottomSheet visible={wearId !== null} title={title} onClose={onClose} testID="wear-photo">
      {step === 'source' ? (
        <View style={styles.choices}>
          <Choice
            label={t('diary.photo.take')}
            tone="commit"
            onPress={() => {
              onPick('camera');
            }}
          />
          <Choice
            label={t('diary.photo.choose')}
            onPress={() => {
              onPick('library');
            }}
          />
          <Choice label={t('diary.photo.cancel')} tone="quiet" onPress={onClose} />
        </View>
      ) : null}
      {step === 'view' ? (
        <View style={styles.view} testID="wear-photo-view">
          <View style={styles.frame} testID="wear-photo-frame">
            {source === null ? null : (
              <Image
                testID="wear-photo-full"
                source={source}
                style={styles.full}
                cachePolicy="disk"
                contentFit="contain"
                accessible
                accessibilityRole="image"
                accessibilityLabel={t('diary.photo.title')}
                accessibilityIgnoresInvertColors
              />
            )}
          </View>
          <Choice
            label={t('diary.photo.replace')}
            disabled={saving}
            onPress={() => {
              onStep('source');
            }}
          />
          <Choice
            label={t('diary.photo.remove')}
            tone="danger"
            disabled={saving}
            onPress={() => {
              onStep('confirmRemove');
            }}
          />
          <Choice label={t('diary.photo.close')} tone="quiet" onPress={onClose} />
        </View>
      ) : null}
      {step === 'confirmRemove' ? (
        <View style={styles.choices}>
          <Text style={styles.message} accessibilityLiveRegion="polite">
            {t('diary.photo.removeMessage')}
          </Text>
          <Choice label={t('diary.photo.remove')} tone="danger" disabled={saving} onPress={onRemove} />
          <Choice
            label={t('diary.photo.cancel')}
            tone="quiet"
            onPress={() => {
              onStep('view');
            }}
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    choices: {
      gap: spacing.sm,
    },
    // The sheet stops at 90% of the screen: on a small phone, or with large text, the photo gives way
    // and the buttons keep their size, so Close is always in reach.
    view: {
      flexShrink: 1,
      gap: spacing.sm,
    },
    frame: {
      height: 420,
      flexShrink: 1,
      borderRadius: radii.cell,
      overflow: 'hidden',
      backgroundColor: c.surface,
    },
    full: {
      flex: 1,
    },
    choice: {
      minHeight: layout.ctaHeight,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
    },
    commit: {
      backgroundColor: c.commit,
    },
    outlined: {
      borderWidth: 1,
      borderColor: c.hairline,
    },
    dimmed: {
      opacity: 0.4,
    },
    choiceLabel: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    onCommit: {
      color: c.onCommit,
      ...fonts.button,
    },
    danger: {
      color: c.error,
    },
    message: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
  }),
);
