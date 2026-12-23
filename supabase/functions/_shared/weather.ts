// Open-Meteo: its URLs, response parsing, the weather bands and the location cache key, then today's
// weather through `weather_cache`. Every fetch takes `fetchFn`, so its tests never reach the real service.

import type { ProfileRow } from './closetData.ts';
import type { GeocodingEnv, ServiceEnv, WeatherEnv } from './env.ts';
import { isRecord, numberOrNull, oneOf } from './guards.ts';
import { fetchJson } from './http.ts';
import { restRows, serviceHeaders, upsert } from './rest.ts';

type FetchFn = typeof fetch;

export type WeatherBand = 'cold' | 'cool' | 'mild' | 'hot';

export type WeatherCondition = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm';

export type WeatherSummary = {
  tempC: number;
  condition: WeatherCondition;
  band: WeatherBand;
  rain: boolean;
};

/** The forecast request for today's current conditions and daily range (see docs/ai.md). */
export function forecastUrl(base: string, lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '1',
  });
  return `${base}?${params.toString()}`;
}

/** How many days Open-Meteo forecasts, today included: its `forecast_days` maximum. */
export const FORECAST_DAYS = 16;

/** The daily forecast request for a trip: each day's range, rain chance and weather code. */
export function dailyForecastUrl(base: string, lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS),
  });
  return `${base}?${params.toString()}`;
}

/** The geocoding request for a free-text city name, taking the single best match (names in `language`). */
export function geocodeUrl(base: string, name: string, language?: string): string {
  const params = new URLSearchParams({ name, count: '1', format: 'json', ...(language === undefined ? {} : { language }) });
  return `${base}?${params.toString()}`;
}

function firstNumber(value: unknown): number | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const first: unknown = value[0];
  return typeof first === 'number' ? first : null;
}

/** Daily mean of `(max + min) / 2`: below 12 cold, below 18 cool, below 24 mild, otherwise hot. */
export function bandOf(maxC: number, minC: number): WeatherBand {
  const mean = (maxC + minC) / 2;
  if (mean < 12) return 'cold';
  if (mean < 18) return 'cool';
  if (mean < 24) return 'mild';
  return 'hot';
}

/** WMO weather-code buckets (open-meteo.com/en/docs). */
export function conditionOf(code: number): WeatherCondition {
  if (code <= 1) return 'clear';
  if (code <= 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return 'snow';
  if (code >= 95 && code <= 99) return 'storm';
  return 'clear';
}

/** `null` if any needed field is missing or mistyped; never throws (an untrusted response). */
export function parseForecast(body: unknown): WeatherSummary | null {
  if (!isRecord(body)) return null;

  const current = body.current;
  if (!isRecord(current)) return null;
  const tempC = current.temperature_2m;
  const weatherCode = current.weather_code;
  if (typeof tempC !== 'number' || typeof weatherCode !== 'number') return null;

  const daily = body.daily;
  if (!isRecord(daily)) return null;
  const maxC = firstNumber(daily.temperature_2m_max);
  const minC = firstNumber(daily.temperature_2m_min);
  const precipitationProbability = firstNumber(daily.precipitation_probability_max);
  if (maxC === null || minC === null || precipitationProbability === null) return null;

  const condition = conditionOf(weatherCode);
  const rain = precipitationProbability >= 50 || condition === 'rain' || condition === 'storm';

  return { tempC, condition, band: bandOf(maxC, minC), rain };
}

/**
 * Each forecast day (`YYYY-MM-DD`, the place's own calendar) to its summary, the high as `tempC`;
 * a day with any value missing is left out. `null` when the body isn't a daily forecast.
 */
export function parseDailyForecast(body: unknown): Map<string, WeatherSummary> | null {
  if (!isRecord(body) || !isRecord(body.daily)) return null;
  const { time, temperature_2m_max: highs, temperature_2m_min: lows, precipitation_probability_max: rains, weather_code: codes } =
    body.daily;
  if (!Array.isArray(time) || !Array.isArray(highs) || !Array.isArray(lows) || !Array.isArray(rains) || !Array.isArray(codes)) {
    return null;
  }
  const days = new Map<string, WeatherSummary>();
  const at = (values: unknown[], index: number): unknown => values.at(index);
  (time as unknown[]).forEach((date, index) => {
    const maxC = at(highs as unknown[], index);
    const minC = at(lows as unknown[], index);
    const rainChance = at(rains as unknown[], index);
    const code = at(codes as unknown[], index);
    if (typeof date !== 'string' || typeof maxC !== 'number' || typeof minC !== 'number') return;
    if (typeof rainChance !== 'number' || typeof code !== 'number') return;
    const condition = conditionOf(code);
    const rain = rainChance >= 50 || condition === 'rain' || condition === 'storm';
    days.set(date, { tempC: maxC, condition, band: bandOf(maxC, minC), rain });
  });
  return days;
}

/** The first geocoding result with its display name and country, or `null` when there is none. */
export function parsePlace(body: unknown): { lat: number; lon: number; name: string; country: string | null } | null {
  const coords = parseGeocode(body);
  if (coords === null || !isRecord(body) || !Array.isArray(body.results)) return null;
  const first: unknown = body.results[0];
  if (!isRecord(first) || typeof first.name !== 'string') return null;
  return { ...coords, name: first.name, country: typeof first.country === 'string' ? first.country : null };
}

/** Maps a geocoding response body to the first result's coordinates, or `null` if there is none. */
export function parseGeocode(body: unknown): { lat: number; lon: number } | null {
  if (!isRecord(body)) return null;
  const results = body.results;
  if (!Array.isArray(results) || results.length === 0) return null;
  const first: unknown = results[0];
  if (!isRecord(first)) return null;
  const lat = first.latitude;
  const lon = first.longitude;
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  return { lat, lon };
}

/** Coordinates (rounded to ~1 km) when known, else a normalized name, else `null`. */
export function locationKey(city: { name: string | null; lat: number | null; lon: number | null }): string | null {
  if (city.lat !== null && city.lon !== null) {
    return `${city.lat.toFixed(2)},${city.lon.toFixed(2)}`;
  }
  const trimmed = city.name?.trim();
  if (trimmed) {
    return `city:${trimmed.toLowerCase()}`;
  }
  return null;
}

// --- Today's weather, cached per location and UTC hour ---------------------------------------

export const WEATHER_TIMEOUT_MS = 5_000;

export type WeatherProfile = Pick<ProfileRow, 'city_name' | 'city_lat' | 'city_lon'>;

const WEATHER_CONDITIONS = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'storm'] as const satisfies readonly WeatherCondition[];
const WEATHER_BANDS = ['cold', 'cool', 'mild', 'hot'] as const satisfies readonly WeatherBand[];

