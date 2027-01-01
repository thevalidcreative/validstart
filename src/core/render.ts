import { addons, collectNodeCommands } from "../addons/index.js";
import { findTemplate, languageLabels } from "../templates/index.js";
import { resolveNpm } from "../templates/versions.js";
import { type Command, formatCommand } from "./exec.js";
import { deriveNames } from "./names.js";
import { installCommands } from "./pm.js";
import type { Context, Draft, ProjectSpec, Template } from "./types.js";

export interface Plan {
  spec: ProjectSpec;
  template: Template;
  /** Path (always with forward slashes) -> content. */
  files: Map<string, string>;
  executable: Set<string>;
  external?: Draft["external"];
  install: Command[];
  draft: Draft;
}

export function emptyDraft(): Draft {
  return {
    files: {},
    pkg: { fields: {}, scripts: {}, dependencies: [], devDependencies: [] },
    py: { dependencies: [], devDependencies: [], scripts: {}, packaged: false, extraToml: [] },
    env: [],
    gitignore: [],
    commands: {},
    layout: {},
    setup: [],
    extraInstall: [],
  };
}

/** Turns a spec into the full list of files. Touches neither the disk nor the network. */
export function renderProject(input: ProjectSpec): Plan {
  let spec = input;
  const template = findTemplate(spec.template);
  let draft = compose(spec, template);
  if (collides(spec, draft)) {
    // A package can't depend on another with its own name, e.g. a project called "react".
    const scope = spec.names.npm.includes("/") ? spec.names.npm.split("/")[0] : undefined;
    const names = deriveNames(`${spec.names.slug}-app`, scope);
    spec = { ...spec, names: { ...names, display: spec.names.display } };
    draft = compose(spec, template);
  }

  const files = new Map(Object.entries(draft.files));
  const ctx = createContext(spec);

  if (template.runtime === "node") files.set("package.json", packageJson(spec, draft));
  if (draft.nested) {
    const { dir, pkg, name } = draft.nested;
    files.set(`${dir}/package.json`, renderPackageJson(name, pkg));
  }
  if (template.runtime === "node" && spec.pm === "yarn") {
    files.set(".yarnrc.yml", "nodeLinker: node-modules\n");
  }
  if (template.runtime === "python") {
    files.set("pyproject.toml", pyproject(spec, draft));
    if (spec.pm === "pip") {
      const main = draft.py.packaged ? ["-e ."] : draft.py.dependencies;
      files.set("requirements.txt", `${main.join("\n")}\n`);
      files.set(
        "requirements-dev.txt",
        `${["-r requirements.txt", ...draft.py.devDependencies].join("\n")}\n`,
      );
    }
  }

  if (!draft.external) {
    files.set(".gitignore", gitignore(draft));
    files.set("README.md", readme(spec, template, draft));
    if (draft.env.length) files.set(".env.example", envFile(draft));
    if (spec.license !== "none") files.set("LICENSE", licenseText(spec));
  }
  if (ctx.has("agents")) {
    files.set("AGENTS.md", agentsMd(spec, template, draft));
    files.set("CLAUDE.md", "@AGENTS.md\n");
  }

  return {
    spec,
    template,
    files: new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))),
    executable: new Set(files.has("manage.py") ? ["manage.py"] : []),
    ...(draft.external ? { external: draft.external } : {}),
    install: draft.external
      ? []
      : [...installCommands(template.runtime, spec.pm), ...draft.extraInstall],
    draft,
  };
}

function createContext(spec: ProjectSpec): Context {
  const ts = spec.language === "typescript";
  return {
    ...spec,
    ts,
    ext: ts ? "ts" : "js",
    extx: ts ? "tsx" : "jsx",
    has: (addon) => spec.addons.includes(addon),
    t: (text) => (ts ? text : ""),
  };
}

function compose(spec: ProjectSpec, template: Template): Draft {
  const ctx = createContext(spec);
  const draft = emptyDraft();
  template.build(ctx, draft);
  for (const addon of addons) {
    if (!ctx.has(addon.id)) continue;
    // CI lists the finished commands, so they have to be known before it runs.
    if (addon.id === "ci") collectNodeCommands(ctx, draft);
    addon.apply(ctx, draft, template);
  }
  collectNodeCommands(ctx, draft);
  return draft;
}

function collides(spec: ProjectSpec, draft: Draft): boolean {
  const { slug } = spec.names;
  const names = [
    ...draft.pkg.dependencies,
    ...draft.pkg.devDependencies,
    ...[...draft.py.dependencies, ...draft.py.devDependencies].map(
      (d) => /^[a-z0-9._-]+/i.exec(d)?.[0] ?? "",
    ),
    ...(draft.files["Cargo.toml"] ?? "").split("\n").map((line) => line.split(" = ")[0] ?? ""),
  ].map((name) => name.replace(/(?<=.)@.*$/, ""));
  return names.includes(slug) || names.includes(spec.names.snake);
}

