// Compares the npm versions that templates use with the newest release of each package.
// Exits with 1 when a new major version is out, so somebody can look at it.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

let npmVersions;
try {
  ({ npmVersions } = await import("../dist/templates/versions.js"));
} catch {
  console.error("Run `npm run build` first.");
  process.exit(2);
}

const run = promisify(execFile);
const major = (version) => {
  const [first, second] = version.replace(/^[^\d]*/, "").split(".");
  return first === "0" ? `0.${second}` : first;
};

/** Follows the oldest Node version that projects support, not the newest release. */
const held = new Set(["@types/node"]);

let behind = 0;
const rows = await Promise.all(
  Object.entries(npmVersions).map(async ([name, range]) => {
    const { stdout } = await run("npm", ["view", name, "version"], {
      shell: process.platform === "win32",
    });
    return { name, range, latest: stdout.trim() };
  }),
);
for (const { name, range, latest } of rows) {
  if (held.has(name) || major(range) === major(latest)) continue;
  behind++;
  console.log(`${name.padEnd(32)} ${range.padEnd(12)} newest: ${latest}`);
}
console.log(behind ? `\n${behind} to look at.` : `All ${rows.length} packages are current.`);
process.exitCode = behind ? 1 : 0;
