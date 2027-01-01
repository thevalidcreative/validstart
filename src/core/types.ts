import type { Command } from "./exec.js";
import type { Names } from "./names.js";
import type { PackageManager } from "./pm.js";

export type Runtime = "node" | "python" | "go" | "rust" | "java" | "php" | "static";
export type ProjectType = "frontend" | "backend" | "fullstack" | "cli" | "library";
export type Language =
  "typescript" | "javascript" | "python" | "go" | "rust" | "java" | "php" | "html";

export type License = "mit" | "isc" | "none";

/** Everything that decides what a generated project looks like. */
export interface ProjectSpec {
  names: Names;
  template: string;
  language: Language;
  addons: string[];
  pm: PackageManager | undefined;
  license: License;
  author: string;
}

export interface Context extends ProjectSpec {
  ts: boolean;
  /** "ts" or "js". */
  ext: string;
  /** "tsx" or "jsx". */
  extx: string;
  has(addon: string): boolean;
  /** Returns the text only for TypeScript projects. Keeps one source for both languages. */
  t(text: string): string;
}

/** Commands shown in the README, AGENTS.md, CI and the closing summary. */
export interface ProjectCommands {
  dev?: string;
  build?: string;
  start?: string;
  test?: string;
  lint?: string;
  format?: string;
  typecheck?: string;
}

export interface Draft {
  files: Record<string, string>;
  /** Used for Node projects. Written as package.json. */
  pkg: {
    fields: Record<string, unknown>;
    scripts: Record<string, string>;
    dependencies: string[];
    devDependencies: string[];
  };
  /** Used for Python projects. Written as pyproject.toml (and requirements files for pip). */
  py: {
    dependencies: string[];
    devDependencies: string[];
    scripts: Record<string, string>;
    /** Installable package (library or CLI) rather than an application. */
    packaged: boolean;
    extraToml: string[];
  };
  /** `generate` fills .env with a random secret and leaves .env.example empty. */
  env: { key: string; value: string; comment?: string; generate?: boolean }[];
  gitignore: string[];
  commands: ProjectCommands;
  url?: string;
  /** Where the code starts, for README and AGENTS.md: path -> description. */
  layout: Record<string, string>;
  /** Extra setup steps a person has to run, in order. */
  setup: { command: string; why: string }[];
  /** A second command to keep running next to `commands.dev`. */
  alongside?: { command: string; why: string };
  /** A Node package in a subfolder, e.g. the frontend of a Go app. */
  nested?: { dir: string; name: string; pkg: Draft["pkg"] };
  /** Install steps beyond the main package manager, e.g. a nested frontend. */
  extraInstall: Command[];
  /** An official generator that creates the project before our files are added. */
  external?: Command & { tool: string };
}

export interface Template {
  id: string;
  label: string;
  hint: string;
  type: ProjectType;
  /** Other menus the template also appears in. */
  alsoIn?: ProjectType[];
  runtime: Runtime;
  languages: Language[];
  /** Add-ons that work with this template. "agents" and "ci" are always available. */
  addons: string[];
  build(ctx: Context, draft: Draft): void;
}

export interface Addon {
  id: string;
  label: string;
  hint: string;
  default?: boolean;
  requires?: string[][];
  conflicts?: string[];
  apply(ctx: Context, draft: Draft, template: Template): void;
}
