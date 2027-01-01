import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CliError } from "./errors.js";
import type { ProjectSpec } from "./types.js";

export const MANIFEST = ".validstart.json";

/** Saved in each project so `validstart add` knows what was generated and what you changed. */
export interface Manifest {
  validstart: string;
  project: ProjectSpec;
  /** Path -> short hash of the content as generated. */
  files: Record<string, string>;
}

export const hash = (content: string): string =>
  createHash("sha256").update(content.replaceAll("\r\n", "\n")).digest("hex").slice(0, 16);

export function createManifest(
  version: string,
  project: ProjectSpec,
  files: Map<string, string>,
): string {
  const manifest: Manifest = {
    validstart: version,
    project,
    files: Object.fromEntries([...files].map(([file, content]) => [file, hash(content)])),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export async function readManifest(dir: string): Promise<Manifest | undefined> {
  let text: string;
  try {
    text = await readFile(path.join(dir, MANIFEST), "utf8");
  } catch {
    return undefined;
  }
  try {
    const value = JSON.parse(text) as Manifest;
    if (
      !value.project?.template ||
      !value.project.names?.slug ||
      !Array.isArray(value.project.addons)
    ) {
      throw new Error("incomplete");
    }
    return { ...value, files: value.files ?? {} };
  } catch {
    throw new CliError(`${MANIFEST} can't be read.`, {
      hint: "Restore it from version control, or delete it to use only the general add-ons.",
    });
  }
}
