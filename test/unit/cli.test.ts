import { existsSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { describe, expect, it } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import { bin, cli, read, tempDir, tree } from "../helpers.js";

const files = ["--yes", "--no-install", "--no-git"];

describe("help and errors", () => {
  it("prints the version from package.json", async () => {
    expect((await cli(await tempDir(), ["--version"])).out).toBe(pkg.version);
  });

  it("keeps the commands from 1.x", async () => {
    const dir = await tempDir();
    expect((await cli(dir, ["hello"])).out).toContain("Hello from ValidStart!");
    expect((await cli(dir, ["init", "x", "-t", "static", ...files])).code).toBe(0);
  });

  it("uses exit code 2 for wrong input and suggests a fix", async () => {
    const dir = await tempDir();
    const typo = await cli(dir, ["create", "x", "-t", "fastpi", "--yes"]);
    expect(typo.code).toBe(2);
    expect(typo.err).toContain('Did you mean "fastapi"?');
    expect((await cli(dir, ["creat"])).code).toBe(2);
    expect((await cli(dir, ["create", "x", "--nope"])).code).toBe(2);
  });

  it("doesn't wait for answers without a terminal", async () => {
    const result = await cli(await tempDir(), ["create"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("--template");
  });

  it("prints nothing but JSON on stdout", async () => {
    const dir = await tempDir();
    for (const args of [
      ["create", "a", "-t", "gin", ...files, "--json"],
      ["create", "a", "-t", "gin", ...files, "--json"],
      ["create", "b", "-t", "nope", "--json"],
      ["creat", "--json"],
      ["list", "--json"],
      ["doctor", "gin", "--json"],
      ["preset", "list", "--json"],
      ["config", "list", "--json"],
    ]) {
      const result = await cli(dir, args);
      expect(() => result.json(), args.join(" ")).not.toThrow();
      if (result.code === 2) expect(result.json()).toMatchObject({ ok: false });
    }
  });

  it("uses no colour when asked not to", async () => {
    const dir = await tempDir();
    const ways: Record<string, string>[] = [{ NO_COLOR: "1" }, { NO_COLOR: "", TERM: "dumb" }];
    for (const env of ways) {
      const { out } = await cli(dir, ["create", "x", "-t", "gin", "--dry-run"], env);
      expect(out).not.toContain("\u001b");
    }
    const forced = { NO_COLOR: "", FORCE_COLOR: "1" };
    const { out } = await cli(dir, ["--no-color", "create", "x", "-t", "gin", "--dry-run"], forced);
    expect(out).not.toContain("\u001b");
  });

  it.skipIf(process.platform === "win32")("survives a closed pipe", async () => {
    const { stderr } = await execa("sh", ["-c", `"${process.execPath}" "${bin}" list | head -n 1`]);
    expect(stderr).toBe("");
  });
});

describe("create", () => {
  it("writes exactly what the dry run lists", async () => {
    const dir = await tempDir();
    const args = ["create", "api", "-t", "hono", "-a", "sqlite,auth,docker,ci", ...files, "--json"];
    const plan = await cli(dir, [...args, "--dry-run"]);
    expect(existsSync(path.join(dir, "api"))).toBe(false);
    expect((await cli(dir, args)).code).toBe(0);
    expect(Object.keys(await tree(path.join(dir, "api"))).sort()).toEqual(plan.json().files.sort());
  });

  it("fills .env with a secret that isn't in .env.example", async () => {
    const dir = await tempDir();
    await cli(dir, ["create", "api", "-t", "hono", "-a", "sqlite,auth", ...files]);
    expect(await read(dir, "api", ".env")).toMatch(/^BETTER_AUTH_SECRET=[\w-]{40,}$/m);
    expect(await read(dir, "api", ".env.example")).toMatch(/^BETTER_AUTH_SECRET=$/m);
  });

  it("leaves a folder with files alone", async () => {
    const dir = await tempDir();
    await mkdir(path.join(dir, "site"));
    await writeFile(path.join(dir, "site", "index.html"), "mine");
    const before = await tree(dir);
    const refused = await cli(dir, ["create", "site", "-t", "static", ...files, "--json"]);
    expect(refused.code).toBe(1);
    expect(refused.json().error.code).toBe("TARGET_NOT_EMPTY");
    expect(await tree(dir)).toEqual(before);
  });

  it("with --force replaces matching files, keeps the rest and never replaces .env", async () => {
    const dir = await tempDir();
    await mkdir(path.join(dir, "api"));
    await writeFile(path.join(dir, "api", "notes.txt"), "mine");
    await writeFile(path.join(dir, "api", ".env"), "REAL=secret");
    const args = ["create", "api", "-t", "hono", "-a", "sqlite", "--force", ...files];
    expect((await cli(dir, args)).code).toBe(0);
    expect(await read(dir, "api", "notes.txt")).toBe("mine");
    expect(await read(dir, "api", ".env")).toBe("REAL=secret");
    expect(existsSync(path.join(dir, "api", "package.json"))).toBe(true);
  });

  it("handles spaces, quotes and accents in names", async () => {
    const dir = await tempDir();
    for (const name of ["My Café App", "it's & co", "日本", "deep/er/web"]) {
      const result = await cli(dir, ["create", name, "-t", "react", ...files, "--json"]);
      expect(result.code, name).toBe(0);
      expect(JSON.parse(await read(dir, name, "package.json")).name).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it("refuses package names that could be options", async () => {
    const result = await cli(await tempDir(), ["create", "x", "-t", "hono", "-w", "--evil", "-y"]);
    expect(result.code).toBe(2);
  });
});

describe.skipIf(process.platform === "win32")("when a step fails", () => {
  /** A PATH where npm is a script that we control. */
  async function fakeNpm(dir: string, script: string) {
    const tools = path.join(dir, "tools");
    await mkdir(tools, { recursive: true });
    await writeFile(
      path.join(tools, "npm"),
      `#!/bin/sh\n[ "$1" = --version ] && echo 11.0.0 && exit\n${script}\n`,
    );
    await chmod(path.join(tools, "npm"), 0o755);
    return { PATH: `${tools}${path.delimiter}${process.env.PATH}` };
  }

  it("removes everything and shows the output of the command", async () => {
    const dir = await tempDir();
    const env = await fakeNpm(dir, "mkdir node_modules; echo 'registry is down' >&2; exit 1");
    const result = await cli(dir, ["create", "app", "-t", "hono", "-y"], env);
    expect(result.code).toBe(1);
    expect(result.err).toContain("registry is down");
    expect(result.out).toContain("Undid every change");
    expect(existsSync(path.join(dir, "app"))).toBe(false);
  });

  it("keeps the files with --keep-on-error", async () => {
    const dir = await tempDir();
    const env = await fakeNpm(dir, "exit 1");
    await cli(dir, ["create", "app", "-t", "hono", "-y", "--keep-on-error"], env);
    expect(existsSync(path.join(dir, "app", "package.json"))).toBe(true);
  });

  it("cleans up after Ctrl+C", async () => {
    const dir = await tempDir();
    const env = await fakeNpm(dir, "touch started; exec sleep 30");
    const child = execa(process.execPath, [bin, "create", "app", "-t", "hono", "-y"], {
      cwd: dir,
      env: { ...env, VALIDSTART_CONFIG: path.join(dir, "config.json") },
      reject: false,
    });
    while (!existsSync(path.join(dir, "app", "started")))
      await new Promise((r) => setTimeout(r, 50));
    child.kill("SIGINT");
    expect((await child).exitCode).toBe(130);
    expect(existsSync(path.join(dir, "app"))).toBe(false);
  });
});

describe("presets and settings", () => {
  it("saves a preset and uses it", async () => {
    const dir = await tempDir();
    const save = [
      "create",
      "a",
      "-t",
      "hono",
      "-a",
      "docker",
      "-p",
      "pnpm",
      "--save-preset",
      "api",
    ];
    await cli(dir, [...save, "--dry-run"]);
    expect(existsSync(path.join(dir, ".test-config.json"))).toBe(false);
    await cli(dir, [...save, ...files]);
    const used = await cli(dir, ["create", "b", "--preset", "api", ...files, "--json"]);
    expect(used.json().project).toMatchObject({
      template: "hono",
      addons: ["docker"],
      packageManager: "pnpm",
    });
    expect((await cli(dir, ["preset", "remove", "api"])).code).toBe(0);
    expect((await cli(dir, ["create", "c", "--preset", "api", "-y"])).code).toBe(2);
  });

  it("reads defaults from the user's file, then the folder, then flags", async () => {
    const dir = await tempDir();
    const pm = async (...extra: string[]) =>
      (await cli(dir, ["create", "x", "-t", "hono", "--dry-run", "--json", ...extra])).json()
        .project.packageManager;
    await cli(dir, ["config", "set", "packageManager", "yarn"]);
    expect(await pm()).toBe("yarn");
    await writeFile(
      path.join(dir, "validstart.config.json"),
      JSON.stringify({ defaults: { packageManager: "bun" } }),
    );
    expect(await pm()).toBe("bun");
    expect(await pm("--pm", "pnpm")).toBe("pnpm");
  });

  it("explains a broken file and unknown settings", async () => {
    const dir = await tempDir();
    expect((await cli(dir, ["config", "set", "packageManager", "cargo"])).code).toBe(2);
    expect((await cli(dir, ["config", "set", "colour", "red"])).code).toBe(2);
    await writeFile(path.join(dir, "validstart.config.json"), "{ nope");
    const result = await cli(dir, ["create", "x", "-t", "hono", "--dry-run"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("isn't valid JSON");
  });
});

describe("completion", () => {
  it("offers commands, templates and add-ons", async () => {
    const dir = await tempDir();
    const words = async (...args: string[]) =>
      (await cli(dir, ["__complete", "--", ...args])).out.split("\n");
    expect(await words("cr")).toContain("create");
    expect(await words("create", "x", "--template", "fa")).toEqual(
      expect.arrayContaining(["fastapi", "fastify"]),
    );
    expect(await words("add", "do")).toContain("docker");
  });

  it.each(["bash", "zsh", "fish"])("prints a script for %s", async (shell) => {
    const { code, out } = await cli(await tempDir(), ["completion", shell]);
    expect(code).toBe(0);
    expect(out).toContain("validstart");
  });
});
