// Runs in every `app` test file once the test framework is up: the shared fake backend starts each
// test empty, so a write through a client mock never leaks into the next test (docs/testing.md#app).
import { fakeBackend } from './src/test/fakeBackend';

beforeEach(() => {
  fakeBackend.reset();
});
