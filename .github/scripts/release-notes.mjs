import { readFileSync } from "node:fs";

const version = process.argv[2];
const [, pending, current] = readFileSync("CHANGELOG.md", "utf8").split(/^## /m);
if (pending?.trim() !== "Unreleased") {
  throw new Error("Move all Unreleased entries into the new version before tagging.");
}
const [heading, ...lines] = (current ?? "").split(/\r?\n/);
const notes = lines.join("\n").trim();
if (!version || heading !== version || !notes) {
  throw new Error(`Expected a nonempty '## ${version}' section immediately after Unreleased.`);
}
console.log(notes);
