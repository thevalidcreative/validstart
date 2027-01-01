import * as clack from "@clack/prompts";
import { addonsFor, resolveAddons } from "../addons/index.js";
import { languageLabels, projectTypes, templates, templatesOfType } from "../templates/index.js";
import { CancelledError, CliError } from "./errors.js";
import { validateProjectName } from "./names.js";
import { defaultPm, type PackageManager, pmsFor } from "./pm.js";
import type { Language, ProjectType, Template } from "./types.js";

export interface Choice<T> {
  value: T;
  label: string;
  hint?: string;
}

/** The questions the wizard can ask. Tests pass in their own answers. */
export interface Prompter {
  text(options: {
    message: string;
    initial: string;
    validate(value: string): string | undefined;
  }): Promise<string>;
  select<T>(options: { message: string; choices: Choice<T>[]; initial?: T }): Promise<T>;
  multiselect<T>(options: { message: string; choices: Choice<T>[]; initial: T[] }): Promise<T[]>;
  note(text: string, title: string): void;
  warn(text: string): void;
}

function unwrap<T>(value: T | symbol): T {
  if (clack.isCancel(value)) throw new CancelledError();
  return value as T;
}

export const terminalPrompter: Prompter = {
  async text({ message, initial, validate }) {
    const value = unwrap(
      await clack.text({
        message,
        placeholder: initial,
        defaultValue: initial,
        validate: (input) => (input ? validate(input) : undefined),
      }),
    );
    return String(value);
  },
  async select({ message, choices, initial }) {
    return unwrap(
      await clack.select({
        message,
        options: choices as clack.Option<unknown>[],
        ...(initial === undefined ? {} : { initialValue: initial as unknown }),
        maxItems: 12,
      }),
    ) as never;
  },
  async multiselect({ message, choices, initial }) {
    return unwrap(
      await clack.multiselect({
        message,
        options: choices as clack.Option<unknown>[],
        initialValues: initial as unknown[],
        required: false,
        maxItems: 14,
      }),
    ) as never;
  },
  note: (text, title) => clack.note(text, title),
  warn: (text) => clack.log.warn(text),
};

export interface Answers {
  name?: string;
  type?: ProjectType;
  language?: Language;
  template?: Template;
  addons?: string[];
  pm?: PackageManager;
}

const BACK = Symbol("back");
type Back = typeof BACK;

interface Step {
  key: keyof Answers;
  /** Skipped steps are also skipped on the way back. */
  applies(answers: Answers): boolean;
  ask(answers: Answers, canGoBack: boolean): Promise<Back | undefined>;
}

/**
 * Asks for whatever `given` doesn't already answer. Every list after the first question has a
 * "Back" entry, and the last screen can change any answer.
 */
