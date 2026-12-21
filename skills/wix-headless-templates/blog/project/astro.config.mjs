import cacheWix from "@wix/astro-wix-hosting-adapter/cache";
import tailwindcss from "@tailwindcss/vite";
// @ts-check
import { defineConfig } from 'astro/config';
import wix from "@wix/astro";
import wixPages from "@wix/astro-pages";

import react from "@astrojs/react";
import wixHostingAdapter from "@wix/astro-wix-hosting-adapter";

// https://astro.build/config
export default defineConfig({
  cache: { provider: cacheWix() },
  routeRules: {
    "/": {"maxAge":3600},
    "/blog": {"maxAge":3600},
    "/blog/[...slug]": {"maxAge":3600},
    "/blog/tag/[slug]": {"maxAge":3600},
    "/blog/category/[slug]": {"maxAge":3600},
  },
  vite: { plugins: [tailwindcss()] },
  // Item pages (dynamic routes that export `wixMetadata` with an `appDefId`) render their own
  // <SEO.Tags>, so Wix does not inject the static-page SEO tags on them a second time.
  integrations: [wix({ htmlEmbeds: { skipStaticSeoTagsOnItemPages: true } }), wixPages(), react()],
  security: { checkOrigin: false },
  adapter: wixHostingAdapter(),

  image: {
    domains: ["static.wixstatic.com"],
  },

  output: "server",
});