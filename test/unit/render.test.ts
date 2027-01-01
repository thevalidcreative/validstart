import { describe, expect, it } from "vitest";
import { addonsFor, resolveAddons } from "../../src/addons/index.js";
import { deriveNames } from "../../src/core/names.js";
import { pmsFor } from "../../src/core/pm.js";
import { renderProject } from "../../src/core/render.js";
import { findTemplate, templates } from "../../src/templates/index.js";
import { specFor } from "../helpers.js";

/** No add-ons, each one alone, and everything together with either database. */
function combinations(id: string): string[][] {
  const template = findTemplate(id);
  const all = addonsFor(template).map((a) => a.id);
  const withoutAuth = all.filter((a) => a !== "auth");
  const sets = [
    [],
    ...withoutAuth.map((a) => [a]),
    all.filter((a) => a !== "postgres"),
    all.includes("postgres") ? all.filter((a) => a !== "sqlite") : [],
  ];
  return sets.map((set) => resolveAddons(set, template));
}

describe.each(templates.map((t) => t.id))("%s", (id) => {
  const template = findTemplate(id);

  it("renders in every combination of language, manager and add-ons", () => {
    const managers = pmsFor(template.runtime);
    for (const language of template.languages) {
      for (const pm of managers.length ? managers : [undefined]) {
        for (const addons of combinations(id)) {
          const { files, external } = renderProject(specFor(id, { language, addons, pm }));
          // Laravel and Symfony come from their own generators, which run later.
          if (!external) expect(files.size).toBeGreaterThan(0);
          for (const [file, text] of files) {
            const where = `${file} (${language}, ${pm}, ${addons})`;
            expect(file, where).not.toMatch(/^\/|\\|(^|\/)\.\.(\/|$)/);
            expect(text, where).not.toMatch(/\[object Object\]|\$\{ctx/);
            if (text) expect(text.endsWith("\n"), where).toBe(true);
            // tsconfig files may hold comments. Everything else has to be plain JSON.
            if (file.endsWith(".json") && !file.includes("tsconfig")) JSON.parse(text);
          }
        }
      }
    }
  });

  it("gives the same result every time", () => {
    const spec = specFor(id, { addons: combinations(id).at(-2) ?? [] });
    expect([...renderProject(spec).files]).toEqual([...renderProject(spec).files]);
  });

  it("only documents commands that exist", () => {
    const { files, draft } = renderProject(specFor(id, { addons: ["agents", "ci"] }));
    const pkg = files.has("package.json") ? JSON.parse(files.get("package.json") ?? "") : undefined;
    for (const command of Object.values(draft.commands)) {
      const script = /^npm (?:run )?([\w:]+)$/.exec(command)?.[1];
      if (pkg && script) expect(Object.keys(pkg.scripts)).toContain(script);
    }
    if (draft.commands.build) expect(files.get("AGENTS.md")).toContain(draft.commands.build);
  });
});

it("escapes hostile names instead of breaking files", () => {
  const names = deriveNames(`<b>"x" & 'y' \`z\` $(id) {{q}}`);
  for (const template of templates) {
    const { files } = renderProject(specFor(template.id, { names }));
    for (const [file, text] of files) {
      if (file.endsWith(".json") && !file.includes("tsconfig")) JSON.parse(text);
      if (!file.endsWith(".md")) expect(text, `${template.id}: ${file}`).not.toContain(`<b>"x"`);
    }
  }
});

it("writes a full license with the year and author", () => {
  const text = renderProject(
    specFor("node-lib", { license: "mit", author: "Ada Lovelace" }),
  ).files.get("LICENSE");
  expect(text).toContain("Ada Lovelace");
  expect(text).toContain("WITHOUT WARRANTY OF ANY KIND");
  expect(text).not.toContain("...");
});

it("never puts a generated secret in .env.example", () => {
  const { files } = renderProject(specFor("hono", { addons: ["sqlite", "auth"] }));
  expect(files.get(".env.example")).toMatch(/^BETTER_AUTH_SECRET=$/m);
  expect(files.has(".env")).toBe(false);
  expect(files.get(".gitignore")).toMatch(/^\.env$/m);
});

it("explains retired templates and typos", () => {
  expect(() => findTemplate("remix")).toThrow(/no longer offered/);
  expect(() => findTemplate("recat")).toThrow(/no template called/);
  expect(() => resolveAddons(["sqlite", "postgres"], findTemplate("hono"))).toThrow(
    /Choose either/,
  );
  expect(() => resolveAddons(["auth"], findTemplate("hono"))).toThrow(/needs a database/);
  expect(() => resolveAddons(["tailwind"], findTemplate("gin"))).toThrow(/doesn't work with/);
});
