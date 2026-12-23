// The household: start one or join with a code; then its members, the owner's invite and remove, and leaving
// (docs/app.md#household-srchousehold). Pushed from Profile.
import { router, useIsFocused } from 'expo-router';
import { Check, LogOut, RotateCw, Share2, UserPlus } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { SegmentTabs } from '../closet/SegmentTabs';
import { useHousehold } from '../household/HouseholdProvider';
import { formatCode, peersOf, type Household, type HouseholdMember } from '../household/householdModel';
import { createInvite, leaveHousehold, removeMember } from '../household/householdRepository';
import { shareInvite } from '../household/shareInvite';
import { useHouseholdSetup, type SetupMode } from '../household/useHouseholdSetup';
import { pluralKey, useI18n } from '../i18n';
import { announceForAccessibility } from '../ui/a11y';
import { ActionNotice } from '../ui/ActionNotice';
import { BackChevron } from '../ui/BackChevron';
import { Screen } from '../ui/Screen';
import { TextField } from '../ui/TextField';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

function leave(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/profile');
}

function Back(): React.JSX.Element {
  const { t } = useI18n();
  return <BackChevron label={t('household.back')} onPress={leave} />;
}

function SetupView({ onDone }: { onDone: () => Promise<void> }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const setup = useHouseholdSetup(onDone);
  const { mode, setMode, values, setValue, invalid, busy, error, submit } = setup;
  const modes = [
    { value: 'start' as const, label: t('household.mode.start') },
    { value: 'join' as const, label: t('household.mode.join') },
  ];
  return (
    <Screen
      title={t('household.title')}
      chrome="none"
      headerAccessory={<Back />}
      cta={{
        ...(error === null ? {} : { notice: <ActionNotice tone="error">{t(`household.error.${error}`)}</ActionNotice> }),
        primary: {
          label: t(mode === 'start' ? 'household.create' : 'household.join'),
          tone: 'commit',
          icon: Check,
          disabled: busy,
          onPress: () => {
            void submit();
          },
        },
      }}
    >
      <View style={styles.body}>
        <Text style={styles.intro}>{t('household.intro')}</Text>
        <SegmentTabs<SetupMode> options={modes} value={mode} onChange={setMode} accessibilityLabel={t('household.modes')} />
        <TextField
          label={t('household.yourName')}
          value={values.displayName}
          onChangeText={(text) => {
            setValue('displayName', text);
          }}
          maxLength={40}
          autoCapitalize="words"
          hint={t('household.yourName.hint')}
          error={invalid.has('displayName') ? t('household.yourName.invalid') : undefined}
        />
        {mode === 'start' ? (
          <TextField
            label={t('household.name')}
            value={values.householdName}
            onChangeText={(text) => {
              setValue('householdName', text);
            }}
            maxLength={50}
            autoCapitalize="words"
            hint={t('household.name.hint')}
            error={invalid.has('householdName') ? t('household.name.invalid') : undefined}
          />
        ) : (
          <TextField
            label={t('household.code')}
            value={values.code}
            onChangeText={(text) => {
              setValue('code', text);
            }}
            maxLength={400}
            autoCapitalize="characters"
            autoComplete="off"
            hint={t('household.code.hint')}
            error={invalid.has('code') ? t('household.code.invalid') : undefined}
          />
        )}
      </View>
    </Screen>
  );
}

