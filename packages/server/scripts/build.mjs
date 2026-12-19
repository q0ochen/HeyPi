// Bündelt den Server samt Abhängigkeiten in eine Datei, damit auf dem Pi `node` genügt; dazu den Lautstärke-Helfer
// und die Text-Ansicht des Monitors als eigene Programme.
// Daneben entsteht THIRD-PARTY-LICENSES.txt mit den Lizenzen der eingebündelten Pakete.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
const rootDir = join(serverDir, "..", "..");
const distDir = join(serverDir, "dist");
const { version } = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8"));

mkdirSync(distDir, { recursive: true });
const result = await build({
  absWorkingDir: serverDir,
  entryPoints: [join(serverDir, "src", "main.ts")],
  outfile: join(distDir, "heypi-server.mjs"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  // Eingebündelte CommonJS-Pakete rufen `require` auf; in einem ES-Modul muss es erst angelegt werden.
  banner: { js: "import { createRequire as __heypiCreateRequire } from 'node:module';\nconst require = __heypiCreateRequire(import.meta.url);" },
  define: { __HEYPI_VERSION__: JSON.stringify(version) },
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
});

/** Paketordner (…/node_modules/name oder …/node_modules/@scope/name) einer eingebündelten Datei. */
function packageDir(file) {
  const parts = resolve(serverDir, file).split(sep);
  const index = parts.lastIndexOf("node_modules");
  if (index < 0) return null;
  const length = parts[index + 1]?.startsWith("@") ? 3 : 2;
  return parts.slice(0, index + length).join(sep);
}

const packages = [...new Set(Object.keys(result.metafile.inputs).map(packageDir).filter(Boolean))].sort();
const sections = packages.map((dir) => {
  const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const licenseFile = readdirSync(dir).find((name) => /^(licen[cs]e|copying)(\.|$)/i.test(name));
  const text = licenseFile ? readFileSync(join(dir, licenseFile), "utf8").trim() : `Lizenz laut package.json: ${meta.license ?? "unbekannt"}`;
  // Woher der Quelltext stammt (die MPL-2.0 von ical.js verlangt diesen Hinweis); eingebündelt ist er unverändert.
  const repository = typeof meta.repository === "string" ? meta.repository : meta.repository?.url;
  const source = repository ? `Quelltext (unverändert eingebündelt): ${repository.replace(/^git\+/, "")}\n` : "";
  return `${meta.name} ${meta.version} (${meta.license ?? "?"})\n${source}${"-".repeat(60)}\n${text}\n`;
});
// Die Konsole am Fernseher (/konsole) liefert eine verkleinerte DejaVu Sans Mono mit; die Lizenz steht auch in der Schrift.
const fontLicense = readFileSync(join(serverDir, "..", "web", "src", "konsole", "schrift", "LICENSE-DejaVu.txt"), "utf8").trim();
sections.push(
  `DejaVu Sans Mono 2.37 (Schrift der Konsole, auf wenige Zeichen verkleinert, Name unverändert)\nQuelle: https://dejavu-fonts.github.io/\n${"-".repeat(60)}\n${fontLicense}\n`,
);
writeFileSync(
  join(distDir, "THIRD-PARTY-LICENSES.txt"),
  `HeyPi ${version} enthält diese Pakete:\n\n${sections.join("\n")}`,
);
// Der Helfer für die Lautstärke des Pi läuft als eigenes Programm (als Desktop-Benutzer) und braucht nur Node.
await build({
  absWorkingDir: serverDir,
  entryPoints: [join(serverDir, "src", "volume", "helperMain.ts")],
  outfile: join(distDir, "heypi-lautstaerke.mjs"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  legalComments: "none",
  logLevel: "warning",
});
// Die Text-Ansicht des Monitors (`heypi-monitor text`) läuft im Terminal des Benutzers und braucht nur Node.
await build({
  absWorkingDir: serverDir,
  entryPoints: [join(serverDir, "src", "terminal", "main.ts")],
  outfile: join(distDir, "heypi-monitor-text.mjs"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  legalComments: "none",
  logLevel: "warning",
});
const size = (readFileSync(join(distDir, "heypi-server.mjs")).length / 1024).toFixed(0);
console.log(`heypi-server.mjs (${size} KiB, ${packages.length} Pakete) in ${relative(rootDir, distDir).split(sep).join("/")}/`);
