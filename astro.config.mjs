import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

// Only the SEO hub is indexable right now; every other /services/ page is
// noindex (see `noIndex` flags in src/data/site.ts + services/index.astro),
// so it is deliberately kept out of the sitemap to avoid a noindex/sitemap
// conflict in Search Console.
const allowedServicePaths = new Set(["/services/seo/"]);
// Other noindex pages, also kept out of the sitemap.
const excludedPaths = new Set(["/contact/thanks/"]);

export default defineConfig({
  site: "https://heygenyl.com",
  output: "static",
  trailingSlash: "always",
  // Astro 7 changed the default to "jsx", which drops the space between text
  // and an inline tag on the next line (the footer statement rendered
  // "andclarity over jargon"). `true` keeps the Astro 6 whitespace handling.
  compressHTML: true,
  // Legacy service URLs → new /services/seo/ + /services/web-design/ structure.
  // Production 301s are enforced by public/.htaccess; these keep dev/preview in sync.
  redirects: {
    "/services/seo-specialist/": "/services/seo/",
    "/services/local-seo/": "/services/seo/local-seo/",
    "/services/wordpress-seo-expert/": "/services/seo/wordpress-seo/",
  },
  build: {
    inlineStylesheets: "never",
  },
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => {
        const path = page.startsWith("http")
          ? new URL(page).pathname
          : page;
        if (path.startsWith("/services/")) {
          return allowedServicePaths.has(path);
        }
        return !excludedPaths.has(path);
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    css: {
      transformer: "lightningcss",
    },
    build: {
      cssMinify: "lightningcss",
      target: "es2022",
      rollupOptions: {
        output: {
          assetFileNames: (info) => {
            const raw = (info.names?.[0] ?? "asset").replace(/@/g, "_");
            const name = raw.replace(/\.[^.]+$/, "");
            return `_astro/${name}.[hash][extname]`;
          },
        },
      },
    },
  },
});
