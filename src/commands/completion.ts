import type { Command, Option } from "commander";
import { addons, addonsFor } from "../addons/index.js";
import { loadConfig } from "../core/config.js";
import { usageError } from "../core/errors.js";
import { NODE_PMS, PYTHON_PMS } from "../core/pm.js";
import { languageLabels, templates } from "../templates/index.js";

const scripts: Record<string, string> = {
  bash: `_validstart() {
  local IFS=$'\\n'
  COMPREPLY=($(validstart __complete -- "\${COMP_WORDS[@]:1:COMP_CWORD}" 2>/dev/null))
  if [ \${#COMPREPLY[@]} -eq 1 ] && [[ \${COMPREPLY[0]} == *, ]]; then compopt -o nospace; fi
}
# ":" and "=" stay part of a word, so the words match what was typed.
COMP_WORDBREAKS=\${COMP_WORDBREAKS//[:=]/}
complete -F _validstart validstart
`,
  zsh: `#compdef validstart
_validstart() {
  local -a options
  options=("\${(@f)$(validstart __complete -- "\${(@)words[2,CURRENT]}" 2>/dev/null)}")
  compadd -Q -- $options
}
if [ "$funcstack[1]" = "_validstart" ]; then _validstart; else compdef _validstart validstart; fi
`,
  fish: `complete -c validstart -f -a '(validstart __complete -- (commandline -opc)[2..] (commandline -ct) 2>/dev/null)'
`,
};

export function completion(shell: string): void {
  const script = Object.hasOwn(scripts, shell) ? scripts[shell] : undefined;
  if (!script) throw usageError(`No completion for "${shell}".`, "Use bash, zsh or fish.");
  process.stdout.write(script);
}

/** Suggestions for the last word. The others are what was typed before it. */
export function complete(program: Command, words: string[]): string[] {
  const current = words.at(-1) ?? "";
  const before = words.slice(0, -1);
  const command = program.commands.find(
    (c) => c.name() === before[0] || c.aliases().includes(before[0] ?? ""),
  );
  if (!command) {
    return before.length
      ? []
      : startingWith(
          program.commands.map((c) => c.name()).filter((name) => !name.startsWith("_")),
          current,
        );
  }
  const previous = before.at(-1) ?? "";
  const option = command.options.find((o: Option) => o.long === previous || o.short === previous);
  if (option && (option.required || option.optional)) {
    return valuesFor(option.attributeName(), before, current);
  }
  if (current.startsWith("-")) {
    return startingWith(command.options.map((o) => o.long ?? "").filter(Boolean), current);
  }
  switch (command.name()) {
    case "add":
      return startingWith(
        addons.map((a) => a.id),
        current,
      );
    case "doctor":
      return startingWith(
        templates.map((t) => t.id),
        current,
      );
    case "completion":
      return startingWith(Object.keys(scripts), current);
    case "config":
    case "preset":
      return before.length === 1
        ? startingWith(
            command.name() === "config"
              ? ["list", "set", "unset", "path"]
              : command.commands.map((c) => c.name()),
            current,
          )
        : [];
    default:
      return [];
  }
}

function valuesFor(option: string, before: string[], current: string): string[] {
  switch (option) {
    case "template":
      return startingWith(
        templates.map((t) => t.id),
        current,
      );
    case "lang":
      return startingWith(Object.keys(languageLabels), current);
    case "pm":
      return startingWith([...NODE_PMS, ...PYTHON_PMS], current);
    case "license":
      return startingWith(["mit", "isc", "none"], current);
    case "preset":
      return startingWith(Object.keys(loadConfig().presets), current);
    case "addons": {
      // A comma-separated list: complete the part after the last comma.
      const index = before.findIndex((w) => w === "--template" || w === "-t");
      const template = templates.find((t) => t.id === before[index + 1]);
      const ids = (template ? addonsFor(template) : addons).map((a) => a.id);
      const at = current.lastIndexOf(",") + 1;
      const head = current.slice(0, at);
      const used = new Set(head.split(","));
      return startingWith(
        ids.filter((id) => !used.has(id)),
        current.slice(at),
      ).map((id) => head + id);
    }
    default:
      return [];
  }
}

const startingWith = (options: string[], prefix: string) =>
  options.filter((o) => o.startsWith(prefix));
