import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";
import { cli, read, tempDir, tree } from "../helpers.js";

async function project(template: string, addons: string, ...extra: string[]) {
  const root = await tempDir();
  const args = ["create", "app", "-t", template, "-a", addons, "-y", "--no-install", "--no-git"];
  expect((await cli(root, [...args, ...extra])).code).toBe(0);
  return path.join(root, "app");
}
const add = (dir: string, ...names: string[]) =>
  cli(dir, ["add", ...names, "--no-install", "-y", "--json"], {
    VALIDSTART_CONFIG: path.join(dir, "..", "config.json"),
  });

it.each([
  ["hono", "testing,lint", "sqlite,auth,docker,ci,agents"],
  ["next", "lint", "tailwind,sqlite,auth,testing"],
  ["fastapi", "testing", "lint,postgres,docker"],
  ["gin", "none", "testing,docker,ci"],
  ["react", "none", "tailwind,testing"],
])("%s: adding later gives the same project as choosing at the start", async (id, first, later) => {
  const before = await project(id, first);
  expect((await add(before, ...later.split(","))).json()).toMatchObject({ ok: true });
  const whole = await project(id, first === "none" ? later : `${first},${later}`);
  const strip = (files: Record<string, string>) => {
    const { ".env": _env, ".validstart.json": _manifest, ...rest } = files;
    // The order of scripts may differ.
    const pkg = rest["package.json"];
    return { ...rest, "package.json": pkg && JSON.parse(pkg) };
  };
  expect(strip(await tree(before))).toEqual(strip(await tree(whole)));
});

it("keeps your edits: merges what it can and proposes the rest", async () => {
  const dir = await project("hono", "testing");
  const pkg = JSON.parse(await read(dir, "package.json"));
  pkg.scripts.mine = "echo hi";
  await writeFile(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2));
  const app = `${await read(dir, "src", "app.ts")}// my change\n`;
  await writeFile(path.join(dir, "src", "app.ts"), app);
  await writeFile(path.join(dir, ".env"), "MINE=1\n");

  const { changes } = (await add(dir, "sqlite")).json();
  expect(changes).toContainEqual({ file: "src/app.ts", action: "propose" });
  expect(await read(dir, "src", "app.ts")).toBe(app);
  expect(await read(dir, "src", "app.ts.validstart-new")).toContain("notes");
  const merged = JSON.parse(await read(dir, "package.json"));
  expect(merged.scripts.mine).toBe("echo hi");
  expect(merged.dependencies["drizzle-orm"]).toBeDefined();
  expect(await read(dir, ".env")).toMatch(/^MINE=1\n[\s\S]*DATABASE_URL=/);
});

it("merges an edited pyproject.toml", async () => {
  const dir = await project("fastapi", "testing");
  const toml = (await read(dir, "pyproject.toml")).replace(
    "dependencies = [\n",
    'dependencies = [\n    "rich>=14",\n',
  );
  await writeFile(path.join(dir, "pyproject.toml"), toml);
  await add(dir, "sqlite", "lint");
  const merged = await read(dir, "pyproject.toml");
  expect(merged).toContain('"rich>=14"');
  expect(merged).toMatch(/sqlmodel|sqlalchemy/i);
  expect(merged).toContain("[tool.ruff]");
});

it("does nothing twice, and nothing in a dry run", async () => {
  const dir = await project("gin", "none");
  const before = await tree(dir);
  const plan = await cli(dir, ["add", "docker", "--dry-run", "--json"]);
  expect(plan.json().changes.length).toBeGreaterThan(0);
  expect(await tree(dir)).toEqual(before);
  await add(dir, "docker");
  expect((await add(dir, "docker")).json().added).toEqual([]);
});

it("doesn't bring back a file you deleted", async () => {
  const dir = await project("hono", "testing");
  await rm(path.join(dir, "README.md"));
  await add(dir, "docker");
  expect(existsSync(path.join(dir, "README.md"))).toBe(false);
});

it("refuses add-ons that don't fit", async () => {
  const dir = await project("gin", "none");
  expect((await add(dir, "tailwind")).code).toBe(2);
  const sqlite = await project("hono", "sqlite");
  expect((await add(sqlite, "postgres")).json().error.message).toMatch(/Choose either/);
});

it("adds CI and AGENTS.md to a project it didn't create", async () => {
  const dir = await tempDir();
  await writeFile(
    path.join(dir, "package.json"),
    '{"scripts":{"test":"node --test","build":"tsc"}}',
  );
  await writeFile(path.join(dir, "pnpm-lock.yaml"), "");
  await writeFile(path.join(dir, "AGENTS.md"), "mine");
  expect((await add(dir, "ci", "agents")).json().ok).toBe(true);
  const workflow = await read(dir, ".github", "workflows", "ci.yml");
  expect(workflow).toContain("pnpm test");
  expect(await read(dir, "AGENTS.md")).toBe("mine");
  expect(existsSync(path.join(dir, "AGENTS.md.validstart-new"))).toBe(true);
  expect((await add(dir, "docker")).code).toBe(2);
});

it("says so when the folder isn't a project", async () => {
  expect((await add(await tempDir(), "ci")).json().error.code).toBe("NOT_A_PROJECT");
});
