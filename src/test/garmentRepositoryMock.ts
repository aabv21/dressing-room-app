// `garmentRepository` for suites that render Today but don't test the closet (the real module loads
// the Supabase client); every write succeeds. Use with `jest.mock('../closet/garmentRepository', () => require('../test/garmentRepositoryMock'))`.

export const updateGarment = jest.fn(() => Promise.resolve({ ok: true as const }));
export const updateGarments = jest.fn((ids: readonly string[]) => Promise.resolve({ done: [...ids], failed: [], error: null }));
export const deleteGarments = jest.fn((_userId: string, ids: readonly string[]) =>
  Promise.resolve({ done: [...ids], failed: [], error: null }),
);
