// A piece's thumbnail on the recap and in its image; a missing or failed one keeps its square.
import { Image } from 'expo-image';
import { Shirt } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Garment } from '../closet/garmentRepository';
import { radii } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

export function RecapPhoto({
  garment,
  uri,
  size,
  onSettled,
}: {
  garment: Garment;
  uri: string | undefined;
  size: number;
  /** Called when the thumbnail loads or fails, for the image's capture. */
  onSettled?: (garmentId: string) => void;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  return (
    <View style={[styles.frame, { width: size, height: size }]} testID={`recap-photo-${garment.id}`}>
      {uri === undefined || uri === failedUri ? (
        <Shirt size={size / 2} color={c.onThumbFill} testID={`recap-placeholder-${garment.id}`} />
      ) : (
        <Image
          source={{ uri, cacheKey: `${garment.id}:thumb:${String(garment.photo_version)}` }}
          style={styles.image}
          cachePolicy="disk"
          contentFit="contain"
          accessibilityIgnoresInvertColors
          testID={`recap-image-${garment.id}`}
          onLoad={() => {
            onSettled?.(garment.id);
          }}
          onError={() => {
            setFailedUri(uri);
            onSettled?.(garment.id);
          }}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    frame: {
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: radii.cell,
      backgroundColor: c.thumbFill,
    },
    image: {
      width: '100%',
      height: '100%',
    },
  }),
);
