import * as ts from "typescript";

export interface FileData {
  path: string;
  content: string;
}

export interface ImportData {
  source: string;
  target: string;
  type: "import" | "wildcard" | "type" | "re-export" | "dynamic";
  containingFunction?: string;
  symbols?: string[];
  defaultImport?: boolean;
  // Original module specifier as written (useful for diagnostics).
  specifier?: string;
}

export interface UnresolvedImport {
  source: string;
  specifier: string;
  target: string;
}

// tsconfig `compilerOptions.paths` / `baseUrl`, normalized to paths relative to
// the selected project root. For example:
//   { baseUrl: "", paths: { "@/*": ["./src/*"] } }
export interface PathAliasConfig {
  // Directory the mapping targets are resolved against ("" = project root).
  baseUrl?: string;
  paths: Record<string, string[]>;
}

export interface ParseOptions {
  aliases?: PathAliasConfig;
}

export interface Symbol {
  id: string;
  name: string;
  type: "function" | "class" | "variable" | "interface" | "type" | "enum";
  isExport: boolean;
  isDefaultExport?: boolean;
  hasUnknownDynamicImport?: boolean;
}

export interface Module {
  id: string; // full file path
  name: string; // last path segment (e.g., "utils" from "src/utils.ts")
  path: string; // full file path
  symbols: Symbol[];
  reExports?: { module: string; symbols: string[] }[];
}

export interface Script {
  id: string; // full file path
  name: string; // last path segment
  path: string; // full file path
  symbols: Symbol[];
  reExports?: { module: string; symbols: string[] }[];
}

export interface ParsedData {
  modules: Module[];
  scripts: Script[];
  imports: ImportData[];
}

// Legacy interfaces for backward compatibility during transition
export interface Element {
  id: string;
  name: string;
  kind: "folder" | "file" | "symbol";
  parentId?: string;
  metadata: {
    symbolType?:
      | "function"
      | "class"
      | "variable"
      | "interface"
      | "type"
      | "enum";
    isExport?: boolean;
    path?: string;
    hasUnknownDynamicImport?: boolean;
  };
}

export interface Connection {
  id: string;
  source: string;
  target: string;
  type: string;
  label: string;
  level: "symbol" | "file" | "folder";
}

export interface ViewData {
  elements: Element[];
  connections: Connection[];
}
export interface SymbolNode {
  id: string;
  name: string;
  type: "function" | "class" | "variable" | "interface" | "type" | "enum";
  file: string;
  folder: string;
  isExport: boolean;
  isDefaultExport?: boolean;
  hasUnknownDynamicImport?: boolean;
}

export interface SymbolEdge {
  source: string;
  target: string;
  sourceFile: string;
  targetFile: string;
  type: "import" | "wildcard" | "type" | "re-export" | "intra-file" | "dynamic";
  label: string;
  sourceSymbolType?: "function" | "module";
}

export interface SymbolData {
  nodes: SymbolNode[];
  edges: SymbolEdge[];
}

export interface FileData {
  path: string;
  content: string;
}

