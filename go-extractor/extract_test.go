package main

import (
	"os"
	"path/filepath"
	"testing"
)

func writeFiles(t *testing.T, files map[string]string, withGoMod bool) string {
	t.Helper()
	root := t.TempDir()
	if withGoMod {
		if _, ok := files["go.mod"]; !ok {
			files["go.mod"] = "module example.com/fixture\n\ngo 1.26\n"
		}
	}
	for name, content := range files {
		full := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func findNode(t *testing.T, doc *document, id string) *node {
	t.Helper()
	for i := range doc.Nodes {
		if doc.Nodes[i].ID == id {
			return &doc.Nodes[i]
		}
	}
	return nil
}

func hasEdge(doc *document, source, target, edgeType string) bool {
	for _, e := range doc.Edges {
		if e.Source == source && e.Target == target && e.Type == edgeType {
			return true
		}
	}
	return false
}

func TestExtractModule(t *testing.T) {
	root := writeFiles(t, map[string]string{
		"a.go": `package fixture

import (
	"fmt"
	"example.com/fixture/sub"
	"example.com/fixture/nope"
)

func Exported() { fmt.Println(sub.ExportedSub()) }
func unexported() {}
`,
		"b.go": `package fixture

type Thing struct{}
type Reader interface{}
type Alias = int
const Answer = 42
var Name string
`,
		"a_test.go": `package fixture
func TestExported() {}
`,
		"sub/sub.go": `package sub
func ExportedSub() int { return 1 }
func unexportedSub() {}
`,
		"sub/extra.go": `package sub
type Extra struct{}
`,
		"vendor/ignored/ignored.go": `package ignored
func Ignored() {}
`,
		"testdata/ignored.go": `package ignored
func Ignored() {}
`,
		"tagged.go": "//go:build ignore\n\npackage fixture\nfunc IgnoredByTags() {}\n",
	}, true)

	doc, summary, err := Extract(root)
	if err != nil {
		t.Fatal(err)
	}

	if summary.Files != 5 {
		t.Fatalf("files: expected 5, got %d", summary.Files)
	}
	if summary.Packages != 2 {
		t.Fatalf("packages: expected 2, got %d", summary.Packages)
	}
	if summary.ModulePath != "example.com/fixture" {
		t.Fatalf("module path: %q", summary.ModulePath)
	}
	if len(doc.Nodes) != 11 {
		t.Fatalf("nodes: expected 11, got %d", len(doc.Nodes))
	}

	exported := findNode(t, doc, "a.go.Exported")
	if exported == nil {
		t.Fatal("missing a.go.Exported")
	}
	if !exported.Data.IsExport || exported.Data.SymbolType != "function" || exported.Data.File != "a.go" {
		t.Fatalf("unexpected exported node: %+v", exported.Data)
	}
	if unexported := findNode(t, doc, "a.go.unexported"); unexported == nil || unexported.Data.IsExport {
		t.Fatal("unexported symbol should not be exported")
	}

	expectedKinds := map[string]string{
		"b.go.Thing":  "class",
		"b.go.Reader": "interface",
		"b.go.Alias":  "type",
		"b.go.Answer": "variable",
		"b.go.Name":   "variable",
	}
	for id, kind := range expectedKinds {
		n := findNode(t, doc, id)
		if n == nil {
			t.Fatalf("missing %s", id)
		}
		if n.Data.SymbolType != kind {
			t.Fatalf("%s: expected %s, got %s", id, kind, n.Data.SymbolType)
		}
	}

	if !hasEdge(doc, "a.go.Exported", "sub/sub.go.ExportedSub", "import") {
		t.Fatal("missing import edge to sub.ExportedSub")
	}
	if !hasEdge(doc, "a.go.unexported", "sub/sub.go.ExportedSub", "import") {
		t.Fatal("import scope should apply to every symbol in the file")
	}
	if hasEdge(doc, "a.go.Exported", "sub/sub.go.unexportedSub", "import") {
		t.Fatal("unexported target must not receive import edges")
	}
	if !hasEdge(doc, "a.go.Exported", "b.go.Thing", "intra-package") {
		t.Fatal("missing cross-file intra-package edge")
	}
	if !hasEdge(doc, "a.go.Exported", "a.go.unexported", "intra-file") {
		t.Fatal("missing intra-file edge")
	}

	for _, id := range []string{
		"vendor/ignored/ignored.go.Ignored",
		"testdata/ignored.go.Ignored",
		"tagged.go.IgnoredByTags",
	} {
		if findNode(t, doc, id) != nil {
			t.Fatalf("%s should have been ignored", id)
		}
	}

	// _test.go symbols are in the package scope but are not importable.
	for _, e := range doc.Edges {
		if e.Type == "import" && e.Target == "a_test.go.TestExported" {
			t.Fatal("test-only symbols must not be import targets")
		}
	}

	if summary.Unresolved != 1 {
		t.Fatalf("unresolved: expected 1, got %d", summary.Unresolved)
	}
	if doc.Diagnostics == nil || len(doc.Diagnostics.UnresolvedImports) != 1 {
		t.Fatal("expected unresolved diagnostic")
	}
	unresolved := doc.Diagnostics.UnresolvedImports[0]
	if unresolved.Source != "a.go" || unresolved.Specifier != "example.com/fixture/nope" {
		t.Fatalf("unexpected diagnostic: %+v", unresolved)
	}
}

func TestMainAndTestPackagesAreNotImportable(t *testing.T) {
	root := writeFiles(t, map[string]string{
		"a.go": `package fixture
import "example.com/fixture/cmd/app"
func A() { app.Run() }
`,
		"cmd/app/main.go": `package main
func Run() {}
`,
		"cmd/app/main_test.go": `package main
func TestRun() {}
`,
	}, true)

	doc, summary, err := Extract(root)
	if err != nil {
		t.Fatal(err)
	}

	if findNode(t, doc, "cmd/app/main.go.Run") == nil {
		t.Fatal("main package symbols should still be nodes")
	}
	for _, e := range doc.Edges {
		if e.Type == "import" && e.Target == "cmd/app/main.go.Run" {
			t.Fatal("main packages must not be import targets")
		}
	}
	if summary.Unresolved != 1 {
		t.Fatalf("importing main should be reported, got %d", summary.Unresolved)
	}
}

func TestMissingGoMod(t *testing.T) {
	root := writeFiles(t, map[string]string{
		"a.go": `package fixture
import "example.com/fixture/sub"
func A() {}
`,
		"sub/sub.go": `package sub
func S() {}
`,
	}, false)

	doc, summary, err := Extract(root)
	if err != nil {
		t.Fatal(err)
	}
	if summary.ModulePath != "" {
		t.Fatalf("expected empty module path, got %q", summary.ModulePath)
	}
	if len(summary.Warnings) == 0 {
		t.Fatal("expected a warning about go.mod")
	}
	if len(doc.Edges) != 0 {
		t.Fatalf("no cross-package edges without a module path, got %d", len(doc.Edges))
	}
}
