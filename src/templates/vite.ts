import type { Context, Draft, Template } from "../core/types.js";
import { escapeHtml, escapeMarkup, json } from "./shared.js";
import { TYPESCRIPT_6 } from "./versions.js";

interface Framework {
  id: string;
  label: string;
  hint: string;
  plugin: { name: string; from: string; call: string };
  dependencies: string[];
  devDependencies: string[];
  tsDevDependencies: string[];
  appTsconfig: Record<string, unknown>;
  build: string;
  typecheck: string;
  /** Entry, root component and a test that renders it. */
  files(ctx: Context): Record<string, string>;
  rootId: string;
  entry(ctx: Context): string;
}

const strictApp = {
  target: "ES2023",
  lib: ["ES2023", "DOM", "DOM.Iterable"],
  module: "ESNext",
  moduleResolution: "bundler",
  types: ["vite/client"],
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  allowImportingTsExtensions: true,
  allowArbitraryExtensions: true,
  verbatimModuleSyntax: true,
  moduleDetection: "force",
  noUnusedLocals: true,
  noUnusedParameters: true,
  tsBuildInfoFile: "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
};

const domTest = (mount: string) => `import { afterEach, expect, test } from "vitest";
${mount}
afterEach(() => {
  document.body.innerHTML = "";
});

test("the counter goes up when clicked", async () => {
  const root = document.createElement("div");
  document.body.append(root);
  await render(root);

  const button = root.querySelector("button");
  expect(button?.textContent).toContain("Count: 0");
  button?.click();
  await expect.poll(() => button?.textContent).toContain("Count: 1");
});
`;

