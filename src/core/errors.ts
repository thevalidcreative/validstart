/** An error the user can act on. Anything else is treated as a bug and keeps its stack. */
export class CliError extends Error {
  readonly code: string;
  readonly hint: string | undefined;
  readonly exitCode: number;

  constructor(message: string, options: { code?: string; hint?: string; exitCode?: number } = {}) {
    super(message);
    this.name = "CliError";
    this.code = options.code ?? "FAILED";
    this.hint = options.hint;
    this.exitCode = options.exitCode ?? 1;
  }
}

export function usageError(message: string, hint?: string): CliError {
  return new CliError(message, { code: "USAGE", hint, exitCode: 2 });
}

export class CancelledError extends CliError {
  constructor() {
    super("Cancelled. Nothing was changed.", { code: "CANCELLED", exitCode: 130 });
  }
}

/** Closest match for a mistyped id, or undefined when nothing is close enough. */
export function closest(input: string, candidates: string[]): string | undefined {
  const needle = input.toLowerCase();
  let best: { id: string; distance: number } | undefined;
  for (const id of candidates) {
    const distance = editDistance(needle, id.toLowerCase());
    if (!best || distance < best.distance) best = { id, distance };
  }
  return best && best.distance <= Math.max(2, Math.floor(needle.length / 3)) ? best.id : undefined;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}
