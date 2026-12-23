// The home-screen widget's layout. expo-widgets runs it as a string in its own runtime, so it may use nothing
// declared outside its body: everything comes from props (docs/app.md#home-screen-widget-srcwidget).
import { Box, Column, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, height, openURL, paddingAll, size, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import { initialWidgetProps, type OutfitWidgetProps } from './widgetProps';

/**
 * `stale` compares `props.day` with the local day the widget is drawn on: Android redraws it without the app.
 * The block is centered in whatever cell the launcher grants: the converter has no `weight`, so tiles can't grow.
 * Comments stay out of the body, which ships as a string.
 */
export const outfitWidgetLayout = (props: OutfitWidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const colors = environment.colorScheme === 'dark' ? props.palettes.dark : props.palettes.light;
  const frame = [fillMaxSize(), background(colors.surface), cornerRadius(20), paddingAll(10), openURL(props.url)];
  if (props.kind === 'empty') {
    return (
      <Column modifiers={frame} verticalArrangement="center" horizontalAlignment="center">
        <Text color={colors.ink} maxLines={2} style={{ fontSize: props.sizes.title, fontWeight: 'bold', textAlign: 'center' }}>
          {props.message}
        </Text>
      </Column>
    );
  }
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
  const stale = props.day !== today;
  return (
    <Column modifiers={frame} verticalArrangement="center" horizontalAlignment="center">
      <Text color={colors.ink} maxLines={1} style={{ fontSize: props.sizes.title, fontWeight: 'bold', textAlign: 'center' }}>
        {props.title}
      </Text>
      <Text color={colors.muted} maxLines={1} style={{ fontSize: props.sizes.line, textAlign: 'center' }}>
        {stale ? props.staleLine : props.line}
      </Text>
      <Spacer modifiers={[height(4)]} />
      <Row>
        {props.photos.flatMap((photo, index) => [
          ...(index === 0 ? [] : [<Spacer key={`gap${String(index)}`} modifiers={[width(6)]} />]),
          <Box key={`tile${String(index)}`} contentAlignment="center" modifiers={[size(48, 48), background(colors.tile), cornerRadius(10)]}>
            {photo.uri === null
              ? [
                  <Text key="name" color={colors.tileText} maxLines={3} style={{ fontSize: props.sizes.tile, textAlign: 'center' }}>
                    {photo.label}
                  </Text>,
                ]
              : [
                  <Image
                    key="photo"
                    source={{ uri: photo.uri }}
                    contentScale="fit"
                    contentDescription={photo.label}
                    alpha={stale ? 0.4 : 1}
                    modifiers={[size(42, 42)]}
                  />,
                ]}
          </Box>,
        ])}
      </Row>
    </Column>
  );
};

export const outfitWidget = createWidget('OutfitWidget', outfitWidgetLayout, initialWidgetProps);
