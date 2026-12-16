/** The parts of the JSON embedded in Jawa's pages this adapter reads. Every field is optional because the data is undocumented. */

export interface Product {
  id?: number | string;
  name?: string;
  /** Asking price in cents. */
  price?: number;
  /** Price in cents before a reduction; equal to `price` when there was none. */
  original_price?: number;
  condition?: string;
  description?: string;
  url?: string;
  is_sold_out?: boolean;
  published_at?: string;
  images?: { ids?: string[] };
  user?: { store_name?: string; displayed_name?: string };
  regional_shipping_rates?: Record<string, { price?: number | null; enabled?: boolean } | null> | null;
  specs?: Record<string, unknown> | null;
}

export interface SearchData {
  products?: Product[];
  total?: number;
}

interface Query {
  queryKey?: unknown[];
  state?: { data?: unknown };
}

const NEXT_DATA = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s;

/** The data of the page's query named `key`; Jawa's pages carry what they render as dehydrated queries. */
export function pageData<T extends object>(html: string, key: string): T | undefined {
  const json = html.match(NEXT_DATA)?.[1];
  if (!json) return undefined;
  let queries: unknown;
  try {
    queries = JSON.parse(json)?.props?.pageProps?.dehydratedState?.queries;
  } catch {
    return undefined;
  }
  if (!Array.isArray(queries)) return undefined;
  const data = (queries as Query[]).find((query) => query?.queryKey?.[0] === key)?.state?.data;
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as T) : undefined;
}
