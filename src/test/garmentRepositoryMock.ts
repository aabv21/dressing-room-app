// `garmentRepository` for suites that render Today but don't test the closet (the real module loads
// the Supabase client); every write succeeds, into `fakeBackend`. Use with `jest.mock('../closet/garmentRepository', () => require('../test/garmentRepositoryMock'))`.
import { fakeBackend } from './fakeBackend';

export const updateGarment = jest.fn(fakeBackend.garments.updateGarment);
export const updateGarments = jest.fn(fakeBackend.garments.updateGarments);
export const deleteGarments = jest.fn(fakeBackend.garments.deleteGarments);
