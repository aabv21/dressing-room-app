/** @jest-environment node */
// supabase/functions/_shared/__tests__/weather.test.ts
import {
  bandOf,
  conditionOf,
  dailyForecastUrl,
  FORECAST_DAYS,
  forecastUrl,
  geocodeUrl,
  getLocalWeather,
  locationKey,
  parseDailyForecast,
  parseForecast,
  parseGeocode,
  parsePlace,
} from '../weather.ts';
import { type Call, ENV, fakeFetch, json } from './fakeRest.ts';

describe('forecastUrl', () => {
  test('builds the Open-Meteo forecast query', () => {
    const url = forecastUrl('https://api.open-meteo.com/v1', -34.6, -58.38);
    expect(url).toBe(
      'https://api.open-meteo.com/v1?latitude=-34.6&longitude=-58.38&current=temperature_2m%2Cweather_code&daily=temperature_2m_max%2Ctemperature_2m_min%2Cprecipitation_probability_max&timezone=auto&forecast_days=1',
    );
  });
});

describe('geocodeUrl', () => {
  test('builds the Open-Meteo geocoding query', () => {
    const url = geocodeUrl('https://geocoding-api.open-meteo.com/v1/search', 'Buenos Aires');
    expect(url).toBe('https://geocoding-api.open-meteo.com/v1/search?name=Buenos+Aires&count=1&format=json');
  });
});

describe('bandOf', () => {
  test('mean 9 (14/4) is cold', () => {
    expect(bandOf(14, 4)).toBe('cold');
  });

  test('mean 17 (20/14) is cool', () => {
    expect(bandOf(20, 14)).toBe('cool');
  });

  test('mean 23 (26/20) is mild', () => {
    expect(bandOf(26, 20)).toBe('mild');
  });

  test('mean 27 (32/22) is hot', () => {
    expect(bandOf(32, 22)).toBe('hot');
  });
});

describe('conditionOf', () => {
  test.each([
    [0, 'clear'],
    [3, 'cloudy'],
    [45, 'fog'],
    [61, 'rain'],
    [80, 'rain'],
    [73, 'snow'],
    [95, 'storm'],
  ] as const)('code %i -> %s', (code, expected) => {
    expect(conditionOf(code)).toBe(expected);
  });
});

/** A realistic Open-Meteo `/v1/forecast` body (see https://open-meteo.com/en/docs). */
function forecastBody(overrides: {
  weatherCode?: number;
  precipitationProbabilityMax?: number;
  tempMax?: number;
  tempMin?: number;
}): unknown {
  return {
    latitude: -34.6,
    longitude: -58.38,
    generationtime_ms: 0.123,
    utc_offset_seconds: -10800,
    timezone: 'America/Argentina/Buenos_Aires',
    timezone_abbreviation: '-03',
    elevation: 25,
    current_units: { time: 'iso8601', interval: 'seconds', temperature_2m: '°C', weather_code: 'wmo code' },
    current: {
      time: '2026-11-08T12:00',
      interval: 900,
      temperature_2m: 23.4,
      weather_code: overrides.weatherCode ?? 1,
    },
    daily_units: {
      time: 'iso8601',
      temperature_2m_max: '°C',
      temperature_2m_min: '°C',
      precipitation_probability_max: '%',
    },
    daily: {
      time: ['2026-11-08'],
      temperature_2m_max: [overrides.tempMax ?? 26],
      temperature_2m_min: [overrides.tempMin ?? 18],
      precipitation_probability_max: [overrides.precipitationProbabilityMax ?? 10],
    },
  };
}

