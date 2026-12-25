// Packt das Release-Archiv release/heypi-<version>.tar.gz (vorher: npm run build).
// Inhalt: server/heypi-server.mjs, server/heypi-lautstaerke.mjs, server/heypi-monitor-text.mjs, web/, LICENSE, README.md,
// THIRD-PARTY-LICENSES.txt, VERSION
// und – sobald vorhanden – deploy/ mit den Dateien für die Einrichtung auf dem Pi (ohne deploy/test).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const tag = process.env.RELEASE_TAG ?? process.env.GITHUB_REF_NAME;
if (tag?.startsWith("v") && tag !== `v${version}`) {
  throw new Error(`Tag ${tag} passt nicht zur Version ${version} in package.json.`);
}

const name = `heypi-${version}`;
const releaseDir = join(root, "release");
const stage = join(releaseDir, name);
const serverDist = join(root, "packages", "server", "dist");
const webDist = join(root, "packages", "web", "dist");
const programs = ["heypi-server.mjs", "heypi-lautstaerke.mjs", "heypi-monitor-text.mjs"];
for (const required of [...programs.map((file) => join(serverDist, file)), join(webDist, "index.html")]) {
  if (!existsSync(required)) throw new Error(`${required} fehlt – zuerst npm run build.`);
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, "server"), { recursive: true });
for (const file of programs) cpSync(join(serverDist, file), join(stage, "server", file));
cpSync(join(serverDist, "THIRD-PARTY-LICENSES.txt"), join(stage, "THIRD-PARTY-LICENSES.txt"));
cpSync(webDist, join(stage, "web"), { recursive: true });
for (const file of ["LICENSE", "README.md"]) cpSync(join(root, file), join(stage, file));
// Ohne deploy/test: Die Tests laufen auf GitHub, auf dem Pi braucht sie niemand.
const deployTests = join(root, "deploy", "test");
if (existsSync(join(root, "deploy"))) {
  cpSync(join(root, "deploy"), join(stage, "deploy"), { recursive: true, filter: (source) => source !== deployTests && !source.startsWith(`${deployTests}/`) });
}
writeFileSync(join(stage, "VERSION"), `${version}\n`);

const archive = `${name}.tar.gz`;
execFileSync("tar", ["--owner=0", "--group=0", "-czf", join(releaseDir, archive), "-C", releaseDir, name]);
const sha256 = createHash("sha256").update(readFileSync(join(releaseDir, archive))).digest("hex");
writeFileSync(join(releaseDir, `${archive}.sha256`), `${sha256}  ${archive}\n`);
rmSync(stage, { recursive: true, force: true });
console.log(`release/${archive}\nSHA-256 ${sha256}`);