function MemberRow({
  member,
  me,
  canRemove,
  onRemove,
}: {
  member: HouseholdMember;
  me: boolean;
  canRemove: boolean;
  onRemove: (member: HouseholdMember) => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const tags = [member.role === 'owner' ? t('household.role.owner') : null, me ? t('household.you') : null].filter((tag) => tag !== null);
  return (
    <View style={styles.member} testID={`household-member-${member.userId}`}>
      <View style={styles.memberText} accessible accessibilityLabel={[member.displayName, ...tags].join(', ')}>
        <Text style={styles.memberName} numberOfLines={1}>
          {member.displayName}
        </Text>
        {tags.length === 0 ? null : (
          <View style={styles.tags}>
            {tags.map((tag) => (
              <Text key={tag} style={styles.tag}>
                {tag}
              </Text>
            ))}
          </View>
        )}
      </View>
      {canRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('household.remove.label', { name: member.displayName })}
          onPress={() => {
            onRemove(member);
          }}
          style={styles.remove}
        >
          <Text style={styles.removeLabel}>{t('household.remove')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type Invite = { code: string; expiresAt: string };

function MembersView({ household, me, onChange }: { household: Household; me: string | null; onChange: () => Promise<void> }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const owner = household.role === 'owner';
  const ownerName = household.members.find((member) => member.role === 'owner')?.displayName ?? '';
  const [invite, setInvite] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const report = useCallback((text: string) => {
    setMessage(text);
    announceForAccessibility(text);
  }, []);
  const failure = useCallback(
    (outcome: string) => {
      report(t(outcome === 'network' ? 'household.error.network' : 'household.error.unknown'));
    },
    [report, t],
  );

  const share = useCallback(
    (code: string) => {
      void shareInvite(t('household.invite.message', { name: household.name, code: formatCode(code) }));
    },
    [household.name, t],
  );

  const makeInvite = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const result = await createInvite();
    setBusy(false);
    if (result.outcome === 'created') {
      setInvite({ code: result.code, expiresAt: result.expiresAt });
      share(result.code);
    } else if (result.outcome === 'not_owner') {
      report(t('household.invite.error.not_owner'));
    } else if (result.outcome === 'disabled' || result.outcome === 'not_member') {
      report(t(result.outcome === 'disabled' ? 'household.error.disabled' : 'household.error.load'));
    } else {
      failure(result.outcome);
    }
  }, [failure, report, share, t]);

  const confirmRemove = useCallback(
    (member: HouseholdMember) => {
      Alert.alert(t('household.remove.title', { name: member.displayName }), t('household.remove.message', { name: member.displayName }), [
        { text: t('household.cancel'), style: 'cancel' },
        {
          text: t('household.remove'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setMessage(null);
              const outcome = await removeMember(member.userId);
              if (outcome === 'removed' || outcome === 'not_found') {
                announceForAccessibility(t('household.remove.done', { name: member.displayName }));
                await onChange();
              } else failure(outcome);
            })();
          },
        },
      ]);
    },
    [failure, onChange, t],
  );

  const confirmLeave = useCallback(() => {
    const others = peersOf(household, me);
    const next = others[0]?.displayName;
    const body =
      others.length === 0
        ? t('household.leave.message.alone')
        : owner && next !== undefined
          ? t('household.leave.message.owner', { next })
          : t('household.leave.message.member');
    Alert.alert(t('household.leave.title', { name: household.name }), body, [
      { text: t('household.cancel'), style: 'cancel' },
      {
        text: t('household.leave.confirm'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setMessage(null);
            const outcome = await leaveHousehold();
            if (outcome === 'left' || outcome === 'not_member') {
              announceForAccessibility(t('household.left'));
              await onChange();
            } else failure(outcome);
          })();
        },
      },
    ]);
  }, [failure, household, me, onChange, owner, t]);

  const count = household.members.length;
  return (
    <Screen
      title={household.name}
      chrome="none"
      headerAccessory={<Back />}
      {...(owner
        ? {
            cta: {
              ...(message === null ? {} : { notice: <ActionNotice tone="error">{message}</ActionNotice> }),
              primary: {
                label: t('household.invite'),
                tone: 'commit' as const,
                icon: UserPlus,
                disabled: busy,
                onPress: () => {
                  void makeInvite();
                },
              },
            },
          }
        : {})}
    >
      <View style={styles.body}>
        <Text style={styles.intro}>{t(pluralKey('household.members', count), { count })}</Text>
        {invite === null ? null : (
          <View style={styles.invite} testID="household-invite">
            <Text style={styles.inviteTitle}>{t('household.invite.title')}</Text>
            <Text style={styles.code} selectable accessibilityLabel={formatCode(invite.code).split('').join(' ')}>
              {formatCode(invite.code)}
            </Text>
            <Text style={styles.muted}>{t('household.invite.hint')}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                share(invite.code);
              }}
              style={styles.shareAgain}
            >
              <Share2 size={16} color={c.accentText} />
              <Text style={styles.shareAgainLabel}>{t('household.invite.share')}</Text>
            </Pressable>
          </View>
        )}
        <Text style={styles.section} accessibilityRole="header">
          {t('household.membersList')}
        </Text>
        <View style={styles.card}>
          {household.members.map((member, index) => (
            <View key={member.userId}>
              {index === 0 ? null : <View style={styles.divider} />}
              <MemberRow member={member} me={member.userId === me} canRemove={owner && member.userId !== me} onRemove={confirmRemove} />
            </View>
          ))}
        </View>
        {owner ? null : <Text style={styles.muted}>{t('household.invite.ownerOnly', { name: ownerName })}</Text>}
        <Text style={styles.muted}>{t('household.shareNote')}</Text>
        {!owner && message !== null ? <ActionNotice tone="error">{message}</ActionNotice> : null}
        <Pressable accessibilityRole="button" onPress={confirmLeave} style={styles.leave}>
          <LogOut size={16} color={c.error} />
          <Text style={styles.leaveLabel}>{t('household.leave')}</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

