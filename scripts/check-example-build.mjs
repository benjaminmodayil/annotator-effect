#!/usr/bin/env node
// Fails when the example's production build carries source attributes or
// annotator code. The Vite plugin applies to `vite dev` only, and the example
// loads the runtime behind `import.meta.env.DEV`, so neither may ship.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dist = new URL("../examples/basic/dist/", import.meta.url).pathname;
const forbidden = [
  "data-effect-ui-source",
  "@mikuexe/annotator-effect",
  "data-mikuexe-annotator-root",
];

function files(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const all = files(dist);
const text = all.map((path) => readFileSync(path, "utf8")).join("\n");
const found = forbidden.filter((needle) => text.includes(needle));

if (!text.includes("Field notes")) {
  console.error(
    `examples/basic/dist does not look like the example build (${all.length} files).`
  );
  process.exit(1);
}

if (found.length > 0) {
  console.error(`examples/basic/dist contains: ${found.join(", ")}`);
  process.exit(1);
}

console.info(
  `examples/basic/dist: ${all.length} files, no source attributes or annotator runtime.`
);
