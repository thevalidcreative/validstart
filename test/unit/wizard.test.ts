import { describe, expect, it } from "vitest";
import { defaultAddons } from "../../src/addons/index.js";
import { type Answers, type Prompter, runWizard } from "../../src/core/wizard.js";
import { findTemplate } from "../../src/templates/index.js";

/** Answers by label, in order. Each entry names the question it expects. */
async function play(script: [question: RegExp, answer: string | string[]][], given: Answers = {}) {
  const left = [...script];
  const warnings: string[] = [];
  const next = (message: string) => {
    const entry = left.shift();
    if (!entry) throw new Error(`Unexpected question: ${message}`);
    expect(message).toMatch(entry[0]);
    return entry[1];
  };
  const prompter: Prompter = {
    async text({ message, initial, validate }) {
      const answer = String(next(message)) || initial;
      expect(validate(answer)).toBeUndefined();
      return answer;
    },
    async select({ message, choices }) {
      const label = next(message);
      const choice = choices.find((c) => c.label === label);
      if (!choice) throw new Error(`No "${label}" in ${choices.map((c) => c.label)}`);
      return choice.value;
    },
    async multiselect({ message, choices, initial }) {
      const labels = next(message);
      if (labels === "default") return initial;
      return choices.filter((c) => labels.includes(c.label)).map((c) => c.value);
    },
    note() {},
    warn: (text) => void warnings.push(text),
  };
  const answers = await runWizard(prompter, given, {
    name: "my-app",
    addons: defaultAddons,
    pm: () => undefined,
    describe: () => "",
  });
  expect(left).toEqual([]);
  return { answers, warnings };
}

describe("wizard", () => {
  it("asks the whole set and uses defaults", async () => {
    const { answers } = await play([
      [/name/, ""],
      [/building/, "Backend"],
      [/Language/, "TypeScript"],
      [/Framework/, "Hono"],
      [/Add-ons/, "default"],
      [/manager/, "pnpm"],
      [/Create it/, "Yes, create it"],
    ]);
    expect(answers).toMatchObject({ name: "my-app", language: "typescript", pm: "pnpm" });
    expect(answers.addons).toEqual(["testing", "lint", "agents"]);
  });

  it("goes back a step and forgets answers that no longer fit", async () => {
    const { answers } = await play([
      [/name/, "shop"],
      [/building/, "Backend"],
      [/Language/, "TypeScript"],
      [/Framework/, "Hono"],
      [/Add-ons/, ["← Back"]],
      [/Framework/, "← Back"],
      [/Language/, "Go"],
      [/Framework/, "Gin"],
      [/Add-ons/, []],
      [/Create it/, "Yes, create it"],
    ]);
    expect(answers.template?.id).toBe("gin");
    expect(answers.pm).toBeUndefined();
  });

  it("only asks what the flags didn't answer", async () => {
    const { answers } = await play(
      [
        [/manager/, "npm"],
        [/Create it/, "Yes, create it"],
      ],
      { name: "x", template: findTemplate("nest"), addons: ["lint"] },
    );
    expect(answers.language).toBe("typescript");
  });

  it("changes one answer from the last screen", async () => {
    const { answers } = await play(
      [
        [/building/, "Backend"],
        [/Language/, "Python"],
        [/Framework/, "FastAPI"],
        [/Add-ons/, []],
        [/manager/, "uv"],
        [/Create it/, "Change an answer"],
        [/Change which/, "Framework"],
        [/Framework/, "Flask"],
        [/Add-ons/, []],
        [/manager/, "pip"],
        [/Create it/, "Yes, create it"],
      ],
      { name: "x" },
    );
    expect(answers.template?.id).toBe("flask");
    expect(answers.pm).toBe("pip");
  });

  it("explains add-ons that don't go together and asks again", async () => {
    const { answers, warnings } = await play(
      [
        [/Add-ons/, ["Authentication"]],
        [/Add-ons/, ["SQLite database", "Authentication"]],
        [/manager/, "npm"],
        [/Create it/, "Yes, create it"],
      ],
      { name: "x", template: findTemplate("hono"), language: "typescript" },
    );
    expect(warnings[0]).toMatch(/needs a database/);
    expect(answers.addons).toEqual(["sqlite", "auth"]);
  });

  it("cancels", async () => {
    await expect(
      play([[/Create it/, "Cancel"]], {
        name: "x",
        template: findTemplate("gin"),
        addons: [],
      }),
    ).rejects.toThrow(/ancel/);
  });
});
