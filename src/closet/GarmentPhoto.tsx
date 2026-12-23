import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useI18n } from '../i18n';
import { Checkerboard } from './Checkerboard';
import { garmentPhotoPath, signedPhotoUrls, type Garment } from './garmentRepository';

/**
 * Null until signed (or if signing failed). Re-signed on each `photo_version`: a replaced photo keeps its
 * path, so only a new URL gets past an HTTP or CDN cache of the old one.
 */
function useFullPhotoUrl(g: Pick<Garment, 'id' | 'user_id' | 'photo_version'>, expiresIn: number | undefined): string | null {
  const path = garmentPhotoPath(g.user_id, g.id, 'full');
  const version = g.photo_version;
  const [signed, setSigned] = useState<{ path: string; version: number; url: string } | null>(null);

  useEffect(() => {
    let current = true;
    signedPhotoUrls([path], undefined, expiresIn).then(
      (urls) => {
        const url = urls.get(path);
        if (current && url !== undefined) {
          setSigned({ path, version, url });
        }
      },
      // Offline: the checkerboard stays empty and the fields still work.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [path, version, expiresIn]);

  return signed !== null && signed.path === path && signed.version === version ? signed.url : null;
}

/**
 * The full photo over a checkerboard, cached by `photo_version`: a re-signed URL still hits the disk
 * cache and a replaced photo never shows the old one.
 */
export function GarmentPhoto({
  garment,
  expiresIn,
}: {
  garment: Pick<Garment, 'id' | 'user_id' | 'photo_version'>;
  /** How long the signed link works; a household member's piece passes `FAMILY_PHOTO_EXPIRY_S`. */
  expiresIn?: number;
}): React.JSX.Element {
  const { t } = useI18n();
  const url = useFullPhotoUrl(garment, expiresIn);
  const source = useMemo(
    () => (url === null ? null : { uri: url, cacheKey: `${garment.id}:full:${String(garment.photo_version)}` }),
    [url, garment.id, garment.photo_version],
  );
  return (
    // The version in the id lets the end-to-end flow see a replaced photo land.
    <View style={styles.photo} testID={`garment-photo-v${String(garment.photo_version)}`}>
      <Checkerboard />
      {source === null ? null : (
        <Image
          source={source}
          style={styles.photoImage}
          cachePolicy="disk"
          contentFit="contain"
          transition={100}
          accessible
          accessibilityRole="image"
          accessibilityLabel={t('garment.photo')}
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  photo: {
    aspectRatio: 252 / 150,
    borderRadius: 16,
    overflow: 'hidden',
  },
  photoImage: {
    flex: 1,
  },
});
