#!/usr/bin/env node
// Keep this file free of static imports: it must run on old Node versions so that the
// version check can print a useful message instead of a syntax or module error.
const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);

if (major < 22 || (major === 22 && minor < 12)) {
  console.error(
    `ValidStart needs Node.js 22.12 or newer. You are running ${process.versions.node}.\n` +
      "Install a current version from https://nodejs.org and try again.",
  );
  process.exit(1);
}

// Closing the pipe early, as in `validstart list | head`, is not an error.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

const { main } = await import("./cli.js");
process.exitCode = await main(process.argv);

export {};
