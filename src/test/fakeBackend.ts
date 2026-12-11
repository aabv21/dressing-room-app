// One in-memory store (profile, garments, outfits, wears, quotas) behind the client modules' own signatures.
// The client mocks write to it; suites move to its reads when a wave touches them (docs/testing.md#app).
import type * as GarmentRepository from '../closet/garmentRepository';
import type { BulkResult, Garment } from '../closet/garmentRepository';
import type * as OutfitRepository from '../outfits/outfitRepository';
import type * as SavedOutfits from '../outfits/savedOutfits';
import type { SavedOutfit } from '../outfits/savedOutfits';
import type * as SuggestionFeedback from '../outfits/suggestionFeedback';
import type * as PlannedOutfits from '../planner/plannedOutfits';
import type { PlannedOutfit } from '../planner/plannedOutfits';
import type * as ProfileRepository from '../profile/profileRepository';
import type { Profile } from '../profile/profileRepository';
import type * as QuotaClient from '../quota/quotaClient';
import type { QuotaStatus } from '../quota/quotaClient';
import type * as WearsRepository from '../stats/wearsRepository';
import type { WearWithItems } from '../stats/wearsRepository';

export type FakeState = {
  profile: Profile | null;
  garments: Garment[];
  /** Newest first, as `listSavedOutfits` answers. */
  savedOutfits: SavedOutfit[];
  plans: PlannedOutfit[];
  wears: WearWithItems[];
  /** Dismissed outfit keys: the sorted garment ids joined by commas. */
  dismissed: Set<string>;
  quota: QuotaStatus;
};

const emptyState = (): FakeState => ({
  profile: null,
  garments: [],
  savedOutfits: [],
  plans: [],
  wears: [],
  dismissed: new Set(),
  quota: new Map(),
});

let state = emptyState();
let nextPlan = 1;
let nextOutfit = 1;

// Every write succeeds, like the mocks it backs; one that finds no row changes nothing. A test that
// needs a failure stubs the call with `jest.mocked(…)`. No database trigger runs.
const ok = (): { ok: true } => ({ ok: true });
const allDone = (ids: readonly string[]): BulkResult => ({ done: [...ids], failed: [], error: null });
const outfitKey = (ids: readonly string[]): string => [...ids].sort().join(',');
const within = (day: string, from: string, to: string): boolean => day >= from && day <= to;

function patchGarments(ids: readonly string[], patch: Partial<Garment>): void {
  state.garments = state.garments.map((row) => (ids.includes(row.id) ? { ...row, ...patch } : row));
}

/** Each client's functions with the real modules' signatures, so a change there breaks the fake's typecheck. */
export type FakeBackend = {
  readonly state: FakeState;
  reset(seed?: Partial<FakeState>): void;
  profile: Pick<typeof ProfileRepository, 'getProfile' | 'saveProfile'>;
  garments: Pick<typeof GarmentRepository, 'listGarments' | 'updateGarment' | 'updateGarments' | 'deleteGarments'>;
  outfits: Pick<typeof OutfitRepository, 'logWear' | 'saveOutfit'>;
  feedback: Pick<
    typeof SuggestionFeedback,
    'dismissOutfit' | 'undismissOutfit' | 'stopSuggesting' | 'resumeSuggesting' | 'countDismissed' | 'restoreDismissed'
  >;
  saved: Pick<typeof SavedOutfits, 'listSavedOutfits' | 'renameSavedOutfit' | 'deleteSavedOutfit'>;
  wears: Pick<typeof WearsRepository, 'listWears' | 'deleteWear'>;
  plans: Pick<typeof PlannedOutfits, 'listPlans' | 'planOutfit' | 'removePlan'>;
  quota: Pick<typeof QuotaClient, 'fetchQuotaStatus'>;
};

