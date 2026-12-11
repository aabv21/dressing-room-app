// A stand-in for the planner repository in suites that render the root layout or a route tree (Today
// refreshes the plans) but don't test the planner. The real module loads the Supabase client at
// import time. Use with:
//
//   jest.mock('../planner/plannedOutfits', () => require('../test/plannerClientsMock'));
//
// The read never settles, so the stored plans stay as they are; the writes succeed, into `fakeBackend`.
import { fakeBackend } from './fakeBackend';

export const listPlans = jest.fn(() => new Promise<never>(() => undefined));
export const planOutfit = jest.fn(fakeBackend.plans.planOutfit);
export const removePlan = jest.fn(fakeBackend.plans.removePlan);
