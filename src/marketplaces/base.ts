/**
 * Base interface for all marketplace implementations
 */

import { SearchParams, SearchResult, LocationCoordinates } from '../types.js';

/** Sites that turn away a client with no name accept one that says plainly what it is, as name/version. */
export const CLIENT_USER_AGENT = 'secondhand-mcp/0.8';

const BACKOFF_CAP_MS = 60_000;
/** A longer backoff than this fails the request instead of holding it, so a search answers rather than hangs. */
const LONGEST_WAIT_MS = 5000;
const nextTurn = new Map<string, Promise<void>>();
const backedOff = new Map<string, { delay: number; until: number }>();

/** A pacing setting in milliseconds: one second unless the variable holds a number, and 0 turns that pacing off. */
function pace(variable: 'REQUEST_GAP_MS' | 'REQUEST_BACKOFF_MS'): number {
  const setting = Number(process.env[variable]);
  return process.env[variable] && setting >= 0 ? setting : 1000;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * This request's turn for its host, or nothing when it may go out at once.
 *
 * Requests to one host start at least REQUEST_GAP_MS apart, so a run of searches does not look like a burst.
 * If the host throttles anyway (see noteReply), the turn also waits out that backoff, and a backoff longer
 * than five seconds throws instead. Hosts do not wait on each other.
 */
export function politeTurn(url: string | URL): Promise<void> | undefined {
  const host = new URL(url).hostname;
  const backoff = () => (backedOff.get(host)?.until ?? 0) - Date.now();
  if (backoff() > LONGEST_WAIT_MS) throw new Error(`${host} is limiting requests from this client; try again in ${Math.ceil(backoff() / 1000)} seconds`);

  const gap = pace('REQUEST_GAP_MS');
  if (gap === 0 && backoff() <= 0) return undefined;
  // ponytail: one fixed gap for every host in this process; give a site its own gap if one needs a different pace.
  const queued = gap > 0 ? (nextTurn.get(host) ?? Promise.resolve()) : Promise.resolve();
  const turn = queued.then(() => (backoff() > 0 ? sleep(backoff()) : undefined));
  if (gap > 0) nextTurn.set(host, turn.then(() => sleep(gap)));
  return turn;
}

/**
 * Records how a host answered. A throttled reply makes later requests to that host wait, starting at
 * REQUEST_BACKOFF_MS and doubling with each throttled reply in a row up to a minute, or for as long as
 * the host's Retry-After asks. Any other reply clears the wait.
 */
export function noteReply(url: string | URL, throttled: boolean, retryAfterSeconds = 0): void {
  const host = new URL(url).hostname;
  const base = pace('REQUEST_BACKOFF_MS');
  if (!throttled || base === 0) {
    backedOff.delete(host);
    return;
  }
  // ponytail: no jitter, since this is one client per process; add it if many servers share an address.
  const delay = Math.min(Math.max(base, (backedOff.get(host)?.delay ?? 0) * 2), BACKOFF_CAP_MS);
  backedOff.set(host, { delay, until: Date.now() + Math.max(delay, retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : 0) });
}

/** `fetch`, once it is this request's turn for its host; 429 and 503 replies start or lengthen that host's backoff. */
export function politeFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  let turn: Promise<void> | undefined;
  try {
    turn = politeTurn(url);
  } catch (refused) {
    return Promise.reject(refused);
  }
  return (turn ? turn.then(() => fetch(url, init)) : fetch(url, init)).then((response) => {
    noteReply(url, response.status === 429 || response.status === 503, Number(response.headers?.get('retry-after')));
    return response;
  });
}

export interface Marketplace {
  /** Unique identifier for this marketplace */
  readonly name: string;
  
  /** Human-readable display name */
  readonly displayName: string;
  
  /** Whether this marketplace requires authentication */
  readonly requiresAuth: boolean;
  
  /** Search for listings */
  search(params: SearchParams): Promise<SearchResult>;
  
  /** Get location coordinates for a city/area (if supported) */
  getLocation?(query: string): Promise<LocationCoordinates | null>;
  
  /** Check if the marketplace is accessible */
  healthCheck(): Promise<boolean>;
}

// A three-letter code or a symbol, whichever prefixes the amount. Matching any
// code rather than a list means a marketplace in a currency we have not seen
// still reports it correctly instead of silently claiming dollars.
const PRICE_PATTERN = /(?:([A-Z]{3})(?=\s*\d)|([£€$]))?\s*(\d[\d.,]*)/;

/**
 * Rightmost separator wins when both appear ("1,234.56", "1.234,56"). With only
 * one kind, three-digit runs mean grouping ("1,234,567") and anything else is a
 * decimal ("89,00").
 */
function parseAmount(raw: string): number {
  const digits = raw.replace(/[.,]+$/, '');
  const sepIndex = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'));
  if (sepIndex === -1) return parseFloat(digits);

  const separator = digits[sepIndex];
  const plain = digits.replace(/[.,]/g, '');

  if (!digits.includes(separator === ',' ? '.' : ',')) {
    const parts = digits.split(separator);
    const grouped = parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3;
    if (grouped) return parseFloat(plain);
  }

  const decimals = digits.length - sepIndex - 1;
  return parseFloat(`${plain.slice(0, plain.length - decimals)}.${plain.slice(plain.length - decimals)}`);
}

export function parsePrice(priceStr: string): { numeric: number; currency: string } | null {
  const match = priceStr.match(PRICE_PATTERN);
  if (!match) return null;

  const currency = match[1] ?? match[2] ?? '$';
  const numeric = parseAmount(match[3]);

  return Number.isNaN(numeric) ? null : { numeric, currency };
}

export abstract class BaseMarketplace implements Marketplace {
  abstract readonly name: string;
  abstract readonly displayName: string;
  abstract readonly requiresAuth: boolean;
  
  abstract search(params: SearchParams): Promise<SearchResult>;
  
  async healthCheck(): Promise<boolean> {
    return true;
  }
  
  protected parsePrice(priceStr: string): { numeric: number; currency: string } | null {
    return parsePrice(priceStr);
  }

  protected createError(message: string): SearchResult {
    return {
      marketplace: this.name,
      success: false,
      listings: [],
      error: message
    };
  }
}
