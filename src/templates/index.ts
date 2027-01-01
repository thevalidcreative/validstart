import { closest, usageError } from "../core/errors.js";
import type { Language, ProjectType, Template } from "../core/types.js";
import { goTemplates } from "./go.js";
import { javaTemplates } from "./java.js";
import { metaTemplates } from "./meta.js";
import { nodeTemplates } from "./node.js";
import { phpTemplates } from "./php.js";
import { pythonTemplates } from "./python.js";
import { rustTemplates } from "./rust.js";
import { staticTemplate, viteTemplates } from "./vite.js";

export const templates: Template[] = [
  ...viteTemplates,
  ...metaTemplates,
  staticTemplate,
  ...nodeTemplates,
  ...pythonTemplates,
  ...goTemplates,
  ...rustTemplates,
  ...javaTemplates,
  ...phpTemplates,
];

export const projectTypes: { id: ProjectType; label: string; hint: string }[] = [
  { id: "frontend", label: "Frontend", hint: "websites and single-page apps" },
  { id: "backend", label: "Backend", hint: "APIs and servers" },
  { id: "fullstack", label: "Fullstack", hint: "pages and server code together" },
  { id: "cli", label: "CLI tool", hint: "command-line programs" },
  { id: "library", label: "Library / package", hint: "code other projects import" },
];

export const languageLabels: Record<Language, string> = {
  typescript: "TypeScript",
  javascript: "JavaScript",
  python: "Python",
  go: "Go",
  rust: "Rust",
  java: "Java",
  php: "PHP",
  html: "HTML/CSS",
};

/** Other spellings people are likely to type. */
const templateAliases: Record<string, string> = {
  nextjs: "next",
  "next.js": "next",
  nestjs: "nest",
  solidjs: "solid",
  vanilla: "static",
  html: "static",
  spring: "spring-boot",
  "actix-web": "actix",
  "axum-api": "axum",
  tsup: "node-lib",
  tsdown: "node-lib",
  htmx: "fastapi-htmx",
};

/** Options from ValidStart 1.x that are gone, and what to use now. */
const retired: Record<string, string> = {
  remix: "Remix became React Router. Use `--template react-router`.",
  meteor: "It never worked in ValidStart. Use `npx meteor create`.",
  blitz: "Use `--template next`, which Blitz is built on.",
  trpc: "The old tRPC starter needed a running database to build. Use `--template next`.",
  buffalo: "It needed a separate generator. Use `--template echo-react`.",
  yew: "Use `--template axum` for a Rust server.",
  rails: "It was listed but never implemented. Use `rails new`.",
  aspnet: "It was listed but never implemented. Use `dotnet new webapi`.",
  oclif: "Use `--template commander`, or `npx oclif generate`.",
  enquirer: "Use `--template commander`.",
  structopt: "StructOpt is now part of Clap. Use `--template clap`.",
  poetry: "Use `--template python-lib`, which works with uv and pip.",
  setuptools: "Use `--template python-lib`, which works with uv and pip.",
  rollup: "Use `--template node-lib`.",
  esbuild: "Use `--template node-lib`.",
  swc: "Use `--template node-lib`.",
};

const languageAliases: Record<string, Language> = {
  ts: "typescript",
  js: "javascript",
  py: "python",
  golang: "go",
  rs: "rust",
  css: "html",
  "html/css": "html",
};

export function findTemplate(input: string): Template {
  const id = input.trim().toLowerCase();
  const found = templates.find((t) => t.id === (templateAliases[id] ?? id));
  if (found) return found;
  const gone = retired[id.replace(/\.js$/, "")];
  if (gone) throw usageError(`The "${input}" template is no longer offered.`, gone);
  const near = closest(id, [...templates.map((t) => t.id), ...Object.keys(templateAliases)]);
  throw usageError(
    `There is no template called "${input}".`,
    near
      ? `Did you mean "${templateAliases[near] ?? near}"? Run \`validstart list\` to see them all.`
      : "Run `validstart list` to see them all.",
  );
}

export function parseLanguage(input: string): Language {
  const id = input.trim().toLowerCase();
  const language = languageAliases[id] ?? id;
  if (language in languageLabels) return language as Language;
  throw usageError(
    `Unknown language "${input}".`,
    `Use one of: ${Object.keys(languageLabels).join(", ")}.`,
  );
}

export function templatesOfType(type: ProjectType): Template[] {
  return templates.filter((t) => t.type === type || t.alsoIn?.includes(type));
}
