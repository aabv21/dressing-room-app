// A garment's detail: every attribute, the price, brand, size and notes editable, the status, replacing
// or editing the photo, deleting, and its history. Reuses Review's photo, chip editors and anchored CTA.
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { Check, Crop, ImageIcon, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { GARMENT_FIELDS } from '../../closet/catalog';
import { useCloset, usePendingPolling } from '../../closet/ClosetProvider';
import { isLivePending, isSold, isSuggestable } from '../../closet/closetSelectors';
import { changedFields, FieldEditor, fieldValuesOf, type FieldValues } from '../../closet/GarmentFields';
import { GarmentHistory } from '../../closet/GarmentHistory';
import { GarmentPhoto } from '../../closet/GarmentPhoto';
import { downloadGarmentPhoto } from '../../closet/garmentPhotoFile';
import { deleteGarment, updateGarment, type Garment, type GarmentPatch } from '../../closet/garmentRepository';
import { leaveToCloset } from '../../closet/leaveToCloset';
import { openPhotoEditor } from '../../closet/photoEdit/editSession';
import { costPerWear, currencyChoices, deviceCurrency, formatMoney, parsePrice, priceOf, priceText } from '../../closet/price';
import { deletePhoto } from '../../closet/upload/preparePhoto';
import { useUploadQueue } from '../../closet/UploadQueueProvider';
import { useNow } from '../../closet/useNow';
import { nameOf } from '../../household/householdModel';
import { useHousehold } from '../../household/HouseholdProvider';
import { formatWearCount, useI18n } from '../../i18n';
import { Constants } from '../../lib/database.types';
import type { RequestError } from '../../lib/requestResult';
import { useClothingType } from '../../profile/useClothingType';
import { announceForAccessibility } from '../../ui/a11y';
import { AnchoredCta } from '../../ui/AnchoredCta';
import { BackChevron } from '../../ui/BackChevron';
import { ChipGroup } from '../../ui/ChipGroup';
import { CtaBackdrop } from '../../ui/CtaBackdrop';
import { ScreenTitle, useScreenContentInsets } from '../../ui/Screen';
import { SheetChoice } from '../../ui/SheetChoice';
import { TextField } from '../../ui/TextField';
import { fonts, fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';
import { ThemedSwitch } from '../../ui/ThemedSwitch';

type GarmentStatus = Garment['status'];

// Donating happens only from Stats' unused list, a deliberate action; the picker never offers it.
const STATUSES = Constants.public.Enums.garment_status.filter((value) => value !== 'donated');
const CLOCK_TICK_MS = 30_000;
// The database's limits on the user's own words (docs/database.md), which the fields stop at.
const BRAND_MAX = 60;
const SIZE_MAX = 20;
const NOTES_MAX = 500;
// Room for a message shown above the buttons, so it never covers the last field.
const ERROR_ROOM = 56;

type Failure = { action: 'save' | 'delete'; error: RequestError };

function failureText(failure: Failure, t: ReturnType<typeof useI18n>['t']): string {
  return failure.action === 'delete' ? t(`garment.deleteError.${failure.error}`) : t(`closet.error.${failure.error}`);
}

/** An edited text field's new value: trimmed, null once cleared; undefined when it matches the stored one. */
function changedText(draft: string | null, stored: string | null | undefined): string | null | undefined {
  if (draft === null) return undefined;
  const next = draft.trim() === '' ? null : draft.trim();
  return next === (stored ?? null) ? undefined : next;
}

function GarmentDetail({ garment, onDeleted }: { garment: Garment; onDeleted: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const insets = useScreenContentInsets('none');
  const clothingType = useClothingType();
  const { replaceLocal } = useCloset();
  const { enqueueReplacement, pending: uploading, failed: uploadsFailed } = useUploadQueue();

  // A pending garment counts as failed after 10 minutes; until then the AI may still overwrite the
  // attributes, so they aren't editable and the closet keeps polling.
  const now = useNow(CLOCK_TICK_MS);
  const reading = isLivePending(garment, now);
  usePendingPolling(useIsFocused() && reading);

  // The stored row as of now, for a save that finishes after a refresh replaced the prop.
  const latest = useRef(garment);
  useEffect(() => {
    latest.current = garment;
  }, [garment]);
  // False once the screen is gone or the garment deleted: a late save must not re-add it via `replaceLocal`.
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const [failure, setFailure] = useState<Failure | null>(null);
  const report = useCallback(
    (next: Failure) => {
      setFailure(next);
      announceForAccessibility(failureText(next, t));
    },
    [t],
  );

  // Only the edited fields are kept, so a refresh (e.g. the AI's result) still shows in the others.
  const stored = useMemo(() => fieldValuesOf(garment), [garment]);
  const [draft, setDraft] = useState<Partial<FieldValues>>({});
  const values = useMemo<FieldValues>(() => ({ ...stored, ...draft }), [stored, draft]);
  const fieldPatch = useMemo(() => changedFields(stored, values), [stored, values]);

  // The price and its currency join the same Save; untouched (null) drafts follow the stored row.
  const device = useMemo(() => deviceCurrency(), []);
  const priced = useMemo(() => priceOf(garment), [garment]);
  const storedPrice = priced?.price ?? null;
  const storedCurrency = priced?.currency ?? null;
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const [currencyDraft, setCurrencyDraft] = useState<string | null>(null);
  const priceInput = priceDraft ?? priceText(storedPrice, locale);
  const currency = currencyDraft ?? storedCurrency ?? device;
  const parsedPrice = parsePrice(priceInput);
  const priceInvalid = parsedPrice === 'invalid';
  const pricePatch = useMemo<GarmentPatch>(() => {
    if (parsedPrice === 'invalid') return {};
    // No price, no currency: the database keeps the two together.
    const nextCurrency = parsedPrice === null ? null : currency;
    return parsedPrice === storedPrice && nextCurrency === storedCurrency
      ? {}
      : { price: parsedPrice, currency: nextCurrency };
  }, [parsedPrice, currency, storedPrice, storedCurrency]);
  const currencyOptions = useMemo(
    () => currencyChoices(device, storedCurrency).map((code) => ({ value: code, label: code })),
    [device, storedCurrency],
  );

  // Brand, size and notes join the same Save; a row cached by an older build has none of them.
  const [brandDraft, setBrandDraft] = useState<string | null>(null);
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const textPatch = useMemo<GarmentPatch>(() => {
    const brand = changedText(brandDraft, garment.brand);
    const size = changedText(sizeDraft, garment.size);
    const notes = changedText(notesDraft, garment.notes);
    return {
      ...(brand === undefined ? {} : { brand }),
      ...(size === undefined ? {} : { size }),
      ...(notes === undefined ? {} : { notes }),
    };
  }, [brandDraft, sizeDraft, notesDraft, garment.brand, garment.size, garment.notes]);

  const patch = useMemo<GarmentPatch>(() => ({ ...fieldPatch, ...pricePatch, ...textPatch }), [fieldPatch, pricePatch, textPatch]);
  const dirty = Object.keys(patch).length > 0 || priceInvalid;
  const onChange = useCallback(
    (next: FieldValues) => {
      setDraft(changedFields(stored, next));
    },
    [stored],
  );

  const [saving, setSaving] = useState(false);
  const save = useCallback(async () => {
    setSaving(true);
    setFailure(null);
    const result = await updateGarment(garment.id, patch);
    if (!active.current) {
      return;
    }
    setSaving(false);
    if (!result.ok) {
      report({ action: 'save', error: result.error });
      return;
    }
    replaceLocal({ ...latest.current, ...patch });
    // Keeps only what changed again while the save was in flight.
    setDraft((current) => changedFields({ ...stored, ...fieldPatch }, { ...stored, ...current }));
    setPriceDraft((current) => (current === priceDraft ? null : current));
    setCurrencyDraft((current) => (current === currencyDraft ? null : current));
    setBrandDraft((current) => (current === brandDraft ? null : current));
    setSizeDraft((current) => (current === sizeDraft ? null : current));
    setNotesDraft((current) => (current === notesDraft ? null : current));
  }, [garment.id, patch, fieldPatch, priceDraft, currencyDraft, brandDraft, sizeDraft, notesDraft, stored, replaceLocal, report]);

  // The status saves on tap, one at a time (chips disabled until it lands). The tapped chip shows at
  // once; a failure reverts to the last confirmed status, which a refresh resets to the stored one.
  const [statusSaving, setStatusSaving] = useState<GarmentStatus | null>(null);
  const [confirmedStatus, setConfirmedStatus] = useState({ stored: garment.status, value: garment.status });
  if (confirmedStatus.stored !== garment.status) {
    // Storing derived state during render (React's documented pattern): the stored status moved.
    setConfirmedStatus({ stored: garment.status, value: garment.status });
  }
  const status = statusSaving ?? confirmedStatus.value;
  const changeStatus = useCallback(
    async (next: GarmentStatus) => {
      setStatusSaving(next);
      setFailure(null);
      const result = await updateGarment(garment.id, { status: next });
      if (!active.current) {
        return;
      }
      setStatusSaving(null);
      if (result.ok) {
        setConfirmedStatus((current) => ({ ...current, value: next }));
        replaceLocal({ ...latest.current, status: next });
      } else {
        report({ action: 'save', error: result.error });
      }
    },
    [garment.id, replaceLocal, report],
  );
  // "Use in suggestions" saves on toggle like the status, and reverts the same way on a failure.
  const [suggestSaving, setSuggestSaving] = useState<boolean | null>(null);
  const storedSuggest = isSuggestable(garment);
  const [confirmedSuggest, setConfirmedSuggest] = useState({ stored: storedSuggest, value: storedSuggest });
  if (confirmedSuggest.stored !== storedSuggest) {
    setConfirmedSuggest({ stored: storedSuggest, value: storedSuggest });
  }
  const suggest = suggestSaving ?? confirmedSuggest.value;
  const changeSuggest = useCallback(
    async (next: boolean) => {
      setSuggestSaving(next);
      setFailure(null);
      const result = await updateGarment(garment.id, { suggest: next });
      if (!active.current) {
        return;
      }
      setSuggestSaving(null);
      if (result.ok) {
        setConfirmedSuggest((current) => ({ ...current, value: next }));
        replaceLocal({ ...latest.current, suggest: next });
      } else {
        report({ action: 'save', error: result.error });
      }
    },
    [garment.id, replaceLocal, report],
  );
  // "Share with household" saves on toggle too, reverting the same way.
  const { household } = useHousehold();
  const [shareSaving, setShareSaving] = useState<boolean | null>(null);
  const storedShared = garment.visibility === 'household';
  const [confirmedShared, setConfirmedShared] = useState({ stored: storedShared, value: storedShared });
  if (confirmedShared.stored !== storedShared) {
    setConfirmedShared({ stored: storedShared, value: storedShared });
  }
  const shared = shareSaving ?? confirmedShared.value;
  const changeShared = useCallback(
    async (next: boolean) => {
      setShareSaving(next);
      setFailure(null);
      const visibility = next ? 'household' : 'private';
      const result = await updateGarment(garment.id, { visibility });
      if (!active.current) {
        return;
      }
      setShareSaving(null);
      if (result.ok) {
        setConfirmedShared((current) => ({ ...current, value: next }));
        replaceLocal({ ...latest.current, visibility });
      } else {
        report({ action: 'save', error: result.error });
      }
    },
    [garment.id, replaceLocal, report],
  );
  const borrower = garment.status === 'lent' ? nameOf(household, garment.lent_to) : null;
  const [deleting, setDeleting] = useState(false);
  // One write at a time (field save, status save, suggest save, share save, delete), so no two `replaceLocal`
  // calls race from different snapshots and a late save can't re-add a deleted garment.
  const busy = saving || statusSaving !== null || suggestSaving !== null || shareSaving !== null;
  // While the AI reads the photo the status waits too: any write moves `updated_at`, and the
  // extraction's guarded write-back would then skip.
  const statusLocked = busy || deleting || reading;
  const statusOptions = useMemo(
    () => STATUSES.map((value) => ({ value, label: t(`garment.status.${value}`), disabled: statusLocked })),
    [t, statusLocked],
  );

  const remove = useCallback(async () => {
    setDeleting(true);
    setFailure(null);
    const result = await deleteGarment(garment.user_id, garment.id);
    if (!active.current) {
      return;
    }
    if (result.ok) {
      active.current = false;
      onDeleted();
      return;
    }
    setDeleting(false);
    report({ action: 'delete', error: result.error });
  }, [garment.user_id, garment.id, onDeleted, report]);
  const confirmDelete = useCallback(() => {
    Alert.alert(t('garment.delete.title'), t('garment.delete.message'), [
      { text: t('garment.delete.cancel'), style: 'cancel' },
      {
        text: t('garment.delete.confirm'),
        style: 'destructive',
        onPress: () => {
          void remove();
        },
      },
    ]);
  }, [t, remove]);

  // A back press, gesture or the chevron would drop the draft silently; a delete leaves on purpose.
  usePreventRemove(dirty && !deleting, ({ repeat }) => {
    Alert.alert(t('garment.discard.title'), t('garment.discard.message'), [
      { text: t('garment.discard.keep'), style: 'cancel' },
      { text: t('garment.discard.discard'), style: 'destructive', onPress: repeat },
    ]);
  });

  // The new photo uploads through the queue; this says so until the garment's photo version moves.
  const [replacedVersion, setReplacedVersion] = useState<number | null>(null);
  // NOTE: the queue reports counts, so any pending upload stands in for this one; upgrade path: per-garment queue state.
  const replacing = replacedVersion === garment.photo_version && uploading > 0;
  const replaceFailed = replacedVersion === garment.photo_version && uploading === 0 && uploadsFailed > 0;
  const replacePhoto = useCallback(async () => {
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 1,
      });
    } catch {
      // The system picker failed to open (no photo access, a broken picker): say so.
      Alert.alert(t('closet.error.picker'));
      return;
    }
    const asset = result.canceled ? undefined : result.assets[0];
    if (asset === undefined) {
      return;
    }
    enqueueReplacement(garment.id, asset.uri);
    setReplacedVersion(garment.photo_version);
  }, [enqueueReplacement, garment.id, garment.photo_version, t]);

  // The stored full photo, edited on the phone and queued back as a replacement; the queue cuts it out
  // again only when asked, since it usually already is one. Both cache copies go once queued.
  const [openingEditor, setOpeningEditor] = useState(false);
  const editPhoto = useCallback(async () => {
    setOpeningEditor(true);
    let stored: string | null;
    try {
      stored = await downloadGarmentPhoto(garment);
    } catch {
      stored = null;
    }
    setOpeningEditor(false);
    if (stored === null) {
      Alert.alert(t('garment.editPhotoFailed'));
      return;
    }
    const result = await openPhotoEditor({ source: { uri: stored, alpha: true }, offerCutOut: true });
    try {
      if (result === null || (result.uri === stored && !result.cutOut)) return;
      enqueueReplacement(garment.id, result.uri, { cutOut: result.cutOut });
      setReplacedVersion(garment.photo_version);
    } finally {
      deletePhoto(stored);
      if (result !== null && result.uri !== stored) deletePhoto(result.uri);
    }
  }, [enqueueReplacement, garment, t]);

  const title = garment.category === null ? t('garment.unnamed') : t(`garment.category.${garment.category}`);
  // A reviewed garment must keep a category: without one it drops out of the slots and suggestions.
  const missingCategory = values.category === null && !reading;
  let message: React.ReactNode = null;
  if (failure !== null) {
    message = (
      <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {failureText(failure, t)}
      </Text>
    );
  } else if (missingCategory) {
    message = <Text style={styles.hint}>{t('garment.categoryRequired')}</Text>;
  }

  return (
    <LinearGradient colors={c.gradients.background} style={styles.fill}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top, paddingBottom: insets.bottom + (message === null ? 0 : ERROR_ROOM) },
        ]}
      >
        <View style={styles.header}>
          <BackChevron label={t('garment.back')} onPress={leaveToCloset} />
          <View style={styles.headerTitle}>
            <ScreenTitle title={title} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('garment.delete')}
            accessibilityState={{ disabled: deleting || busy }}
            disabled={deleting || busy}
            hitSlop={4}
            style={[styles.iconButton, styles.deleteButton, deleting || busy ? styles.dimmed : null]}
            onPress={confirmDelete}
          >
            <Trash2 size={20} color={c.error} />
          </Pressable>
        </View>
        {replacing ? <Text style={styles.notice}>{t('garment.replacing')}</Text> : null}
        {replaceFailed ? (
          <Text style={styles.notice} accessibilityRole="alert">
            {t('garment.replaceFailed')}
          </Text>
        ) : null}
        <View>
          <GarmentPhoto garment={garment} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('garment.editPhoto')}
            accessibilityState={{ disabled: deleting || replacing || openingEditor }}
            disabled={deleting || replacing || openingEditor}
            onPress={() => {
              void editPhoto();
            }}
            style={[styles.editPhoto, deleting || replacing || openingEditor ? styles.dimmed : null]}
          >
            <Crop size={16} color={c.onFill} />
            <Text style={styles.editPhotoLabel}>{t('garment.editPhoto')}</Text>
          </Pressable>
        </View>
        <Text style={styles.wears}>{formatWearCount(garment.wear_count, locale)}</Text>
        {priced === null ? null : (
          <Text style={styles.costPerWear}>
            {garment.wear_count === 0
              ? t('garment.costPerWear.unworn', { amount: formatMoney(priced.price, priced.currency, locale) })
              : t('garment.costPerWear', {
                  amount: formatMoney(costPerWear(priced.price, garment.wear_count), priced.currency, locale),
                  wears: formatWearCount(garment.wear_count, locale),
                })}
          </Text>
        )}
        <View style={styles.section}>
          <Text style={styles.label}>{t('garment.status')}</Text>
          {garment.status === 'donated' ? (
            <Text style={styles.donated}>{t(isSold(garment) ? 'garment.status.sold' : 'garment.status.donated')}</Text>
          ) : (
            <ChipGroup
              options={statusOptions}
              selected={[status]}
              multiple={false}
              accessibilityLabel={t('garment.status')}
              onChange={(next) => {
                // A radio that can't be cleared: tapping the chosen status again does nothing.
                const picked = next[0];
                if (picked !== undefined) {
                  void changeStatus(picked);
                }
              }}
            />
          )}
          {borrower === null ? null : <Text style={styles.suggestHint}>{t('garment.lentTo', { name: borrower })}</Text>}
        </View>
        {household === null ? null : (
          <View style={styles.suggestRow}>
            <View style={styles.suggestText}>
              <Text style={styles.label}>{t('garment.share')}</Text>
              <Text style={styles.suggestHint}>{t('garment.share.hint')}</Text>
            </View>
            <ThemedSwitch
              accessibilityLabel={t('garment.share')}
              accessibilityHint={t('garment.share.hint')}
              value={shared}
              disabled={statusLocked}
              onValueChange={(next) => {
                void changeShared(next);
              }}
            />
          </View>
        )}
        <View style={styles.suggestRow}>
          <View style={styles.suggestText}>
            <Text style={styles.label}>{t('garment.suggest')}</Text>
            <Text style={styles.suggestHint}>{t('garment.suggest.hint')}</Text>
          </View>
          <ThemedSwitch
            accessibilityLabel={t('garment.suggest')}
            accessibilityHint={t('garment.suggest.hint')}
            value={suggest}
            disabled={statusLocked}
            onValueChange={(next) => {
              void changeSuggest(next);
            }}
          />
        </View>
        {reading ? <Text style={styles.notice}>{t('garment.reading')}</Text> : null}
        {GARMENT_FIELDS.map((field) => (
          <View key={field} style={styles.section}>
            <Text style={styles.label}>{t(`garment.field.${field}`)}</Text>
            <FieldEditor
              field={field}
              values={values}
              onChange={onChange}
              clothingType={clothingType}
              // Every category, so a shirt can become a jacket in one tap.
              narrowCategory={false}
              disabled={reading}
            />
          </View>
        ))}
        <View style={styles.section}>
          <TextField
            label={t('garment.price')}
            value={priceInput}
            onChangeText={setPriceDraft}
            keyboardType="decimal-pad"
            maxLength={16}
            hint={t('garment.price.hint')}
            error={priceInvalid ? t('garment.price.invalid') : undefined}
          />
          <Text style={styles.label}>{t('garment.currency')}</Text>
          <ChipGroup
            options={currencyOptions}
            selected={[currency]}
            multiple={false}
            accessibilityLabel={t('garment.currency')}
            onChange={(next) => {
              // Like the status: tapping the chosen currency again keeps it.
              const picked = next[0];
              if (picked !== undefined) {
                setCurrencyDraft(picked);
              }
            }}
          />
        </View>
        <View style={styles.section}>
          <TextField
            label={t('garment.brand')}
            value={brandDraft ?? garment.brand ?? ''}
            onChangeText={setBrandDraft}
            maxLength={BRAND_MAX}
            autoCapitalize="words"
          />
          <TextField
            label={t('garment.size')}
            value={sizeDraft ?? garment.size ?? ''}
            onChangeText={setSizeDraft}
            maxLength={SIZE_MAX}
            autoCapitalize="characters"
          />
          <TextField
            label={t('garment.notes')}
            value={notesDraft ?? garment.notes ?? ''}
            onChangeText={setNotesDraft}
            maxLength={NOTES_MAX}
            autoCapitalize="sentences"
            multiline
            hint={t('garment.notes.hint')}
          />
        </View>
        {garment.status === 'donated' ? null : (
          <SheetChoice
            label={t('garment.sell')}
            tone="plain"
            disabled={reading || deleting}
            onPress={() => {
              router.push(`/sell/${garment.id}`);
            }}
          />
        )}
        <GarmentHistory garment={garment} />
      </ScrollView>
      <CtaBackdrop />
      <AnchoredCta
        chrome="none"
        // By the buttons, so it's on screen however far the form scrolls.
        {...(message === null ? {} : { notice: message })}
        secondary={{
          label: t('garment.replacePhoto'),
          tone: 'ghost',
          icon: ImageIcon,
          disabled: deleting,
          onPress: () => {
            void replacePhoto();
          },
        }}
        primary={{
          label: t('garment.save'),
          tone: 'commit',
          icon: Check,
          disabled: !dirty || priceInvalid || missingCategory || reading || busy || deleting,
          onPress: () => {
            void save();
          },
        }}
      />
    </LinearGradient>
  );
}

