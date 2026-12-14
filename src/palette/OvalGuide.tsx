// The selfie's oval guide over the viewfinder: the outside dimmed, the oval outlined. Decorative: the hint
// says what to do. Its box is `OVAL`, where the sampled regions sit.
import { StyleSheet, View } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';

import { useTheme } from '../ui/useTheme';
import { OVAL } from './selfieFrame';

// A 300 × 400 drawing box: the viewfinder's 3:4, stretched to fill it.
const WIDTH = 300;
const HEIGHT = 400;
const cx = (OVAL.x + OVAL.width / 2) * WIDTH;
const cy = (OVAL.y + OVAL.height / 2) * HEIGHT;
const rx = (OVAL.width / 2) * WIDTH;
const ry = (OVAL.height / 2) * HEIGHT;
// The whole box, then the ellipse as two arcs: with even-odd filling, the ellipse is left clear.
const DIMMED = `M0 0H${String(WIDTH)}V${String(HEIGHT)}H0Z M${String(cx - rx)} ${String(cy)}a${String(rx)} ${String(ry)} 0 1 0 ${String(2 * rx)} 0a${String(rx)} ${String(ry)} 0 1 0 ${String(-2 * rx)} 0Z`;

export function OvalGuide(): React.JSX.Element {
  const c = useTheme();
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="selfie-oval"
    >
      <Svg viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`} preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Path d={DIMMED} fill={c.scrimDark} fillRule="evenodd" />
        <Ellipse cx={cx} cy={cy} rx={rx} ry={ry} stroke={c.onFill} strokeWidth={3} strokeDasharray="10 8" fill="none" />
      </Svg>
    </View>
  );
}
