import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The tests run the compiled command, which is what people install. */
export default function setup(): void {
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.build.json"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    stdio: "inherit",
  });
}
