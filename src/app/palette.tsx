// "Your color palette" from Profile: five questions, optionally prefilled by an on-device selfie, then the
// season and its 12 colors. Only the season is saved (docs/app.md#the-color-palette-srcpalette).
import { router } from 'expo-router';
import { Camera } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { type MessageKey, useI18n } from '../i18n';
import { canSampleColors } from '../palette/colorSampling';
import { type Draft, EMPTY_DRAFT, fillUnanswered, isComplete, QUESTIONS, type QuestionId, seasonFor } from '../palette/quiz';
import type { ColorSeason } from '../palette/seasons';
import { openSelfie } from '../palette/selfieSession';
import { SwatchGrid } from '../palette/SwatchGrid';
import { saveProfile } from '../profile/profileRepository';
import { announceForAccessibility } from '../ui/a11y';
import { ActionNotice } from '../ui/ActionNotice';
import { BackChevron } from '../ui/BackChevron';
import { ChipGroup } from '../ui/ChipGroup';
import { Screen } from '../ui/Screen';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

/** What the selfie did: filled some questions, found nothing, or found only what was already answered. */
type SelfieNote = 'done' | 'none' | 'kept';

function selfieNoteKey(note: SelfieNote): MessageKey {
  switch (note) {
    case 'done':
      return 'palette.selfieDone';
    case 'none':
      return 'palette.selfieNone';
    case 'kept':
      return 'palette.selfieKept';
  }
}

function leave(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/profile');
}

function Result({ season }: { season: ColorSeason }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.season} accessibilityRole="header" accessibilityLiveRegion="polite">
          {t(`palette.season.${season}`)}
        </Text>
        <Text style={styles.body}>{t(`palette.about.${season}`)}</Text>
      </View>
      <Text style={styles.heading} accessibilityRole="header">
        {t('palette.colors')}
      </Text>
      <View style={styles.card}>
        <SwatchGrid season={season} />
      </View>
      <Text style={styles.muted}>{t('palette.uses')}</Text>
      <Text style={styles.muted}>{t('palette.convention')}</Text>
    </>
  );
}

