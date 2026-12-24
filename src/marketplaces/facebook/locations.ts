import { isStateName, lookupUsCity, stateNameForCode } from '../us-cities.js';
import { LocationCoordinates } from '../../types.js';
import { countryForCode, countryNamed } from './countries.js';
import { LOCATION_DOC_ID, locationVariables } from './queries.js';
import { fetchGraphQL } from './transport.js';
import { Coordinates, LocationSearchData, PlaceNode } from './wire.js';

const CITY_PAGE_CACHE_MAX = 200;
const CITY_PAGE_MAX_MILES = 50;
const EARTH_RADIUS_MILES = 3958.8;
const UNITED_STATES = 'united states';

/** Facebook could not be asked where a place is; says nothing about the place itself. */
export class LocationLookupError extends Error {}

export class LocationResolver {
  private coordsCache: Map<string, LocationCoordinates> = new Map();
  private cityPageIdCache: Map<string, string> = new Map();

  async coordinates(query: string): Promise<LocationCoordinates | null> {
    const local = lookupUsCity(query);
    if (local) return local;

    try {
      return await this.firstSpellingCoordinates(query);
    } catch (error) {
      throw lookupFailed(query, error);
    }
  }

  /** The Marketplace city page for a location, only ever one near `near`. */
  async cityPageId(location: string, near: LocationCoordinates): Promise<string | null> {
    const key = asTyped(location);
    const cached = this.cityPageIdCache.get(key);
    if (cached) return cached;

    for (const candidate of lookupCandidates(location)) {
      const pageId = await nearbyCityPageId(candidate, near);
      if (pageId) {
        this.rememberCityPage(key, pageId);
        return pageId;
      }
    }
    return null;
  }

  private rememberCityPage(key: string, pageId: string): void {
    this.cityPageIdCache.set(key, pageId);
    if (this.cityPageIdCache.size > CITY_PAGE_CACHE_MAX) {
      const oldest = this.cityPageIdCache.keys().next().value;
      if (oldest !== undefined) this.cityPageIdCache.delete(oldest);
    }
  }

  /** Tries each spelling in turn and stops at the first failure: a looser
   *  spelling, like the bare city name, can land on a same-named town elsewhere. */
  private async firstSpellingCoordinates(query: string): Promise<LocationCoordinates | null> {
    const typedKey = asTyped(query);
    for (const candidate of lookupCandidates(query)) {
      const coords = await this.coordinatesFor(candidate);
      if (coords) {
        if (candidate !== typedKey) this.coordsCache.set(typedKey, coords);
        return coords;
      }
    }
    return null;
  }

  private async coordinatesFor(candidate: string): Promise<LocationCoordinates | null> {
    const cached = this.coordsCache.get(candidate);
    if (cached) return cached;

    const coords = placeCoordinates(await placesMatching(candidate));
    if (coords) this.coordsCache.set(candidate, coords);
    return coords;
  }
}

function lookupFailed(location: string, error: unknown): LocationLookupError {
  const reason = error instanceof Error ? error.message : String(error);
  return new LocationLookupError(`Couldn't look up "${location}" on Facebook: ${reason}`, { cause: error });
}

// Results are ranked by check-ins, so "phoenix" leads with a venue in South
// Africa and "sacramento" with a street in Portugal.
function placeCoordinates(places: PlaceNode[]): LocationCoordinates | null {
  const node = places.find(isCity) ?? places[0];
  if (!node?.location) return null;
  return { latitude: node.location.latitude, longitude: node.location.longitude, name: placeName(node) };
}

/** A city reads as its address ("Reykjavík, Iceland"); anything else by its kind. */
function placeName(node: PlaceNode): string {
  const name = isCity(node) ? node.single_line_address : subtitleKind(node) || node.single_line_address;
  return name ?? '';
}

// Place names repeat across states, so "montclair" alone ranks Montclair,
// California above Montclair, New Jersey. A page far from the coordinates we
// already resolved is a different town, and searching it serves its listings.
async function nearbyCityPageId(query: string, near: LocationCoordinates): Promise<string | null> {
  try {
    const nearby = (await placesMatching(query))
      .flatMap((node) => {
        const pageId = node.page?.id;
        return pageId && node.location
          ? [{ node, pageId, miles: milesBetween(near, node.location) }]
          : [];
      })
      .filter(({ miles }) => miles <= CITY_PAGE_MAX_MILES)
      .sort((a, b) => a.miles - b.miles);
    const city = nearby.find(({ node }) => isCity(node)) ?? nearby[0];
    return city?.pageId ?? null;
  } catch {
    return null;
  }
}

async function placesMatching(query: string): Promise<PlaceNode[]> {
  const response = await fetchGraphQL<LocationSearchData>(LOCATION_DOC_ID, locationVariables(query));
  const edges = response.data?.city_street_search?.street_results?.edges ?? [];
  return edges.flatMap((edge) => (edge?.node ? [edge.node] : []));
}

/**
 * Facebook's city search is literal, and a "City, ST" query does not just
 * miss — "kansas city, mo" returns Mound City, Kansas. Spelling the state
 * out is the only form that reliably lands, so it replaces the code; the
 * bare city name is a last resort because "austin" is Austin, Illinois.
 * A named country is never dropped: "bristol, uk" finds nothing, and
 * "bristol" is Bristol, Tennessee. It is tried as typed first because its
 * formal name can miss ("Hong Kong SAR China"). A two-letter code may be a
 * province instead, so only that falls back to the bare city.
 */
export function lookupCandidates(query: string): string[] {
  const typed = asTyped(query);
  const parts = typed.split(',').map((part) => part.trim());
  const city = parts[0];
  const region = parts.length > 1 ? parts[parts.length - 1] : '';
  const state = stateNameForCode(region);
  if (state) return distinct([`${city}, ${state}`, city]);
  if (isStateName(region)) return distinct([typed, city]);

  const place = parts.slice(0, -1);
  const country = countryNamed(region);
  if (country === UNITED_STATES && place.length > 1) return lookupCandidates(place.join(', '));
  if (country) return distinct([typed, ...spelledOut(place, country)]);

  const likelyCountry = countryForCode(region);
  return distinct([...(likelyCountry ? spelledOut(place, likelyCountry) : [typed]), city]);
}

function spelledOut(place: string[], country: string): string[] {
  return [[...place, country].join(', '), `${place[0]}, ${country}`];
}

function distinct(candidates: string[]): string[] {
  return [...new Set(candidates.filter(Boolean))];
}

/** A location as typed, the form both caches are keyed by. */
function asTyped(location: string): string {
  return location.toLowerCase().trim();
}

function subtitleKind(node: PlaceNode): string | undefined {
  return node.subtitle?.split(' ·')[0];
}

/** Only real places carry the bare "City" subtitle; venues and streets carry their kind. */
function isCity(node: PlaceNode): boolean {
  return subtitleKind(node) === 'City';
}

function milesBetween(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_MILES * 2 * Math.asin(Math.sqrt(h));
}
