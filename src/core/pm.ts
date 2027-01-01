import type { Command } from "./exec.js";
import { which } from "./exec.js";
import type { Runtime } from "./types.js";

export const NODE_PMS = ["npm", "pnpm", "yarn", "bun"] as const;
export const PYTHON_PMS = ["uv", "pip"] as const;
export type PackageManager = (typeof NODE_PMS)[number] | (typeof PYTHON_PMS)[number];

export function pmsFor(runtime: Runtime): readonly PackageManager[] {
  if (runtime === "node") return NODE_PMS;
  if (runtime === "python") return PYTHON_PMS;
  return [];
}

/** The manager that launched us (npx, pnpm dlx, bunx...), otherwise npm. uv if present for Python. */
export function defaultPm(runtime: Runtime): PackageManager | undefined {
  if (runtime === "node") {
    const agent = process.env.npm_config_user_agent?.split("/")[0];
    return NODE_PMS.find((pm) => pm === agent) ?? "npm";
  }
  if (runtime === "python") return which("uv") ? "uv" : "pip";
  return undefined;
}

export const pythonCommand = process.platform === "win32" ? "python" : "python3";
const venvBin = process.platform === "win32" ? ".venv\\Scripts\\" : ".venv/bin/";

/** How a person runs a package.json script with this manager. */
export function runScript(pm: PackageManager | undefined, script: string): string {
  if (pm === "npm")
    return script === "start" || script === "test" ? `npm ${script}` : `npm run ${script}`;
  if (pm === "bun") return `bun run ${script}`;
  return `${pm} ${script}`;
}

/** Prefix for running a tool inside the Python environment. */
export function pythonRun(pm: PackageManager | undefined, command: string): string {
  return pm === "uv" ? `uv run ${command}` : `${venvBin}${command}`;
}

export function installCommands(runtime: Runtime, pm: PackageManager | undefined): Command[] {
  switch (runtime) {
    case "node":
      return [{ cmd: pm ?? "npm", args: ["install"] }];
    case "python":
      return pm === "uv"
        ? [{ cmd: "uv", args: ["sync"] }]
        : [
            { cmd: pythonCommand, args: ["-m", "venv", ".venv"] },
            {
              cmd: `${venvBin}python`,
              args: ["-m", "pip", "install", "-r", "requirements-dev.txt"],
            },
          ];
    case "go":
      return [{ cmd: "go", args: ["mod", "tidy"] }];
    case "rust":
      return [{ cmd: "cargo", args: ["fetch"] }];
    case "php":
      return [{ cmd: "composer", args: ["install", "--no-progress"] }];
    default:
      return [];
  }
}

/** Adds packages the user named, letting the package manager choose current versions. */
export function addPackagesCommand(
  runtime: Runtime,
  pm: PackageManager | undefined,
  packages: string[],
): Command | undefined {
  switch (runtime) {
    case "node":
      return { cmd: pm ?? "npm", args: [pm === "npm" ? "install" : "add", ...packages] };
    case "python":
      // pip has no command that records a dependency, so only uv is supported.
      return pm === "uv" ? { cmd: "uv", args: ["add", ...packages] } : undefined;
    case "go":
      return { cmd: "go", args: ["get", ...packages] };
    case "rust":
      return { cmd: "cargo", args: ["add", ...packages] };
    case "php":
      return { cmd: "composer", args: ["require", ...packages] };
    default:
      return undefined;
  }
}
