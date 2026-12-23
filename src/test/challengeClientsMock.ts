// Stand-ins for the challenge repository in suites that render the Closet tab (or a route tree that
// lands on it) but don't test challenges. The real module loads the Supabase client at import time.
// Use with:
//
//   jest.mock('../challenges/challengeRepository', () => require('../test/challengeClientsMock'));
//
// There's no challenge yet, and no write ever settles.
export const fetchLatestChallenge = jest.fn(() => Promise.resolve(null));
export const startChallenge = jest.fn(() => new Promise<never>(() => undefined));
export const pauseChallenge = jest.fn(() => new Promise<never>(() => undefined));
export const resumeChallenge = jest.fn(() => new Promise<never>(() => undefined));
export const endChallenge = jest.fn(() => new Promise<never>(() => undefined));
export const completeChallenge = jest.fn(() => new Promise<never>(() => undefined));