/** The top of `now`'s UTC hour, as the ISO string the `weather_cache.hour` key is matched with. */
function utcHour(now: Date): string {
  const hour = new Date(now.getTime());
  hour.setUTCMinutes(0, 0, 0);
  return hour.toISOString();
}

/** A stored `WeatherSummary` (picked field by field), or null when `value` isn't one. */
export function weatherSummaryFrom(value: unknown): WeatherSummary | null {
  if (!isRecord(value)) return null;
  const { tempC, condition, band, rain } = value;
  const knownCondition = oneOf(WEATHER_CONDITIONS, condition);
  const knownBand = oneOf(WEATHER_BANDS, band);
  if (typeof tempC !== 'number' || !Number.isFinite(tempC) || knownCondition === null || knownBand === null || typeof rain !== 'boolean') {
    return null;
  }
  return { tempC, condition: knownCondition, band: knownBand, rain };
}

/** A `weather_cache.payload` (`{ weather, lat, lon }`), or null when it isn't one. */
function cachedWeatherFrom(payload: unknown): { weather: WeatherSummary; lat: number } | null {
  if (!isRecord(payload)) return null;
  const weather = weatherSummaryFrom(payload.weather);
  const lat = numberOrNull(payload.lat);
  return weather === null || lat === null ? null : { weather, lat };
}

async function readWeatherCache(
  env: ServiceEnv,
  fetchFn: FetchFn,
  key: string,
  hour: string,
): Promise<{ weather: WeatherSummary; lat: number } | null> {
  try {
    const rows = await restRows(
      fetchFn,
      `${env.supabaseUrl}/rest/v1/weather_cache?select=payload&location_key=eq.${encodeURIComponent(key)}&hour=eq.${encodeURIComponent(hour)}`,
      serviceHeaders(env),
    );
    const [row] = rows;
    return isRecord(row) ? cachedWeatherFrom(row.payload) : null;
  } catch {
    return null;
  }
}

/**
 * The coordinates the newest cached hour for `key` was fetched with (rows live 2 days), or null
 * when there is none, it's unreadable or the read fails.
 */
