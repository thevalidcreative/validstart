import type { Template } from "../core/types.js";
import { escapeMarkup, json } from "./shared.js";
import { TYPESCRIPT_6 } from "./versions.js";
import { baseCss, favicon, tailwindCss } from "./vite.js";

const greeting = (
  t: (text: string) => string,
) => `export function greet(name${t(": string")})${t(": string")} {
  return \`Hello, \${name.trim() || "world"}!\`;
}
`;

const greetingTest = `import { expect, test } from "vitest";
import { greet } from "./greet";

test("greets by name", () => {
  expect(greet("Ada")).toBe("Hello, Ada!");
});

test("falls back when the name is blank", () => {
  expect(greet("  ")).toBe("Hello, world!");
});
`;

const next: Template = {
  id: "next",
  label: "Next.js",
  hint: "React framework, App Router",
  type: "fullstack",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint", "tailwind", "sqlite", "postgres", "auth", "docker"],
  build(ctx, draft) {
    const { pkg, files } = draft;
    pkg.dependencies.push("next", "react", "react-dom");
    pkg.scripts.dev = "next dev";
    pkg.scripts.build = "next build";
    pkg.scripts.start = "next start";
    draft.gitignore.push(".next/", "out/", "next-env.d.ts", "*.tsbuildinfo");
    draft.url = "http://localhost:3000";

    const paths = { "@/*": ["./src/*"] };
    if (ctx.ts) {
      pkg.devDependencies.push(TYPESCRIPT_6, "@types/node", "@types/react", "@types/react-dom");
      pkg.scripts.typecheck = "next typegen && tsc --noEmit";
      files["tsconfig.json"] = json({
        compilerOptions: {
          target: "ES2022",
          lib: ["dom", "dom.iterable", "esnext"],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "react-jsx",
          incremental: true,
          plugins: [{ name: "next" }],
          paths,
        },
        include: [
          "next-env.d.ts",
          "**/*.ts",
          "**/*.tsx",
          ".next/types/**/*.ts",
          ".next/dev/types/**/*.ts",
          "**/*.mts",
        ],
        exclude: ["node_modules"],
      });
    } else {
      files["jsconfig.json"] = json({ compilerOptions: { paths } });
    }

    const options = [
      ...(ctx.has("docker") ? ['output: "standalone"'] : []),
      ...(ctx.has("sqlite") ? ['serverExternalPackages: ["@libsql/client"]'] : []),
    ];
    const body = options.length ? `{\n${options.map((o) => `  ${o},\n`).join("")}}` : "{}";
    files[ctx.ts ? "next.config.ts" : "next.config.mjs"] = ctx.ts
      ? `import type { NextConfig } from "next";

const nextConfig: NextConfig = ${body};

export default nextConfig;
`
      : `/** @type {import("next").NextConfig} */
const nextConfig = ${body};

export default nextConfig;
`;

    if (ctx.has("tailwind")) {
      files["postcss.config.mjs"] = `export default {
  plugins: { "@tailwindcss/postcss": {} },
};
`;
    }
    files["src/app/globals.css"] = ctx.has("tailwind") ? tailwindCss : baseCss;
    files["src/app/icon.svg"] = favicon;
    files[`src/app/layout.${ctx.extx}`] =
      `${ctx.t('import type { Metadata } from "next";\nimport type { ReactNode } from "react";\n')}import "./globals.css";

export const metadata${ctx.t(": Metadata")} = {
  title: ${JSON.stringify(ctx.names.display)},
  description: "Created with ValidStart",
};

export default function RootLayout({ children }${ctx.t(": { children: ReactNode }")}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;
    files[`src/app/page.${ctx.extx}`] = `import Counter from "@/components/counter";

export default function Home() {
  return (
    <main>
      <h1>${escapeMarkup(ctx.names.display)}</h1>
      <p>
        Edit <code>src/app/page.${ctx.extx}</code> and save to see your change.
      </p>
      <Counter />
    </main>
  );
}
`;
    files[`src/components/counter.${ctx.extx}`] = `"use client";

import { useState } from "react";

export default function Counter() {
  const [count, setCount] = useState(0);

  return (
    <button type="button" onClick={() => setCount((value) => value + 1)}>
      Count: {count}
    </button>
  );
}
`;
    files[`src/app/api/health/route.${ctx.ext}`] = `export function GET() {
  return Response.json({ status: "ok" });
}
`;
    if (ctx.has("testing")) {
      files[`src/lib/greet.${ctx.ext}`] = greeting(ctx.t);
      files[`src/lib/greet.test.${ctx.ext}`] = greetingTest;
    }
    if (ctx.has("sqlite") || ctx.has("postgres")) {
      files[`src/app/api/notes/route.${ctx.ext}`] =
        `import { addNote, listNotes, parseTitle } from "@/db/notes";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await listNotes());
}