describe('parseForecast', () => {
  test('a recorded Open-Meteo body maps to a WeatherSummary', () => {
    const body = forecastBody({ weatherCode: 1, tempMax: 26, tempMin: 18, precipitationProbabilityMax: 10 });
    expect(parseForecast(body)).toEqual({
      tempC: 23.4,
      condition: 'clear',
      band: 'mild',
      rain: false,
    });
  });

  test('a precipitation probability of 60 is rain', () => {
    const body = forecastBody({ precipitationProbabilityMax: 60 });
    expect(parseForecast(body)).toMatchObject({ rain: true });
  });

  test('a current weather code of rain is rain even with low precipitation probability', () => {
    const body = forecastBody({ weatherCode: 61, precipitationProbabilityMax: 5 });
    expect(parseForecast(body)).toMatchObject({ rain: true, condition: 'rain' });
  });

  test('a body missing daily is null', () => {
    const body = forecastBody({});
    delete (body as Record<string, unknown>).daily;
    expect(parseForecast(body)).toBeNull();
  });

  test('a body missing current is null', () => {
    const body = forecastBody({});
    delete (body as Record<string, unknown>).current;
    expect(parseForecast(body)).toBeNull();
  });

  test('a non-record body is null', () => {
    expect(parseForecast(null)).toBeNull();
    expect(parseForecast('nope')).toBeNull();
  });

  test('a daily array missing its first entry is null', () => {
    const body = forecastBody({}) as { daily: { temperature_2m_max: number[] } };
    body.daily.temperature_2m_max = [];
    expect(parseForecast(body)).toBeNull();
  });
});

describe('parseGeocode', () => {
  test('a result with coordinates maps to lat/lon', () => {
    const body = { results: [{ id: 1, name: 'Buenos Aires', latitude: -34.6037, longitude: -58.3816 }] };
    expect(parseGeocode(body)).toEqual({ lat: -34.6037, lon: -58.3816 });
  });

  test('an empty results array is null', () => {
    expect(parseGeocode({ results: [] })).toBeNull();
  });

  test('a body with no results field is null', () => {
    expect(parseGeocode({})).toBeNull();
  });

  test('a non-record body is null', () => {
    expect(parseGeocode(null)).toBeNull();
  });
});

describe('locationKey', () => {
  test('coordinates take priority and are formatted to 2 decimals', () => {
    expect(locationKey({ name: 'Buenos Aires', lat: -34.6037, lon: -58.3816 })).toBe('-34.60,-58.38');
  });

  test('a name only falls back to a lowercased city key', () => {
    expect(locationKey({ name: 'Buenos Aires', lat: null, lon: null })).toBe('city:buenos aires');
  });

  test('nothing at all is null', () => {
    expect(locationKey({ name: null, lat: null, lon: null })).toBeNull();
  });

  test('a blank name is treated as nothing', () => {
    expect(locationKey({ name: '   ', lat: null, lon: null })).toBeNull();
  });

  test('only one coordinate present falls back to name', () => {
    expect(locationKey({ name: 'Buenos Aires', lat: -34.6037, lon: null })).toBe('city:buenos aires');
  });
});

describe('dailyForecastUrl', () => {
  test('asks for the daily range, rain chance and weather code over the 16 days Open-Meteo forecasts', () => {
    const url = dailyForecastUrl('https://api.open-meteo.com/v1/forecast', 38.72, -9.14);
    expect(url).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=38.72&longitude=-9.14&daily=temperature_2m_max%2Ctemperature_2m_min%2Cprecipitation_probability_max%2Cweather_code&timezone=auto&forecast_days=16',
    );
    expect(FORECAST_DAYS).toBe(16);
  });
});

describe('geocodeUrl with a language', () => {
  test('asks for the place names in that language', () => {
    expect(geocodeUrl('https://g.test/v1/search', 'Lisboa', 'es')).toBe('https://g.test/v1/search?name=Lisboa&count=1&format=json&language=es');
  });
});

describe('parseDailyForecast', () => {
  const body = {
    daily: {
      time: ['2026-12-01', '2026-12-02', '2026-12-03'],
      temperature_2m_max: [16, 30, null],
      temperature_2m_min: [6, 22, 10],
      precipitation_probability_max: [70, 0, 10],
      weather_code: [3, 0, 1],
    },
  };

  test('maps each day to its summary: the high as the temperature, the band from the range, rain from the chance', () => {
    const days = parseDailyForecast(body);
    expect(days?.get('2026-12-01')).toEqual({ tempC: 16, condition: 'cloudy', band: 'cold', rain: true });
    expect(days?.get('2026-12-02')).toEqual({ tempC: 30, condition: 'clear', band: 'hot', rain: false });
  });

  test('leaves out a day with a missing value (Open-Meteo answers null past its data)', () => {
    expect(parseDailyForecast(body)?.has('2026-12-03')).toBe(false);
  });

  test.each([
    ['no daily block', {}],
    ['not an object', 'nope'],
    ['no time array', { daily: { temperature_2m_max: [1] } }],
  ])('%s is null', (_label, value) => {
    expect(parseDailyForecast(value)).toBeNull();
  });
});