function Quiz({
  draft,
  suggested,
  selfieNote,
  onAnswer,
  onSelfie,
}: {
  draft: Draft;
  suggested: ReadonlySet<QuestionId>;
  selfieNote: SelfieNote | null;
  onAnswer: (question: QuestionId, answer: string | null) => void;
  onSelfie: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const c = useTheme();
  const { t } = useI18n();
  const answers = new Map<string, string | null>(Object.entries(draft));
  return (
    <>
      <Text style={styles.body}>{t('palette.intro')}</Text>
      <Text style={styles.muted}>{t('palette.convention')}</Text>
      {canSampleColors() ? (
        <View style={styles.card}>
          <Pressable accessibilityRole="button" onPress={onSelfie} style={styles.selfie}>
            <Camera size={18} color={c.ink} />
            <Text style={styles.selfieLabel}>{t('palette.selfie')}</Text>
          </Pressable>
          <Text style={styles.muted}>{t('palette.selfieHint')}</Text>
          {selfieNote === null ? null : (
            <Text style={styles.note} accessibilityLiveRegion="polite">
              {t(selfieNoteKey(selfieNote))}
            </Text>
          )}
        </View>
      ) : null}
      {QUESTIONS.map(({ id, options }) => {
        const question = t(`palette.question.${id}`);
        const answer = answers.get(id) ?? null;
        return (
          <View key={id} style={styles.question}>
            <Text style={styles.questionText}>{question}</Text>
            <ChipGroup
              multiple={false}
              accessibilityLabel={question}
              options={options.map((value) => ({ value, label: t(`palette.answer.${id}.${value}` as MessageKey) }))}
              selected={answer === null ? [] : [answer]}
              onChange={(next) => {
                onAnswer(id, next[0] ?? null);
              }}
            />
            {suggested.has(id) ? <Text style={styles.suggested}>{t('palette.suggested')}</Text> : null}
          </View>
        );
      })}
    </>
  );
}

export default function PaletteScreen(): React.JSX.Element {
  const { t } = useI18n();
  const { userId, profile, replaceProfileLocal } = useAuth();
  const saved = profile?.color_season ?? null;
  const [retaking, setRetaking] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [suggested, setSuggested] = useState<ReadonlySet<QuestionId>>(new Set());
  const [selfieNote, setSelfieNote] = useState<SelfieNote | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<MessageKey | undefined>(undefined);
  const showResult = saved !== null && !retaking;

  async function save(season: ColorSeason | null): Promise<boolean> {
    if (userId === null || saving) return false;
    setError(undefined);
    setSaving(true);
    const result = await saveProfile(userId, { color_season: season });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      announceForAccessibility(t(result.error));
      return false;
    }
    replaceProfileLocal({ color_season: season });
    return true;
  }

  async function seePalette(): Promise<void> {
    if (!isComplete(draft)) return;
    const season = seasonFor(draft);
    if (!(await save(season))) return;
    setRetaking(false);
    setDraft(EMPTY_DRAFT);
    setSuggested(new Set());
    setSelfieNote(null);
    announceForAccessibility(t('palette.saved', { season: t(`palette.season.${season}`) }));
  }

  function confirmClear(): void {
    Alert.alert(t('palette.clearTitle'), t('palette.clearMessage'), [
      { text: t('palette.clearCancel'), style: 'cancel' },
      {
        text: t('palette.clearConfirm'),
        style: 'destructive',
        onPress: () => {
          void save(null).then((cleared) => {
            if (cleared) announceForAccessibility(t('palette.cleared'));
          });
        },
      },
    ]);
  }

  async function startSelfie(): Promise<void> {
    const suggestion = await openSelfie();
    if (suggestion === null) return;
    // The quiz can't change while the camera covers it, so this render's draft is the current one.
    const { draft: next, filled } = fillUnanswered(draft, suggestion);
    setDraft(next);
    setSuggested(new Set(filled));
    if (filled.length > 0) setSelfieNote('done');
    else setSelfieNote(Object.keys(suggestion).length > 0 ? 'kept' : 'none');
  }

  const notice = error === undefined ? {} : { notice: <ActionNotice tone="error">{t(error)}</ActionNotice> };
  const cta = showResult
    ? {
        primary: {
          label: t('palette.retake'),
          tone: 'commit' as const,
          disabled: saving,
          onPress: () => {
            setError(undefined);
            setRetaking(true);
          },
        },
        secondary: { label: t('palette.clear'), tone: 'ghost' as const, disabled: saving, onPress: confirmClear },
        ...notice,
      }
    : {
        primary: {
          label: saving ? t('palette.saving') : t('palette.see'),
          tone: 'commit' as const,
          disabled: saving || !isComplete(draft),
          onPress: () => {
            void seePalette();
          },
        },
        ...notice,
      };

  return (
    <Screen title={t('palette.title')} chrome="none" headerAccessory={<BackChevron label={t('palette.back')} onPress={leave} />} cta={cta}>
      {showResult ? (
        <Result season={saved} />
      ) : (
        <Quiz
          draft={draft}
          suggested={suggested}
          selfieNote={selfieNote}
          onAnswer={(question, answer) => {
            setDraft((current) => ({ ...current, [question]: answer }));
            setSuggested((current) => new Set([...current].filter((id) => id !== question)));
          }}
          onSelfie={() => {
            void startSelfie();
          }}
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: radii.card,
      padding: spacing.md,
      gap: spacing.sm,
    },
    season: {
      color: c.ink,
      ...fonts.heading,
      fontSize: fontSizes.headline,
    },
    heading: {
      marginTop: spacing.sm,
      color: c.ink,
      ...fonts.heading,
      fontSize: fontSizes.title,
    },
    body: {
      color: c.ink,
      fontSize: fontSizes.body,
      lineHeight: 21,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    note: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '600',
    },
    selfie: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.tint,
    },
    selfieLabel: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    question: {
      marginTop: spacing.sm,
      gap: spacing.sm,
    },
    questionText: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    suggested: {
      color: c.accentText,
      fontSize: fontSizes.caption,
    },
  }),
);
