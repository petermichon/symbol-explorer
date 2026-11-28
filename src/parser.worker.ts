// Parsing worker: walks nothing and reads nothing — the UI sends file contents
// and tsconfig files, this parses and builds the graph off the main thread.
// Importing browserParser here is what keeps the TypeScript compiler out of the
// initial page load.
import {
  parseFilesMinimal,
  buildGraphFromMinimal,
  findUnresolvedImports,
} from "./browserParser";
import { findPathAliases } from "./projectConfig";
import type {
  ParseWorkerRequest,
  ParseWorkerResponse,
} from "./parserWorkerProtocol";

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ParseWorkerRequest>) => void) | null;
  postMessage: (message: ParseWorkerResponse) => void;
};

workerScope.onmessage = (event) => {
  try {
    const aliases = findPathAliases(new Map(event.data.configs));
    const data = parseFilesMinimal(event.data.files, { aliases });
    const graph = buildGraphFromMinimal(data, { aliases });
    const unresolved = findUnresolvedImports(data);
    workerScope.postMessage({ ok: true, data, graph, aliases, unresolved });
  } catch (error) {
    workerScope.postMessage({
      ok: false,
      error: (error as Error).message,
    });
  }
};
