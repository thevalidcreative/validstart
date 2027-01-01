import { execa } from "execa";
import { which } from "./exec.js";
import { type PackageManager, pythonCommand } from "./pm.js";
import type { Template } from "./types.js";

export interface Tool {
  id: string;
  cmd: string;
  args: string[];
  minimum?: string;
  usedFor: string;
  url: string;
}

export const tools: Tool[] = [
  {
    id: "node",
    cmd: "node",
    args: ["--version"],
    minimum: "22.12.0",
    usedFor: "ValidStart, JavaScript and TypeScript",
    url: "https://nodejs.org",
  },
  {
    id: "git",
    cmd: "git",
    args: ["--version"],
    usedFor: "version control, templates from Git",
    url: "https://git-scm.com/downloads",
  },
  {
    id: "npm",
    cmd: "npm",
    args: ["--version"],
    usedFor: "JavaScript and TypeScript",
    url: "https://nodejs.org",
  },
  {
    id: "pnpm",
    cmd: "pnpm",
    args: ["--version"],
    usedFor: "JavaScript and TypeScript (optional)",
    url: "https://pnpm.io/installation",
  },
  {
    id: "yarn",
    cmd: "yarn",
    args: ["--version"],
    usedFor: "JavaScript and TypeScript (optional)",
    url: "https://yarnpkg.com/getting-started/install",
  },
  {
    id: "bun",
    cmd: "bun",
    args: ["--version"],
    usedFor: "JavaScript and TypeScript (optional)",
    url: "https://bun.sh",
  },
  {
    id: "python",
    cmd: pythonCommand,
    args: ["--version"],
    minimum: "3.11.0",
    usedFor: "Python",
    url: "https://www.python.org/downloads",
  },
  {
    id: "uv",
    cmd: "uv",
    args: ["--version"],
    usedFor: "Python (recommended)",
    url: "https://docs.astral.sh/uv/getting-started/installation",
  },
  {
    id: "go",
    cmd: "go",
    args: ["version"],
    minimum: "1.21.0",
    usedFor: "Go",
    url: "https://go.dev/dl",
  },
  {
    id: "cargo",
    cmd: "cargo",
    args: ["--version"],
    minimum: "1.85.0",
    usedFor: "Rust",
    url: "https://rustup.rs",
  },
  {
    id: "java",
    cmd: "java",
    args: ["-version"],
    minimum: "17.0.0",
    usedFor: "Java",
    url: "https://adoptium.net",
  },
  {
    id: "maven",
    cmd: "mvn",
    args: ["--version"],
    usedFor: "Java (Spring Boot, java-lib)",
    url: "https://maven.apache.org/install.html",
  },
  {
    id: "gradle",
    cmd: "gradle",
    args: ["--version"],
    minimum: "8.5.0",
    usedFor: "Java (java-lib-gradle)",
    url: "https://gradle.org/install",
  },
  {
    id: "php",
    cmd: "php",
    args: ["--version"],
    minimum: "8.2.0",
    usedFor: "PHP",
    url: "https://www.php.net/downloads",
  },
  {
    id: "composer",
    cmd: "composer",
    args: ["--version"],
    usedFor: "PHP",
    url: "https://getcomposer.org/download",
  },
  {
    id: "docker",
    cmd: "docker",
    args: ["--version"],
    usedFor: "the docker and postgres add-ons",
    url: "https://docs.docker.com/get-docker",
  },
];

export interface ToolStatus {
  id: string;
  installed: boolean;
  version?: string;
  minimum?: string;
  ok: boolean;
  usedFor: string;
  url: string;
}

export async function checkTool(tool: Tool): Promise<ToolStatus> {
  const base = {
    id: tool.id,
    usedFor: tool.usedFor,
    url: tool.url,
    ...(tool.minimum ? { minimum: tool.minimum } : {}),
  };
  const version = tool.id === "node" ? process.versions.node : await readVersion(tool);
  if (version === undefined) return { ...base, installed: false, ok: false };
  const ok = !tool.minimum || !version || compareVersions(version, tool.minimum) >= 0;
  return { ...base, installed: true, ...(version ? { version } : {}), ok };
}

/** undefined: not installed. Empty: installed, but it printed no version we understand. */
async function readVersion(tool: Tool): Promise<string | undefined> {
  if (!which(tool.cmd)) return undefined;
  const result = await execa(tool.cmd, tool.args, {
    reject: false,
    all: true,
    timeout: 15_000,
    stdin: "ignore",
  });
  const output = result.all
    .split("\n")
    .filter((line) => !line.startsWith("Picked up "))
    .join("\n");
  const found = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(output);
  if (found) return `${found[1]}.${found[2]}.${found[3] ?? 0}`;
  // macOS ships a java stub that fails until a JDK is installed.
  return result.failed ? undefined : "";
}

export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

/** Tools a template needs before you can install and run it. */
export function requiredTools(template: Template, pm: PackageManager | undefined): string[] {
  switch (template.runtime) {
    case "node":
      return ["node", pm ?? "npm"];
    case "python":
      return pm === "uv" ? ["uv"] : ["python"];
    case "go":
      return template.id === "echo-react" ? ["go", "npm"] : ["go"];
    case "rust":
      return ["cargo"];
    case "java":
      return ["java", template.id === "java-lib-gradle" ? "gradle" : "maven"];
    case "php":
      return ["php", "composer"];
    default:
      return [];
  }
}

export function findTool(id: string): Tool {
  const tool = tools.find((t) => t.id === id);
  if (!tool) throw new Error(`Unknown tool ${id}`);
  return tool;
}
