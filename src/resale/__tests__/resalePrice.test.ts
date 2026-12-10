import { resalePriceRange } from '../resalePrice';

test.each([
  [129900, 'COP', 39000, 65000],
  [49.99, 'USD', 15, 25],
  [9.99, 'USD', 3, 5],
  [5, 'USD', 1.5, 2.5],
  [1_250_000, 'COP', 380000, 630000],
])('%d %s suggests 30 to 50%%, rounded: %d to %d', (price, currency, low, high) => {
  expect(resalePriceRange({ price, currency })).toEqual({ low, high, currency });
});

test('without a price, or with one of 0, there is nothing to suggest', () => {
  expect(resalePriceRange({ price: null, currency: null })).toBeNull();
  expect(resalePriceRange({ price: 0, currency: 'USD' })).toBeNull();
});