function NotFound(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useScreenContentInsets('none');
  return (
    <LinearGradient colors={c.gradients.background} style={styles.fill}>
      <View style={[styles.content, styles.notFound, { paddingTop: insets.top }]}>
        <Text style={styles.notFoundTitle} accessibilityRole="header">
          {t('garment.notFound.title')}
        </Text>
        <Text style={styles.notFoundBody}>{t('garment.notFound.body')}</Text>
      </View>
      <AnchoredCta chrome="none" primary={{ label: t('garment.notFound.back'), tone: 'commit', onPress: leaveToCloset }} />
    </LinearGradient>
  );
}

export default function GarmentDetailScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { garments, status, removeLocal } = useCloset();
  const [leaving, setLeaving] = useState(false);
  const garment = garments.find((g) => g.id === id);

  // Navigates first, so the garment vanishing from the closet never flashes "not found" here.
  const onDeleted = useCallback(() => {
    setLeaving(true);
    leaveToCloset();
    removeLocal(id);
  }, [id, removeLocal]);

  if (leaving) {
    return <LinearGradient colors={c.gradients.background} style={styles.fill} />;
  }
  if (garment === undefined) {
    // On a cold deep link the closet may still be loading: wait for it before saying "not found".
    return status === 'loading' ? (
      <LinearGradient colors={c.gradients.background} style={[styles.fill, styles.loading]}>
        <ActivityIndicator color={c.accent} accessibilityLabel={t('closet.loading')} />
      </LinearGradient>
    ) : (
      <NotFound />
    );
  }
  return <GarmentDetail key={garment.id} garment={garment} onDeleted={onDeleted} />;
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fill: {
      flex: 1,
    },
    loading: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    content: {
      paddingHorizontal: spacing.md,
      gap: spacing.sm + 2,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    headerTitle: {
      flex: 1,
    },
    iconButton: {
      minWidth: layout.minHitTarget,
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
    },
    deleteButton: {
      alignItems: 'flex-end',
    },
    dimmed: {
      opacity: 0.4,
    },
    // Over the photo's corner, a filled pill like the camera's controls.
    editPhoto: {
      position: 'absolute',
      right: spacing.sm,
      bottom: spacing.sm,
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      borderRadius: radii.pill,
      backgroundColor: c.hud,
    },
    editPhotoLabel: {
      color: c.onFill,
      ...fonts.button,
      fontSize: fontSizes.bodySmall,
    },
    wears: {
      color: c.muted,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    costPerWear: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    section: {
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth * 2,
      borderBottomColor: c.divider,
    },
    label: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
    // The switch sits beside its label and hint; the text wraps at a large text size instead of pushing it off.
    suggestRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth * 2,
      borderBottomColor: c.divider,
    },
    suggestText: {
      flex: 1,
      gap: 2,
    },
    suggestHint: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    donated: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    notice: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: radii.cell,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    hint: {
      alignSelf: 'center',
      overflow: 'hidden',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radii.cell,
      backgroundColor: c.tint,
      textAlign: 'center',
      color: c.accentText,
      fontSize: fontSizes.body,
    },
    error: {
      alignSelf: 'center',
      overflow: 'hidden',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radii.cell,
      backgroundColor: c.errorTint,
      textAlign: 'center',
      color: c.error,
      fontSize: fontSizes.body,
    },
    notFound: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      gap: spacing.sm,
    },
    notFoundTitle: {
      color: c.ink,
      fontSize: fontSizes.headline,
      ...fonts.heading,
      textAlign: 'center',
    },
    notFoundBody: {
      color: c.muted,
      fontSize: fontSizes.body,
      textAlign: 'center',
    },
  }),
);