export async function runWizard(
  prompter: Prompter,
  given: Answers,
  defaults: {
    name: string;
    addons(template: Template): string[];
    pm(template: Template): PackageManager | undefined;
    describe(
      answers: Required<Pick<Answers, "name" | "template" | "language" | "addons">> & Answers,
    ): string;
  },
): Promise<Answers> {
  const answers: Answers = { ...given };
  const fixed = new Set(Object.keys(given).filter((k) => given[k as keyof Answers] !== undefined));

  const back = (canGoBack: boolean): Choice<Back>[] =>
    canGoBack ? [{ value: BACK, label: "← Back" }] : [];

  async function pick<T>(
    message: string,
    choices: Choice<T>[],
    initial: T | undefined,
    canGoBack: boolean,
  ): Promise<T | Back> {
    return prompter.select<T | Back>({
      message,
      choices: [...choices, ...back(canGoBack)],
      ...(initial === undefined ? {} : { initial }),
    });
  }

  const steps: Step[] = [
    {
      key: "name",
      applies: () => true,
      async ask() {
        answers.name = await prompter.text({
          message: "Project name",
          initial: answers.name ?? defaults.name,
          validate: validateProjectName,
        });
        return undefined;
      },
    },
    {
      key: "type",
      applies: () => !fixed.has("template"),
      async ask(_, canGoBack) {
        const choices = projectTypes
          .filter(
            (t) => languagesFor(t.id, fixed.has("language") ? given.language : undefined).length,
          )
          .map((t) => ({ value: t.id, label: t.label, hint: t.hint }));
        const value = await pick("What are you building?", choices, answers.type, canGoBack);
        if (value === BACK) return BACK;
        if (value !== answers.type) clear("language", "template", "addons", "pm");
        answers.type = value;
        return undefined;
      },
    },
    {
      key: "language",
      applies: (a) =>
        fixed.has("template")
          ? (a.template?.languages.length ?? 0) > 1
          : a.type !== undefined && languagesFor(a.type).length > 1,
      async ask(a, canGoBack) {
        const options = fixed.has("template")
          ? (a.template?.languages ?? [])
          : languagesFor(a.type);
        const choices = options.map((id) => ({ value: id, label: languageLabels[id] }));
        const value = await pick("Language", choices, answers.language, canGoBack);
        if (value === BACK) return BACK;
        if (value !== answers.language) clear("template", "addons", "pm");
        answers.language = value;
        return undefined;
      },
    },
    {
      key: "template",
      applies: () => true,
      async ask(a, canGoBack) {
        const choices = templatesOfType(a.type ?? "frontend")
          .filter((t) => !a.language || t.languages.includes(a.language))
          .map((t) => ({ value: t.id, label: t.label, hint: t.hint }));
        const value = await pick("Framework", choices, answers.template?.id, canGoBack);
        if (value === BACK) return BACK;
        if (value !== answers.template?.id) clear("addons", "pm");
        answers.template = templates.find((t) => t.id === value) as Template;
        return undefined;
      },
    },
    {
      key: "addons",
      applies: () => true,
      async ask(a, canGoBack) {
        const template = a.template as Template;
        for (;;) {
          const value = await prompter.multiselect<string | Back>({
            message: "Add-ons (space to toggle, enter to continue)",
            choices: [
              ...addonsFor(template).map((x) => ({ value: x.id, label: x.label, hint: x.hint })),
              ...(canGoBack
                ? [{ value: BACK as Back, label: "← Back", hint: "select this and press enter" }]
                : []),
            ],
            initial: answers.addons ?? defaults.addons(template),
          });
          if (value.includes(BACK)) return BACK;
          try {
            answers.addons = resolveAddons(value as string[], template);
            return undefined;
          } catch (error) {
            if (!(error instanceof CliError)) throw error;
            prompter.warn([error.message, error.hint].filter(Boolean).join(" "));
            answers.addons = value as string[];
          }
        }
      },
    },
    {
      key: "pm",
      applies: (a) => a.template !== undefined && pmsFor(a.template.runtime).length > 0,
      async ask(a, canGoBack) {
        const template = a.template as Template;
        const value = await pick(
          "Package manager",
          pmsFor(template.runtime).map((pm) => ({ value: pm, label: pm })),
          answers.pm ?? defaults.pm(template) ?? defaultPm(template.runtime),
          canGoBack,
        );
        if (value === BACK) return BACK;
        answers.pm = value;
        return undefined;
      },
    },
  ];

  /** Answers that depended on one that changed. Values from flags are never dropped. */
  function clear(...keys: (keyof Answers)[]): void {
    for (const key of keys) if (!fixed.has(key)) delete answers[key];
  }

  const active = () => steps.filter((s) => !fixed.has(s.key) && s.applies(answers));
  const asked: Step[] = [];

  async function askFrom(first: Step | undefined): Promise<void> {
    let step = first;
    while (step) {
      const current: Step = step;
      const canGoBack = asked.length > 0;
      if ((await current.ask(answers, canGoBack)) === BACK) {
        step = asked.pop();
        continue;
      }
      asked.push(current);
      // Which steps apply can depend on the answer just given, so look again each time.
      const list = active();
      step = list[list.indexOf(current) + 1];
    }
  }

  await askFrom(active()[0]);

  for (;;) {
    completeLanguage(answers);
    prompter.note(defaults.describe(answers as never), "Your project");
    const editable = active();
    const choice = await prompter.select<"create" | "edit" | "cancel">({
      message: "Create it?",
      choices: [
        { value: "create", label: "Yes, create it" },
        ...(editable.length ? [{ value: "edit" as const, label: "Change an answer" }] : []),
        { value: "cancel", label: "Cancel" },
      ],
    });
    if (choice === "create") return answers;
    if (choice === "cancel") throw new CancelledError();

    const labels: Record<keyof Answers, string> = {
      name: "Project name",
      type: "What you are building",
      language: "Language",
      template: "Framework",
      addons: "Add-ons",
      pm: "Package manager",
    };
    const target = await prompter.select<Step | Back>({
      message: "Change which answer?",
      choices: [
        ...editable.map((s) => ({ value: s, label: labels[s.key] })),
        { value: BACK as Back, label: "← Back" },
      ],
    });
    if (target === BACK) continue;
    asked.length = 0;
    asked.push(...editable.slice(0, editable.indexOf(target)));
    await target.ask(answers, false);
    asked.push(target);
    // Changing one answer can remove later ones. Ask only for those.
    const list = active();
    const missing = list.find((s) => answers[s.key] === undefined);
    if (missing) {
      asked.length = 0;
      asked.push(...list.slice(0, list.indexOf(missing)));
      await askFrom(missing);
    }
  }
}

function languagesFor(type: ProjectType | undefined, only?: Language): Language[] {
  if (!type) return [];
  const all = templatesOfType(type).flatMap((t) => t.languages);
  return [...new Set(all)].filter((id) => !only || id === only);
}

function completeLanguage(answers: Answers): void {
  const languages = answers.template?.languages ?? [];
  if (!answers.language || !languages.includes(answers.language)) {
    const first = languages[0];
    if (first) answers.language = first;
  }
}
