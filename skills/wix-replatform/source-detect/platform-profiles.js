'use strict';

// What kind of site a platform builds, and whether it has a public data API, for the platforms
// where that is known. The platform list and the rules that name a platform live in
// skills/wix-replatform/source-platforms; this table only adds what the entity check reads.
//
//   serves    — 'store' (its sites sell products), 'booking' (its sites book appointments) or
//               'content' (its sites are pages and lead forms, even when they look like a store).
//   publicApi — a public read endpoint for the platform's records, or null when none is known.
//
// A platform with no entry (Wix, Squarespace, Webflow and the other general builders) builds every
// kind of site, so its name says nothing about entities.

const PLATFORM_PROFILES = Object.freeze({
  shopify: { serves: 'store', publicApi: '/products.json' },
  woocommerce: { serves: 'store', publicApi: '/wp-json/wc/store/v1/products' },
  magento: { serves: 'store', publicApi: '/graphql' },
  sfcc: { serves: 'store', publicApi: null },
  opencart: { serves: 'store', publicApi: null },
  tiendanube: { serves: 'store', publicApi: null },
  vtex: { serves: 'store', publicApi: '/api/catalog_system/pub/products/search' },
  // A store recognised by its own priced product data, not by a platform marker.
  pagedata: { serves: 'store', publicApi: null },
  // Zid's API needs the merchant's OAuth token.
  zid: { serves: 'store', publicApi: null },
  // On the clinic's own <clinic>.janeapp.com host, not on its website.
  'jane-app': { serves: 'booking', publicApi: 'https://<clinic>.janeapp.com/api/v2/treatments' },
  // Service-business funnels and lead forms; its API needs the account's key.
  gohighlevel: { serves: 'content', publicApi: null },
  // Generated web apps; no public record API.
  base44: { serves: 'content', publicApi: null },
  lovable: { serves: 'content', publicApi: null },
});

function platformProfile(platformId) {
  return Object.hasOwn(PLATFORM_PROFILES, platformId) ? PLATFORM_PROFILES[platformId] : null;
}

module.exports = { PLATFORM_PROFILES, platformProfile };
