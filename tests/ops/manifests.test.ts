import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const projectRoot = path.resolve(".");
const deploymentYaml = readFileSync(path.join(projectRoot, "k8s/deployment.yaml"), "utf8");
const ciYaml = readFileSync(path.join(projectRoot, ".github/workflows/ci.yml"), "utf8");
const nginxConfig = readFileSync(path.join(projectRoot, "nginx/default.conf"), "utf8");

function findSh(): string | null {
  const candidates = [
    process.env.SHELL,
    "sh",
    "C:/Program Files/Git/usr/bin/sh.exe",
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    if (candidate.includes("/") || candidate.includes("\\")) {
      if (existsSync(candidate)) return candidate;
      continue;
    }
    const result = spawnSync(candidate, ["-c", "exit 0"], { encoding: "utf8" });
    if (!result.error && result.status === 0) return candidate;
  }
  return null;
}

const shell = findSh();

describe("PWA Kubernetes and CI manifests", () => {
  it("pins an immutable short-SHA image and keeps non-root read-only runtime settings", () => {
    expect(deploymentYaml).toMatch(/image: ghcr\.io\/xs1za\/oms-pwa:[0-9a-f]{7}\b/);
    expect(deploymentYaml).not.toContain("oms-pwa:main");
    expect(deploymentYaml).toContain("imagePullPolicy: IfNotPresent");
    expect(deploymentYaml).toContain("readOnlyRootFilesystem: true");
    expect(deploymentYaml).toContain("runAsNonRoot: true");
    expect(deploymentYaml).toContain("path: /healthz");
    expect(deploymentYaml).toContain("API_BASE_URL: https://api.oms.test");
    expect(deploymentYaml).toMatch(/port: 80\s+targetPort: http/);
  });

  it("publishes only short-SHA images behind the production environment and pins actions", () => {
    expect(ciYaml).toContain("environment: production");
    expect(ciYaml).toContain('docker push "ghcr.io/xs1za/oms-pwa:${short_sha}"');
    expect(ciYaml).not.toContain("oms-pwa:main");
    const actions = ciYaml.match(/uses: [^\n]+/g) ?? [];
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      expect(action).toMatch(/@[0-9a-f]{40}\b/);
    }
  });

  it("keeps SPA fallback, safe access logs and no duplicate gateway security headers in nginx", () => {
    expect(nginxConfig).toContain("try_files $uri $uri/ /index.html;");
    expect(nginxConfig).toContain("location = /healthz");
    expect(nginxConfig).toMatch(/return 200 "ok\\n"/);
    expect(nginxConfig).toContain("Cache-Control \"no-store\"");
    expect(nginxConfig).toContain("public, max-age=31536000, immutable");
    const logFormat = nginxConfig.slice(nginxConfig.indexOf("log_format"), nginxConfig.indexOf(";", nginxConfig.indexOf("log_format")));
    expect(logFormat).not.toContain("$request_uri");
    expect(logFormat).not.toContain("$args");
    expect(logFormat).not.toContain("$http_referer");
    expect(nginxConfig).not.toContain("Strict-Transport-Security");
    expect(nginxConfig).not.toContain("Content-Security-Policy");
    expect(nginxConfig).not.toContain("X-Content-Type-Options");
  });

  it.skipIf(!shell)("validates API_BASE_URL at container startup", () => {
    const script = path.join(projectRoot, "nginx/40-runtime-config.sh");
    const temporaryDirectory = mkdtempSync(path.join(os.tmpdir(), "pwa-runtime-config-"));

    const run = (apiBaseUrl: string) => {
      const outputPath = path.join(temporaryDirectory, "runtime-config.js");
      const result = spawnSync(shell ?? "sh", [script], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `C:/Program Files/Git/usr/bin;${process.env.PATH ?? ""}`,
          API_BASE_URL: apiBaseUrl,
          PWA_RUNTIME_CONFIG_PATH: outputPath,
        },
      });
      const content = existsSync(outputPath) ? readFileSync(outputPath, "utf8") : null;
      rmSync(outputPath, { force: true });
      return { status: result.status, stderr: result.stderr, content };
    };

    try {
      expect(run("https://api.stg.oms.it-spectr.com/")).toMatchObject({
        status: 0,
        content: 'window.__PWA_CONFIG__ = { API_BASE_URL: "https://api.stg.oms.it-spectr.com" };\n',
      });
      expect(run("http://localhost:8090")).toMatchObject({
        status: 0,
        content: 'window.__PWA_CONFIG__ = { API_BASE_URL: "http://localhost:8090" };\n',
      });
      for (const invalidUrl of [
        "https://",
        "https:///api.test",
        "https://user:pass@api.test",
        "https://api.test/base",
        "https://api.test/?x=1",
        "https://api.test/#frag",
        "http://api.test",
        "http://localhost.evil",
        "https://api.test:99999",
        "https://api.test:0",
        "ftp://api.test",
      ]) {
        const result = run(invalidUrl);
        expect(result.status, invalidUrl).not.toBe(0);
        expect(result.content, invalidUrl).toBeNull();
      }
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });
});