const frameworks: Framework[] = [
  {
    id: "react",
    label: "React",
    hint: "Vite single-page app",
    plugin: { name: "react", from: "@vitejs/plugin-react", call: "react()" },
    dependencies: ["react", "react-dom"],
    devDependencies: ["@vitejs/plugin-react"],
    tsDevDependencies: ["typescript", "@types/react", "@types/react-dom"],
    appTsconfig: { compilerOptions: { ...strictApp, jsx: "react-jsx" }, include: ["src"] },
    build: "tsc -b && vite build",
    typecheck: "tsc -b",
    rootId: "root",
    entry: (ctx) => `src/main.${ctx.extx}`,
    files: (ctx) => ({
      [`src/main.${ctx.extx}`]: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.${ctx.extx}";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
      [`src/App.${ctx.extx}`]: `import { useState } from "react";

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <main>
      <h1>${escapeMarkup(ctx.names.display)}</h1>
      <p>
        Edit <code>src/App.${ctx.extx}</code> and save to see your change.
      </p>
      <button type="button" onClick={() => setCount((value) => value + 1)}>
        Count: {count}
      </button>
    </main>
  );
}
`,
      [`src/App.test.${ctx.extx}`]: domTest(`import { act } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.${ctx.extx}";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function render(root${ctx.t(": HTMLElement")}) {
  await act(async () => createRoot(root).render(<App />));
}
`),
    }),
  },
  {
    id: "vue",
    label: "Vue",
    hint: "Vite single-page app",
    plugin: { name: "vue", from: "@vitejs/plugin-vue", call: "vue()" },
    dependencies: ["vue"],
    devDependencies: ["@vitejs/plugin-vue"],
    tsDevDependencies: [TYPESCRIPT_6, "vue-tsc", "@vue/tsconfig"],
    appTsconfig: {
      extends: "@vue/tsconfig/tsconfig.dom.json",
      compilerOptions: {
        types: ["vite/client"],
        allowArbitraryExtensions: true,
        allowImportingTsExtensions: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
        tsBuildInfoFile: "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
      },
      include: ["src/**/*.ts", "src/**/*.vue"],
    },
    build: "vue-tsc -b && vite build",
    typecheck: "vue-tsc -b",
    rootId: "app",
    entry: (ctx) => `src/main.${ctx.ext}`,
    files: (ctx) => ({
      [`src/main.${ctx.ext}`]: `import { createApp } from "vue";
import App from "./App.vue";
import "./index.css";

createApp(App).mount("#app");
`,
      "src/App.vue": `<script setup${ctx.t(' lang="ts"')}>
import { ref } from "vue";

const count = ref(0);
</script>

<template>
  <main>
    <h1>${escapeMarkup(ctx.names.display)}</h1>
    <p>Edit <code>src/App.vue</code> and save to see your change.</p>
    <button type="button" @click="count++">Count: {{ count }}</button>
  </main>
</template>
`,
      [`src/App.test.${ctx.ext}`]: domTest(`import { createApp } from "vue";
import App from "./App.vue";

async function render(root${ctx.t(": HTMLElement")}) {
  createApp(App).mount(root);
}
`),
    }),
  },
  {
    id: "svelte",
    label: "Svelte",
    hint: "Vite single-page app",
    plugin: { name: "{ svelte }", from: "@sveltejs/vite-plugin-svelte", call: "svelte()" },
    dependencies: [],
    devDependencies: ["svelte", "@sveltejs/vite-plugin-svelte"],
    tsDevDependencies: [TYPESCRIPT_6, "svelte-check", "@tsconfig/svelte"],
    appTsconfig: {
      extends: "@tsconfig/svelte/tsconfig.json",
      compilerOptions: {
        target: "ES2023",
        module: "ESNext",
        types: ["svelte", "vite/client"],
        allowArbitraryExtensions: true,
        allowImportingTsExtensions: true,
        noEmit: true,
        moduleDetection: "force",
        tsBuildInfoFile: "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
      },
      include: ["src/**/*.ts", "src/**/*.svelte"],
    },
    build: "svelte-check --tsconfig ./tsconfig.app.json && vite build",
    typecheck: "svelte-check --tsconfig ./tsconfig.app.json",
    rootId: "app",
    entry: (ctx) => `src/main.${ctx.ext}`,
    files: (ctx) => ({
      "svelte.config.js": `/** @type {import("@sveltejs/vite-plugin-svelte").SvelteConfig} */
export default {};
`,
      [`src/main.${ctx.ext}`]: `import { mount } from "svelte";
import App from "./App.svelte";
import "./index.css";

const target = document.getElementById("app");
if (!target) throw new Error("Missing #app element in index.html");

export default mount(App, { target });
`,
      "src/App.svelte": `<script${ctx.t(' lang="ts"')}>
  let count = $state(0);
</script>

<main>
  <h1>${escapeMarkup(ctx.names.display)}</h1>
  <p>Edit <code>src/App.svelte</code> and save to see your change.</p>
  <button type="button" onclick={() => (count += 1)}>Count: {count}</button>
</main>
`,
      [`src/App.test.${ctx.ext}`]: domTest(`import { mount } from "svelte";
import App from "./App.svelte";

async function render(root${ctx.t(": HTMLElement")}) {
  mount(App, { target: root });
}
`),
    }),
  },
  {
    id: "preact",
    label: "Preact",
    hint: "Vite single-page app, 3 kB runtime",
    plugin: { name: "preact", from: "@preact/preset-vite", call: "preact()" },
    dependencies: ["preact"],
    devDependencies: ["@preact/preset-vite"],
    tsDevDependencies: ["typescript"],
    appTsconfig: {
      compilerOptions: {
        ...strictApp,
        jsx: "react-jsx",
        jsxImportSource: "preact",
        paths: {
          react: ["./node_modules/preact/compat/"],
          "react-dom": ["./node_modules/preact/compat/"],
        },
      },
      include: ["src"],
    },
    build: "tsc -b && vite build",
    typecheck: "tsc -b",
    rootId: "app",
    entry: (ctx) => `src/main.${ctx.extx}`,
    files: (ctx) => ({
      [`src/main.${ctx.extx}`]: `import { render } from "preact";
import { App } from "./App.${ctx.extx}";
import "./index.css";

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app element in index.html");

render(<App />, root);
`,
      [`src/App.${ctx.extx}`]: `import { useState } from "preact/hooks";

export function App() {
  const [count, setCount] = useState(0);

  return (
    <main>
      <h1>${escapeMarkup(ctx.names.display)}</h1>
      <p>
        Edit <code>src/App.${ctx.extx}</code> and save to see your change.
      </p>
      <button type="button" onClick={() => setCount((value) => value + 1)}>
        Count: {count}
      </button>
    </main>
  );
}
`,
      [`src/App.test.${ctx.extx}`]: domTest(`import { render as mount } from "preact";
import { App } from "./App.${ctx.extx}";

async function render(root${ctx.t(": HTMLElement")}) {
  mount(<App />, root);
}
`),
    }),
  },
  {
    id: "solid",
    label: "Solid",
    hint: "Vite single-page app",
    plugin: { name: "solid", from: "@solidjs/vite-plugin", call: "solid()" },
    dependencies: ["solid-js", "@solidjs/web"],
    devDependencies: ["@solidjs/vite-plugin"],
    tsDevDependencies: ["typescript"],
    appTsconfig: {
      compilerOptions: { ...strictApp, jsx: "preserve", jsxImportSource: "@solidjs/web" },
      include: ["src"],
    },
    build: "tsc -b && vite build",
    typecheck: "tsc -b",
    rootId: "root",
    entry: (ctx) => `src/main.${ctx.extx}`,
    files: (ctx) => ({
      [`src/main.${ctx.extx}`]: `import { render } from "@solidjs/web";
import App from "./App.${ctx.extx}";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

render(() => <App />, root);
`,
      [`src/App.${ctx.extx}`]: `import { createSignal } from "solid-js";

export default function App() {
  const [count, setCount] = createSignal(0);

  return (
    <main>
      <h1>${escapeMarkup(ctx.names.display)}</h1>
      <p>
        Edit <code>src/App.${ctx.extx}</code> and save to see your change.
      </p>
      <button type="button" onClick={() => setCount((value) => value + 1)}>
        Count: {count()}
      </button>
    </main>
  );
}
`,
      [`src/App.test.${ctx.extx}`]: domTest(`import { render as mount } from "@solidjs/web";
import App from "./App.${ctx.extx}";

async function render(root${ctx.t(": HTMLElement")}) {
  mount(() => <App />, root);
}
`),
    }),
  },
];

