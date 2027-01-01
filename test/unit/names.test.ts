import { homedir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deriveNames, resolveTarget, slugify, validateProjectName } from "../../src/core/names.js";

describe("project names", () => {
  it.each([
    ["My App", "my-app", "my_app", "MyApp"],
    ["Café Ünïcode", "cafe-unicode", "cafe_unicode", "CafeUnicode"],
    ["123", "app-123", "app_123", "App123"],
    ["日本", "my-app", "my_app", "MyApp"],
    ["a'; rm -rf /tmp", "a-rm-rf-tmp", "a_rm_rf_tmp", "ARmRfTmp"],
    ["class", "class-app", "class_app", "ClassApp"],
    ["test", "test-app", "test_app", "TestApp"],
  ])("%s becomes a valid identifier everywhere", (input, slug, snake, pascal) => {
    expect(deriveNames(input)).toMatchObject({ display: input, slug, snake, pascal });
  });

  it("limits the length", () => expect(slugify("x".repeat(500))).toHaveLength(100));

  it.each(["", "  ", "-rf", "~/app", "a\u0000b", "con", "a/NUL.txt", "what?", "a|b", "end."])(
    "refuses %j",
    (input) => expect(validateProjectName(input)).toBeTypeOf("string"),
  );

  it("keeps an npm scope but not in the folder name", () => {
    const { dir, names } = resolveTarget("@acme/web", "/work");
    expect(dir).toBe(path.resolve("/work", "web"));
    expect(names.npm).toBe("@acme/web");
  });

  it("accepts nested paths and the current folder", () => {
    expect(resolveTarget("apps/web", "/work").names.slug).toBe("web");
    expect(resolveTarget(".", "/work/shop").names.slug).toBe("shop");
  });

  it.each(["..", "/", homedir()])("never uses %s as a project", (input) => {
    expect(() => resolveTarget(input, path.join(homedir(), "code"))).toThrow(/Refusing/);
  });
});
