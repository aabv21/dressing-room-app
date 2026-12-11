// A photo shared from another app, shown before anything is added: nothing from outside the app uploads
// without a tap (docs/app.md#the-share-sheet-srcshare). Pushed by the share sheet's sync.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Plus, X } from 'lucide-react-native';
import type { ComponentProps } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { deletePhoto } from '../closet/upload/preparePhoto';
import { useUploadQueue } from '../closet/UploadQueueProvider';
import { useI18n } from '../i18n';
import { takeHeldImage } from '../share/heldShare';
import type { AnchoredCta } from '../ui/AnchoredCta';
import { BackChevron } from '../ui/BackChevron';
import { Screen } from '../ui/Screen';
import { fontSizes, radii } from '../ui/theme';
import { makeStyles } from '../ui/useTheme';

const PHOTO_SIZE = 260;

/** The held photo, taken once: this screen's until it's queued (once) or the screen goes, which deletes it. */
function useSharedPhoto(): { uri: string | null; add: () => void } {
  const { enqueue } = useUploadQueue();
  const [uri] = useState(() => takeHeldImage());
  const added = useRef(false);

  useEffect(
    () => () => {
      if (uri !== null && !added.current) deletePhoto(uri);
    },
    [uri],
  );

  const add = useCallback(() => {
    // A copy the queue couldn't make was alerted; the photo stays for another try.
    if (uri === null || added.current || enqueue([uri]) === 0) return;
    added.current = true;
    deletePhoto(uri);
    router.navigate('/closet');
  }, [uri, enqueue]);

  return { uri, add };
}

export default function AddSharedScreen(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const { uri, add } = useSharedPhoto();

  const back = (): void => {
    router.back();
  };

  // With nothing to add, the back chevron is the only way on.
  const cta: ComponentProps<typeof AnchoredCta> | undefined =
    uri === null
      ? undefined
      : {
          primary: { label: t('addShared.add'), tone: 'commit', icon: Plus, onPress: add },
          secondary: { label: t('addShared.cancel'), tone: 'ghost', icon: X, onPress: back },
        };

  return (
    <Screen
      title={t('addShared.title')}
      chrome="none"
      headerAccessory={<BackChevron label={t('addShared.back')} onPress={back} />}
      {...(cta === undefined ? {} : { cta })}
    >
      {uri === null ? (
        <Text style={styles.intro}>{t('addShared.none')}</Text>
      ) : (
        <>
          <Text style={styles.intro}>{t('addShared.intro')}</Text>
          <Image source={{ uri }} style={styles.photo} contentFit="contain" accessible accessibilityLabel={t('addShared.photo')} />
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    intro: {
      color: c.inkSoft,
      fontSize: fontSizes.body,
      lineHeight: 20,
    },
    photo: {
      alignSelf: 'center',
      width: PHOTO_SIZE,
      height: PHOTO_SIZE,
      borderRadius: radii.cell,
      backgroundColor: c.surface,
    },
  }),
);
