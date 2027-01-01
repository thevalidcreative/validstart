import { closest, usageError } from "../core/errors.js";
import { pythonRun, runScript } from "../core/pm.js";
import type { Addon, Context, Draft, Template } from "../core/types.js";
import { json } from "../templates/shared.js";
import { auth } from "./auth.js";
import { ci } from "./ci.js";
import { postgres, sqlite } from "./database.js";
import { docker } from "./docker.js";

const testing: Addon = {
  id: "testing",
  label: "Tests",
  hint: "a test runner and a first passing test",
  default: true,
  apply(ctx, draft, template) {
    // Templates write their own tests. Only the Node runner is shared.
    if (template.runtime !== "node") return;
    draft.pkg.scripts.test = "vitest run";
    draft.pkg.scripts["test:watch"] = "vitest";
    draft.pkg.devDependencies.push("vitest");
    // Vitest expects Vite beside it. Yarn 1 is the only manager that doesn't add it by itself.
    if (ctx.pm === "yarn") draft.pkg.devDependencies.push("vite");
  },
};

const lint: Addon = {
  id: "lint",
  label: "Linting and formatting",
  hint: "Biome for JavaScript, Ruff for Python",
  default: true,
  apply(ctx, draft, template) {
    if (template.runtime === "node") {
      draft.pkg.devDependencies.push("@biomejs/biome");
      draft.pkg.scripts.lint = "biome lint";
      draft.pkg.scripts.format = "biome format --write";
      draft.files["biome.json"] = json({
        root: true,
        files: {
          includes: [
            "**",
            "!**/dist",
            "!**/build",
            "!**/.next",
            "!**/.astro",
            "!**/.svelte-kit",
            "!**/.react-router",
            "!**/next-env.d.ts",
            "!**/drizzle",
            "!**/*.md",
            "!.validstart.json",
          ],
        },
        formatter: { indentStyle: "space", lineWidth: 100 },
        css: { parser: { tailwindDirectives: true } },
        ...(["svelte", "sveltekit"].includes(template.id)
          ? { html: { formatter: { indentScriptAndStyle: true } } }
          : {}),
        ...(template.id === "nest"
          ? {
              javascript: { parser: { unsafeParameterDecoratorsEnabled: true } },
              // Nest reads constructor types at run time, so they can't be type-only imports.
              linter: { rules: { style: { useImportType: "off" } } },
            }
          : {}),
        // Biome can't see that a template uses what its script declares.
        ...(["vue", "svelte", "sveltekit", "astro"].includes(template.id)
          ? {
              overrides: [
                {
                  includes: ["**/*.vue", "**/*.svelte", "**/*.astro"],
                  linter: {
                    rules: {
                      correctness: { noUnusedVariables: "off", noUnusedImports: "off" },
                      style: { useConst: "off", useImportType: "off" },
                    },
                  },
                },
              ],
            }
          : {}),
      });
    } else if (template.runtime === "python") {
      draft.py.devDependencies.push("ruff>=0.14");
      draft.py.extraToml.push(
        '[tool.ruff]\nline-length = 100\n\n[tool.ruff.lint]\nselect = ["E", "F", "I", "B", "UP", "SIM"]',
      );
      draft.commands.lint = pythonRun(ctx.pm, "ruff check .");
      draft.commands.format = pythonRun(ctx.pm, "ruff format .");
    }
  },
};

const tailwind: Addon = {
  id: "tailwind",
  label: "Tailwind CSS",
  hint: "version 4, ready to use",
  apply(_ctx, draft, template) {
    draft.pkg.devDependencies.push(
      "tailwindcss",
      template.id === "next" ? "@tailwindcss/postcss" : "@tailwindcss/vite",
    );
  },
};

const agents: Addon = {
  id: "agents",
  label: "AGENTS.md",
  hint: "instructions for AI coding agents, plus CLAUDE.md",
  default: true,
  apply() {
    // Written last, by the renderer, because it lists the final commands.
  },
};

export const addons: Addon[] = [
  testing,
  lint,
  tailwind,
  sqlite,
  postgres,
  auth,
  docker,
  ci,
  agents,
];

const aliases: Record<string, string> = {
  test: "testing",
  tests: "testing",
  vitest: "testing",
  pytest: "testing",
  linting: "lint",
  biome: "lint",
  ruff: "lint",
  tailwindcss: "tailwind",
  "github-actions": "ci",
  actions: "ci",
  postgresql: "postgres",
  "better-auth": "auth",
  "agents.md": "agents",
};

const universal = ["ci", "agents"];

export function addonsFor(template: Template): Addon[] {
  return addons.filter((a) => template.addons.includes(a.id) || universal.includes(a.id));
}

export function defaultAddons(template: Template): string[] {
  return addonsFor(template)
    .filter((a) => a.default)
    .map((a) => a.id);
}

/** Checks a list of add-ons against a template. Returns ids in their canonical order. */
export function resolveAddons(input: string[], template: Template): string[] {
  const available = addonsFor(template);
  const chosen = new Set<string>();
  for (const raw of input) {
    const typed = raw.trim().toLowerCase();
    if (!typed || typed === "none") continue;
    const id = aliases[typed] ?? typed;
    const known = addons.find((a) => a.id === id);
    if (!known) {
      const near = closest(id, [...addons.map((a) => a.id), ...Object.keys(aliases)]);
      throw usageError(
        `There is no add-on called "${raw}".`,
        near
          ? `Did you mean "${aliases[near] ?? near}"?`
          : `Available for ${template.id}: ${available.map((a) => a.id).join(", ")}.`,
      );
    }
    if (!available.includes(known)) {
      throw usageError(
        `The ${id} add-on doesn't work with ${template.label}.`,
        `Available for ${template.id}: ${available.map((a) => a.id).join(", ")}.`,
      );
    }
    chosen.add(id);
  }
  for (const id of chosen) {
    const addon = addons.find((a) => a.id === id);
    for (const other of addon?.conflicts ?? []) {
      if (chosen.has(other)) {
        throw usageError(`Choose either ${id} or ${other}, not both.`);
      }
    }
    for (const group of addon?.requires ?? []) {
      if (!group.some((option) => chosen.has(option))) {
        throw usageError(
          `The ${id} add-on needs a database.`,
          `Add one of: ${group.join(", ")}. For example: --addons ${group[0]},${id}`,
        );
      }
    }
  }
  return addons.filter((a) => chosen.has(a.id)).map((a) => a.id);
}

/** Node commands shown to people are the package.json scripts that exist. */
export function collectNodeCommands(ctx: Context, draft: Draft): void {
  for (const name of ["dev", "build", "start", "test", "lint", "format", "typecheck"] as const) {
    if (draft.pkg.scripts[name]) draft.commands[name] = runScript(ctx.pm, name);
  }
}
