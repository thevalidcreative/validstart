import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { CliError, usageError } from "./errors.js";
import { NODE_PMS, type PackageManager, PYTHON_PMS } from "./pm.js";

/** Settings that can be saved as defaults or as part of a preset. */
export interface Settings {
  packageManager?: PackageManager;
  pythonManager?: PackageManager;
  license?: "mit" | "isc" | "none";
  author?: string;
  git?: boolean;
  install?: boolean;
}

export interface Preset extends Settings {
  template?: string;
  language?: string;
  addons?: string[];
  from?: string;
}

export interface Config {
  defaults: Settings;
  presets: Record<string, Preset>;
}

export const PROJECT_CONFIG = "validstart.config.json";

export function userConfigPath(): string {
  if (process.env.VALIDSTART_CONFIG) return path.resolve(process.env.VALIDSTART_CONFIG);
  const base =
    process.env.XDG_CONFIG_HOME ??
    (process.platform === "win32" ? process.env.APPDATA : undefined) ??
    path.join(homedir(), ".config");
  return path.join(base, "validstart", "config.json");
}

const validators: Record<keyof Settings, (value: unknown) => string | undefined> = {
  packageManager: (v) => oneOf(v, NODE_PMS),
  pythonManager: (v) => oneOf(v, PYTHON_PMS),
  license: (v) => oneOf(v, ["mit", "isc", "none"]),
  author: (v) => (typeof v === "string" ? undefined : "text"),
  git: (v) => (typeof v === "boolean" ? undefined : "true or false"),
  install: (v) => (typeof v === "boolean" ? undefined : "true or false"),
};

const oneOf = (value: unknown, options: readonly string[]) =>
  options.includes(value as string) ? undefined : options.join(", ");

export const settingNames = Object.keys(validators) as (keyof Settings)[];

const presetFields: Record<string, (value: unknown) => string | undefined> = {
  ...validators,
  template: (v) => (typeof v === "string" ? undefined : "text"),
  language: (v) => (typeof v === "string" ? undefined : "text"),
  from: (v) => (typeof v === "string" ? undefined : "text"),
  addons: (v) =>
    Array.isArray(v) && v.every((item) => typeof item === "string") ? undefined : "a list of names",
};

function check(
  file: string,
  where: string,
  value: unknown,
  fields: Record<string, (value: unknown) => string | undefined>,
): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw usageError(`${file}: "${where}" has to be an object.`);
  }
  for (const [key, item] of Object.entries(value)) {
    const validate = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (!validate) {
      throw usageError(
        `${file}: unknown setting "${where}.${key}".`,
        `Known settings: ${Object.keys(fields).join(", ")}.`,
      );
    }
    const expected = validate(item);
    if (expected) throw usageError(`${file}: "${where}.${key}" has to be ${expected}.`);
  }
}

export function readConfigFile(file: string): Config {
  if (!existsSync(file)) return { defaults: {}, presets: {} };
  let raw: Partial<Config>;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new CliError(`${file} isn't valid JSON: ${(error as Error).message}`, {
      code: "USAGE",
      exitCode: 2,
      hint: "Fix the file, or delete it to go back to the defaults.",
    });
  }
  check(file, "config", raw, {
    defaults: () => undefined,
    presets: () => undefined,
    $schema: () => undefined,
  });
  const defaults = raw.defaults ?? {};
  const presets = raw.presets ?? {};
  check(file, "defaults", defaults, validators);
  if (typeof presets !== "object" || Array.isArray(presets)) {
    throw usageError(`${file}: "presets" has to be an object.`);
  }
  for (const [name, preset] of Object.entries(presets))
    check(file, `presets.${name}`, preset, presetFields);
  return { defaults, presets };
}

/** The user's file, then validstart.config.json in the current folder, which wins. */
export function loadConfig(cwd = process.cwd()): Config {
  const user = readConfigFile(userConfigPath());
  const project = readConfigFile(path.join(cwd, PROJECT_CONFIG));
  return {
    defaults: { ...user.defaults, ...project.defaults },
    presets: { ...user.presets, ...project.presets },
  };
}

export async function saveUserConfig(config: Config): Promise<string> {
  const file = userConfigPath();
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(config, null, 2)}\n`);
  await rename(temp, file);
  return file;
}

/** Turns "true", "false" and text from the command line into a checked setting. */
export function parseSetting(name: string, text: string): [keyof Settings, never] {
  if (!settingNames.includes(name as keyof Settings)) {
    throw usageError(`Unknown setting "${name}".`, `Settings: ${settingNames.join(", ")}.`);
  }
  const key = name as keyof Settings;
  const value = text === "true" ? true : text === "false" ? false : text;
  const expected = validators[key](value);
  if (expected) throw usageError(`"${name}" has to be ${expected}.`);
  return [key, value as never];
}
