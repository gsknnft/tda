import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Resolve from the isolated npm consumer, never the workspace package.
export async function serveConsumer({ scratch, installed, root, version }) {
  const resolver = join(scratch, "exports.mjs");
  writeFileSync(
    resolver,
    "console.log(JSON.stringify(process.argv.slice(2).map(s => import.meta.resolve(s))))",
  );
  const specs = ["@gsknnft/tda", "@gsknnft/tda/worker"];
  const urls = JSON.parse(
    execFileSync(process.execPath, [resolver, ...specs], { encoding: "utf8" }),
  );
  const imports = Object.fromEntries(
    specs.map((spec, index) => {
      const path = relative(installed, fileURLToPath(urls[index]))
        .split(sep)
        .join("/");
      if (!/^dist\/[\w.-]+\.js$/.test(path))
        throw Error("Unexpected package export " + path);
      return [spec, "/" + path];
    }),
  );
  const studio = process.argv.includes("--studio");
  const port = studio ? 4188 : 4187;
  const render = (file) =>
    readFileSync(join(root, file), "utf8")
      .replace(
        "<!-- imports -->",
        '<script type="importmap">' + JSON.stringify({ imports }) + "</script>",
      )
      .replace("PACKAGE_VERSION", version);
  const barcode = render("demo/barcode.html");
  const compare = render("studio/index.html");
  const review = render("studio/review.html");
  const collection = render("studio/collection.html");
  const lab = render("studio/lab.html");
  const volume = render("studio/volume.html");
  const page = studio ? compare : barcode;
  const html = "text/html; charset=utf-8";
  const assets = new Map([
    ["/collection", { body: collection, mime: html }],
    ["/lab", { body: lab, mime: html }],
    ["/volume", { body: volume, mime: html }],
    ["/review", { body: review, mime: html }],
    ["/barcode", { body: barcode, mime: html }],
    ["/compare", { body: compare, mime: html }],
  ]);
  {
    const hash = createHash("sha256")
      .update(page)
      .update(barcode)
      .update(review)
      .update(collection)
      .update(lab)
      .update(volume)
      .update(compare);
    for (const [name, mime] of Object.entries({
      "app.js": "text/javascript",
      "collection.js": "text/javascript",
      "collection-app.js": "text/javascript",
      "collection-worker.js": "text/javascript",
      "lab.js": "text/javascript",
      "lab-app.js": "text/javascript",
      "lab-samples.js": "text/javascript",
      "volume-app.js": "text/javascript",
      "volume.js": "text/javascript",
      "volume.css": "text/css",
      "review.js": "text/javascript",
      "features.js": "text/javascript",
      "decisions.js": "text/javascript",
      "model.js": "text/javascript",
      "handoff.js": "text/javascript",
      "style.css": "text/css",
      "icon.svg": "image/svg+xml",
      "studio.webmanifest": "application/manifest+json",
    })) {
      const body = readFileSync(join(root, "studio", name));
      assets.set("/" + name, { body, mime });
      hash.update(body);
    }
    const modules = readdirSync(join(installed, "dist")).filter((f) =>
      /^[\w.-]+\.js$/.test(f),
    );
    for (const file of modules)
      hash.update(readFileSync(join(installed, "dist", file)));
    const files = ["/", ...assets.keys(), ...modules.map((f) => "/dist/" + f)];
    const sw = readFileSync(join(root, "studio", "sw.js"), "utf8");
    assets.set("/sw.js", {
      mime: "text/javascript",
      body: sw
        .replace("CACHE_VERSION", hash.update(sw).digest("hex"))
        .replace("FILE_LIST", JSON.stringify(files)),
    });
  }
  const server = createServer((req, res) => {
    const path = req.url;
    const asset = assets.get(path);
    if (asset)
      return res
        .writeHead(200, {
          "Content-Type": asset.mime,
          "Cache-Control": "no-store",
        })
        .end(asset.body);
    res.setHeader("Cache-Control", "no-store");
    if (path === "/")
      return res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(page);
    try {
      if (!/^\/dist\/[\w.-]+\.js$/.test(path)) throw Error();
      const source = readFileSync(join(installed, path));
      res.writeHead(200, { "Content-Type": "text/javascript" }).end(source);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () =>
      console.log("Packed TDA consumer http://127.0.0.1:" + port + "/"),
    );
    const stop = () => server.close(resolve);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}
