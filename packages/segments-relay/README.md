# Segments relay

IntroDB, where the "Skip intro" times come from, lets no website but its own read
its answers. This relay passes the lookup on for the web app
([ADR-0035](../../docs/adr/ADR-0035-relay-for-introdb.md)). `pnpm dev` doesn't need
it, and neither does the Android app.

It runs on Cloudflare Workers, or on anything else that calls
`fetch(request, env)`.

1. Deploy it, naming the address your copy of the app is served from (more than
   one: separate them with commas). Leave the address out and it refuses everyone.

   ```sh
   cd packages/segments-relay
   pnpm dlx wrangler login
   pnpm dlx wrangler deploy --var ALLOWED_ORIGINS:https://player.example
   ```

   Pass `--var` on every deploy: it isn't remembered.

2. Build the web app with the address that prints, in `packages/shell-web/.env`:

   ```sh
   VITE_SEGMENTS_URL=https://shrimpler-segments.<your-subdomain>.workers.dev
   ```

3. Turn on "Skip intro" in the app's Settings.

Logs are off in `wrangler.jsonc`, because the addresses say what is being watched.