describe('parsePlace', () => {
  test('the first result with its name and country', () => {
    expect(parsePlace({ results: [{ name: 'Lisboa', country: 'Portugal', latitude: 38.72, longitude: -9.14 }] })).toEqual({
      lat: 38.72,
      lon: -9.14,
      name: 'Lisboa',
      country: 'Portugal',
    });
  });

  test('no country is null; no results is null', () => {
    expect(parsePlace({ results: [{ name: 'X', latitude: 1, longitude: 2 }] })).toEqual({ lat: 1, lon: 2, name: 'X', country: null });
    expect(parsePlace({ results: [] })).toBeNull();
    expect(parsePlace({})).toBeNull();
  });
});

const FORECAST = {
  current: { temperature_2m: 9.5, weather_code: 61 },
  daily: { temperature_2m_max: [12], temperature_2m_min: [6], precipitation_probability_max: [80] },
};
const RAINY_COLD = { tempC: 9.5, condition: 'rain', band: 'cold', rain: true };
const NOW = new Date('2026-11-08T10:37:12.345Z');
const HOUR = '2026-11-08T10:00:00.000Z';

const isOpenMeteo = (call: Call): boolean =>
  call.url.origin === ENV.openMeteoUrl || call.url.origin === ENV.geocodingUrl;
