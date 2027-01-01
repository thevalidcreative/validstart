import { readFileSync } from "node:fs";

/** Works from both src/core and dist/core. */
export const version: string = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
).version;
