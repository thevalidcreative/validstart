import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { usageError } from "./errors.js";

export interface Names {
  /** What people see in titles, e.g. "My App". */
  display: string;
  /** npm, PyPI, crate, Maven artifact and binary name: lower-case letters, digits and dashes. */
  slug: string;
  /** npm package name. Differs from slug only for scoped names. */
  npm: string;
  /** Identifier for Python modules and Rust library crates. */
  snake: string;
  /** Identifier for Go and Java packages. */
  flat: string;
  /** Identifier for PHP namespaces and Java classes. */
  pascal: string;
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Words that break as a package or module name in at least one supported language. */
const RESERVED = new Set(
  (
    "abstract and as assert async await break case catch class const continue core crate def default del do " +
    "else enum except extends false final finally for from func function global go goto if import in int " +
    "interface is lambda let loop main match mod move native new none nonlocal not null or package pass " +
    "private protected public raise return self static std struct super switch test tests this throw trait " +
    "true try type unsafe use var void while with yield node_modules favicon json string site build dist " +
    "src app lib php java time random logging email http typing"
  ).split(" "),
);

export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/, "");
}

export function deriveNames(base: string, scope?: string): Names {
  let slug = slugify(base) || "my-app";
  if (/^[0-9]/.test(slug)) slug = `app-${slug}`;
  if (RESERVED.has(slug)) slug = `${slug}-app`;
  const words = slug.split("-");
  return {
    display: base,
    slug,
    npm: scope ? `${scope}/${slug}` : slug,
    snake: words.join("_"),
    flat: words.join(""),
    pascal: words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(""),
  };
}

export interface Target {
  dir: string;
  names: Names;
}

/** Returns a message when the name cannot be used, or undefined when it is fine. */
export function validateProjectName(input: string): string | undefined {
  const value = input.trim();
  if (!value) return "Enter a project name.";
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point
  if (/[\u0000-\u001f\u007f]/.test(value)) return "The name contains control characters.";
  if (value.startsWith("-")) return "The name can't start with a dash.";
  if (value.startsWith("~")) return "Use a full path or $HOME instead of ~.";
  const withoutDrive = value.replace(/^[A-Za-z]:(?=[\\/])/, "");
  if (/[<>:"|?*]/.test(withoutDrive)) return "The name can't contain < > : \" | ? or *.";
  for (const part of withoutDrive.split(/[\\/]/)) {
    if (WINDOWS_RESERVED.test(part)) return `"${part}" is a reserved name on Windows.`;
    if (part !== "." && part !== ".." && /[. ]$/.test(part)) {
      return "Folder names can't end with a dot or a space.";
    }
  }
  return undefined;
}

export function resolveTarget(input: string, cwd = process.cwd()): Target {
  const value = input.trim();
  const problem = validateProjectName(value);
  if (problem) throw usageError(problem, "Example: validstart create my-app");

  const scoped = /^(@[a-z0-9~-][a-z0-9._~-]*)\/([^/\\]+)$/i.exec(value);
  const scope = scoped?.[1]?.toLowerCase();
  const dir = path.resolve(cwd, scoped?.[2] ?? value);
  assertSafeDirectory(dir, cwd);
  return { dir, names: deriveNames(path.basename(dir), scope) };
}

/** The home folder, the disk root and parents of the current folder are never a project. */
function assertSafeDirectory(dir: string, cwd: string): void {
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const target = real(dir);
  const here = real(cwd);
  const isParent =
    here !== target && here.startsWith(target.endsWith(path.sep) ? target : target + path.sep);
  if (isParent || target === path.parse(target).root || target === real(homedir())) {
    throw usageError(`Refusing to create a project in ${dir}.`, "Choose a new folder for it.");
  }
}
