/**
 * Marketplace registry - central place to register and access all marketplace implementations
 */

import { Marketplace } from './base.js';
import { FacebookMarketplace } from './facebook/index.js';
import { EbayMarketplace } from './ebay/index.js';
import { DepopMarketplace } from './depop.js';
import { PoshmarkMarketplace } from './poshmark.js';
import { SidelineSwapMarketplace } from './sidelineswap/index.js';
import { PlayItAgainMarketplace } from './playitagain/index.js';
import { GeartradeMarketplace } from './geartrade/index.js';
import { JawaMarketplace } from './jawa/index.js';
import { OfferUpMarketplace } from './offerup.js';
import { KslMarketplace } from './ksl.js';
import { AbeBooksMarketplace } from './abebooks.js';
import { ShopifyMarketplace, storeHosts } from './shopify.js';
import { ShopMarketplace } from './shop.js';
import { ThriftBooksMarketplace } from './thriftbooks.js';
import { findChrome } from '../browser.js';

export { Marketplace, BaseMarketplace } from './base.js';
export { FacebookMarketplace } from './facebook/index.js';
export { EbayMarketplace, resizeEbayImageUrl } from './ebay/index.js';
export { DepopMarketplace } from './depop.js';
export { PoshmarkMarketplace } from './poshmark.js';
export { SidelineSwapMarketplace } from './sidelineswap/index.js';
export { PlayItAgainMarketplace } from './playitagain/index.js';
export { GeartradeMarketplace } from './geartrade/index.js';
export { JawaMarketplace } from './jawa/index.js';
export { OfferUpMarketplace } from './offerup.js';
export { KslMarketplace } from './ksl.js';
export { AbeBooksMarketplace } from './abebooks.js';
export { ShopifyMarketplace } from './shopify.js';
export { ShopMarketplace } from './shop.js';
export { ThriftBooksMarketplace } from './thriftbooks.js';

// Registry of all available marketplaces
const marketplaces: Map<string, Marketplace> = new Map();

const defaultMarketplaces: Record<string, () => Marketplace> = {
  facebook: () => new FacebookMarketplace(),
  ebay: () => new EbayMarketplace(),
  depop: () => new DepopMarketplace(),
  poshmark: () => new PoshmarkMarketplace(),
};

// Niche sources stay off unless named in MARKETPLACES, so they don't slow down every "all" search.
const optInMarketplaces: Record<string, () => Marketplace> = {
  sidelineswap: () => new SidelineSwapMarketplace(),
  playitagain: () => new PlayItAgainMarketplace(),
  geartrade: () => new GeartradeMarketplace(),
  jawa: () => new JawaMarketplace(),
  offerup: () => new OfferUpMarketplace(),
  ksl: () => new KslMarketplace(),
  abebooks: () => new AbeBooksMarketplace(),
  shopify: () => new ShopifyMarketplace(),
  shop: () => new ShopMarketplace(),
  thriftbooks: () => new ThriftBooksMarketplace(),
};

const allMarketplaces = { ...defaultMarketplaces, ...optInMarketplaces };

// Register marketplaces based on MARKETPLACES env var (comma-separated).
// If not set, the default marketplaces are enabled.
export function initializeMarketplaces(): void {
  const envList = process.env.MARKETPLACES?.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const enabled = envList ?? Object.keys(defaultMarketplaces);

  for (const name of enabled) {
    const factory = allMarketplaces[name];
    if (!factory) {
      console.error(`Unknown marketplace "${name}" in MARKETPLACES — skipping`);
      continue;
    }
    if (name === 'ebay' && (!process.env.EBAY_CLIENT_ID || !process.env.EBAY_CLIENT_SECRET)) {
      console.error('eBay marketplace enabled but EBAY_CLIENT_ID/EBAY_CLIENT_SECRET not set — skipping');
      continue;
    }
    if (name === 'depop' && !findChrome()) {
      console.error('Depop marketplace enabled but Chrome/Chromium not found — skipping');
      continue;
    }
    if (name === 'shopify' && storeHosts(process.env.SHOPIFY_STORES).length === 0) {
      console.error('Shopify marketplace enabled but SHOPIFY_STORES names no store hostnames — skipping');
      continue;
    }
    registerMarketplace(factory());
  }
}

export function registerMarketplace(marketplace: Marketplace): void {
  marketplaces.set(marketplace.name, marketplace);
}

export function getMarketplace(name: string): Marketplace | undefined {
  return marketplaces.get(name);
}

export function getAllMarketplaces(): Marketplace[] {
  return Array.from(marketplaces.values());
}

export function listMarketplaceNames(): string[] {
  return Array.from(marketplaces.keys());
}
