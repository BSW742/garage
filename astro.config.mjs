import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: 'https://garage.co.nz',
  output: 'server',

  adapter: cloudflare({
    platformProxy: { enabled: true },

    // Astro's default image service is sharp, which drags detect-libc and a
    // require('fs') into the worker bundle and fails to build for workerd.
    // Nothing here uses <Image> — a page's images are plain <img> pointing at
    // URLs the agent wrote — so there is nothing to optimise.
    imageService: 'passthrough',
  }),

  // The adapter announces KV-backed sessions and asks for a SESSION binding.
  // Nothing here uses Astro.session — an agent-first site has no sessions,
  // every call carries its own credentials — so the notice is noise and no
  // binding is needed.

  // Astro's cross-origin check exists to stop a browser being tricked into
  // writing with somebody's cookie attached. There are no cookies here and no
  // sessions — every write carries its own edit_key in the body — so the check
  // guards nothing and breaks real callers. A plain
  // fetch(url, { method: 'DELETE' }) sends no Content-Type, which the check
  // reads as a form submission and answers with "Cross-site DELETE form
  // submissions are forbidden": a 403 an agent cannot act on, about a thing
  // that did not happen.
  security: { checkOrigin: false },

  server: { port: 4500 },
});
