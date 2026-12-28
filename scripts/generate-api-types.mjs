import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertPerformerDocument, filterPerformerOpenApi } from "./openapi-filter.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const argumentsList = process.argv.slice(2);

function readArgument(name) {
  const index = argumentsList.indexOf(name);
  return index >= 0 ? argumentsList[index + 1] : undefined;
}

const inputPath = readArgument("--input") ?? path.resolve(projectRoot, "../platform/contracts/openapi_oms_public.json");
const outputPath = path.resolve(projectRoot, readArgument("--output") ?? "src/api/generated/openapi.ts");
const rawDocument = JSON.parse(await readFile(inputPath, "utf8"));
const filteredDocument = filterPerformerOpenApi(rawDocument);
assertPerformerDocument(filteredDocument);
const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "oms-pwa-openapi-"));

try {
  const filteredPath = path.join(temporaryDirectory, "openapi-performer.json");
  await writeFile(filteredPath, `${JSON.stringify(filteredDocument, null, 2)}\n`, "utf8");
  await mkdir(path.dirname(outputPath), { recursive: true });

  const packageEntrypoint = fileURLToPath(import.meta.resolve("openapi-typescript"));
  const packageRoot = path.dirname(path.dirname(packageEntrypoint));
  const cliPath = path.join(packageRoot, "bin", "cli.js");
  const result = spawnSync(process.execPath, [cliPath, filteredPath, "--output", outputPath], {
    cwd: projectRoot,
    encoding: "utf8",
  });

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error(`openapi-typescript exited with ${result.status ?? result.error?.message}`);

  const generated = await readFile(outputPath, "utf8");
  const forbiddenPatterns = [
    /"\/v1\/people"/,
    /"\/v1\/reports\//,
    /"\/v1\/operations\//,
    /"\/v1\/notification-settings"/,
    /"\/internal\//,
    /"\/v1\/shifts"/,
    /"\/v1\/offer-links\/\{token\}"/,
    /"\/v1\/shifts\/\{shiftId\}\/offer-campaigns"/,
    /"\/v1\/shifts\/\{shiftId\}\/absence-decisions"/,
    /"\/v1\/shifts\/\{shiftId\}\/outcome-corrections"/,
    /"\/v1\/shifts\/\{shiftId\}\/history"/,
    /\boms5CreateShift\b/,
    /\boms5UpdateShift\b/,
    /\boms5CreateOfferCampaign\b/,
  ];
  const leakedPattern = forbiddenPatterns.find((pattern) => pattern.test(generated));
  if (leakedPattern) throw new Error(`Generated types contain a forbidden path or operation: ${leakedPattern}`);

  process.stdout.write(`Generated performer API types from ${inputPath}\n`);
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
