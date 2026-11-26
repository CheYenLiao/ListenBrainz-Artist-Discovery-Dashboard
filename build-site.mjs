import { access, cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(root, "dist");
const dataFiles = [
  "artists.csv", "tracks.csv", "tags.csv", "artist_tags.csv",
  "reach_curve.csv", "artist_extras.csv", "collabs.csv", "coverage.json",
];

// Fail before deployment if the committed dashboard data is incomplete.
for (const file of dataFiles) {
  await access(path.join(root, "processed/reach_replay", file));
}

await rm(output, { recursive: true, force: true });
await mkdir(path.join(output, "processed/reach_replay"), { recursive: true });
await cp(path.join(root, "dashboard"), path.join(output, "dashboard"), {
  recursive: true,
  filter: (source) => !source.endsWith(".test.mjs"),
});
for (const file of dataFiles) {
  await cp(path.join(root, "processed/reach_replay", file), path.join(output, "processed/reach_replay", file));
}
console.log("Built dashboard and eight data files in dist/");
