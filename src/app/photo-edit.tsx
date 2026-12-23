// The photo editor, opened by `openPhotoEditor` (the camera's last shot, a garment's stored photo) with the
// photo in memory; a deep link with nothing to edit leaves at once.
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { leaveToCloset } from '../closet/leaveToCloset';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { currentEditRequest, finishEdit } from '../closet/photoEdit/editSession';
import { PhotoEditor } from '../closet/photoEdit/PhotoEditor';
import { DarkOnly, makeStyles } from '../ui/useTheme';

function PhotoEditScreenBody(): React.JSX.Element {
  const styles = useStyles();
  const [request] = useState(currentEditRequest);
  // One way out: a late Done after Cancel must not go back a second screen, and nobody takes its file.
  const left = useRef(false);

  useEffect(() => {
    if (request === null) {
      leaveToCloset();
      return undefined;
    }
    // Leaving by Android's back, or any way but Done, hands back nothing; after Done it's a no-op.
    return () => {
      finishEdit(request, null);
    };
  }, [request]);

  if (request === null) return <View style={styles.screen} />;
  return (
    // The screen's own root: gestures in a modal screen need one (react-native-gesture-handler).
    <GestureHandlerRootView style={styles.screen}>
      <StatusBar style="light" />
      <PhotoEditor
        request={request}
        onDone={(result) => {
          if (left.current) {
            if (result !== null && result.uri !== request.source.uri) deletePhoto(result.uri);
            return;
          }
          left.current = true;
          finishEdit(request, result);
          router.back();
        }}
      />
    </GestureHandlerRootView>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: c.night,
    },
  }),
);

/** Dark whatever the phone shows, shared controls included, so the photo looks the same in either scheme. */
export default function PhotoEditScreen(): React.JSX.Element {
  return (
    <DarkOnly>
      <PhotoEditScreenBody />
    </DarkOnly>
  );
}