function packageJson(spec: ProjectSpec, draft: Draft): string {
  const fields = { ...draft.pkg.fields };
  if (!("private" in fields)) fields.private = true;
  if (spec.license !== "none") fields.license = spec.license.toUpperCase();
  return renderPackageJson(spec.names.npm, { ...draft.pkg, fields });
}

function renderPackageJson(name: string, pkg: Draft["pkg"]): string {
  const resolve = (specs: string[]) =>
    Object.fromEntries([...new Set(specs)].map(resolveNpm).sort(([a], [b]) => (a < b ? -1 : 1)));
  const dependencies = resolve(pkg.dependencies);
  const devDependencies = resolve(pkg.devDependencies);
  // Written the way npm writes it, so the first install doesn't reformat the file.
  const fields = {
    name,
    version: "0.1.0",
    type: "module",
    ...pkg.fields,
    scripts: pkg.scripts,
    ...(Object.keys(dependencies).length ? { dependencies } : {}),
    ...(Object.keys(devDependencies).length ? { devDependencies } : {}),
  };
  return `${JSON.stringify(fields, null, 2)}\n`;
}

function pyproject(spec: ProjectSpec, draft: Draft): string {
  const list = (items: string[]) =>
    items.length ? `[\n${items.map((item) => `    ${JSON.stringify(item)},\n`).join("")}]` : "[]";
  const { py } = draft;
  const sections = [
    `[project]
name = "${spec.names.slug}"
version = "0.1.0"
description = "Created with ValidStart"
readme = "README.md"
requires-python = ">=3.11"
${spec.license === "none" ? "" : `license = "${spec.license.toUpperCase()}"\n`}dependencies = ${list(py.dependencies)}`,
  ];
  const scripts = Object.entries(py.scripts);
  if (scripts.length) {
    sections.push(`[project.scripts]\n${scripts.map(([k, v]) => `${k} = "${v}"`).join("\n")}`);
  }
  if (py.devDependencies.length) {
    sections.push(`[dependency-groups]\ndev = ${list(py.devDependencies)}`);
  }
  if (py.packaged) {
    sections.push(
      '[build-system]\nrequires = ["hatchling"]\nbuild-backend = "hatchling.build"',
      `[tool.hatch.build.targets.wheel]\npackages = ["src/${spec.names.snake}"]`,
    );
  } else {
    sections.push("[tool.uv]\npackage = false");
  }
  return `${[...sections, ...py.extraToml].join("\n\n")}\n`;
}

function gitignore(draft: Draft): string {
  const node = Object.keys(draft.pkg.scripts).length > 0;
  const lines = [
    ...(node ? ["node_modules/"] : []),
    ...draft.gitignore,
    ".env",
    ".env.*",
    "!.env.example",
    "*.log",
    ".DS_Store",
  ];
  return `${[...new Set(lines)].join("\n")}\n`;
}

/** `secret` fills in values marked as generated. Left out, they stay empty for .env.example. */
export function envFile(draft: Draft, secret?: () => string): string {
  return draft.env
    .map(({ key, value, comment, generate }) => {
      const content = generate && secret ? secret() : value;
      return `${comment ? `# ${comment}\n` : ""}${key}=${content}\n`;
    })
    .join("");
}

const commandLabels: [keyof Draft["commands"], string][] = [
  ["dev", "Run it while you work"],
  ["build", "Build for production"],
  ["start", "Run the production build"],
  ["test", "Run the tests"],
  ["lint", "Check for problems"],
  ["format", "Format the code"],
  ["typecheck", "Check types"],
];

function commandTable(draft: Draft): string {
  const rows = commandLabels
    .filter(([key]) => draft.commands[key])
    .map(([key, label]) => `| \`${draft.commands[key]}\` | ${label} |`);
  return rows.length ? `| Command | What it does |\n| --- | --- |\n${rows.join("\n")}\n` : "";
}

const layoutList = (draft: Draft) =>
  Object.entries(draft.layout)
    .map(([file, about]) => `- \`${file}\`: ${about}`)
    .join("\n");

