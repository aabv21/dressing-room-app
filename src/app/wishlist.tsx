// The wishlist: pieces saved from "Should I buy it?", to check again, turn into garments or remove
// (docs/app.md#wishlist-srcwishlist). Pushed from that check.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, View } from 'react-native';

import { formatMoney, priceOf } from '../closet/price';
import { pluralKey, useI18n } from '../i18n';
import { pieceLabel } from '../outfits/outfitDisplay';
import { QuotaLine } from '../quota/QuotaLine';
import { ActionNotice } from '../ui/ActionNotice';
import { BackChevron } from '../ui/BackChevron';
import { LinkText } from '../ui/LinkText';
import { MiniButton } from '../ui/MiniButton';
import { Screen, ScreenTitle, useScreenContentInsets } from '../ui/Screen';
import { colors, fontSizes, radii, spacing } from '../ui/theme';
import { useWishlist, type Wishlist, type WishlistProblem } from '../wishlist/useWishlist';
import type { WishlistItem } from '../wishlist/wishlistRepository';

const THUMB_SIZE = 64;

function problemText(problem: WishlistProblem, t: ReturnType<typeof useI18n>['t']): string {
  if (problem.action === 'buy') return t('wishlist.error.download');
  if (problem.action === 'remove') return t(`wishlist.error.${problem.error}`);
  return problem.error === 'over_quota' || problem.error === 'network' ? t(`buyCheck.error.${problem.error}`) : t('buyCheck.error.unknown');
}

function ItemCard({ item, list }: { item: WishlistItem; list: Wishlist }): React.JSX.Element {
  const { t, locale } = useI18n();
  const piece = pieceLabel(item, t);
  const priced = priceOf(item);
  const thumb = list.thumbs.get(item.id);
  const bought = list.bought.has(item.id);
  const waiting = list.busy !== null;
  const { remove } = list;
  const confirmRemove = (): void => {
    // Already in the closet: nothing is lost, so nothing to ask.
    if (bought) {
      void remove(item);
      return;
    }
    Alert.alert(t('wishlist.removeTitle'), t('wishlist.removeMessage'), [
      { text: t('wishlist.sheet.cancel'), style: 'cancel' },
      { text: t('wishlist.remove'), style: 'destructive', onPress: () => void remove(item) },
    ]);
  };
  return (
    <View style={styles.card} testID={`wishlist-${item.id}`}>
      <View style={styles.row}>
        <View style={styles.thumb}>
          {thumb === undefined ? null : (
            <Image source={{ uri: thumb, cacheKey: `wishlist:${item.id}:thumb` }} style={styles.image} contentFit="cover" accessibilityIgnoresInvertColors />
          )}
        </View>
        <View style={styles.texts}>
          <Text style={styles.piece}>{piece}</Text>
          <Text style={styles.verdict}>{t(`wishlist.verdict.${item.verdict}`)}</Text>
          <Text style={styles.muted}>{t(pluralKey('wishlist.outfits', item.new_outfits), { count: item.new_outfits })}</Text>
          {priced === null ? null : <Text style={styles.price}>{formatMoney(priced.price, priced.currency, locale)}</Text>}
          {item.note === null ? null : <Text style={styles.note}>{item.note}</Text>}
          <Text style={styles.muted}>
            {t('wishlist.checked', { date: new Date(item.checked_at).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) })}
          </Text>
        </View>
        {list.busy === item.id ? <ActivityIndicator color={colors.accent} /> : null}
      </View>
      {bought && list.busy !== item.id ? <ActionNotice tone="error">{t('wishlist.error.removeAfterAdd')}</ActionNotice> : null}
      <View style={styles.actions}>
        {bought ? null : (
          <>
            <MiniButton label={t('wishlist.checkAgain')} piece={piece} busy={waiting} onPress={() => void list.checkAgain(item)} />
            <MiniButton label={t('wishlist.bought')} piece={piece} busy={waiting} onPress={() => void list.buy(item)} />
          </>
        )}
        <MiniButton label={t('wishlist.remove')} piece={piece} busy={waiting} onPress={confirmRemove} />
      </View>
    </View>
  );
}

export default function WishlistScreen(): React.JSX.Element {
  const { t } = useI18n();
  const insets = useScreenContentInsets('none');
  const list = useWishlist();
  const renderItem = useCallback(({ item }: { item: WishlistItem }) => <ItemCard item={item} list={list} />, [list]);

  let empty: React.JSX.Element;
  if (list.status === 'loading') empty = <ActivityIndicator color={colors.accent} />;
  else if (list.status === 'ready') empty = <Text style={styles.muted}>{t('wishlist.empty')}</Text>;
  else {
    empty = (
      <View>
        <Text style={styles.muted} accessibilityRole="alert">
          {t('wishlist.error.load')}
        </Text>
        <LinkText role="button" onPress={list.reload} style={styles.link}>
          {t('wishlist.retry')}
        </LinkText>
      </View>
    );
  }

  return (
    <Screen scroll={false} chrome="none">
      <FlatList
        data={list.items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={[styles.content, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        ListHeaderComponent={
          <View style={styles.header}>
            <BackChevron
              label={t('wishlist.back')}
              onPress={() => {
                router.back();
              }}
            />
            <ScreenTitle title={t('wishlist.title')} />
            <QuotaLine kind="buy_check" />
            {list.added ? <ActionNotice tone="queued">{t('wishlist.addedNotice')}</ActionNotice> : null}
            {list.problem === null ? null : <ActionNotice tone="error">{problemText(list.problem, t)}</ActionNotice>}
          </View>
        }
        ListEmptyComponent={empty}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.md,
    gap: spacing.sm + 4,
  },
  header: {
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  card: {
    gap: spacing.sm,
    padding: spacing.sm + 4,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.glass[95],
    backgroundColor: colors.glass[75],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + 4,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    overflow: 'hidden',
    borderRadius: radii.cell,
    backgroundColor: colors.tint,
  },
  image: {
    flex: 1,
  },
  texts: {
    flex: 1,
    gap: 2,
  },
  piece: {
    color: colors.ink,
    fontSize: fontSizes.body,
    fontWeight: '800',
  },
  verdict: {
    color: colors.accentText,
    fontSize: fontSizes.body,
    fontWeight: '700',
  },
  price: {
    color: colors.ink,
    fontSize: fontSizes.bodySmall,
    fontWeight: '700',
  },
  note: {
    color: colors.inkSoft,
    fontSize: fontSizes.bodySmall,
  },
  muted: {
    color: colors.muted,
    fontSize: fontSizes.bodySmall,
  },
  link: {
    color: colors.accentText,
    fontSize: fontSizes.body,
    fontWeight: '700',
  },
  // The three labels wrap at large text sizes instead of leaving the card.
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
