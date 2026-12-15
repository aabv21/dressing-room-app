// Keeps the home-screen widget on Today's outfit: written when Today settles, when the outfit or the language
// changes, and each time the app returns to the foreground or the network comes back (docs/app.md#home-screen-widget-srcwidget).
import { useEffect, useMemo, useRef } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { useCloset } from '../closet/ClosetProvider';
import { useI18n } from '../i18n';
import { useOnResume } from '../lib/useOnResume';
import type { WeatherSummary } from '../outfits/types';
import { publishOutfitWidget, type PublishInput } from './outfitWidgetStore';

/** `outfit`: null once Today settled with none (the empty state), undefined while it hasn't (nothing written). */
export function useOutfitWidget(input: {
  day: string;
  outfit: { garmentIds: readonly string[] } | null | undefined;
  worn: boolean;
  weather: WeatherSummary | null;
}): void {
  const { day, outfit, worn, weather } = input;
  const { userId } = useAuth();
  const { locale } = useI18n();
  const { garments, thumbUrls } = useCloset();

  const snapshot = useMemo((): PublishInput | null => {
    if (userId === null || outfit === undefined) return null;
    const byId = new Map(garments.map((garment) => [garment.id, garment]));
    const pieces = (outfit?.garmentIds ?? []).flatMap((id) => {
      const piece = byId.get(id);
      if (piece === undefined) return [];
      return [{ id, category: piece.category, colors: piece.colors, photoVersion: piece.photo_version, thumbUrl: thumbUrls.get(id) }];
    });
    return { userId, day, locale, pieces, weather, worn };
  }, [userId, outfit, garments, thumbUrls, day, locale, weather, worn]);

  // What the widget would show: a re-signed URL (every 50 minutes) changes nothing, a URL that arrives does.
  const shown =
    snapshot === null
      ? null
      : JSON.stringify({ ...snapshot, pieces: snapshot.pieces.map((piece) => ({ ...piece, thumbUrl: piece.thumbUrl !== undefined })) });

  const latest = useRef(snapshot);
  useEffect(() => {
    latest.current = snapshot;
  });

  useEffect(() => {
    if (shown !== null && latest.current !== null) void publishOutfitWidget(latest.current);
  }, [shown]);

  useOnResume(() => {
    if (latest.current !== null) void publishOutfitWidget(latest.current);
  });
}
