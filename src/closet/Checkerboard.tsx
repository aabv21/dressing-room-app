// The checkerboard a photo that may be transparent (a cut-out) sits on, so a dark garment never vanishes
// into a dark screen; the garment detail and the photo editor share it.
import { StyleSheet } from 'react-native';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';

import { useTheme } from '../ui/useTheme';

export function Checkerboard({ testID }: { testID?: string }): React.JSX.Element {
  const c = useTheme();
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none" {...(testID === undefined ? {} : { testID })}>
      <Defs>
        <Pattern id="checker" width={16} height={16} patternUnits="userSpaceOnUse">
          <Rect width={16} height={16} fill={c.checkerBase} />
          <Path d="M0 0h8v8H0zM8 8h8v8H8z" fill={c.checker} />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#checker)" />
    </Svg>
  );
}
