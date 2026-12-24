// Bundler smoke test (opt-in, needs the network): packs this package, builds a small app that
// runs the worker with Vite and with webpack, serves each build, and checks in headless Chrome
// that a module worker computes a diagram. Run: pnpm run build && node scripts/test-bundlers.mjs
// Set CHROME_PATH if Chrome or Edge is not in a standard location.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "tda-bundlers-"));
const run = (cmd, args, cwd) => execFileSync(process.platform === "win32" ? [cmd, ...args].join(" ") : cmd, process.platform === "win32" ? [] : args, { cwd, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32", encoding: "utf8" });

const chrome = [process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
].find(p => p && existsSync(p));
if (!chrome) throw new Error("no Chrome or Edge found; set CHROME_PATH");

run("pnpm", ["pack", "--pack-destination", work], root);
const tarball = join(work, readdirSync(work).find(f => f.endsWith(".tgz")));

const cloud = "Array.from({ length: 24 }, (_, i) => [Math.cos(i / 3.82), Math.sin(i / 3.82)])";
const main = (workerExpr) => `import { wrapWorker } from "@gsknnft/tda";
const show = (text) => { document.title = text; document.body.textContent = text; };
addEventListener("error", (e) => show("page error " + e.message));
addEventListener("unhandledrejection", (e) => show("page rejection " + e.reason));
try {
  const worker = ${workerExpr};
  worker.addEventListener("error", (e) => show("worker error " + (e.message || "failed to load")));
  const tda = wrapWorker(worker);
  tda.ripsPersistence(${cloud}).then(
    (r) => { show("ok " + r.pairs.filter((p) => p.dim === 1).length); tda.terminate(); },
    (e) => show("error " + e.message));
} catch (e) { show("error " + e.message); }
`;
const variants = {
  "local worker file": `new Worker(new URL("./tda.worker.js", import.meta.url), { type: "module" })`,
  "package specifier": `new Worker(new URL("@gsknnft/tda/worker", import.meta.url), { type: "module" })`,
};
const bundlers = {
  vite: {
    deps: { vite: "^7" },
    files: { "index.html": `<!doctype html><html><body>loading<script type="module" src="/src/main.js"></script></body></html>` },
    build: ["npx", ["vite", "build", "--logLevel", "error"]],
  },
  webpack: {
    deps: { webpack: "^5", "webpack-cli": "^6" },
    files: {
      "webpack.config.cjs": `module.exports = { mode: "production", entry: "./src/main.js", output: { path: __dirname + "/dist", clean: false }, devtool: false };`,
      "dist/index.html": `<!doctype html><html><body>loading<script src="main.js"></script></body></html>`,
    },
    build: ["npx", ["webpack", "--config", "webpack.config.cjs"]],
  },
};

function serve(dir) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript" };
  const server = createServer((req, res) => {
    const path = join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/$/, "/index.html"));
    if (!path.startsWith(dir) || !existsSync(path)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(readFileSync(path));
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Open the page through the DevTools protocol and poll its title until the app reports a
// result: a page dump right after load would race the worker's answer.
function loadInChrome(url) {
  return new Promise((resolve) => {
    const profile = mkdtempSync(join(work, "profile-"));
    const child = spawn(chrome, ["--headless=new", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"]);
    let finished = false, socket, log = "";
    const timer = setTimeout(() => finish("timed out"), 60_000);
    function finish(text) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket?.close();
      child.kill();
      resolve(text);
    }
    child.stderr.on("data", (d) => {
      log += d;
      const endpoint = /DevTools listening on (ws:\S+)/.exec(log)?.[1];
      if (!endpoint || socket) return;
      socket = new WebSocket(endpoint);
      let id = 0;
      const pending = new Map();
      const send = (method, params = {}, sessionId) => new Promise((ok) => {
        pending.set(++id, ok);
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
      socket.onmessage = (event) => {
        const m = JSON.parse(event.data);
        if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? {}); pending.delete(m.id); }
      };
      socket.onopen = async () => {
        const { targetId } = await send("Target.createTarget", { url });
        const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
        for (let i = 0; i < 100 && !finished; i++) {
          const r = await send("Runtime.evaluate", { expression: "document.title", returnByValue: true }, sessionId);
          const title = r.result?.value ?? "";
          if (/^(ok|error|page|worker)/.test(title)) return finish(title);
          await new Promise(ok => setTimeout(ok, 200));
        }
        finish("no result after 20 s");
      };
    });
  });
}

const results = [];
for (const [name, b] of Object.entries(bundlers)) {
  const dir = join(work, name);
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `tda-${name}-smoke`, private: true, type: "module", dependencies: { "@gsknnft/tda": `file:${tarball}`, ...b.deps } }, null, 2));
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], dir);
  const version = JSON.parse(readFileSync(join(dir, "node_modules", name, "package.json"), "utf8")).version;
  for (const [variant, expr] of Object.entries(variants)) {
    rmSync(join(dir, "dist"), { recursive: true, force: true });
    for (const [file, text] of Object.entries(b.files)) { mkdirSync(join(dir, file, ".."), { recursive: true }); writeFileSync(join(dir, file), text); }
    writeFileSync(join(dir, "src", "tda.worker.js"), `import "@gsknnft/tda/worker";\n`);
    writeFileSync(join(dir, "src", "main.js"), main(expr));
    let outcome;
    try {
      run(b.build[0], b.build[1], dir);
      const server = await serve(join(dir, "dist"));
      outcome = await loadInChrome(`http://127.0.0.1:${server.address().port}/`);
      server.close();
    } catch (e) {
      outcome = "build failed: " + String(e.stderr || e.message).split("\n").find(l => l.trim()) ;
    }
    results.push({ bundler: `${name} ${version}`, variant, outcome });
    console.log(`${name} ${version} | ${variant} | ${outcome}`);
  }
}
if (!process.env.KEEP) rmSync(work, { recursive: true, force: true }); else console.log("kept", work);
if (results.some(r => r.outcome !== "ok 1")) { console.error("FAIL: a documented worker pattern did not run"); process.exit(1); }
console.log("bundlers ok: both documented worker patterns run with", [...new Set(results.map(r => r.bundler))].join(" and "));