export async function POST(request${ctx.t(": Request")}) {
  const title = parseTitle(await request.json().catch(() => null));
  if (!title) return Response.json({ error: "title is required" }, { status: 400 });
  return Response.json(await addNote(title), { status: 201 });
}
`;
    }
    if (ctx.has("auth")) {
      files[`src/app/api/auth/[...all]/route.${ctx.ext}`] =
        `import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/auth";

export const { GET, POST } = toNextJsHandler(auth);
`;
      files[`src/app/api/me/route.${ctx.ext}`] = `import { auth } from "@/auth";

export async function GET(request${ctx.t(": Request")}) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return Response.json({ error: "not signed in" }, { status: 401 });
  return Response.json(session.user);
}
`;
    }
    draft.layout["src/app/"] = "pages and API routes";
    draft.layout["src/components/"] = "React components";
  },
};

const reactRouter: Template = {
  id: "react-router",
  label: "React Router",
  hint: "framework mode, the successor to Remix",
  type: "fullstack",
  runtime: "node",
  languages: ["typescript"],
  addons: ["testing", "lint", "tailwind", "docker"],
  build(ctx, draft) {
    const { pkg, files } = draft;
    pkg.dependencies.push(
      "react",
      "react-dom",
      "react-router",
      "@react-router/node",
      "@react-router/serve",
      "isbot",
    );
    pkg.devDependencies.push(
      "@react-router/dev",
      "vite",
      "typescript",
      "@types/node",
      "@types/react",
      "@types/react-dom",
    );
    Object.assign(pkg.scripts, {
      dev: "react-router dev",
      build: "react-router build",
      start: "react-router-serve ./build/server/index.js",
      typecheck: "react-router typegen && tsc",
    });
    draft.gitignore.push("build/", ".react-router/");
    draft.url = "http://localhost:5173";

    const tailwind = ctx.has("tailwind");
    files["vite.config.ts"] = `import { reactRouter } from "@react-router/dev/vite";
${tailwind ? 'import tailwindcss from "@tailwindcss/vite";\n' : ""}import { defineConfig } from "vite";

export default defineConfig({
  plugins: [${tailwind ? "tailwindcss(), " : ""}reactRouter()],
  resolve: { tsconfigPaths: true },
});
`;
    if (ctx.has("testing")) {
      files["vitest.config.ts"] = `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["app/**/*.test.{ts,tsx}"] },
});
`;
      files["app/lib/greet.ts"] = greeting(ctx.t);
      files["app/lib/greet.test.ts"] = greetingTest;
    }
    files["react-router.config.ts"] = `import type { Config } from "@react-router/dev/config";

