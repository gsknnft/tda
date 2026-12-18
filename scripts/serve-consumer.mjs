import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Resolve from the isolated npm consumer, never the workspace package.
export async function serveConsumer({ scratch, installed, root, version }) {
  const resolver = join(scratch, "exports.mjs");
  writeFileSync(resolver, 'console.log(JSON.stringify(process.argv.slice(2).map(s => import.meta.resolve(s))))');
  const specs = ["@gsknnft/tda", "@gsknnft/tda/worker"];
  const urls = JSON.parse(execFileSync(process.execPath, [resolver, ...specs], { encoding: "utf8" }));
  const imports = Object.fromEntries(specs.map((spec, index) => {
    const path = relative(installed, fileURLToPath(urls[index])).split(sep).join("/");
    if (!/^dist\/[\w.-]+\.js$/.test(path)) throw Error("Unexpected package export " + path);
    return [spec, "/" + path];
  }));
  const page = readFileSync(join(root, "demo", "barcode.html"), "utf8")
    .replace("<!-- imports -->", '<script type="importmap">' + JSON.stringify({ imports }) + '</script>')
    .replace("PACKAGE_VERSION", version);
  const server = createServer((req, res) => {
    const path = req.url;
    res.setHeader("Cache-Control", "no-store");
    if (path === "/") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    try {
      if (!/^\/dist\/[\w.-]+\.js$/.test(path)) throw Error();
      const source = readFileSync(join(installed, path));
      res.writeHead(200, { "Content-Type": "text/javascript" }).end(source);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(4187, "127.0.0.1", () => console.log("Packed TDA consumer http://127.0.0.1:4187/"));
    const stop = () => server.close(resolve);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}