export const baseCss = `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}

body {
  margin: 0;
}

main {
  max-width: 40rem;
  margin: 0 auto;
  padding: 4rem 1.5rem;
}

button {
  font: inherit;
  padding: 0.5rem 1rem;
}
`;

export const tailwindCss = `@import "tailwindcss";

@layer base {
  :root {
    color-scheme: light dark;
  }

  main {
    @apply mx-auto max-w-2xl space-y-4 px-6 py-16;
  }

  h1 {
    @apply text-3xl font-semibold;
  }

  button {
    @apply cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500;
  }
}
`;

function build(framework: Framework, ctx: Context, draft: Draft): void {
  const testing = ctx.has("testing");
  const tailwind = ctx.has("tailwind");
  const files = framework.files(ctx);
  for (const [file, content] of Object.entries(files)) {
    if (!testing && file.includes(".test.")) continue;
    draft.files[file] = content;
  }

  draft.files["src/index.css"] = tailwind ? tailwindCss : baseCss;
  draft.files["index.html"] = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(ctx.names.display)}</title>
  </head>
  <body>
    <div id="${framework.rootId}"></div>
    <script type="module" src="/${framework.entry(ctx)}"></script>
  </body>
</html>
`;
  draft.files["public/favicon.svg"] = favicon;

  const { plugin } = framework;
  const plugins = [plugin.call, ...(tailwind ? ["tailwindcss()"] : [])].join(", ");
  const svelteTest = framework.id === "svelte" ? '\n  resolve: { conditions: ["browser"] },' : "";
  draft.files[`vite.config.${ctx.ext}`] = `import ${plugin.name} from "${plugin.from}";
${tailwind ? 'import tailwindcss from "@tailwindcss/vite";\n' : ""}import { defineConfig } from "${testing ? "vitest/config" : "vite"}";

export default defineConfig({
  plugins: [${plugins}],${testing ? `${svelteTest}\n  test: { environment: "happy-dom" },` : ""}
});
`;

  const { pkg } = draft;
  pkg.dependencies.push(...framework.dependencies);
  pkg.devDependencies.push("vite", ...framework.devDependencies);
  if (testing) pkg.devDependencies.push("happy-dom");
  pkg.scripts.dev = "vite";
  pkg.scripts.build = ctx.ts ? framework.build : "vite build";
  pkg.scripts.preview = "vite preview";
  if (ctx.ts) {
    pkg.scripts.typecheck = framework.typecheck;
    pkg.devDependencies.push("@types/node", ...framework.tsDevDependencies);
    draft.files["tsconfig.json"] = json({
      files: [],
      references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.node.json" }],
    });
    draft.files["tsconfig.app.json"] = json(framework.appTsconfig);
    draft.files["tsconfig.node.json"] = json({
      compilerOptions: {
        target: "ES2023",
        lib: ["ES2023"],
        module: "ESNext",
        moduleResolution: "bundler",
        types: ["node"],
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        tsBuildInfoFile: "./node_modules/.tmp/tsconfig.node.tsbuildinfo",
      },
      include: ["vite.config.ts"],
    });
  }
  draft.gitignore.push("dist/");
  draft.url = "http://localhost:5173";
  const app = Object.keys(files).find((file) => /App\.(tsx|jsx|vue|svelte)$/.test(file));
  if (app) draft.layout[app] = "the root component";
  draft.layout["src/index.css"] = "global styles";
}

export const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><title>Logo</title><rect width="32" height="32" rx="7" fill="#4f46e5"/><path d="m9 16.5 5 5L23.5 11" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
`;

export const viteTemplates: Template[] = frameworks.map((framework) => ({
  id: framework.id,
  label: framework.label,
  hint: framework.hint,
  type: "frontend",
  runtime: "node",
  languages: ["typescript", "javascript"],
  addons: ["testing", "lint", "tailwind", "docker"],
  build: (ctx, draft) => build(framework, ctx, draft),
}));

export const staticTemplate: Template = {
  id: "static",
  label: "Plain HTML and CSS",
  hint: "no build step",
  type: "frontend",
  runtime: "static",
  languages: ["html"],
  addons: ["docker"],
  build(ctx, draft) {
    draft.files["index.html"] = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" type="image/svg+xml" href="favicon.svg" />
    <link rel="stylesheet" href="styles.css" />
    <title>${escapeHtml(ctx.names.display)}</title>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(ctx.names.display)}</h1>
      <p>Edit <code>index.html</code> and reload to see your change.</p>
    </main>
  </body>
</html>
`;
    draft.files["styles.css"] = baseCss;
    draft.files["favicon.svg"] = favicon;
    draft.layout["index.html"] = "the page";
    draft.layout["styles.css"] = "styles";
  },
};
