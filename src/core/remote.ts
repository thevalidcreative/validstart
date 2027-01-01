import { cp, lstat, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { CliError, usageError } from "./errors.js";
import { run } from "./exec.js";
import type { Names } from "./names.js";
import type { Runtime } from "./types.js";

export interface RemoteSource {
  url: string;
  ref?: string;
  subdir?: string;
}

const hosts: Record<string, string> = {
  github: "https://github.com",
  gh: "https://github.com",
  gitlab: "https://gitlab.com",
  bitbucket: "https://bitbucket.org",
};

/**
 * Accepts owner/repo, owner/repo/folder, gitlab:owner/repo, any Git URL and local paths.
 * Add #branch-or-tag to any of them, and #ref:folder for a folder in a full URL.
 */
export function parseSource(input: string): RemoteSource {
  const value = input.trim();
  const bad = () =>
    usageError(
      `"${input}" isn't a template source.`,
      "Use owner/repo, owner/repo/folder, gitlab:owner/repo or a full Git URL. Add #tag to pick a version.",
    );
  if (!value || value.startsWith("-")) throw bad();
  const [location = "", fragment = ""] = splitOnce(value, "#");
  const [ref, folder] = splitOnce(fragment, ":");
  if (ref.startsWith("-")) throw bad();
  const options = { ...(ref ? { ref } : {}), ...(folder ? { subdir: cleanSubdir(folder) } : {}) };

  if (/^(https?|ssh|git|file):\/\//.test(location) || /^[\w.-]+@[\w.-]+:/.test(location)) {
    return { url: location, ...options };
  }
  if (/^(\.{1,2}[\\/]|[\\/]|[A-Za-z]:[\\/])/.test(location)) {
    return { url: path.resolve(location), ...options };
  }
  const match = /^(?:([a-z]+):)?([\w.-]+)\/([\w.-]+)((?:\/[^/]+)*)\/?$/.exec(location);
  const host = match ? hosts[match[1] ?? "github"] : undefined;
  if (!match || !host) throw bad();
  const subdir = match[4] ? cleanSubdir(match[4].slice(1)) : undefined;
  return {
    url: `${host}/${match[2]}/${match[3]?.replace(/\.git$/, "")}.git`,
    ...options,
    ...(subdir ? { subdir } : {}),
  };
}

function splitOnce(text: string, separator: string): [string, string] {
  const at = text.indexOf(separator);
  return at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + 1)];
}

function cleanSubdir(folder: string): string {
  const parts = folder.split(/[\\/]/).filter(Boolean);
  if (parts.includes("..")) throw usageError("The template folder can't contain `..`.");
  return parts.join("/");
}

/** Clones into a temporary folder and returns the template folder inside it. */
export async function fetchTemplate(
  source: RemoteSource,
  signal?: AbortSignal,
): Promise<{ dir: string; cleanup(): Promise<void> }> {
  const temp = await realpath(await mkdtemp(path.join(tmpdir(), "validstart-")));
  const cleanup = () => rm(temp, { recursive: true, force: true, maxRetries: 3 });
  try {
    const clone = path.join(temp, "repo");
    await run(
      {
        cmd: "git",
        args: [
          "-c",
          "core.symlinks=false",
          "clone",
          "--quiet",
          "--depth=1",
          ...(source.ref ? [`--branch=${source.ref}`] : []),
          "--",
          source.url,
          clone,
        ],
      },
      { cwd: temp, ...(signal ? { signal } : {}) },
    ).catch((error: unknown) => {
      if (error instanceof CliError && error.code === "COMMAND_FAILED") {
        throw new CliError(
          `Couldn't download ${source.url}${source.ref ? ` at ${source.ref}` : ""}.`,
          {
            code: "TEMPLATE_FETCH_FAILED",
            hint: `Check the address and that you have access to it.\n${error.message.split("\n").slice(-2).join("\n")}`,
          },
        );
      }
      throw error;
    });
    const dir = path.join(clone, source.subdir ?? "");
    const inside = await realpath(dir).catch(() => undefined);
    const stat = inside ? await lstat(inside) : undefined;
    if (
      !inside ||
      !stat?.isDirectory() ||
      !(inside === clone || inside.startsWith(clone + path.sep))
    ) {
      throw new CliError(`There is no folder "${source.subdir}" in that template.`, {
        code: "TEMPLATE_FETCH_FAILED",
      });
    }
    await rm(path.join(clone, ".git"), { recursive: true, force: true, maxRetries: 3 });
    return { dir: inside, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** Every file below a folder, with forward slashes. Symbolic links are left out. */
export async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"),
    )
    .sort();
}

export async function copyTemplate(from: string, to: string): Promise<void> {
  await cp(from, to, {
    recursive: true,
    filter: async (file) => !(await lstat(file)).isSymbolicLink(),
  });
}

/** Gives the copied project its own name. Nothing else in the template is changed. */
export async function renameProject(dir: string, names: Names): Promise<void> {
  const file = path.join(dir, "package.json");
  const text = await readFile(file, "utf8").catch(() => undefined);
  if (!text) return;
  try {
    const pkg = JSON.parse(text);
    if (typeof pkg.name !== "string") return;
    pkg.name = names.npm;
    await writeFile(file, `${JSON.stringify(pkg, null, 2)}\n`);
  } catch {
    // A template may ship a package.json that is not plain JSON. Leave it alone.
  }
}

export function detectRuntime(files: Iterable<string>): Runtime | undefined {
  const names = new Set(files);
  if (names.has("package.json")) return "node";
  if (names.has("pyproject.toml") || names.has("requirements.txt")) return "python";
  if (names.has("go.mod")) return "go";
  if (names.has("Cargo.toml")) return "rust";
  if (names.has("pom.xml") || names.has("build.gradle") || names.has("build.gradle.kts"))
    return "java";
  if (names.has("composer.json")) return "php";
  return undefined;
}

const lockFiles = {
  "pnpm-lock.yaml": "pnpm",
  "yarn.lock": "yarn",
  "bun.lock": "bun",
  "bun.lockb": "bun",
  "package-lock.json": "npm",
  "uv.lock": "uv",
} as const;

/** The manager a project already uses, judged by its lock file. */
export function detectPm(files: Iterable<string>) {
  const names = new Set(files);
  for (const [file, pm] of Object.entries(lockFiles)) if (names.has(file)) return pm;
  return undefined;
}
