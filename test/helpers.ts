import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { onTestFinished } from "vitest";
import { deriveNames } from "../src/core/names.js";
import { defaultPm } from "../src/core/pm.js";
import type { ProjectSpec } from "../src/core/types.js";
import { templates } from "../src/templates/index.js";

export const bin = fileURLToPath(new URL("../dist/index.js", import.meta.url));

/**
 * A folder that is removed when the test ends. Tests that run at the same time have to pass
 * their own `onTestFinished`, or one of them removes the folder of another.
 */
export async function tempDir(finished = onTestFinished): Promise<string> {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "validstart-test-")));
  finished(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

/** Runs the real command without a terminal, away from the developer's own settings. */
export async function cli(cwd: string, args: string[], env: Record<string, string> = {}) {
  const result = await execa(process.execPath, [bin, ...args], {
    cwd,
    reject: false,
    stdin: "ignore",
    env: { VALIDSTART_CONFIG: path.join(cwd, ".test-config.json"), NO_COLOR: "1", ...env },
  });
  return {
    code: result.exitCode,
    out: String(result.stdout),
    err: String(result.stderr),
    json: () => JSON.parse(String(result.stdout)),
  };
}

export const read = (...parts: string[]) => readFile(path.join(...parts), "utf8");

/** Every file and its content. Paths have forward slashes on every system. */
export async function tree(dir: string): Promise<Record<string, string>> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
  return Object.fromEntries(
    await Promise.all(
      files
        .sort()
        .map(
          async (f) =>
            [path.relative(dir, f).replaceAll("\\", "/"), await readFile(f, "utf8")] as const,
        ),
    ),
  );
}

export function specFor(template: string, overrides: Partial<ProjectSpec> = {}): ProjectSpec {
  const found = templates.find((t) => t.id === template);
  if (!found?.languages[0]) throw new Error(`No template ${template}`);
  return {
    names: deriveNames("my-app"),
    template,
    language: found.languages[0],
    addons: [],
    pm: defaultPm(found.runtime),
    license: "none",
    author: "",
    ...overrides,
  };
}
