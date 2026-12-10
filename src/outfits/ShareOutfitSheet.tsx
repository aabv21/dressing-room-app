// "Share" on an outfit: its card in the sheet that shares it as an image.
import { useMemo } from 'react';

import type { Garment } from '../closet/garmentRepository';
import { useI18n } from '../i18n';
import { ShareCard } from './ShareCard';
import { ShareImageSheet } from './ShareImageSheet';

export function ShareOutfitSheet({
  visible,
  garments,
  thumbUrls,
  score,
  onClose,
}: {
  visible: boolean;
  garments: readonly Garment[];
  thumbUrls: Map<string, string>;
  score: number | null;
  onClose: () => void;
}): React.JSX.Element {
  const { t } = useI18n();
  const imageIds = useMemo(() => garments.flatMap((g) => (thumbUrls.has(g.id) ? [g.id] : [])), [garments, thumbUrls]);
  return (
    <ShareImageSheet
      visible={visible}
      title={t('share.title')}
      imageIds={imageIds}
      card={(onImageSettled) => <ShareCard garments={garments} thumbUrls={thumbUrls} score={score} onImageSettled={onImageSettled} />}
      onClose={onClose}
    />
  );
}