export default function HouseholdScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { userId } = useAuth();
  const { household, status, refresh } = useHousehold();
  const focused = useIsFocused();

  // Someone may have joined, left or removed this user since the last read.
  useEffect(() => {
    if (focused) void refresh();
  }, [focused, refresh]);

  if (household !== null) return <MembersView household={household} me={userId} onChange={refresh} />;
  if (status === 'ready') return <SetupView onDone={refresh} />;
  return (
    <Screen title={t('household.title')} chrome="none" headerAccessory={<Back />}>
      {status === 'loading' ? (
        <ActivityIndicator color={c.accent} style={styles.loading} accessibilityLabel={t('household.loading')} />
      ) : (
        <View style={styles.failed}>
          <Text style={styles.error}>{t('household.error.load')}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void refresh();
            }}
            style={styles.retry}
          >
            <RotateCw size={14} color={c.accentText} />
            <Text style={styles.retryLabel}>{t('household.retry')}</Text>
          </Pressable>
        </View>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    body: {
      gap: spacing.sm + 4,
    },
    intro: {
      color: c.muted,
      fontSize: fontSizes.body,
      lineHeight: 21,
    },
    section: {
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
      marginTop: spacing.xs,
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: 14,
      paddingHorizontal: 14,
    },
    divider: {
      height: 1,
      backgroundColor: c.hairline,
    },
    member: {
      minHeight: layout.minHitTarget + 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    memberText: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
    },
    memberName: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    tags: {
      flexDirection: 'row',
      gap: 6,
    },
    tag: {
      overflow: 'hidden',
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radii.pill,
      backgroundColor: c.tint,
      color: c.accentText,
      fontSize: fontSizes.caption,
      fontWeight: '700',
    },
    remove: {
      minHeight: layout.minHitTarget,
      minWidth: layout.minHitTarget,
      justifyContent: 'center',
      alignItems: 'flex-end',
    },
    removeLabel: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    invite: {
      gap: spacing.xs,
      padding: spacing.md,
      borderRadius: radii.cell + 2,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    inviteTitle: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    code: {
      color: c.ink,
      fontSize: fontSizes.headline,
      ...fonts.display,
      letterSpacing: 2,
    },
    shareAgain: {
      alignSelf: 'flex-start',
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    shareAgainLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 19,
    },
    leave: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginTop: spacing.sm,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    leaveLabel: {
      color: c.error,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    loading: {
      paddingVertical: spacing.lg,
    },
    failed: {
      gap: spacing.xs,
      alignItems: 'flex-start',
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
    },
    retry: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    retryLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
  }),
);
