import { describe, expect, it } from "vitest";
import { mergeEnv, mergeLines, mergePackageJson, mergePyproject } from "../../src/core/merge.js";

const pkg = (value: object) => `${JSON.stringify(value, null, 2)}\n`;

describe("package.json", () => {
  it("adds what is new and keeps your versions, scripts and order", () => {
    const before = pkg({ scripts: { dev: "a" }, dependencies: { hono: "^5.0.0" } });
    const after = pkg({
      scripts: { dev: "a", test: "vitest run" },
      dependencies: { hono: "^5.0.0", zod: "^4.0.0" },
    });
    const disk = pkg({
      private: true,
      scripts: { dev: "mine", extra: "x" },
      dependencies: { hono: "^5.9.0", left: "1" },
    });
    expect(JSON.parse(mergePackageJson(disk, before, after) ?? "")).toEqual({
      private: true,
      scripts: { dev: "mine", extra: "x", test: "vitest run" },
      dependencies: { hono: "^5.9.0", left: "1", zod: "^4.0.0" },
    });
  });

  it("keeps the indentation", () => {
    const disk = '{\n\t"a": 1\n}\n';
    expect(mergePackageJson(disk, "{}", '{"b":2}')).toBe('{\n\t"a": 1,\n\t"b": 2\n}\n');
  });

  it("gives up on a broken file", () => {
    expect(mergePackageJson("{ nope", "{}", "{}")).toBeUndefined();
  });
});

describe(".env", () => {
  it("adds missing variables with their comment and never changes a value", () => {
    expect(mergeEnv("PORT=1\nexport KEY = secret", "# Port\nPORT=3000\nKEY=\n# Db\nDB=x\n")).toBe(
      "PORT=1\nexport KEY = secret\n# Db\nDB=x\n",
    );
  });
});

describe("ignore files", () => {
  it("appends new lines only", () => {
    expect(mergeLines("a\nmine", "a\n", "a\nb\nmine\n")).toBe("a\nmine\nb\n");
    expect(mergeLines("a\n", "a\n", "a\n")).toBe("a\n");
  });
});

describe("pyproject.toml", () => {
  const before = '[project]\nname = "x"\ndependencies = [\n    "fastapi>=1",\n]\n';
  const after =
    '[project]\nname = "x"\ndependencies = [\n    "fastapi>=1",\n    "sqlmodel>=1",\n]\n\n[tool.ruff]\nline-length = 100\n';

  it("adds dependencies and sections next to yours", () => {
    const disk = before.replace('    "fastapi>=1",', '    "fastapi>=2",\n    "mine",');
    const merged = mergePyproject(disk, before, after) ?? "";
    expect(merged).toContain('"fastapi>=2"');
    expect(merged).toContain('"mine"');
    expect(merged).toContain('"sqlmodel>=1"');
    expect(merged).not.toContain('"fastapi>=1"');
    expect(merged).toContain("[tool.ruff]\nline-length = 100");
  });

  it("does nothing the second time", () => {
    const merged = mergePyproject(before, before, after) ?? "";
    expect(mergePyproject(merged, before, after)).toBe(merged);
  });
});
