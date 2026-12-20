// Consumer-eye package check, shared by the @gsknnft/* packages (same file in each repo).
// Packs this package, installs the tarball with npm into an empty project outside the
// repo, then loads every export the way consumers do: import() for import/default
// conditions, require() for require conditions. Fails on shipped tests/fixtures,
// undeclared runtime imports, install hooks, leaked workspace: specifiers, missing
// .d.ts targets, and any engines field other than the shared Node floor.
// Run after building: node scripts/test-package.mjs
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NODE_FLOOR = ">=22.12.0"; // first Node 22 with unflagged require(esm)
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const scratch = mkdtempSync(join(tmpdir(), "gsknnft-package-"));
// pnpm/npm are .cmd shims on Windows and need a shell; pass one quoted command
// string rather than an args array (Node warns that arrays are only concatenated).
const quote = (a) => (/^[\w@./:=+-]+$/.test(a) ? a : JSON.stringify(a));
const sh = (cmd, args, cwd) => execSync([cmd, ...args].map(quote).join(" "), { cwd, encoding: "utf8" });
const builtins = new Set(builtinModules);

try {
  // pnpm pack: npm pack/publish crash inside the sigilnet pnpm tree.
  sh("pnpm", ["pack", "--pack-destination", scratch], root);
  const tarball = readdirSync(scratch).find((f) => f.endsWith(".tgz"));
  assert.ok(tarball, "pnpm pack produced no tarball");

  const files = sh("tar", ["-tzf", tarball], scratch).split(/\r?\n/).filter(Boolean);
  const leaked = files.filter((f) => /\.(test|spec)\.(m?js|cjs|d\.ts)$|__fixtures__|\.tsbuildinfo$|\.py$|\.env/.test(f));
  assert.deepEqual(leaked, [], "Tarball ships tests, fixtures, env files or build state");
  const required = ["LICENSE", "README.md", ...(pkg.files?.includes("CHANGELOG.md") ? ["CHANGELOG.md"] : [])];
  for (const f of required) assert.ok(files.includes(`package/${f}`), `Tarball is missing ${f}`);

  const manifest = JSON.parse(sh("tar", ["-xzOf", tarball, "package/package.json"], scratch));
  assert.equal(manifest.version, pkg.version);
  assert.deepEqual(manifest.engines, { node: NODE_FLOOR }, `engines must be exactly { node: "${NODE_FLOOR}" }`);
  for (const hook of ["preinstall", "install", "postinstall"]) {
    assert.equal(manifest.scripts?.[hook], undefined, `Unexpected ${hook} hook`);
  }
  assert.ok(!JSON.stringify(manifest.dependencies ?? {}).includes("workspace:"), "workspace: specifier leaked");

  writeFileSync(join(scratch, "package.json"), JSON.stringify({ private: true, type: "module" }));
  sh("npm", ["install", "--engine-strict", "--no-audit", "--no-fund", "--ignore-scripts", `./${tarball}`], scratch);
  const installed = join(scratch, "node_modules", ...pkg.name.split("/"));
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), [], "Unexpected runtime dependencies");
  assert.deepEqual(files.filter(file => !/^package\/(?:dist\/[^/]+\.(?:js|d\.ts)|package\.json|README\.md|CHANGELOG\.md|LICENSE)$/.test(file)), [],
    "Only distribution modules and public package documents may ship");
  writeFileSync(join(scratch,"consumer.ts"), `
    import { wrapWorker, type TdaWorker, ripsPersistence, type RipsResult } from "@gsknnft/tda";
    declare const browserWorker: Worker;
    const client: TdaWorker = wrapWorker(browserWorker, { maxPending: 2 });
    const result: RipsResult = ripsPersistence([[1], [2]], { maxPairs: 8 });
    const count: number = result.pairs.length;
    const image: Promise<Float64Array> = client.persistenceImage([], {
      birthRange: [0,1], persistenceRange: [0,1], sigma: 0.1
    });
  `);
  execFileSync(process.execPath, [join(root,"node_modules/typescript/bin/tsc"), "--strict",
    "--noEmit", "--module", "NodeNext", "--target", "ES2023", "--lib", "ES2023,DOM", "consumer.ts"],
    { cwd:scratch,stdio:"inherit",timeout:30000 });
  // Exercise each standalone README example as a consumer of this tarball.
  const readme = readFileSync(join(installed, "README.md"), "utf8");
  assert.doesNotMatch(readme, /(?:localhost|127\.0\.0\.1|workspace:|pnpm --dir)/i,
    "Keep workspace and local server instructions in contributor documentation");
  const examples = [...readme.matchAll(/^```js\r?\n([\s\S]*?)^```\s*$/gm)];
  assert.ok(examples.length, "No JavaScript quick start in README");
  for (const [index, example] of examples.entries()) {
    const name = `readme-${index + 1}.mjs`;
    writeFileSync(join(scratch, name), example[1]);
    execFileSync(process.execPath, [name], { cwd: scratch, stdio: "inherit", timeout: 15000 });
  }
  console.log(`README ok: ${examples.length} examples`);

  // Every runtime import/require in the shipped JS must be a builtin or a declared dependency.
  const declared = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  const walk = (d) => readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const specifiers = [
    /^\s*(?:import|export)\b[^'"]*?from\s*["']([^"'.\/][^"']*)["']/gm,
    /\brequire\(\s*["']([^"'.\/][^"']*)["']\s*\)/g,
  ];
  for (const file of walk(installed).filter((f) => /\.(m?js|cjs)$/.test(f) && !f.includes("node_modules", installed.length))) {
    const src = readFileSync(file, "utf8");
    for (const re of specifiers) {
      for (const [, spec] of src.matchAll(re)) {
        const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
        if (spec.startsWith("node:") || builtins.has(name) || name === pkg.name) continue;
        assert.ok(declared.has(name), `${file.slice(installed.length)} uses undeclared ${spec}`);
      }
    }
  }

  // Resolve each export to the specifiers consumers would load, per condition.
  const target = (v, cond) => (typeof v === "string" ? v : v?.[cond] ?? v?.default);
  const forImport = [], forRequire = [];
  for (const [key, value] of Object.entries(manifest.exports ?? { ".": manifest.main })) {
    if (key === "./package.json" || key.endsWith(".node")) continue;
    let subpaths = [key];
    if (key.includes("*")) {
      const pattern = target(value, "import") ?? target(value, "require");
      const [prefix, suffix] = pattern.replace(/^\.\//, "").split("*");
      const dir = join(installed, prefix);
      const hit = existsSync(dir) && readdirSync(dir).find((f) => f.endsWith(suffix) && !/\.(d\.ts|map)$/.test(f));
      if (!hit) continue;
      subpaths = [key.replace("*", hit.slice(0, hit.length - suffix.length))];
    }
    const spec = pkg.name + subpaths[0].slice(1);
    if (target(value, "import")) forImport.push(spec);
    if (typeof value === "object" && value.require) forRequire.push(spec);
    const types = typeof value === "object" ? value.types : undefined;
    if (types && !key.includes("*")) assert.ok(existsSync(join(installed, types)), `${key} types missing: ${types}`);
  }
  // Type-only entries load as empty modules; loading without throwing is the check.
  writeFileSync(join(scratch, "probe.mjs"), `for (const s of ${JSON.stringify(forImport)}) await import(s);`);
  writeFileSync(join(scratch, "probe.cjs"), `for (const s of ${JSON.stringify(forRequire)}) require(s);`);
  execFileSync(process.execPath, ["probe.mjs"], { cwd: scratch, stdio: "inherit" });
  execFileSync(process.execPath, ["probe.cjs"], { cwd: scratch, stdio: "inherit" });
  writeFileSync(join(scratch, "worker-probe.mjs"), `
    import assert from "node:assert/strict";
    import { Worker } from "node:worker_threads";
    import { wrapWorker } from "@gsknnft/tda";
    const client = wrapWorker(new Worker(new URL(import.meta.resolve("@gsknnft/tda/worker"))));
    try {
      const result = await client.cubicalPersistence({ width: 3, height: 3, data: Uint8Array.of(0,0,0,0,255,0,0,0,0) });
      assert.ok(result.bars.birth instanceof Float64Array);
      assert.ok(result.pairs.some(p => p.dim === 1 && p.birth === 0 && p.death === 255));
      const volume = await client.cubicalPersistence3d({
        width: 3, height: 3, depth: 3,
        data: Uint8Array.from({ length: 27 }, (_, i) => i === 13 ? 255 : 0)
      });
      assert.ok(volume.pairs.some(p => p.dim === 2 && p.birth === 0 && p.death === 255 && p.deathAt === 13));
      const alpha = await client.alphaPersistence2d([[0, 0], [1, 0], [1, 1], [0, 1]]);
      assert.deepEqual(alpha.pairs.filter(p => p.dim === 1), [{ dim: 1, birth: 0.25, death: 0.5 }]);
      await assert.rejects(client.cubicalPersistence([[NaN]]), /finite/);
      assert.equal((await client.persistenceImage(result.pairs, {
        birthRange: [0, 255], persistenceRange: [0, 255], sigma: 10
      })).length, 400);
    } finally { client.terminate(); }
  `);
  execFileSync(process.execPath, ["worker-probe.mjs"], { cwd: scratch, stdio: "inherit", timeout: 15000 });

  console.log(`package ok: ${pkg.name}@${pkg.version}, ${files.length} files, ${forImport.length} import + ${forRequire.length} require entry points`);
  if (process.argv.includes("--browser")) {
    const { serveConsumer } = await import("./serve-consumer.mjs");
    await serveConsumer({ scratch, installed, root, version: manifest.version });
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