describe('getLocalWeather', () => {
  const MADRID = { city_name: 'Madrid', city_lat: 40.4168, city_lon: -3.7038 };

  test('a cache hit for the current UTC hour makes no Open-Meteo call', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache') {
        return json(200, [{ payload: { weather: RAINY_COLD, lat: 40.42, lon: -3.7 } }]);
      }
      throw new Error(`unexpected ${call.url.href}`);
    });
    expect((await getLocalWeather(ENV, fetch, MADRID, NOW)).weather).toEqual(RAINY_COLD);
    expect(calls.some(isOpenMeteo)).toBe(false);
    const [read] = calls;
    expect(read?.url.searchParams.get('location_key')).toBe('eq.40.42,-3.70');
    expect(read?.url.searchParams.get('hour')).toBe(`eq.${HOUR}`);
    expect(read?.headers.get('apikey')).toBe(ENV.serviceRoleKey);
    expect(read?.headers.get('authorization')).toBe(`Bearer ${ENV.serviceRoleKey}`);
  });

  test('a miss fetches the forecast and upserts the cache for the hour', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache' && call.method === 'GET') return json(200, []);
      if (call.url.pathname === '/rest/v1/weather_cache' && call.method === 'POST') return new Response(null, { status: 201 });
      if (call.url.origin === ENV.openMeteoUrl && call.url.pathname === '/v1/forecast') return json(200, FORECAST);
      throw new Error(`unexpected ${call.url.href}`);
    });
    expect((await getLocalWeather(ENV, fetch, MADRID, NOW)).weather).toEqual(RAINY_COLD);
    const forecast = calls.find((call) => call.url.pathname === '/v1/forecast');
    expect(forecast?.url.searchParams.get('latitude')).toBe('40.4168');
    const upsert = calls.find((call) => call.method === 'POST');
    expect(upsert?.headers.get('prefer')).toContain('resolution=merge-duplicates');
    expect(upsert?.headers.get('apikey')).toBe(ENV.serviceRoleKey);
    expect(JSON.parse(upsert?.body ?? '')).toEqual({
      location_key: '40.42,-3.70',
      hour: HOUR,
      payload: { weather: RAINY_COLD, lat: 40.4168, lon: -3.7038 },
    });
  });

  test('a city without coordinates is geocoded first, and its latitude is returned for the season', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache') return call.method === 'GET' ? json(200, []) : new Response(null, { status: 201 });
      if (call.url.origin === ENV.geocodingUrl && call.url.pathname === '/v1/search') {
        return json(200, { results: [{ latitude: -34.6, longitude: -58.38 }] });
      }
      if (call.url.pathname === '/v1/forecast') return json(200, FORECAST);
      throw new Error(`unexpected ${call.url.href}`);
    });
    const located = await getLocalWeather(ENV, fetch, { city_name: 'Buenos Aires', city_lat: null, city_lon: null }, NOW);
    expect(located).toEqual({ weather: RAINY_COLD, lat: -34.6, failed: false });
    expect(calls.find((call) => call.url.pathname === '/v1/search')?.url.searchParams.get('name')).toBe('Buenos Aires');
    expect(calls.find((call) => call.url.pathname === '/v1/forecast')?.url.searchParams.get('latitude')).toBe('-34.6');
    expect(calls.find((call) => call.url.pathname === '/rest/v1/weather_cache')?.url.searchParams.get('location_key')).toBe(
      'eq.city:buenos aires',
    );
  });

  test('a typed city resolved in an earlier hour reuses its coordinates and never calls the geocoder', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache' && call.method === 'GET') {
        // The current hour's entry is missing; the newest earlier one holds the city's coordinates.
        return json(200, call.url.searchParams.has('hour') ? [] : [{ payload: { weather: RAINY_COLD, lat: -12.05, lon: -77.04 } }]);
      }
      if (call.url.pathname === '/rest/v1/weather_cache') return new Response(null, { status: 201 });
      if (call.url.pathname === '/v1/search') return Promise.reject(new TypeError('timed out'));
      if (call.url.pathname === '/v1/forecast') return json(200, FORECAST);
      throw new Error(`unexpected ${call.url.href}`);
    });
    const located = await getLocalWeather(ENV, fetch, { city_name: 'Lima', city_lat: null, city_lon: null }, NOW);
    expect(located).toEqual({ weather: RAINY_COLD, lat: -12.05, failed: false });
    expect(calls.some((call) => call.url.pathname === '/v1/search')).toBe(false);
    const forecast = calls.find((call) => call.url.pathname === '/v1/forecast');
    expect(forecast?.url.searchParams.get('latitude')).toBe('-12.05');
    expect(forecast?.url.searchParams.get('longitude')).toBe('-77.04');
    const earlier = calls.find((call) => call.method === 'GET' && !call.url.searchParams.has('hour'));
    expect(earlier?.url.searchParams.get('location_key')).toBe('eq.city:lima');
    expect(earlier?.url.searchParams.get('order')).toBe('hour.desc');
    expect(earlier?.url.searchParams.get('limit')).toBe('1');
    expect(earlier?.headers.get('authorization')).toBe(`Bearer ${ENV.serviceRoleKey}`);
  });

  test('an earlier entry without readable coordinates falls back to the geocoder', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache' && call.method === 'GET') {
        return json(200, call.url.searchParams.has('hour') ? [] : [{ payload: { weather: RAINY_COLD, lat: 'x', lon: -77.04 } }]);
      }
      if (call.url.pathname === '/rest/v1/weather_cache') return new Response(null, { status: 201 });
      if (call.url.pathname === '/v1/search') return json(200, { results: [{ latitude: -12.04, longitude: -77.03 }] });
      if (call.url.pathname === '/v1/forecast') return json(200, FORECAST);
      throw new Error(`unexpected ${call.url.href}`);
    });
    const located = await getLocalWeather(ENV, fetch, { city_name: 'Lima', city_lat: null, city_lon: null }, NOW);
    expect(located).toEqual({ weather: RAINY_COLD, lat: -12.04, failed: false });
    expect(calls.some((call) => call.url.pathname === '/v1/search')).toBe(true);
  });

  test.each([
    ['answers 500', () => json(500, { message: 'boom' })],
    ['is unreachable', () => Promise.reject(new TypeError('fetch failed'))],
    ['answers something other than rows', () => json(200, {})],
  ])('a typed city whose earlier-hour read %s is geocoded as before', async (_label, earlier) => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache' && call.method === 'GET') {
        return call.url.searchParams.has('hour') ? json(200, []) : earlier();
      }
      if (call.url.pathname === '/rest/v1/weather_cache') return new Response(null, { status: 201 });
      if (call.url.pathname === '/v1/search') return json(200, { results: [{ latitude: -12.04, longitude: -77.03 }] });
      if (call.url.pathname === '/v1/forecast') return json(200, FORECAST);
      throw new Error(`unexpected ${call.url.href}`);
    });
    const located = await getLocalWeather(ENV, fetch, { city_name: 'Lima', city_lat: null, city_lon: null }, NOW);
    expect(located).toEqual({ weather: RAINY_COLD, lat: -12.04, failed: false });
    expect(calls.filter((call) => call.url.pathname === '/v1/search')).toHaveLength(1);
  });

  test('a geocode miss gives null without throwing and fetches no forecast', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache') return json(200, []);
      if (call.url.pathname === '/v1/search') return json(200, { results: [] });
      throw new Error(`unexpected ${call.url.href}`);
    });
    const answer = await getLocalWeather(ENV, fetch, { city_name: 'Nowhere', city_lat: null, city_lon: null }, NOW);
    expect(answer.weather).toBeNull();
    // A city the geocoder doesn't know won't be found an hour later either.
    expect(answer.failed).toBe(false);
    expect(calls.some((call) => call.url.pathname === '/v1/forecast')).toBe(false);
  });

  test.each([
    ['answers 504', () => json(504, {})],
    ['is unreachable or times out', () => Promise.reject(new TypeError('fetch failed'))],
  ])('a geocoder that %s gives null marked failed, with no forecast call', async (_label, geocode) => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache') return json(200, []);
      if (call.url.pathname === '/v1/search') return geocode();
      throw new Error(`unexpected ${call.url.href}`);
    });
    const answer = await getLocalWeather(ENV, fetch, { city_name: 'Lima', city_lat: null, city_lon: null }, NOW);
    expect(answer).toEqual({ weather: null, lat: null, failed: true });
    expect(calls.some((call) => call.url.pathname === '/v1/forecast')).toBe(false);
  });

  test('a cache hit is not failed', async () => {
    const { fetch } = fakeFetch(() => json(200, [{ payload: { weather: RAINY_COLD, lat: 40.42, lon: -3.7 } }]));
    expect((await getLocalWeather(ENV, fetch, MADRID, NOW)).failed).toBe(false);
  });

  test('no city gives null with no call at all', async () => {
    const { fetch, calls } = fakeFetch(() => {
      throw new Error('unexpected call');
    });
    expect(await getLocalWeather(ENV, fetch, { city_name: null, city_lat: null, city_lon: null }, NOW)).toEqual({
      weather: null,
      lat: null,
      failed: false,
    });
    expect(calls).toHaveLength(0);
  });

  test.each([
    ['the forecast answers 500', () => json(500, {})],
    ['the forecast is unreachable', () => Promise.reject(new TypeError('fetch failed'))],
    ['the forecast is malformed', () => json(200, { current: {} })],
  ])('%s → null', async (_label, forecast) => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache') return json(200, []);
      if (call.url.pathname === '/v1/forecast') return forecast();
      throw new Error(`unexpected ${call.url.href}`);
    });
    expect(await getLocalWeather(ENV, fetch, MADRID, NOW)).toEqual({ weather: null, lat: 40.4168, failed: true });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  test('a failing cache read or write still returns the fetched weather', async () => {
    const { fetch } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache') return json(500, { message: 'boom' });
      if (call.url.pathname === '/v1/forecast') return json(200, FORECAST);
      throw new Error(`unexpected ${call.url.href}`);
    });
    expect((await getLocalWeather(ENV, fetch, MADRID, NOW)).weather).toEqual(RAINY_COLD);
  });

  test('a malformed cached payload counts as a miss', async () => {
    const { fetch, calls } = fakeFetch((call) => {
      if (call.url.pathname === '/rest/v1/weather_cache') {
        return call.method === 'GET' ? json(200, [{ payload: { weather: { band: 'tropical' } } }]) : new Response(null, { status: 201 });
      }
      if (call.url.pathname === '/v1/forecast') return json(200, FORECAST);
      throw new Error(`unexpected ${call.url.href}`);
    });
    expect((await getLocalWeather(ENV, fetch, MADRID, NOW)).weather).toEqual(RAINY_COLD);
    expect(calls.some((call) => call.url.pathname === '/v1/forecast')).toBe(true);
  });
});
