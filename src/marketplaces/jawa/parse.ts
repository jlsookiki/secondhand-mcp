import { Listing, ListingDetails } from '../../types.js';
import { Product } from './wire.js';

const SITE = 'https://www.jawa.gg';
const LISTING_ID = /^[1-9]\d*$/;
const PRODUCT_PATH = /^\/product\/([1-9]\d*)(?:\/|$)/;
const CENTS = 100;
const CONTIGUOUS_US = 'US-CONUS';

const CONDITION_NAMES: Record<string, string> = {
  bnib: 'Brand New in Box',
  bnob: 'New Open Box',
  used: 'Used, Like New',
  'used-good': 'Used, Good',
  'as-is': 'As-Is / For Parts',
  manufacturer_refurbished: 'Manufacturer Refurbished',
};

export function listingIdFrom(input: string): string | undefined {
  if (LISTING_ID.test(input)) return input;
  const url = URL.canParse(input) ? new URL(input) : undefined;
  if (url?.hostname !== 'www.jawa.gg' && url?.hostname !== 'jawa.gg') return undefined;
  return url.pathname.match(PRODUCT_PATH)?.[1];
}

export function productId(product: Product): string | undefined {
  const id = String(product.id ?? '');
  return LISTING_ID.test(id) ? id : undefined;
}

export function summaryListing(product: Product): Listing | undefined {
  const id = productId(product);
  const title = product.name?.trim();
  if (!id || !title) return undefined;

  const price = dollars(product.price);
  const shipping = shippingCost(product);
  return {
    id,
    title: product.is_sold_out ? `${title} [Sold]` : title,
    price: price === undefined ? 'Price not listed' : usd(price),
    ...(price !== undefined && { priceNumeric: price, currency: 'USD' }),
    url: listingUrl(product, id),
    images: photos(product).slice(0, 1),
    seller: seller(product),
    condition: conditionName(product),
    ...(shipping !== undefined && { shipping: shippingText(shipping) }),
    ...(price !== undefined && shipping !== undefined && { total: usd(price + shipping) }),
    marketplace: 'jawa',
    scrapedAt: new Date().toISOString(),
  };
}

export function productDetails(product: Product, id: string): ListingDetails {
  const price = dollars(product.price);
  const original = dollars(product.original_price);
  const shipping = shippingCost(product);
  const description = [product.description?.trim(), specLines(product).join('\n')].filter(Boolean).join('\n\n');
  return {
    id,
    url: listingUrl(product, id),
    title: product.name?.trim(),
    ...(price !== undefined && { price: usd(price), priceNumeric: price }),
    ...(price !== undefined && original !== undefined && original > price && { originalPrice: usd(original) }),
    condition: conditionName(product),
    ...(product.published_at && !Number.isNaN(Date.parse(product.published_at)) && { listedAt: product.published_at }),
    availability: product.is_sold_out ? 'sold' : 'available',
    images: photos(product),
    seller: seller(product),
    isShippingOffered: true,
    ...(shipping !== undefined && { shipping: shippingText(shipping) }),
    ...(description && { description }),
  };
}

function dollars(cents: number | null | undefined): number | undefined {
  return typeof cents === 'number' && Number.isFinite(cents) && cents >= 0 ? cents / CENTS : undefined;
}

function usd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/** The seller's flat rate to the contiguous US. Listings Jawa ships itself carry no rate; theirs is worked out at checkout. */
function shippingCost(product: Product): number | undefined {
  const rate = product.regional_shipping_rates?.[CONTIGUOUS_US];
  return rate?.enabled ? dollars(rate.price) : undefined;
}

function shippingText(cost: number): string {
  return cost === 0 ? 'Free' : usd(cost);
}

function conditionName(product: Product): string | undefined {
  return product.condition ? (CONDITION_NAMES[product.condition] ?? product.condition) : undefined;
}

function seller(product: Product): string | undefined {
  return product.user?.store_name || product.user?.displayed_name || undefined;
}

function listingUrl(product: Product, id: string): string {
  const path = product.url;
  return path && listingIdFrom(`${SITE}${path}`) === id ? `${SITE}${path}` : `${SITE}/product/${id}`;
}

function photos(product: Product): string[] {
  const ids = Array.isArray(product.images?.ids) ? product.images.ids : [];
  return ids.filter((id) => typeof id === 'string' && /^[\w-]+$/.test(id)).map((id) => `${SITE}/images/${id}/public`);
}

function specLines(product: Product): string[] {
  return Object.entries(product.specs ?? {})
    .filter(([, value]) => typeof value === 'string' && value !== '')
    .map(([name, value]) => `${name}: ${value}`);
}
