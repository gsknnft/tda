/**
 * Worker entry: load this file in a Web Worker or a Node worker_threads Worker, then talk to it
 * through `wrapWorker` from the main package.
 *
 *   // browser (Vite):  import TdaWorker from "@gsknnft/tda/worker?worker";  wrapWorker(new TdaWorker())
 *   // browser:         new Worker(new URL("@gsknnft/tda/worker", import.meta.url), { type: "module" })
 *   // Node:            new Worker(require.resolve("@gsknnft/tda/worker"))  (from node:worker_threads)
 */
import { handleRequest, type WorkerRequest } from "./worker-core.js";

interface Port {
  listen(handler: (data: WorkerRequest) => void): void;
  post(message: unknown, transfer: ArrayBufferLike[]): void;
}

interface NodePort {
  on(event: "message", handler: (data: WorkerRequest) => void): void;
  postMessage(message: unknown, transfer: ArrayBufferLike[]): void;
}

function connect(): Port {
  const g = globalThis as unknown as {
    addEventListener?: (type: "message", handler: (event: { data: WorkerRequest }) => void) => void;
    postMessage?: (message: unknown, transfer: ArrayBufferLike[]) => void;
    process?: { getBuiltinModule?: (id: string) => { parentPort?: NodePort | null } | undefined };
  };
  const parentPort = g.process?.getBuiltinModule?.("node:worker_threads")?.parentPort;
  if (parentPort) {
    return { listen: (handler) => parentPort.on("message", handler), post: (m, t) => parentPort.postMessage(m, t) };
  }
  if (typeof g.addEventListener === "function" && typeof g.postMessage === "function") {
    const { addEventListener, postMessage } = g;
    return {
      listen: (handler) => addEventListener.call(globalThis, "message", (event) => handler(event.data)),
      post: (m, t) => postMessage.call(globalThis, m, t),
    };
  }
  throw new Error("@gsknnft/tda/worker must be loaded inside a Web Worker or a worker_threads Worker");
}

const port = connect();
port.listen((request) => {
  const { response, transfer } = handleRequest(request);
  port.post(response, transfer);
});
