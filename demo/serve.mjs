import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const types = { js: "text/javascript", html: "text/html", css: "text/css" };
createServer(async (req, res) => {
  const path = req.url === "/" ? "/demo/index.html" : req.url;
  try {
    if (!/^\/(demo|dist)\/[\w-]+\.(js|html|css)$/.test(path)) throw Error();
    const body = await readFile(new URL(".." + path, import.meta.url));
    res.writeHead(200, { "Content-Type": types[path.split(".").pop()] + "; charset=utf-8" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(4179, "127.0.0.1", () => console.log("TDA demo http://127.0.0.1:4179/"));
