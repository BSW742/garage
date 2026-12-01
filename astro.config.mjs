import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: 'https://garage.co.nz',
  output: 'server',

  adapter: cloudflare({
    platformProxy: { enabled: true },

    // Astro's default image service is sharp, which drags detect-libc and a
    // require('fs') into the worker bundle and fails to build for workerd.
    // Nothing here uses <Image> — listing photos are plain <img> pointing at
    // URLs the seller gave us — so there is nothing to optimise.
    imageService: 'passthrough',
  }),

  // The adapter announces KV-backed sessions and asks for a SESSION binding.
  // Nothing here uses Astro.session — an agent-first site has no sessions,
  // every call carries its own credentials — so the notice is noise and no
  // binding is needed.

  server: { port: 4500 },
});
