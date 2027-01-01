import { addonsFor, addons as allAddons } from "../addons/index.js";
import {
  type Config,
  loadConfig,
  parseSetting,
  readConfigFile,
  saveUserConfig,
  settingNames,
  userConfigPath,
} from "../core/config.js";
import { CliError, usageError } from "../core/errors.js";
import { defaultPm, type PackageManager, pmsFor } from "../core/pm.js";
import { checkTool, requiredTools, tools } from "../core/tools.js";
import { color, createUi } from "../core/ui.js";
import { findTemplate, languageLabels, projectTypes, templates } from "../templates/index.js";
import { assertPresetName, printJson } from "./create.js";

interface JsonOption {
  json?: boolean;
}

export function list(options: JsonOption): void {
  if (options.json) {
    printJson({
      templates: templates.map((t) => ({
        id: t.id,
        name: t.label,
        description: t.hint,
        type: t.type,
        languages: t.languages,
        addons: addonsFor(t).map((a) => a.id),
        packageManagers: pmsFor(t.runtime),
      })),
      addons: allAddons.map((a) => ({
        id: a.id,
        name: a.label,
        description: a.hint,
        default: a.default ?? false,
        conflicts: a.conflicts ?? [],
        requires: a.requires ?? [],
      })),
    });
    return;
  }
  const ui = createUi(options);
  const width = Math.max(...templates.map((t) => t.id.length)) + 2;
  for (const type of projectTypes) {
    ui.log(`\n${color.bold(type.label)}`);
    for (const t of templates.filter((x) => x.type === type.id)) {
      const languages = t.languages.map((l) => languageLabels[l]).join(", ");
      ui.log(
        `  ${color.cyan(t.id.padEnd(width))}${t.label}, ${t.hint} ${color.dim(`(${languages})`)}`,
      );
    }
  }
  ui.log(`\n${color.bold("Add-ons")}`);
  for (const a of allAddons) ui.log(`  ${color.cyan(a.id.padEnd(width))}${a.label}, ${a.hint}`);
  ui.log(`\nStart with: ${color.cyan("validstart create my-app --template <name>")}\n`);
}

export async function doctor(
  templateId: string | undefined,
  options: JsonOption & { pm?: string },
): Promise<void> {
  const ui = createUi(options);
  const template = templateId ? findTemplate(templateId) : undefined;
  let needed: string[] | undefined;
  if (template) {
    const allowed = pmsFor(template.runtime);
    if (options.pm && !allowed.includes(options.pm as PackageManager)) {
      throw usageError(
        `${options.pm} can't be used with ${template.label}.`,
        `Use one of: ${allowed.join(", ") || "none"}.`,
      );
    }
    const pm = (options.pm as PackageManager | undefined) ?? defaultPm(template.runtime);
    needed = ["node", "git", ...requiredTools(template, pm)];
  }
  const chosen = tools.filter((t) => !needed || needed.includes(t.id));
  const results = await Promise.all(chosen.map(checkTool));
  const failed = template ? results.filter((r) => !r.ok && r.id !== "git") : [];

  if (ui.json) {
    printJson({ ok: failed.length === 0, tools: results });
  } else {
    ui.log();
    for (const r of results) {
      const mark = r.ok
        ? color.green("ok     ")
        : r.installed
          ? color.yellow("old    ")
          : color.dim("missing");
      const detail = r.ok ? "" : r.installed ? `needs ${r.minimum} or newer, ${r.url}` : r.url;
      ui.log(
        `  ${mark} ${r.id.padEnd(9)} ${(r.version ?? "").padEnd(9)} ${color.dim(r.usedFor)}${detail ? `  ${detail}` : ""}`,
      );
    }
    if (!template) ui.log("\nYou only need the tools for the languages you use.\n");
    else if (!failed.length) ui.log(`\n${color.green(`Ready for ${template.label}.`)}\n`);
    else ui.log();
  }
  if (failed.length && !ui.json) {
    throw new CliError(`${template?.label} needs: ${failed.map((r) => r.id).join(", ")}.`, {
      code: "TOOL_MISSING",
    });
  }
  if (failed.length) process.exitCode = 1;
}

export function presetList(options: JsonOption): void {
  const { presets } = loadConfig();
  if (options.json) {
    printJson({ presets });
    return;
  }
  const ui = createUi(options);
  const names = Object.keys(presets);
  if (!names.length) {
    ui.log("No presets yet. Add --save-preset <name> to a create command to make one.");
    return;
  }
  for (const name of names) {
    const p = presets[name];
    const parts = [
      p?.from ?? p?.template,
      p?.language,
      p?.addons?.join(", "),
      p?.packageManager ?? p?.pythonManager,
    ];
    ui.log(`${color.cyan(name)}  ${parts.filter(Boolean).join("  ")}`);
  }
}

export async function presetRemove(name: string, options: JsonOption): Promise<void> {
  assertPresetName(name);
  const config = readConfigFile(userConfigPath());
  if (!Object.hasOwn(config.presets, name)) {
    throw usageError(`There is no preset called "${name}" in ${userConfigPath()}.`);
  }
  delete config.presets[name];
  await saveUserConfig(config);
  if (options.json) printJson({ ok: true, removed: name });
  else createUi(options).log(`Removed the preset "${name}".`);
}

export async function config(
  action: string,
  key: string | undefined,
  value: string | undefined,
  options: JsonOption,
): Promise<void> {
  const ui = createUi(options);
  const file = userConfigPath();
  if (action === "path") {
    if (options.json) printJson({ path: file });
    else ui.log(file);
    return;
  }
  if (action === "list") {
    const { defaults } = loadConfig();
    if (options.json) printJson({ defaults });
    else if (!Object.keys(defaults).length) {
      ui.log(`No defaults saved. Settings: ${settingNames.join(", ")}.`);
    } else {
      for (const [name, item] of Object.entries(defaults)) ui.log(`${name}=${item}`);
    }
    return;
  }
  if (!key) throw usageError(`Say which setting: ${settingNames.join(", ")}.`);
  const saved: Config = readConfigFile(file);
  if (action === "set") {
    if (value === undefined)
      throw usageError(
        `Say what ${key} should be.`,
        `Example: validstart config set packageManager pnpm`,
      );
    const [name, parsed] = parseSetting(key, value);
    saved.defaults[name] = parsed;
  } else if (action === "unset") {
    if (!settingNames.includes(key as never))
      throw usageError(`Unknown setting "${key}".`, `Settings: ${settingNames.join(", ")}.`);
    delete saved.defaults[key as never];
  } else {
    throw usageError(`Unknown action "${action}".`, "Use list, set, unset or path.");
  }
  await saveUserConfig(saved);
  if (options.json) printJson({ ok: true, defaults: saved.defaults });
  else ui.log(action === "set" ? `Saved ${key}=${value}` : `Removed ${key}`);
}
