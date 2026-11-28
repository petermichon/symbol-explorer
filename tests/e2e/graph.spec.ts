import { expect, test } from "@playwright/test";

// A small but complete schema-v1 document, including one unresolved import.
function graphDocument(root: string) {
  return {
    schemaVersion: 1,
    root,
    generatedAt: "2026-01-01T00:00:00.000Z",
    language: "typescript",
    parsed: {
      modules: [
        {
          id: "src/app.ts",
          name: "app.ts",
          path: "src/app.ts",
          symbols: [
            { id: "src/app.ts.run", name: "run", type: "function", isExport: true },
          ],
        },
      ],
      scripts: [],
      imports: [],
    },
    nodes: [
      {
        id: "src/app.ts.run",
        position: { x: 0, y: 0 },
        type: "endpoint",
        data: { label: "run", file: "app.ts", folder: "src", symbolType: "function" },
      },
    ],
    edges: [],
    diagnostics: {
      unresolvedImports: [
        { source: "src/app.ts", specifier: "./missing", target: "src/missing.ts" },
      ],
    },
  };
}

async function openMenuAndLoadJson(page: import("@playwright/test").Page, doc: unknown) {
  await page.locator("button:has(.lucide-folder-open)").first().click();
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: "graph.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(doc)),
  });
}

test("loads a graph JSON without a directory and searches symbols", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("No data loaded")).toBeVisible();

  await openMenuAndLoadJson(page, graphDocument("e2e-demo"));

  // Graph + sidebar restored from the document.
  const search = page.getByPlaceholder("Find symbol...");
  await expect(search).toBeVisible();
  await expect(page.getByText("Unresolved imports (1)")).toBeVisible();

  // Diagnostics expand.
  await page.getByText("Unresolved imports (1)").click();
  await expect(page.getByText("./missing")).toBeVisible();

  // Search finds the symbol and selecting it clears the query.
  await search.fill("run");
  const result = page.getByRole("button", { name: "run src/app.ts" });
  await expect(result).toBeVisible();
  await result.click();
  await expect(search).toHaveValue("");
});

test("scopes hidden state per project", async ({ page }) => {
  await page.goto("/");

  await openMenuAndLoadJson(page, graphDocument("project-a"));
  await expect(page.getByPlaceholder("Find symbol...")).toBeVisible();

  // Hide everything in project A.
  await page.locator("button:has(.lucide-eye-off)").first().click();
  await page.waitForFunction(() =>
    Object.keys(localStorage).includes("ui:hiddenPaths:json:project-a"),
  );
  const hiddenA = await page.evaluate(() =>
    localStorage.getItem("ui:hiddenPaths:json:project-a"),
  );
  expect(hiddenA).not.toBe("[]");

  // Project B starts with no hidden paths instead of inheriting A's.
  await openMenuAndLoadJson(page, graphDocument("project-b"));
  await expect(page.getByPlaceholder("Find symbol...")).toBeVisible();
  const hiddenB = await page.evaluate(() =>
    localStorage.getItem("ui:hiddenPaths:json:project-b"),
  );
  expect(hiddenB).toBe("[]");
});

test("edge category filters persist", async ({ page }) => {
  await page.goto("/");
  await openMenuAndLoadJson(page, graphDocument("toggle-demo"));

  const samePackage = page.getByLabel("Same-package");
  await expect(samePackage).toBeChecked();
  await samePackage.uncheck({ force: true });
  await expect(samePackage).not.toBeChecked();

  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("edgeFilters") || "{}"),
  );
  expect(saved["intra-package"]).toBe(false);
});

test("renders the sidebar for a document without parsed", async ({ page }) => {
  await page.goto("/");
  const doc = graphDocument("no-parsed");
  delete (doc as { parsed?: unknown }).parsed;
  await openMenuAndLoadJson(page, doc);

  await expect(page.getByPlaceholder("Find symbol...")).toBeVisible();
  await page.getByText("src", { exact: true }).first().click();
  await expect(page.getByText("app.ts", { exact: true })).toBeVisible();
  await page.getByText("app.ts", { exact: true }).click();
  await expect(page.getByText("run", { exact: true })).toBeVisible();
});

test("rejects an unsupported graph schema", async ({ page }) => {
  await page.goto("/");

  const dialog = page.waitForEvent("dialog");
  await openMenuAndLoadJson(page, { ...graphDocument("bad"), schemaVersion: 99 });

  expect((await dialog).message()).toContain("Unsupported graph schema");
});