export function extractImports(content: string, fileName: string = "temp.ts"): {
  imports: string[];
  symbols: string[];
  wildcardImports: string[];
  typeOnlyImports: string[];
  defaultImports: string[];
  importMap: Map<string, string[]>;
  reExports: { module: string; symbols: string[] }[];
  dynamicImports: {
    module: string;
    isStringLiteral: boolean;
    containingFunction?: string;
  }[];
} {
  const sourceFile = ts.createSourceFile(
    fileName,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const imports: string[] = [];
  const symbols: string[] = [];
  const wildcardImports: string[] = [];
  const typeOnlyImports: string[] = [];
  const defaultImports: string[] = [];
  const importMap = new Map<string, string[]>();
  const reExports: { module: string; symbols: string[] }[] = [];
  const dynamicImports: {
    module: string;
    isStringLiteral: boolean;
    containingFunction?: string;
  }[] = [];
  const symbolToModule = new Map<string, string>(); // Track imports for re-export detection
  let currentFunction: string | undefined;

  function visit(node: ts.Node) {
    // Track which function we're currently in
    if (ts.isFunctionDeclaration(node) && node.name) {
      const prevFunction = currentFunction;
      currentFunction = node.name.text;
      ts.forEachChild(node, visit);
      currentFunction = prevFunction;
      return;
    }

    if (ts.isImportDeclaration(node)) {
      const moduleSpecifier = node.moduleSpecifier
        .getText()
        .replace(/['"]/g, "");
      imports.push(moduleSpecifier);

      // Type-only imports (import type { ... }) are erased at runtime
      if (node.importClause?.isTypeOnly) {
        typeOnlyImports.push(moduleSpecifier);
      }

      // Default imports (import X from '...')
      if (node.importClause?.name) {
        defaultImports.push(moduleSpecifier);
      }

      if (node.importClause && node.importClause.namedBindings) {
        if (ts.isNamedImports(node.importClause.namedBindings)) {
          const importedSymbols: string[] = [];
          node.importClause.namedBindings.elements.forEach((element) => {
            const localName = element.name.text;
            const importedName = element.propertyName?.text ?? localName;
            symbols.push(localName);
            importedSymbols.push(importedName);
            symbolToModule.set(localName, moduleSpecifier);
          });
          const existing = importMap.get(moduleSpecifier);
          if (existing) {
            existing.push(...importedSymbols);
          } else {
            importMap.set(moduleSpecifier, importedSymbols);
          }
        } else if (ts.isNamespaceImport(node.importClause.namedBindings)) {
          wildcardImports.push(moduleSpecifier);
          importMap.set(moduleSpecifier, []);
        }
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      // Handle direct re-exports: export { a, b } from './module'
      const moduleSpecifier = node.moduleSpecifier
        .getText()
        .replace(/['"]/g, "");
      const exportedSymbols: string[] = [];
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        node.exportClause.elements.forEach((element) => {
          exportedSymbols.push(element.name.text);
        });
      }
      reExports.push({ module: moduleSpecifier, symbols: exportedSymbols });
    } else if (
      ts.isExportDeclaration(node) &&
      !node.moduleSpecifier &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
    ) {
      // Handle re-exports of imported symbols: export { x } (where x was imported)
      node.exportClause.elements.forEach((element) => {
        const sourceModule = symbolToModule.get(element.name.text);
        if (sourceModule) {
          reExports.push({
            module: sourceModule,
            symbols: [element.name.text],
          });
        }
      });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      // Handle dynamic imports: import('./module')
      if (node.arguments.length > 0) {
        const arg = node.arguments[0];
        let moduleSpecifier = "";
        let isStringLiteral = false;

        if (ts.isStringLiteral(arg)) {
          moduleSpecifier = arg.text;
          isStringLiteral = true;
        } else if (ts.isNoSubstitutionTemplateLiteral(arg)) {
          moduleSpecifier = arg.text;
          isStringLiteral = true;
        } else {
          // Template literal with expressions or variable - not analyzable
          moduleSpecifier = arg.getText();
          isStringLiteral = false;
        }

        dynamicImports.push({
          module: moduleSpecifier,
          isStringLiteral,
          containingFunction: currentFunction,
        });
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return {
    imports,
    symbols,
    wildcardImports,
    typeOnlyImports,
    defaultImports,
    importMap,
    reExports,
    dynamicImports,
  };
}

export function extractSymbolsFromFile(
  content: string,
  filePath: string,
): SymbolNode[] {
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const symbols: SymbolNode[] = [];
  const symbolCounts = new Map<string, number>();

  function getUniqueId(baseName: string): string {
    const count = symbolCounts.get(baseName) || 0;
    symbolCounts.set(baseName, count + 1);
    return count === 0 ? baseName : `${baseName}-${count}`;
  }

  function isTopLevel(node: ts.Node): boolean {
    return node.parent === sourceFile;
  }

  const pathParts = filePath.split("/");
  const fileName = pathParts[pathParts.length - 1];
  const folder = pathParts.slice(0, -1).join("/");

  function getBaseId(symbolName: string): string {
    if (folder === "") {
      return `${fileName}.${symbolName}`;
    }
    return `${folder}/${fileName}.${symbolName}`;
  }

  function visit(node: ts.Node) {
    if (ts.isFunctionDeclaration(node) && node.name) {
      const baseId = getBaseId(node.name.text);
      const isExport =
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ??
        false;
      symbols.push({
        id: getUniqueId(baseId),
        name: node.name.text,
        type: "function",
        file: fileName,
        folder,
        isExport,
        isDefaultExport:
          isExport &&
          (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ??
            false),
      });
    } else if (ts.isClassDeclaration(node) && node.name) {
      const baseId = getBaseId(node.name.text);
      const isExport =
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ??
        false;
      symbols.push({
        id: getUniqueId(baseId),
        name: node.name.text,
        type: "class",
        file: fileName,
        folder,
        isExport,
        isDefaultExport:
          isExport &&
          (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ??
            false),
      });
    } else if (ts.isVariableStatement(node) && isTopLevel(node)) {
      node.declarationList.declarations.forEach((decl) => {
        if (ts.isIdentifier(decl.name)) {
          const baseId = getBaseId(decl.name.text);
          symbols.push({
            id: getUniqueId(baseId),
            name: decl.name.text,
            type: "variable",
            file: fileName,
            folder,
            isExport:
              node.modifiers?.some(
                (m) => m.kind === ts.SyntaxKind.ExportKeyword,
              ) ?? false,
          });
        }
      });
    } else if (ts.isVariableStatement(node) && !isTopLevel(node)) {
      // Extract non-top-level variables only if they are used in dynamic imports
      // Skip function-local variables to avoid clutter
      // Only extract if they're at module level (not inside functions/classes)
      const parent = node.parent;
      if (
        parent &&
        !ts.isFunctionDeclaration(parent) &&
        !ts.isClassDeclaration(parent) &&
        !ts.isBlock(parent)
      ) {
        node.declarationList.declarations.forEach((decl) => {
          if (ts.isIdentifier(decl.name)) {
            const baseId = getBaseId(decl.name.text);
            symbols.push({
              id: getUniqueId(baseId),
              name: decl.name.text,
              type: "variable",
              file: fileName,
              folder,
              isExport: false,
            });
          }
        });
      }
    } else if (ts.isInterfaceDeclaration(node) && node.name) {
      const baseId = getBaseId(node.name.text);
      symbols.push({
        id: getUniqueId(baseId),
        name: node.name.text,
        type: "interface",
        file: fileName,
        folder,
        isExport: true,
      });
    } else if (ts.isTypeAliasDeclaration(node) && node.name) {
      const baseId = getBaseId(node.name.text);
      symbols.push({
        id: getUniqueId(baseId),
        name: node.name.text,
        type: "type",
        file: fileName,
        folder,
        isExport: true,
      });
    } else if (ts.isEnumDeclaration(node) && node.name) {
      const baseId = getBaseId(node.name.text);
      symbols.push({
        id: getUniqueId(baseId),
        name: node.name.text,
        type: "enum",
        file: fileName,
        folder,
        isExport: true,
      });
    } else if (
      ts.isExportDeclaration(node) &&
      !node.moduleSpecifier &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
    ) {
      node.exportClause.elements.forEach((element) => {
        const existing = symbols.find((s) => s.name === element.name.text);
        if (existing) {
          existing.isExport = true;
        }
      });
    } else if (ts.isExportAssignment(node) && !node.isExportEquals) {
      // export default <identifier>
      const expr = node.expression;
      if (expr && ts.isIdentifier(expr)) {
        const existing = symbols.find((s) => s.name === expr.text);
        if (existing) {
          existing.isExport = true;
          existing.isDefaultExport = true;
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return symbols;
}

// @deprecated Use parseFilesMinimal + buildGraphFromMinimal instead
export function buildViewDataFromFiles(files: FileData[]): ViewData {
  const elements: Element[] = [];
  const connections: Connection[] = [];
  const fileToSymbols = new Map<string, SymbolNode[]>();
  const fileToReExports = new Map<
    string,
    { module: string; symbols: string[] }[]
  >();
  const edges: SymbolEdge[] = [];
  const allSymbols: SymbolNode[] = [];

  // Build folder and file elements from all files
  const folderElements = new Map<string, Element>();
  const fileElements = new Map<string, Element>();

  files.forEach((file) => {
    const pathParts = file.path.split("/");
    const fileName = pathParts[pathParts.length - 1];
    const folderPath = pathParts.slice(0, -1).join("/");

    // Create folder elements
    let currentPath = "";
    for (let i = 0; i < pathParts.length - 1; i++) {
      const part = pathParts[i];
      currentPath = currentPath ? `${currentPath}/${part}` : part;

      if (!folderElements.has(currentPath)) {
        const parentPath = pathParts.slice(0, i).join("/");
        folderElements.set(currentPath, {
          id: currentPath,
          name: part,
          kind: "folder",
          parentId: parentPath || undefined,
          metadata: { path: currentPath },
        });
      }
    }

    // Create file element
    const fileId = file.path;
    if (!fileElements.has(fileId)) {
      fileElements.set(fileId, {
        id: fileId,
        name: fileName,
        kind: "file",
        parentId: folderPath || undefined,
        metadata: { path: file.path },
      });
    }
  });

  // Add folder and file elements to the elements array
  elements.push(...Array.from(folderElements.values()));
  elements.push(...Array.from(fileElements.values()));

  // Extract symbols from all files and create symbol elements
  files.forEach((file) => {
    const symbols = extractSymbolsFromFile(file.content, file.path);
    allSymbols.push(...symbols);
    fileToSymbols.set(file.path, symbols);

    // Create symbol elements
    symbols.forEach((symbol) => {
      elements.push({
        id: symbol.id,
        name: symbol.name,
        kind: "symbol",
        parentId: file.path,
        metadata: {
          symbolType: symbol.type,
          isExport: symbol.isExport,
          hasUnknownDynamicImport: symbol.hasUnknownDynamicImport,
        },
      });
    });
  });

  // Extract re-exports from all files
  files.forEach((file) => {
    const { reExports } = extractImports(file.content, file.path);
    if (reExports.length > 0) {
      fileToReExports.set(file.path, reExports);
    }
  });

  // Helper to resolve re-exports to actual symbol IDs
  function resolveReExportedSymbols(
    filePath: string,
    symbolNames: string[],
    dirPath: string,
  ): { symbols: SymbolNode[]; isReExport: boolean } {
    const reExports = fileToReExports.get(filePath);
    if (!reExports) return { symbols: [], isReExport: false };

    const resolvedSymbols: SymbolNode[] = [];

    reExports.forEach((reExport) => {
      const modulePath = reExport.module;
      let resolvedPath: string;

      if (modulePath.startsWith(".")) {
        const parts = modulePath.split("/");
        const basePath = dirPath ? dirPath.split("/") : [];
        parts.forEach((part) => {
          if (part === "..") {
            basePath.pop();
          } else if (part !== ".") {
            basePath.push(part);
          }
        });
        resolvedPath = basePath.join("/");
      } else {
        return; // Skip external
      }

      const targetPath =
        resolvedPath.endsWith(".ts") || resolvedPath.endsWith(".tsx")
          ? resolvedPath
          : `${resolvedPath}.ts`;

      // Try index file fallback
      let targetSymbols = fileToSymbols.get(targetPath);
      if (!targetSymbols && !targetPath.endsWith("/index.ts")) {
        const indexPath = targetPath.replace(/\.ts$/, "/index.ts");
        targetSymbols = fileToSymbols.get(indexPath);
      }

      if (targetSymbols) {
        const symbolsToExport =
          reExport.symbols.length === 0
            ? targetSymbols.filter((s) => symbolNames.includes(s.name)) // Re-export all, but filter by requested names
            : targetSymbols.filter(
                (s) =>
                  reExport.symbols.includes(s.name) &&
                  symbolNames.includes(s.name),
              );

        resolvedSymbols.push(...symbolsToExport);
      }
    });

    return { symbols: resolvedSymbols, isReExport: resolvedSymbols.length > 0 };
  }

  // Build edges from file-level dependencies
  const edgeKeyCount = new Map<string, number>();

  files.forEach((file) => {
    const sourceSymbols = fileToSymbols.get(file.path);
    if (!sourceSymbols) return;

    const { imports, wildcardImports, importMap, dynamicImports } =
      extractImports(file.content, file.path);
    const allImports = [...imports, ...wildcardImports];

    // Handle dynamic imports
    dynamicImports.forEach((dynamicImport) => {
      if (dynamicImport.isStringLiteral) {
        // String literal dynamic import - treat as normal import
        const importPath = dynamicImport.module;
        const dirPath = file.path.split("/").slice(0, -1).join("/");
        let resolvedPath: string;

        if (importPath.startsWith(".")) {
          const parts = importPath.split("/");
          const basePath = dirPath ? dirPath.split("/") : [];
          parts.forEach((part) => {
            if (part === "..") {
              basePath.pop();
            } else if (part !== ".") {
              basePath.push(part);
            }
          });
          resolvedPath = basePath.join("/");
        } else {
          return; // Skip external imports
        }

        const targetPath =
          resolvedPath.endsWith(".ts") || resolvedPath.endsWith(".tsx")
            ? resolvedPath
            : `${resolvedPath}.ts`;

        let targetSymbols = fileToSymbols.get(targetPath);
        if (!targetSymbols && !targetPath.endsWith("/index.ts")) {
          const indexPath = targetPath.replace(/\.ts$/, "/index.ts");
          targetSymbols = fileToSymbols.get(indexPath);
        }

        if (!targetSymbols) return;

        const targetExports = targetSymbols.filter((s) => s.isExport);

        // If inside a function, only connect that function
        if (dynamicImport.containingFunction) {
          const sourceSymbol = sourceSymbols.find(
            (s) => s.name === dynamicImport.containingFunction,
          );
          if (sourceSymbol) {
            targetExports.forEach((targetSymbol) => {
              const edgeKey = `${sourceSymbol.id}-${targetSymbol.id}`;
              if (!edgeKeyCount.has(edgeKey)) {
                edges.push({
                  source: sourceSymbol.id,
                  target: targetSymbol.id,
                  sourceFile: file.path.split("/").pop() || "",
                  targetFile: targetPath.split("/").pop() || "",
                  type: "dynamic",
                  label: "dynamic import",
                  sourceSymbolType: "function", // Mark as symbol-level
                });
                edgeKeyCount.set(edgeKey, 1);
              }
            });
          }
        } else {
          // Top-level dynamic import - connect all symbols in the file (exported and non-exported)
          sourceSymbols.forEach((sourceSymbol) => {
            targetExports.forEach((targetSymbol) => {
              const edgeKey = `${sourceSymbol.id}-${targetSymbol.id}`;
              if (!edgeKeyCount.has(edgeKey)) {
                edges.push({
                  source: sourceSymbol.id,
                  target: targetSymbol.id,
                  sourceFile: file.path.split("/").pop() || "",
                  targetFile: targetPath.split("/").pop() || "",
                  type: "dynamic",
                  label: "dynamic import",
                  sourceSymbolType: "module", // Mark as module-level
                });
                edgeKeyCount.set(edgeKey, 1);
              }
            });
          });
        }
      } else {
        // Non-string-literal dynamic import
        if (dynamicImport.containingFunction) {
          // Mark only the containing function
          const sourceSymbol = sourceSymbols.find(
            (s) => s.name === dynamicImport.containingFunction,
          );
          if (sourceSymbol) {
            sourceSymbol.hasUnknownDynamicImport = true;
          }
        } else {
          // Top-level - mark all exported symbols in the file
          sourceSymbols.forEach((symbol) => {
            if (symbol.isExport) {
              symbol.hasUnknownDynamicImport = true;
            }
          });
        }
      }
    });

    allImports.forEach((importPath: string) => {
      // Resolve import path relative to file
      const dirPath = file.path.split("/").slice(0, -1).join("/");
      let resolvedPath: string;

      if (importPath.startsWith(".")) {
        // Relative import
        const parts = importPath.split("/");
        const basePath = dirPath ? dirPath.split("/") : [];
        parts.forEach((part) => {
          if (part === "..") {
            basePath.pop();
          } else if (part !== ".") {
            basePath.push(part);
          }
        });
        resolvedPath = basePath.join("/");
      } else {
        // Skip external imports (node_modules, etc.)
        return;
      }

      const targetPath =
        resolvedPath.endsWith(".ts") || resolvedPath.endsWith(".tsx")
          ? resolvedPath
          : `${resolvedPath}.ts`;

      let targetSymbols = fileToSymbols.get(targetPath);
      let actualTargetPath = targetPath;
      // Try index file if direct file not found
      if (!targetSymbols && !targetPath.endsWith("/index.ts")) {
        const indexPath = targetPath.replace(/\.ts$/, "/index.ts");
        targetSymbols = fileToSymbols.get(indexPath);
        if (targetSymbols) {
          actualTargetPath = indexPath;
        }
      }

      if (!targetSymbols) return;

      const targetExports = targetSymbols.filter((s) => s.isExport);
      const importedSymbolNames = importMap.get(importPath) || [];
      const isWildcard =
        importedSymbolNames.length === 0 &&
        wildcardImports.includes(importPath);

      // Also treat as wildcard if no named imports are specified (could be default import or namespace import)
      const shouldConnectAll = isWildcard || importedSymbolNames.length === 0;

      let targetSymbolsToConnect = shouldConnectAll
        ? targetExports
        : targetExports.filter((s) => importedSymbolNames.includes(s.name));

      // For named imports that don't match directly, try resolving through re-exports
      let reExportedSymbols: SymbolNode[] = [];
      if (!shouldConnectAll && importedSymbolNames.length > 0) {
        const unmatchedSymbols = importedSymbolNames.filter(
          (name) => !targetSymbolsToConnect.some((s) => s.name === name),
        );
        if (unmatchedSymbols.length > 0) {
          // Calculate dirPath from the target file (where re-exports are defined)
          const targetDirPath = actualTargetPath
            .split("/")
            .slice(0, -1)
            .join("/");
          const reExportResult = resolveReExportedSymbols(
            actualTargetPath,
            unmatchedSymbols,
            targetDirPath,
          );
          if (reExportResult.symbols.length > 0) {
            reExportedSymbols = reExportResult.symbols;
            targetSymbolsToConnect = [
              ...targetSymbolsToConnect,
              ...reExportedSymbols,
            ];
          }
        }
      }

      sourceSymbols.forEach((sourceSymbol) => {
        targetSymbolsToConnect.forEach((targetSymbol) => {
          const edgeKey = `${sourceSymbol.id}-${targetSymbol.id}`;
          if (!edgeKeyCount.has(edgeKey)) {
            let edgeType: "import" | "wildcard" | "re-export" = shouldConnectAll
              ? "wildcard"
              : "import";
            let edgeLabel = shouldConnectAll
              ? "namespace import"
              : "named import";
            // Mark as re-export if this symbol came from re-export resolution
            if (reExportedSymbols.includes(targetSymbol)) {
              edgeType = "re-export";
              edgeLabel = "re-export";
            }
            edges.push({
              source: sourceSymbol.id,
              target: targetSymbol.id,
              sourceFile: file.path.split("/").pop() || "",
              targetFile: targetPath.split("/").pop() || "",
              type: edgeType,
              label: edgeLabel,
            });
            edgeKeyCount.set(edgeKey, 1);
          }
        });
      });
    });
  });
  console.log("===============================");

  // Add intra-file bidirectional edges
  fileToSymbols.forEach((symbols, filePath) => {
    for (let i = 0; i < symbols.length; i++) {
      for (let j = i + 1; j < symbols.length; j++) {
        const symbol1 = symbols[i];
        const symbol2 = symbols[j];

        const edgeKey1 = `${symbol1.id}-${symbol2.id}`;
        const edgeKey2 = `${symbol2.id}-${symbol1.id}`;

        if (!edgeKeyCount.has(edgeKey1)) {
          edges.push({
            source: symbol1.id,
            target: symbol2.id,
            sourceFile: filePath.split("/").pop() || "",
            targetFile: filePath.split("/").pop() || "",
            type: "intra-file",
            label: "file",
          });
          edgeKeyCount.set(edgeKey1, 1);
        }

        if (!edgeKeyCount.has(edgeKey2)) {
          edges.push({
            source: symbol2.id,
            target: symbol1.id,
            sourceFile: filePath.split("/").pop() || "",
            targetFile: filePath.split("/").pop() || "",
            type: "intra-file",
            label: "file",
          });
          edgeKeyCount.set(edgeKey2, 1);
        }
      }
    }
  });

  console.log("=== Symbol Graph Data ===");
  console.log(`Total elements: ${elements.length}`);
  console.log(`Total connections: ${edges.length}`);
  console.log("Sample elements:", elements.slice(0, 5));
  console.log("Sample edges:", edges.slice(0, 5));
  console.log("========================");

  // Convert edges to connections with level field
  edges.forEach((edge, idx) => {
    connections.push({
      id: `c-${edge.source}-${edge.target}-${idx}`,
      source: edge.source,
      target: edge.target,
      type: edge.type,
      label: edge.label,
      level: "symbol",
    });
  });

  return { elements, connections };
}

// New minimal parser - outputs raw files and import relationships
export function parseFilesMinimal(
  files: FileData[],
  options: ParseOptions = {},
): ParsedData {
  const modules: Module[] = [];
  const scripts: Script[] = [];
  const imports: ImportData[] = [];

  files.forEach((file) => {
    const symbols = extractSymbolsFromFile(file.content, file.path);
    const hasExports = symbols.some((s) => s.isExport);

    // Check for empty export statement (export {})
    const hasEmptyExport = file.content.includes("export {}");

    // Check for import statements (any import makes it a module)
    const hasImports = /import\s+/.test(file.content);

    const {
      imports: fileImports,
      wildcardImports,
      typeOnlyImports,
      defaultImports,
      dynamicImports,
      importMap,
      reExports,
    } = extractImports(file.content, file.path);

    // Re-export declarations (`export ... from`) make a file a module, even
    // without any declared symbols or import statements (e.g. pure barrels)
    const hasReExports = reExports.length > 0;

    const name = file.path.split("/").pop() || file.path;

    // File is a module if it has exports, empty export, or imports
    if (hasExports || hasEmptyExport || hasImports || hasReExports) {
      modules.push({
        id: file.path,
        name,
        path: file.path,
        symbols,
        ...(reExports.length > 0 ? { reExports } : {}),
      });
    } else {
      scripts.push({
        id: file.path,
        name,
        path: file.path,
        symbols,
      });
    }

    // Handle regular imports
    [...fileImports, ...wildcardImports].forEach((importPath) => {
      const targetPath = resolveModuleSpecifier(
        file.path,
        importPath,
        options.aliases,
      );
      // Unresolved specifiers are external packages (react, node:fs, ...)
      if (!targetPath) return;

      const importedSymbols = importMap.get(importPath);
      const isWildcard = wildcardImports.includes(importPath);
      const isTypeOnly = !isWildcard && typeOnlyImports.includes(importPath);
      const isDefault = defaultImports.includes(importPath);

      imports.push({
        source: file.path,
        target: targetPath,
        type: isWildcard ? "wildcard" : isTypeOnly ? "type" : "import",
        symbols: isWildcard || !importedSymbols ? undefined : importedSymbols,
        specifier: importPath,
        ...(isDefault ? { defaultImport: true } : {}),
      });
    });

    // Handle dynamic imports
    dynamicImports.forEach((dynamicImport) => {
      if (!dynamicImport.isStringLiteral) return;
      const targetPath = resolveModuleSpecifier(
        file.path,
        dynamicImport.module,
        options.aliases,
      );
      if (!targetPath) return;

      imports.push({
        source: file.path,
        target: targetPath,
        type: "dynamic",
        containingFunction: dynamicImport.containingFunction,
        specifier: dynamicImport.module,
      });
    });

    // Mark symbols with unknown (non-string-literal) dynamic imports
    const unknownDynamicImports = dynamicImports.filter((d) => !d.isStringLiteral);
    unknownDynamicImports.forEach((dynamicImport) => {
      if (dynamicImport.containingFunction) {
        const sourceSymbol = symbols.find(
          (s) => s.name === dynamicImport.containingFunction,
        );
        if (sourceSymbol) {
          sourceSymbol.hasUnknownDynamicImport = true;
        }
      } else {
        symbols.forEach((symbol) => {
          if (symbol.isExport) {
            symbol.hasUnknownDynamicImport = true;
          }
        });
      }
    });

    // Re-export-only modules (0 symbols) still depend on what they re-export.
    // Emit module-level import entries so the dependency appears in the graph.
    if (symbols.length === 0) {
      reExports.forEach((reExport) => {
        const targetPath = resolveModuleSpecifier(
          file.path,
          reExport.module,
          options.aliases,
        );
        if (!targetPath) return; // external, skip

        imports.push({
          source: file.path,
          target: targetPath,
          type: "re-export",
          symbols: reExport.symbols.length > 0 ? reExport.symbols : undefined,
          specifier: reExport.module,
        });
      });
    }
  });

  return { modules, scripts, imports };
}

// Collapse "." / ".." segments into a root-relative POSIX path.
function normalizeModulePath(p: string): string {
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

// Probe-friendly candidate path: real TS extensions are kept, JS specifiers
// (common with NodeNext/bundler resolution) map to their TS counterparts,
// everything else gets ".ts" (buildGraph later also tries .tsx and /index).
function withTsExtension(p: string): string {
  if (/\.(ts|tsx|mts|cts)$/.test(p)) return p;
  if (p.endsWith(".jsx")) return `${p.slice(0, -4)}.tsx`;
  if (p.endsWith(".js")) return `${p.slice(0, -3)}.ts`;
  return `${p}.ts`;
}

// Apply a tsconfig `paths` mapping. Mirrors TypeScript precedence: exact
// matches first, then the pattern with the longest prefix before "*".
function matchPathAlias(
  specifier: string,
  aliases: PathAliasConfig,
): string | undefined {
  const baseUrl = aliases.baseUrl ?? "";
  const joinBase = (target: string) =>
    baseUrl ? `${baseUrl}/${target}` : target;

  const exact = aliases.paths[specifier];
  if (exact && exact.length > 0) return joinBase(exact[0]);

  let best: { prefixLength: number; target: string } | undefined;
  for (const [pattern, targets] of Object.entries(aliases.paths)) {
    const star = pattern.indexOf("*");
    if (star === -1) continue;

    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (specifier.length < prefix.length + suffix.length) continue;
    if (!specifier.startsWith(prefix)) continue;
    if (suffix && !specifier.endsWith(suffix)) continue;

    const target = targets[0];
    if (!target) continue;
    if (best && prefix.length <= best.prefixLength) continue;

    const wildcard = specifier.slice(
      prefix.length,
      specifier.length - suffix.length,
    );
    best = {
      prefixLength: prefix.length,
      target: target.includes("*") ? target.replace("*", wildcard) : target,
    };
  }

  if (best) return joinBase(best.target);

  // With a baseUrl but no matching pattern, bare specifiers resolve from it.
  return baseUrl ? joinBase(specifier) : undefined;
}

// Non-code imports (CSS, JSON, assets, ?url/?raw) are not part of the symbol
// graph and would otherwise be turned into bogus "x.css.ts" targets.
const NON_CODE_EXTENSION =
  /\.(css|scss|sass|less|json|svg|png|jpe?g|gif|webp|avif|ico|txt|md|html?|ya?ml|wasm|graphql|gql)$/i;

function isNonCodeSpecifier(specifier: string): boolean {
  const withoutQuery = specifier.split(/[?#]/, 1)[0];
  return NON_CODE_EXTENSION.test(withoutQuery);
}

// Resolve a module specifier (relative or tsconfig alias) from the file that
// contains it. Returns undefined for external packages, which are skipped.
export function resolveModuleSpecifier(
  fromFile: string,
  specifier: string,
  aliases?: PathAliasConfig,
): string | undefined {
  if (isNonCodeSpecifier(specifier)) return undefined;

  if (specifier.startsWith(".")) {
    const baseDir = fromFile.split("/").slice(0, -1);
    const resolved = normalizeModulePath([...baseDir, specifier].join("/"));
    return withTsExtension(resolved);
  }

  if (!aliases) return undefined;
  const mapped = matchPathAlias(specifier, aliases);
  return mapped ? withTsExtension(normalizeModulePath(mapped)) : undefined;
}

// Collect every exported symbol reachable from a module, following re-export
// chains (export { x } from, export * from) to the defining files.
// `inProgress` tracks only the current resolution path to cut cycles, so a
// module re-exported from multiple entries is resolved on each visit.
// Each resolved symbol carries `via`: the ordered list of intermediate barrel
// modules the symbol passes through before reaching its defining file.
interface ResolvedExport {
  symbol: Symbol;
  via: string[];
}

function collectResolvedExports(
  modulePath: string,
  moduleToSymbols: Map<string, Symbol[]>,
  moduleToReExports: Map<string, { module: string; symbols: string[] }[]>,
  inProgress: Set<string>,
  aliases?: PathAliasConfig,
): ResolvedExport[] {
  const foundPath = findExistingModule(modulePath, moduleToSymbols);
  if (!foundPath || inProgress.has(foundPath)) return [];
  inProgress.add(foundPath);

  const result: ResolvedExport[] = [];
  (moduleToSymbols.get(foundPath) || [])
    .filter((s) => s.isExport)
    .forEach((symbol) => result.push({ symbol, via: [] }));

  const reExports = moduleToReExports.get(foundPath) || [];
  reExports.forEach((reExport) => {
    const targetPath = resolveModuleSpecifier(
      foundPath,
      reExport.module,
      aliases,
    );
    if (!targetPath) return;

    const resolved = collectResolvedExports(
      targetPath,
      moduleToSymbols,
      moduleToReExports,
      inProgress,
      aliases,
    );

    resolved.forEach((r) => {
      if (
        reExport.symbols.length === 0 ||
        reExport.symbols.includes(r.symbol.name)
      ) {
        result.push({ symbol: r.symbol, via: [foundPath, ...r.via] });
      }
    });
  });

  inProgress.delete(foundPath);
  return result;
}

interface ModulePathLookup {
  has(path: string): boolean;
}

// Find the actual module path for a (possibly guessed) target, trying .ts,
// .tsx and index variants (e.g. "./app" -> app.ts / app.tsx / app/index.ts / app/index.tsx)
function findExistingModule(
  targetPath: string,
  modulePaths: ModulePathLookup,
): string | undefined {
  if (modulePaths.has(targetPath)) return targetPath;
  const tsx = targetPath.replace(/\.ts$/, ".tsx");
  if (tsx !== targetPath && modulePaths.has(tsx)) return tsx;
  const base = targetPath.replace(/\.ts$/, "");
  for (const candidate of [`${base}/index.ts`, `${base}/index.tsx`]) {
    if (modulePaths.has(candidate)) return candidate;
  }
  return undefined;
}

// Resolve an import target to its module symbols, falling back to .tsx and
// index barrels when the direct path doesn't exist
function findTargetSymbols(
  targetPath: string,
  moduleToSymbols: Map<string, Symbol[]>,
): Symbol[] | undefined {
  const found = findExistingModule(targetPath, moduleToSymbols);
  return found ? moduleToSymbols.get(found) : undefined;
}

// Imports whose specifier resolved to a project-relative candidate (so not an
// external package or an asset) but no matching source file exists. These are
// otherwise silently dropped from the graph.
export function findUnresolvedImports(data: ParsedData): UnresolvedImport[] {
  const modulePaths = new Set(
    [...data.modules, ...data.scripts].map((module) => module.path),
  );

  const seen = new Set<string>();
  const unresolved: UnresolvedImport[] = [];

  for (const imp of data.imports) {
    if (findExistingModule(imp.target, modulePaths)) continue;

    const specifier = imp.specifier ?? imp.target;
    const key = `${imp.source}\0${specifier}`;
    if (seen.has(key)) continue;
    seen.add(key);

    unresolved.push({
      source: imp.source,
      specifier,
      target: imp.target,
    });
  }

  return unresolved;
}

function edgeLabel(edgeType: string, isDefault: boolean): string {
  if (edgeType === "wildcard") return "namespace import";
  if (isDefault) return "default import";
  if (edgeType === "type") return "type-only import";
  if (edgeType === "dynamic") return "dynamic import";
  if (edgeType === "re-export") return "re-export";
  return "import";
}

// Build graph nodes and edges from minimal data format
export function buildGraphFromMinimal(
  data: ParsedData,
  options: ParseOptions = {},
): {
  nodes: any[];
  edges: any[];
} {
  const nodes: any[] = [];
  const edges: any[] = [];
  const moduleToSymbols = new Map<string, Symbol[]>();
  const moduleToReExports = new Map<
    string,
    { module: string; symbols: string[] }[]
  >();

  // Combine modules and scripts
  const allModules = [...data.modules, ...data.scripts];

  // Extract symbols from all modules
  allModules.forEach((module) => {
    moduleToSymbols.set(module.path, module.symbols);
    if (module.reExports && module.reExports.length > 0) {
      moduleToReExports.set(module.path, module.reExports);
    }

    module.symbols.forEach((symbol) => {
      const pathParts = module.path.split("/");
      const fileName = pathParts[pathParts.length - 1] || "";
      const folder = pathParts.slice(0, -1).join("/");

      nodes.push({
        id: symbol.id,
        position: { x: 0, y: 0 },
        type: "endpoint",
        data: {
          label: symbol.name,
          file: fileName,
          folder,
          symbolType: symbol.type,
          isExport: symbol.isExport,
          isDefaultExport: symbol.isDefaultExport === true,
          hasUnknownDynamicImport: symbol.hasUnknownDynamicImport || false,
        },
      });
    });
  });

  // Build edges from imports
  const edgeKeyCount = new Map<string, number>();

  data.imports.forEach((importData) => {
    const targetSymbols = findTargetSymbols(importData.target, moduleToSymbols);
    if (!targetSymbols) return;

    const targetExports = collectResolvedExports(
      importData.target,
      moduleToSymbols,
      moduleToReExports,
      new Set(),
      options.aliases,
    );

    // Function-level dynamic import: only connect the containing function
    if (importData.type === "dynamic" && importData.containingFunction) {
      const sourceSymbol = (moduleToSymbols.get(importData.source) || []).find(
        (s) => s.name === importData.containingFunction,
      );
      if (!sourceSymbol) return;

      targetExports.forEach(({ symbol: targetSymbol }) => {
        const edgeKey = `${sourceSymbol.id}-${targetSymbol.id}`;
        if (!edgeKeyCount.has(edgeKey)) {
          edges.push({
            id: `e-${edgeKey}`,
            source: sourceSymbol.id,
            target: targetSymbol.id,
            type: importData.type,
            label: "dynamic import",
            sourceSymbolType: "function",
          });
          edgeKeyCount.set(edgeKey, 1);
        }
      });
      return;
    }

    const sourceSymbols = moduleToSymbols.get(importData.source);
    if (!sourceSymbols) return;

    const isWildcard =
      importData.type === "wildcard" ||
      (!importData.symbols && !importData.defaultImport);
    let symbolsToConnect: ResolvedExport[];
    if (importData.defaultImport) {
      // Default import: connect to the target's default export, falling back
      // to all exports when the default isn't recognized
      const defaultExports = targetExports.filter((r) => r.symbol.isDefaultExport);
      symbolsToConnect = defaultExports.length > 0 ? defaultExports : targetExports;
    } else if (isWildcard) {
      symbolsToConnect = targetExports;
    } else {
      symbolsToConnect = targetExports.filter((r) =>
        importData.symbols!.includes(r.symbol.name),
      );
    }

    if (sourceSymbols.length === 0) {
      // Empty module with a top-level import: the whole module imports, so
      // emit a module-level edge anchored on the source file
      symbolsToConnect.forEach(({ symbol: targetSymbol, via }) => {
        const edgeKey = `${importData.source}-${targetSymbol.id}`;
        if (!edgeKeyCount.has(edgeKey)) {
          const edgeType = importData.type;
          edges.push({
            id: `e-${edgeKey}`,
            source: importData.source,
            target: targetSymbol.id,
            type: edgeType,
            label: edgeLabel(edgeType, !!importData.defaultImport),
            moduleSource: true,
            ...(importData.defaultImport ? { defaultImport: true } : {}),
            ...(via.length > 0 ? { via } : {}),
          });
          edgeKeyCount.set(edgeKey, 1);
        }
      });
      return;
    }

    sourceSymbols.forEach((sourceSymbol) => {
      symbolsToConnect.forEach(({ symbol: targetSymbol, via }) => {
        const edgeKey = `${sourceSymbol.id}-${targetSymbol.id}`;
        if (!edgeKeyCount.has(edgeKey)) {
          const edgeType = importData.type;
          edges.push({
            id: `e-${edgeKey}`,
            source: sourceSymbol.id,
            target: targetSymbol.id,
            type: edgeType,
            label: edgeLabel(edgeType, !!importData.defaultImport),
            ...(importData.defaultImport ? { defaultImport: true } : {}),
            ...(via.length > 0 ? { via } : {}),
          });
          edgeKeyCount.set(edgeKey, 1);
        }
      });
    });
  });

  // Add intra-module edges
  moduleToSymbols.forEach((symbols) => {
    for (let i = 0; i < symbols.length; i++) {
      for (let j = i + 1; j < symbols.length; j++) {
        const symbol1 = symbols[i];
        const symbol2 = symbols[j];

        const edgeKey1 = `${symbol1.id}-${symbol2.id}`;
        const edgeKey2 = `${symbol2.id}-${symbol1.id}`;

        if (!edgeKeyCount.has(edgeKey1)) {
          edges.push({
            id: `e-${edgeKey1}`,
            source: symbol1.id,
            target: symbol2.id,
            type: "intra-file",
            label: "file",
          });
          edgeKeyCount.set(edgeKey1, 1);
        }

        if (!edgeKeyCount.has(edgeKey2)) {
          edges.push({
            id: `e-${edgeKey2}`,
            source: symbol2.id,
            target: symbol1.id,
            type: "intra-file",
            label: "file",
          });
          edgeKeyCount.set(edgeKey2, 1);
        }
      }
    }
  });

  return { nodes, edges };
}