const plainText = (text: string) => text.replace(/([\\`*_{}[\]<>#|])/g, "\\$1");

/** Go, Rust and Java read real environment variables, so they get no .env file. */
export const hasDotEnv = (draft: Draft): boolean =>
  !draft.external && draft.env.some((e) => !e.comment?.startsWith("Read from"));

function setupSteps(spec: ProjectSpec, template: Template, draft: Draft): string[] {
  const install = draft.external
    ? ["composer install"]
    : [
        ...installCommands(template.runtime, spec.pm).map(formatCommand),
        ...draft.extraInstall.map((c) => `${c.cmd} ${c.args.join(" ")} --prefix ${c.cwd}`),
      ];
  const env = hasDotEnv(draft) ? ["cp .env.example .env"] : [];
  return [...install, ...env];
}

function readme(spec: ProjectSpec, template: Template, draft: Draft): string {
  const steps = setupSteps(spec, template, draft);
  const shell = [...steps, ...draft.setup.map((s) => s.command)];
  const parts = [
    `# ${plainText(spec.names.display)}`,
    `${template.label} project in ${languageLabels[spec.language]}, created with [ValidStart](https://github.com/thevalidcreative/validstart).`,
  ];
  if (shell.length || draft.commands.dev) {
    parts.push("## Getting started");
    if (shell.length) parts.push(`\`\`\`sh\n${shell.join("\n")}\n\`\`\``);
    if (draft.commands.dev) {
      parts.push(
        `Then start it with \`${draft.commands.dev}\`${draft.url ? ` and open ${draft.url}` : ""}.`,
      );
    }
  }
  if (draft.alongside) {
    parts.push(`To ${draft.alongside.why}: \`${draft.alongside.command}\`.`);
  }
  const table = commandTable(draft);
  if (table) parts.push("## Commands", table.trim());
  if (Object.keys(draft.layout).length) parts.push("## Where things are", layoutList(draft));
  if (spec.addons.includes("auth")) {
    parts.push(
      "## Signing in",
      "Better Auth serves `/api/auth/*`. Create an account with `POST /api/auth/sign-up/email` " +
        "(`name`, `email`, `password`) and sign in with `POST /api/auth/sign-in/email`. " +
        "Set `BETTER_AUTH_URL` to your public address when you deploy.",
    );
  }
  if (spec.addons.includes("docker")) {
    const port = {
      node: 3000,
      python: 8000,
      go: 3000,
      rust: 3000,
      java: 8080,
      php: 8000,
      static: 80,
    }[template.runtime];
    const inner = template.type === "frontend" ? 80 : port;
    const outer = inner === 80 ? 8080 : inner;
    parts.push(
      "## Docker",
      `\`\`\`sh\ndocker build -t ${spec.names.slug} .\ndocker run --rm -p ${outer}:${inner} ${hasDotEnv(draft) ? "--env-file .env " : ""}${spec.names.slug}\n\`\`\``,
    );
  }
  if (spec.addons.includes("docker") && draft.env.some((e) => e.key === "DATABASE_URL")) {
    parts.push(
      "Inside a container, `localhost` is the container itself. Set `DATABASE_URL` to a database it can reach, and create the tables there first.",
    );
  }
  return `${parts.join("\n\n")}\n`;
}

export function agentsMd(spec: ProjectSpec, template: Template, draft: Draft): string {
  const steps = setupSteps(spec, template, draft);
  const checks = [draft.commands.lint, draft.commands.typecheck, draft.commands.test]
    .filter((c) => c !== undefined)
    .map((c) => `\`${c}\``);
  const rules = [
    ...(spec.pm && template.runtime === "node"
      ? [`Use ${spec.pm} for dependencies. Don't add another lock file.`]
      : []),
    ...(spec.pm === "uv" ? ["Add dependencies with `uv add`. Don't edit `uv.lock` by hand."] : []),
    ...(spec.pm === "pip"
      ? [
          "List run-time dependencies in both `pyproject.toml` and `requirements.txt`, and development ones in both `pyproject.toml` and `requirements-dev.txt`.",
        ]
      : []),
    ...(draft.env.length
      ? ["Never commit `.env`. When you add a variable, add it to `.env.example` too."]
      : []),
    ...(checks.length
      ? [`Before you finish, run ${checks.join(", ")} and fix what they report.`]
      : []),
  ];
  const parts = [
    "# AGENTS.md",
    `Instructions for coding agents working on this project. It is a ${template.label} project in ${languageLabels[spec.language]}.`,
    ...(steps.length ? ["## Setup", `\`\`\`sh\n${steps.join("\n")}\n\`\`\``] : []),
    ...(commandTable(draft) ? ["## Commands", commandTable(draft).trim()] : []),
    ...(layoutList(draft) ? ["## Layout", layoutList(draft)] : []),
    ...(rules.length ? ["## Rules", rules.map((rule) => `- ${rule}`).join("\n")] : []),
  ];
  return `${parts.join("\n\n")}\n`;
}

function licenseText(spec: ProjectSpec): string {
  const copyright = `Copyright (c) ${new Date().getFullYear()} ${spec.author || spec.names.display}`;
  if (spec.license === "isc") {
    return `ISC License

${copyright}

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
`;
  }
  return `MIT License

${copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
}
