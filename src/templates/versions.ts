/**
 * Every npm version that generated projects use, in one place.
 * `npm run check:versions` compares this list with the registry.
 */
export const npmVersions: Record<string, string> = {
  "@astrojs/check": "^0.9.12",
  "@biomejs/biome": "^2.6.12",
  "@hono/node-server": "^2.2.0",
  "@koa/router": "^16.1.0",
  "@libsql/client": "^0.18.0",
  "@nestjs/common": "^12.8.0",
  "@nestjs/core": "^12.8.0",
  "@nestjs/platform-express": "^12.8.0",
  "@preact/preset-vite": "^2.10.6",
  "@react-router/dev": "^8.5.5",
  "@react-router/node": "^8.5.5",
  "@react-router/serve": "^8.5.5",
  "@solidjs/vite-plugin": "^3.0.1",
  "@solidjs/web": "^2.0.5",
  "@sveltejs/adapter-auto": "^10.0.0",
  "@sveltejs/adapter-node": "^6.0.9",
  "@sveltejs/kit": "^3.7.1",
  "@sveltejs/vite-plugin-svelte": "^7.3.3",
  "@tailwindcss/postcss": "^4.3.5",
  "@tailwindcss/vite": "^4.3.5",
  "@tsconfig/svelte": "^5.0.9",
  "@types/express": "^5.0.6",
  "@types/koa": "^3.0.6",
  "@types/node": "^22.20.0",
  "@types/react": "^19.3.4",
  "@types/react-dom": "^19.3.0",
  "@types/yargs": "^17.0.35",
  "@vitejs/plugin-react": "^6.3.1",
  "@vitejs/plugin-vue": "^6.1.2",
  "@vue/tsconfig": "^0.9.1",
  astro: "^7.5.8",
  "better-auth": "^1.7.32",
  commander: "^15.1.0",
  "drizzle-kit": "^0.31.11",
  "drizzle-orm": "^0.45.4",
  express: "^5.3.0",
  fastify: "^5.12.10",
  "happy-dom": "^21.0.4",
  hono: "^5.0.8",
  isbot: "^5.1.36",
  koa: "^3.3.1",
  next: "^16.5.3",
  postgres: "^3.4.7",
  preact: "^11.3.0",
  react: "^19.3.1",
  "react-dom": "^19.3.1",
  "react-router": "^8.5.5",
  "reflect-metadata": "^0.2.2",
  rxjs: "^7.8.2",
  "solid-js": "^2.0.6",
  svelte: "^5.64.0",
  "svelte-check": "^4.8.2",
  tailwindcss: "^4.3.5",
  tsdown: "^0.23.13",
  tsx: "^4.23.18",
  typescript: "^7.1.2",
  vite: "^8.4.6",
  vitest: "^5.1.2",
  vue: "^3.5.49",
  "vue-tsc": "^3.4.5",
  yargs: "^18.2.1",
};

/** Vue, Svelte, Astro and Next still load the TypeScript 6 compiler API. */
export const TYPESCRIPT_6 = "typescript@^6.0.3";

/** Accepts "name" (version from the list above) or "name@range". */
export function resolveNpm(spec: string): [name: string, range: string] {
  const at = spec.lastIndexOf("@");
  if (at > 0) return [spec.slice(0, at), spec.slice(at + 1)];
  const range = npmVersions[spec];
  if (!range) throw new Error(`No version listed for the npm package "${spec}".`);
  return [spec, range];
}
