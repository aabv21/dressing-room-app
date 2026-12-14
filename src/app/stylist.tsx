// "Ask your stylist": a chat about the user's closet, typed or dictated, with replies read aloud on
// request (docs/app.md#ask-your-stylist-srcstylist). Pushed from For you; nothing is kept.
import { router } from 'expo-router';
import { Check, Lock, RotateCw, Send, SquarePen, Star } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCloset } from '../closet/ClosetProvider';
import { useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import type { AiError } from '../outfits/aiClient';
import { OutfitStack } from '../outfits/OutfitStack';
import { useWearLog } from '../outfits/useWearLog';
import { TURN_MAX_CHARS } from '../stylist/stylistClient';
import { QuotaLine } from '../quota/QuotaLine';
import { type ChatMessage, useStylist } from '../stylist/useStylist';
import { announceForAccessibility } from '../ui/a11y';
import { BackChevron } from '../ui/BackChevron';
import { Screen, ScreenTitle } from '../ui/Screen';
import { fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useScheme, useTheme } from '../ui/useTheme';
import { useDictation } from '../voice/dictation';
import { ListenButton } from '../voice/ListenButton';
import { MicButton } from '../voice/MicButton';
import { stopSpeaking } from '../voice/speech';

/** The errors the screen has copy for; the rest read as "unknown". */
function errorCopy(error: AiError): 'over_quota' | 'network' | 'unavailable' | 'unknown' {
  return error === 'over_quota' || error === 'network' || error === 'unavailable' ? error : 'unknown';
}

function SmallButton({
  label,
  icon: Icon,
  onPress,
  disabled = false,
}: {
  label: string;
  icon: typeof Star;
  onPress: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.small, pressed ? styles.pressed : null, disabled ? styles.disabled : null]}
    >
      <Icon size={14} color={c.accentText} strokeWidth={2.5} />
      <Text style={styles.smallLabel}>{label}</Text>
    </Pressable>
  );
}