async function readCachedCoords(env: ServiceEnv, fetchFn: FetchFn, key: string): Promise<{ lat: number; lon: number } | null> {
  try {
    const rows = await restRows(
      fetchFn,
      `${env.supabaseUrl}/rest/v1/weather_cache?select=payload&location_key=eq.${encodeURIComponent(key)}&order=hour.desc&limit=1`,
      serviceHeaders(env),
    );
    const [row] = rows;
    if (!isRecord(row) || !isRecord(row.payload)) return null;
    const lat = numberOrNull(row.payload.lat);
    const lon = numberOrNull(row.payload.lon);
    return lat === null || lon === null ? null : { lat, lon };
  } catch {
    return null;
  }
}

/**
 * A typed city's latitude: from its newest cached weather hour when that holds the coordinates, so a
 * slow geocoder can't drop the season, else Open-Meteo's geocoding; null when neither answers.
 */
export async function geocodedLatitude(env: ServiceEnv & GeocodingEnv, fetchFn: FetchFn, cityName: string): Promise<number | null> {
  const key = locationKey({ name: cityName, lat: null, lon: null });
  const cached = key === null ? null : await readCachedCoords(env, fetchFn, key);
  if (cached !== null) return cached.lat;
  try {
    const body = await fetchJson(fetchFn, geocodeUrl(`${env.geocodingUrl}/v1/search`, cityName.trim()), {}, WEATHER_TIMEOUT_MS);
    return parseGeocode(body)?.lat ?? null;
  } catch {
    return null;
  }
}

export type Place = { lat: number; lon: number; name: string; country: string | null };

/**
 * A typed city's best match with its name in `language`: `not_found` when the geocoder answers with
 * no result, `failed` on an error status, a network error or the timeout.
 */
export async function geocodePlace(
  env: GeocodingEnv,
  fetchFn: FetchFn,
  cityName: string,
  language: string,
): Promise<Place | 'not_found' | 'failed'> {
  const body = await fetchJson(fetchFn, geocodeUrl(`${env.geocodingUrl}/v1/search`, cityName.trim(), language), {}, WEATHER_TIMEOUT_MS);
  if (body === null) return 'failed';
  return parsePlace(body) ?? 'not_found';
}

/**
 * Today's weather plus the season's latitude (the profile's, else geocoded), via `weather_cache`
 * for the UTC hour (a failed cache write still returns the weather). No city, no geocode or any
 * Open-Meteo failure gives `weather: null`, never a throw; `failed` says a call errored, timed out
 * or answered unreadably (worth retrying soon), not that the city is unknown or unset.
 */
export async function getLocalWeather(
  env: ServiceEnv & WeatherEnv,
  fetchFn: FetchFn,
  profile: WeatherProfile,
  now: Date = new Date(),
): Promise<{ weather: WeatherSummary | null; lat: number | null; failed: boolean }> {
  let lat = profile.city_lat;
  const key = locationKey({ name: profile.city_name, lat: profile.city_lat, lon: profile.city_lon });
  if (key === null) return { weather: null, lat, failed: false };
  try {
    const hour = utcHour(now);
    const cached = await readWeatherCache(env, fetchFn, key, hour);
    if (cached !== null) return { weather: cached.weather, lat: lat ?? cached.lat, failed: false };

    let coords = profile.city_lat !== null && profile.city_lon !== null ? { lat: profile.city_lat, lon: profile.city_lon } : null;
    // A typed city's coordinates don't move: an earlier hour's entry spares the geocoder and its timeout.
    if (coords === null && profile.city_name !== null) coords = await readCachedCoords(env, fetchFn, key);
    if (coords === null && profile.city_name !== null) {
      const body = await fetchJson(
        fetchFn,
        geocodeUrl(`${env.geocodingUrl}/v1/search`, profile.city_name.trim()),
        {},
        WEATHER_TIMEOUT_MS,
      );
      if (body === null) return { weather: null, lat, failed: true };
      coords = parseGeocode(body);
    }
    if (coords === null) return { weather: null, lat, failed: false };
    lat = coords.lat;

    const forecast = await fetchJson(
      fetchFn,
      forecastUrl(`${env.openMeteoUrl}/v1/forecast`, coords.lat, coords.lon),
      {},
      WEATHER_TIMEOUT_MS,
    );
    const weather = parseForecast(forecast);
    if (weather === null) return { weather: null, lat, failed: true };

    await upsert(env, fetchFn, 'weather_cache', {
      location_key: key,
      hour,
      payload: { weather, lat: coords.lat, lon: coords.lon },
    });
    return { weather, lat, failed: false };
  } catch {
    return { weather: null, lat, failed: true };
  }
}