export default {
  // Set this to false for a single-page app without a server.
  ssr: true,
} satisfies Config;
`;
    files["tsconfig.json"] = json({
      include: ["**/*", ".react-router/types/**/*"],
      compilerOptions: {
        lib: ["DOM", "DOM.Iterable", "ES2023"],
        types: ["node", "vite/client"],
        target: "ES2023",
        module: "ESNext",
        moduleResolution: "bundler",
        jsx: "react-jsx",
        rootDirs: [".", "./.react-router/types"],
        paths: { "~/*": ["./app/*"] },
        esModuleInterop: true,
        verbatimModuleSyntax: true,
        noEmit: true,
        resolveJsonModule: true,
        skipLibCheck: true,
        strict: true,
      },
    });
    files["public/favicon.svg"] = favicon;
    files["app/app.css"] = tailwind ? tailwindCss : baseCss;
    files["app/routes.ts"] =
      `import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("health", "routes/health.ts"),
] satisfies RouteConfig;
`;
    files["app/routes/health.ts"] = `export function loader() {
  return Response.json({ status: "ok" });
}
`;
    files["app/root.tsx"] = `import type { ReactNode } from "react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import type { Route } from "./+types/root";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <main>
      <h1>{notFound ? "Page not found" : "Something went wrong"}</h1>
      {import.meta.env.DEV && error instanceof Error && <pre>{error.stack}</pre>}
    </main>
  );
}
`;
    files["app/routes/home.tsx"] = `import { useState } from "react";
import type { Route } from "./+types/home";

export function meta(): Route.MetaDescriptors {
  return [{ title: ${JSON.stringify(ctx.names.display)} }];
}

export function loader() {
  return { renderedAt: new Date().toISOString() };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const [count, setCount] = useState(0);

  return (
    <main>
      <h1>${escapeMarkup(ctx.names.display)}</h1>
      <p>Rendered on the server at {loaderData.renderedAt}.</p>
      <button type="button" onClick={() => setCount((value) => value + 1)}>
        Count: {count}
      </button>
    </main>
  );
}
`;
    draft.layout["app/routes.ts"] = "the list of routes";
    draft.layout["app/routes/"] = "one file per route";
  },
};

const sveltekit: Template = {
  id: "sveltekit",
  label: "SvelteKit",
  hint: "Svelte framework with server routes",
  type: "fullstack",
  runtime: "node",
  languages: ["typescript"],
  addons: ["testing", "lint", "tailwind", "docker"],
  build(ctx, draft) {
    const { pkg, files } = draft;
    const adapter = ctx.has("docker") ? "@sveltejs/adapter-node" : "@sveltejs/adapter-auto";
    pkg.devDependencies.push(
      adapter,
      "@sveltejs/kit",
      "@sveltejs/vite-plugin-svelte",
      "svelte",
      "svelte-check",
      TYPESCRIPT_6,
      "vite",
    );
    Object.assign(pkg.scripts, {
      dev: "vite dev",
      build: "vite build",
      preview: "vite preview",
      typecheck: "svelte-kit sync && svelte-check --tsconfig ./tsconfig.json",
      prepare: "svelte-kit sync || echo ''",
      ...(ctx.has("docker") ? { start: "node build" } : {}),
    });
    draft.gitignore.push(".svelte-kit/", ".output/", ".vercel/", ".netlify/", "build/");
    draft.url = "http://localhost:5173";

    const tailwind = ctx.has("tailwind");
    files["vite.config.ts"] = `import adapter from "${adapter}";
import { sveltekit } from "@sveltejs/kit/vite";
${tailwind ? 'import tailwindcss from "@tailwindcss/vite";\n' : ""}import { defineConfig } from "vite";