export const fakeBackend: FakeBackend = {
  get state(): FakeState {
    return state;
  },

  // An empty store, or one holding `seed`; ids count from 1 again.
  reset(seed = {}) {
    state = { ...emptyState(), ...seed };
    nextPlan = 1;
    nextOutfit = 1;
  },

  profile: {
    getProfile: () => Promise.resolve(state.profile),
    saveProfile: (_userId, patch) => {
      if (state.profile !== null) state.profile = { ...state.profile, ...patch };
      return Promise.resolve(ok());
    },
  },

  garments: {
    listGarments: () => Promise.resolve([...state.garments]),
    updateGarment: (id, patch) => {
      patchGarments([id], patch);
      return Promise.resolve(ok());
    },
    updateGarments: (ids, patch) => {
      patchGarments(ids, patch);
      return Promise.resolve(allDone(ids));
    },
    deleteGarments: (_userId, ids) => {
      state.garments = state.garments.filter((row) => !ids.includes(row.id));
      return Promise.resolve(allDone(ids));
    },
  },

  outfits: {
    // `log_wear` is idempotent per wear id: a retry replaces the row instead of adding one.
    logWear: (input) => {
      const wear = { id: input.wearId, wornOn: input.wornOn, occasion: input.occasion, score: input.score, garmentIds: [...input.garmentIds] };
      state.wears = [...state.wears.filter((row) => row.id !== input.wearId), wear];
      return Promise.resolve(ok());
    },
    saveOutfit: (garmentIds, score, details) => {
      const outfit = { id: `outfit-${String(nextOutfit++)}`, savedAt: new Date().toISOString(), score, garmentIds: [...garmentIds], ...details };
      state.savedOutfits = [outfit, ...state.savedOutfits];
      return Promise.resolve(ok());
    },
  },

  feedback: {
    dismissOutfit: (garmentIds) => {
      state.dismissed.add(outfitKey(garmentIds));
      return Promise.resolve(ok());
    },
    undismissOutfit: (garmentIds) => {
      state.dismissed.delete(outfitKey(garmentIds));
      return Promise.resolve(ok());
    },
    stopSuggesting: (garmentId) => {
      patchGarments([garmentId], { suggest: false });
      return Promise.resolve(ok());
    },
    resumeSuggesting: (garmentId) => {
      patchGarments([garmentId], { suggest: true });
      return Promise.resolve(ok());
    },
    countDismissed: () => Promise.resolve(state.dismissed.size),
    restoreDismissed: () => {
      state.dismissed.clear();
      return Promise.resolve(ok());
    },
  },

  saved: {
    listSavedOutfits: () => Promise.resolve([...state.savedOutfits]),
    renameSavedOutfit: (id, details) => {
      state.savedOutfits = state.savedOutfits.map((row) => (row.id === id ? { ...row, ...details } : row));
      return Promise.resolve(ok());
    },
    deleteSavedOutfit: (id) => {
      state.savedOutfits = state.savedOutfits.filter((row) => row.id !== id);
      return Promise.resolve(ok());
    },
  },

  wears: {
    // Newest day first, as the server orders them.
    listWears: (from, to) =>
      Promise.resolve(state.wears.filter((row) => within(row.wornOn, from, to)).sort((a, b) => b.wornOn.localeCompare(a.wornOn))),
    deleteWear: (_userId, id) => {
      state.wears = state.wears.filter((row) => row.id !== id);
      return Promise.resolve(ok());
    },
  },

  plans: {
    listPlans: (from, to) =>
      Promise.resolve(state.plans.filter((row) => within(row.day, from, to)).sort((a, b) => a.day.localeCompare(b.day))),
    // `plan_outfit` replaces the day's plan.
    planOutfit: (input) => {
      const plan = { id: `plan-${String(nextPlan++)}`, day: input.day, garmentIds: [...input.garmentIds], occasion: input.occasion };
      state.plans = [...state.plans.filter((row) => row.day !== input.day), plan];
      return Promise.resolve({ ok: true as const, plan });
    },
    removePlan: (id) => {
      state.plans = state.plans.filter((row) => row.id !== id);
      return Promise.resolve(ok());
    },
  },

  quota: {
    fetchQuotaStatus: () => Promise.resolve(state.quota),
  },
};
