import type {
  ParseWorkerRequest,
  ParseWorkerResponse,
  ParseWorkerResult,
} from "./parserWorkerProtocol";

// Run parsing in a one-shot worker. Constructing the worker lazily is also what
// defers the TypeScript compiler chunk until a project is opened.
export function parseProjectInWorker(
  files: { path: string; content: string }[],
  configs: Map<string, string>,
): Promise<ParseWorkerResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./parser.worker.ts", import.meta.url), {
      type: "module",
    });

    worker.onmessage = (event: MessageEvent<ParseWorkerResponse>) => {
      worker.terminate();
      if (event.data.ok) {
        resolve(event.data);
      } else {
        reject(new Error(event.data.error));
      }
    };

    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "Parser worker failed"));
    };

    const request: ParseWorkerRequest = {
      files,
      configs: [...configs.entries()],
    };
    worker.postMessage(request);
  });
}