export default defineConfig({
  plugins: [${tailwind ? "tailwindcss(), " : ""}sveltekit({ adapter: adapter() })],
});
`;
    files["tsconfig.json"] = json({
      extends: "$app/tsconfig",
      compilerOptions: { strict: true },
      include: ["src", "vite.config.ts"],
    });
    files["src/app.html"] = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <link rel="icon" href="%sveltekit.assets%/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    %sveltekit.head%
  </head>
  <body data-sveltekit-preload-data="hover">
    <div style="display: contents">%sveltekit.body%</div>
  </body>
</html>
`;
    files["src/app.d.ts"] = `// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }
}

export {};
`;
    files["static/favicon.svg"] = favicon;
    files["src/app.css"] = tailwind ? tailwindCss : baseCss;
    files["src/routes/+layout.svelte"] = `<script lang="ts">
  import type { Snippet } from "svelte";
  import "../app.css";

  const { children }: { children: Snippet } = $props();
</script>

{@render children()}
`;
    files["src/routes/+page.server.ts"] = `import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = () => {
  return { renderedAt: new Date().toISOString() };
};
`;
    files["src/routes/+page.svelte"] = `<script lang="ts">
  import type { PageData } from "./$types";

  const { data }: { data: PageData } = $props();
  let count = $state(0);
</script>

<svelte:head>
  <title>${escapeMarkup(ctx.names.display)}</title>
</svelte:head>

<main>
  <h1>${escapeMarkup(ctx.names.display)}</h1>
  <p>Rendered on the server at {data.renderedAt}.</p>
  <button type="button" onclick={() => (count += 1)}>Count: {count}</button>
</main>
`;
    files["src/routes/health/+server.ts"] = `import { json } from "@sveltejs/kit";

export function GET() {
  return json({ status: "ok" });
}
`;
    if (ctx.has("testing")) {
      files["vitest.config.ts"] = `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
`;
      files["src/lib/greet.ts"] = greeting(ctx.t);
      files["src/lib/greet.test.ts"] = greetingTest;
    }
    draft.layout["src/routes/"] = "pages and server endpoints";
    draft.layout["src/lib/"] = "shared code";
  },
};

const astro: Template = {
  id: "astro",
  label: "Astro",
  hint: "content sites, static by default",
  type: "frontend",
  runtime: "node",
  languages: ["typescript"],
  addons: ["testing", "lint", "tailwind", "docker"],
  build(ctx, draft) {
    const { pkg, files } = draft;
    pkg.dependencies.push("astro");
    pkg.devDependencies.push("@astrojs/check", TYPESCRIPT_6);
    Object.assign(pkg.scripts, {
      dev: "astro dev",
      build: "astro build",
      preview: "astro preview",
      typecheck: "astro check",
    });
    draft.gitignore.push("dist/", ".astro/");
    draft.url = "http://localhost:4321";

    const tailwind = ctx.has("tailwind");
    files["astro.config.mjs"] = tailwind
      ? `import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  vite: { plugins: [tailwindcss()] },
});
`
      : `import { defineConfig } from "astro/config";

export default defineConfig({});
`;
    files["tsconfig.json"] = json({
      extends: "astro/tsconfigs/strict",
      include: [".astro/types.d.ts", "**/*"],
      exclude: ["dist"],
    });
    files["public/favicon.svg"] = favicon;
    files["src/styles/global.css"] = tailwind ? tailwindCss : baseCss;
    files["src/layouts/Layout.astro"] = `---
import "../styles/global.css";

interface Props {
  title: string;
}

const { title } = Astro.props;
---

<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
  </head>
  <body>
    <slot />
  </body>
</html>
`;
    files["src/pages/index.astro"] = `---
import Layout from "../layouts/Layout.astro";
---

<Layout title=${JSON.stringify(escapeMarkup(ctx.names.display))}>
  <main>
    <h1>${escapeMarkup(ctx.names.display)}</h1>
    <p>Edit <code>src/pages/index.astro</code> and save to see your change.</p>
  </main>
</Layout>
`;
    if (ctx.has("testing")) {
      files["vitest.config.ts"] = `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
`;
      files["src/lib/greet.ts"] = greeting(ctx.t);
      files["src/lib/greet.test.ts"] = greetingTest;
    }
    draft.layout["src/pages/"] = "one file per page";
    draft.layout["src/layouts/"] = "shared page shells";
  },
};

export const metaTemplates: Template[] = [astro, next, reactRouter, sveltekit];