/** The suggested outfit with the pieces still in the closet; nothing when none is. */
function OutfitReply({ ids }: { ids: readonly string[] }): React.JSX.Element | null {
  const styles = useStyles();
  const { t } = useI18n();
  const { garments, thumbUrls } = useCloset();
  const wear = useWearLog(localDate());
  const pieces = useMemo(() => {
    const byId = new Map(garments.map((garment) => [garment.id, garment]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }, [garments, ids]);
  if (pieces.length === 0) return null;
  const present = pieces.map((garment) => garment.id);
  const logged = wear.isLogged(present);
  return (
    <View style={styles.outfit}>
      <OutfitStack garments={pieces} thumbUrls={thumbUrls} compact />
      <View style={styles.row}>
        <SmallButton
          label={t('stylist.rate')}
          icon={Star}
          onPress={() => {
            router.push({ pathname: '/rate', params: { ids: present.join(',') } });
          }}
        />
        <SmallButton
          label={logged ? t('outfit.logged') : t('outfit.wear')}
          icon={Check}
          disabled={logged || wear.busy}
          onPress={() => {
            void wear.log(present, null);
          }}
        />
      </View>
    </View>
  );
}

function Bubble({ message, autoPlay }: { message: ChatMessage; autoPlay: boolean }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  if (message.role === 'user') {
    return (
      <View style={[styles.bubble, styles.userBubble]} accessible accessibilityLabel={t('stylist.saidUser', { text: message.text })}>
        <Text style={styles.userText}>{message.text}</Text>
      </View>
    );
  }
  return (
    <View style={[styles.bubble, styles.stylistBubble]}>
      <View style={styles.replyRow}>
        <Text
          style={styles.replyText}
          accessibilityLabel={t('stylist.saidStylist', { text: message.text })}
          accessibilityLiveRegion="polite"
        >
          {message.text}
        </Text>
        <ListenButton text={message.text} autoPlay={autoPlay} />
      </View>
      {message.outfit === null ? null : <OutfitReply ids={message.outfit} />}
    </View>
  );
}

const EXAMPLES = ['stylist.example.1', 'stylist.example.2', 'stylist.example.3', 'stylist.example.4'] as const;

/** An empty chat's starting points: a tap sends the question as the user's own. */
function Examples({ onPick }: { onPick: (text: string) => void }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.examples} testID="stylist-examples">
      <Text style={styles.muted}>{t('stylist.examples')}</Text>
      <View style={styles.exampleChips}>
        {EXAMPLES.map((key) => {
          const text = t(key);
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={text}
              accessibilityHint={t('stylist.example.hint')}
              onPress={() => {
                onPick(text);
              }}
              style={({ pressed }) => [styles.example, pressed ? styles.pressed : null]}
            >
              <Text style={styles.exampleText}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function StylistScreen(): React.JSX.Element {
  const c = useTheme();
  const scheme = useScheme();
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const stylist = useStylist();
  const [draft, setDraft] = useState('');
  const [speakReplies, setSpeakReplies] = useState(false);
  // Only a reply that arrives while "Speak replies" is on reads itself, never the older ones.
  const [autoPlayFrom, setAutoPlayFrom] = useState<number | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const dictation = useDictation((text) => {
    setDraft((current) => (current.trim() === '' ? text : `${current.trimEnd()} ${text}`).slice(0, TURN_MAX_CHARS));
  });

  // VoiceOver hears each new reply, unless "Speak replies" is already reading it aloud.
  const announced = useRef(0);
  const latest = stylist.messages.at(-1);
  useEffect(() => {
    if (latest?.role !== 'assistant' || latest.id <= announced.current) return;
    announced.current = latest.id;
    const spoken = speakReplies && autoPlayFrom !== null && latest.id >= autoPlayFrom;
    if (!spoken) announceForAccessibility(t('stylist.saidStylist', { text: latest.text }));
  }, [latest, speakReplies, autoPlayFrom, t]);

  const overQuota = stylist.error === 'over_quota';
  const canSend = draft.trim() !== '' && !stylist.sending && !overQuota;
  const lastId = stylist.messages.at(-1)?.id ?? 0;

  const sendText = (text: string): void => {
    setAutoPlayFrom(speakReplies ? lastId + 1 : null);
    void stylist.send(text);
  };

  const send = (): void => {
    if (!canSend) return;
    const text = draft;
    setDraft('');
    sendText(text);
  };

  return (
    <Screen scroll={false} chrome="none">
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <ScrollView
          ref={scroll}
          style={styles.fill}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.md }]}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            scroll.current?.scrollToEnd({ animated: true });
          }}
        >
          <View style={styles.header}>
            <BackChevron
              label={t('stylist.back')}
              onPress={() => {
                router.back();
              }}
            />
            <View style={styles.headerTitle}>
              <ScreenTitle title={t('stylist.title')} />
            </View>
            <SmallButton
              label={t('stylist.newChat')}
              icon={SquarePen}
              onPress={() => {
                setDraft('');
                setAutoPlayFrom(null);
                stylist.newChat();
              }}
            />
          </View>
          <Text style={styles.intro}>{t('stylist.intro')}</Text>
          <View style={styles.row}>
            <Lock size={13} color={c.muted} />
            <Text style={styles.muted}>{t('stylist.privacy')}</Text>
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('stylist.speakReplies')}</Text>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel={t('stylist.speakReplies')}
              value={speakReplies}
              trackColor={{ true: c.accent, false: c.track }}
              onValueChange={(next) => {
                setSpeakReplies(next);
                if (!next) stopSpeaking();
              }}
            />
          </View>
          {stylist.messages.length === 0 && !stylist.sending && stylist.error === null ? <Examples onPick={sendText} /> : null}
          {stylist.messages.map((message) => (
            <Bubble key={message.id} message={message} autoPlay={autoPlayFrom !== null && message.id >= autoPlayFrom && speakReplies} />
          ))}
          {stylist.sending ? (
            <View style={styles.row} accessible accessibilityLabel={t('stylist.thinking')} accessibilityLiveRegion="polite">
              <ActivityIndicator color={c.accent} />
              <Text style={styles.muted}>{t('stylist.thinking')}</Text>
            </View>
          ) : null}
          {stylist.error === null ? null : (
            <View style={styles.errorBox}>
              <Text style={styles.errorText} accessibilityRole="alert">
                {t(`stylist.error.${errorCopy(stylist.error)}`)}
              </Text>
              {overQuota ? null : (
                <SmallButton
                  label={t('stylist.retry')}
                  icon={RotateCw}
                  onPress={() => {
                    setAutoPlayFrom(speakReplies ? lastId + 1 : null);
                    void stylist.retry();
                  }}
                />
              )}
            </View>
          )}
        </ScrollView>
        {overQuota ? null : <QuotaLine kind="stylist" style={styles.problem} />}
        {dictation.problem === null ? null : (
          <Text style={[styles.muted, styles.problem]} accessibilityLiveRegion="polite">
            {t(`dictate.${dictation.problem}`)}
          </Text>
        )}
        <View style={[styles.inputBar, { paddingBottom: insets.bottom + spacing.sm }]}>
          <TextInput
            accessibilityLabel={t('stylist.input')}
            placeholder={t('stylist.input')}
            placeholderTextColor={c.muted}
            keyboardAppearance={scheme}
            value={draft}
            onChangeText={setDraft}
            editable={!overQuota}
            maxLength={TURN_MAX_CHARS}
            multiline
            style={styles.input}
          />
          <MicButton dictation={dictation} label={t('stylist.dictate')} size={40} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('stylist.send')}
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={send}
            style={[styles.send, canSend ? null : styles.disabled]}
          >
            <Send size={18} color={c.onFill} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fill: {
      flex: 1,
    },
    content: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md,
      gap: spacing.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    headerTitle: {
      flex: 1,
    },
    intro: {
      color: c.inkSoft,
      fontSize: fontSizes.body,
      lineHeight: 20,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.sm - 2,
    },
    muted: {
      flexShrink: 1,
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    switchRow: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    switchLabel: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    bubble: {
      borderRadius: radii.card,
      paddingVertical: spacing.sm + 2,
      paddingHorizontal: spacing.sm + 4,
      maxWidth: '92%',
      gap: spacing.sm,
    },
    userBubble: {
      alignSelf: 'flex-end',
      backgroundColor: c.accent,
    },
    userText: {
      color: c.onFill,
      fontSize: fontSizes.body,
      lineHeight: 20,
    },
    stylistBubble: {
      alignSelf: 'flex-start',
      backgroundColor: c.glass[85],
      borderWidth: 1,
      borderColor: c.rim,
    },
    replyRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    replyText: {
      flex: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      lineHeight: 20,
    },
    outfit: {
      gap: spacing.sm,
    },
    small: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm + 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    smallLabel: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    pressed: {
      backgroundColor: c.tint,
    },
    disabled: {
      opacity: 0.45,
    },
    errorBox: {
      gap: spacing.sm,
      alignItems: 'flex-start',
    },
    errorText: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
      lineHeight: 20,
    },
    examples: {
      gap: spacing.sm,
      paddingTop: spacing.xs,
    },
    exampleChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    example: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: spacing.xs,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    exampleText: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
    problem: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xs,
    },
    inputBar: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: c.divider,
      backgroundColor: c.glass[95],
    },
    input: {
      flex: 1,
      minHeight: layout.minHitTarget,
      maxHeight: 120,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: spacing.sm + 2,
      borderRadius: radii.card,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
      color: c.ink,
      fontSize: fontSizes.body,
    },
    send: {
      width: layout.minHitTarget,
      height: layout.minHitTarget,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.accent,
    },
  }),
);
