// The app shares For you's ownership rule with the function, never the server's prompts: a factory
// that throws stands in for the extraction module, so loading it fails the test.
jest.mock('../../../supabase/functions/_shared/extraction.ts', () => {
  throw new Error("the extraction prompt module reached the app's import graph");
});
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ userId: null }) }));
jest.mock('../../closet/ClosetProvider', () => ({ useCloset: () => ({ garments: [] }) }));
jest.mock('../aiClient', () => ({ fetchForYou: jest.fn() }));

test("useForYou loads without the server's extraction prompt", async () => {
  await expect(import('../useForYou')).resolves.toHaveProperty('useForYou');
});
