package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/build"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

const schemaVersion = 1

type position struct {
	X int `json:"x"`
	Y int `json:"y"`
}

type nodeData struct {
	Label      string `json:"label"`
	File       string `json:"file"`
	Folder     string `json:"folder"`
	SymbolType string `json:"symbolType"`
	IsExport   bool   `json:"isExport"`
}

type node struct {
	ID       string   `json:"id"`
	Position position `json:"position"`
	Type     string   `json:"type"`
	Data     nodeData `json:"data"`
}

type edge struct {
	ID     string `json:"id"`
	Source string `json:"source"`
	Target string `json:"target"`
	Type   string `json:"type"`
	Label  string `json:"label"`
}

type unresolvedImport struct {
	Source    string `json:"source"`
	Specifier string `json:"specifier"`
	Target    string `json:"target"`
}

type diagnostics struct {
	UnresolvedImports []unresolvedImport `json:"unresolvedImports"`
}

type document struct {
	SchemaVersion int          `json:"schemaVersion"`
	Root          string       `json:"root"`
	GeneratedAt   string       `json:"generatedAt"`
	Language      string       `json:"language"`
	Nodes         []node       `json:"nodes"`
	Edges         []edge       `json:"edges"`
	Diagnostics   *diagnostics `json:"diagnostics,omitempty"`
}

// Summary is printed by the CLI and used by tests.
type Summary struct {
	Files      int
	Packages   int
	Nodes      int
	Edges      int
	Unresolved int
	ModulePath string
	Warnings   []string
}

type symbol struct {
	name     string
	kind     string
	exported bool
}

type importSpec struct {
	path string
}

type sourceFile struct {
	rel     string // POSIX, project-relative, includes .go
	dir     string // POSIX, "" for the project root
	pkgName string
	isTest  bool
	symbols []symbol
	imports []importSpec
	nodeIDs []string
}

type packageInfo struct {
	dir      string
	name     string
	files    []*sourceFile
	nodes    []string
	exported []string
}

type extractor struct {
	root       string
	modulePath string
	fset       *token.FileSet
	files      []*sourceFile
	packages   map[string]*packageInfo
	nodes      []node
	edges      []edge
	edgeKeys   map[string]bool
	unresolved []unresolvedImport
	seenUnres  map[string]bool
	warnings   []string
}

// Extract parses a Go module and returns a Symbol Explorer graph document.
func Extract(root string) (*document, *Summary, error) {
	info, err := os.Stat(root)
	if err != nil {
		return nil, nil, err
	}
	if !info.IsDir() {
		return nil, nil, fmt.Errorf("%s is not a directory", root)
	}

	ex := &extractor{
		root:       root,
		modulePath: readModulePath(root),
		fset:       token.NewFileSet(),
		packages:   map[string]*packageInfo{},
		edgeKeys:   map[string]bool{},
		seenUnres:  map[string]bool{},
	}
	if ex.modulePath == "" {
		ex.warnings = append(ex.warnings, "no go.mod found; only intra-package edges will be extracted")
	}

	if err := ex.walk(); err != nil {
		return nil, nil, err
	}
	ex.buildNodes()
	ex.buildIntraPackageEdges()
	ex.buildCrossPackageEdges()
	ex.sortOutput()

	doc := &document{
		SchemaVersion: schemaVersion,
		Root:          filepath.Base(filepath.Clean(root)),
		GeneratedAt:   time.Now().UTC().Format(time.RFC3339),
		Language:      "go",
		Nodes:         ex.nodes,
		Edges:         ex.edges,
	}
	if len(ex.unresolved) > 0 {
		doc.Diagnostics = &diagnostics{UnresolvedImports: ex.unresolved}
	}
	if doc.Nodes == nil {
		doc.Nodes = []node{}
	}
	if doc.Edges == nil {
		doc.Edges = []edge{}
	}

	summary := &Summary{
		Files:      len(ex.files),
		Packages:   len(ex.packages),
		Nodes:      len(ex.nodes),
		Edges:      len(ex.edges),
		Unresolved: len(ex.unresolved),
		ModulePath: ex.modulePath,
		Warnings:   ex.warnings,
	}
	return doc, summary, nil
}

func (ex *extractor) warn(format string, args ...any) {
	ex.warnings = append(ex.warnings, fmt.Sprintf(format, args...))
}

func readModulePath(root string) string {
	data, err := os.ReadFile(filepath.Join(root, "go.mod"))
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(strings.TrimSpace(line))
		if len(fields) == 2 && fields[0] == "module" {
			return strings.Trim(fields[1], `"`)
		}
	}
	return ""
}

func (ex *extractor) walk() error {
	return filepath.WalkDir(ex.root, func(full string, entry fs.DirEntry, err error) error {
		if err != nil {
			ex.warn("skipping %s: %v", full, err)
			if entry != nil && entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}

		if entry.IsDir() {
			if full == ex.root {
				return nil
			}
			name := entry.Name()
			if strings.HasPrefix(name, ".") || strings.HasPrefix(name, "_") ||
				name == "vendor" || name == "testdata" || name == "node_modules" {
				return fs.SkipDir
			}
			return nil
		}

		name := entry.Name()
		if !strings.HasSuffix(name, ".go") {
			return nil
		}
		if strings.HasPrefix(name, ".") || strings.HasPrefix(name, "_") {
			return nil
		}

		// Honor the current platform's build constraints.
		if ok, matchErr := build.Default.MatchFile(filepath.Dir(full), name); matchErr == nil && !ok {
			return nil
		}

		ex.parseFile(full)
		return nil
	})
}

func (ex *extractor) parseFile(full string) {
	astFile, err := parser.ParseFile(ex.fset, full, nil, parser.SkipObjectResolution)
	if err != nil {
		ex.warn("skipping %s: %v", full, err)
		return
	}

	rel, err := filepath.Rel(ex.root, full)
	if err != nil {
		return
	}
	rel = filepath.ToSlash(rel)
	dir := path.Dir(rel)
	if dir == "." {
		dir = ""
	}

	file := &sourceFile{
		rel:     rel,
		dir:     dir,
		pkgName: astFile.Name.Name,
		isTest:  strings.HasSuffix(rel, "_test.go"),
	}

	for _, imp := range astFile.Imports {
		spec, err := strconv.Unquote(imp.Path.Value)
		if err != nil || spec == "C" {
			continue
		}
		if imp.Name != nil && imp.Name.Name == "_" {
			continue // side-effect import: no symbol access
		}
		file.imports = append(file.imports, importSpec{path: spec})
	}

	for _, decl := range astFile.Decls {
		switch d := decl.(type) {
		case *ast.FuncDecl:
			if d.Recv != nil || d.Name == nil {
				continue
			}
			file.symbols = append(file.symbols, symbol{
				name:     d.Name.Name,
				kind:     "function",
				exported: ast.IsExported(d.Name.Name),
			})
		case *ast.GenDecl:
			switch d.Tok {
			case token.TYPE:
				for _, spec := range d.Specs {
					ts, ok := spec.(*ast.TypeSpec)
					if !ok || ts.Name.Name == "_" {
						continue
					}
					kind := "type"
					switch ts.Type.(type) {
					case *ast.StructType:
						kind = "class"
					case *ast.InterfaceType:
						kind = "interface"
					}
					file.symbols = append(file.symbols, symbol{
						name:     ts.Name.Name,
						kind:     kind,
						exported: ast.IsExported(ts.Name.Name),
					})
				}
			case token.VAR, token.CONST:
				for _, spec := range d.Specs {
					vs, ok := spec.(*ast.ValueSpec)
					if !ok {
						continue
					}
					for _, ident := range vs.Names {
						if ident.Name == "_" {
							continue
						}
						file.symbols = append(file.symbols, symbol{
							name:     ident.Name,
							kind:     "variable",
							exported: ast.IsExported(ident.Name),
						})
					}
				}
			}
		}
	}

	ex.files = append(ex.files, file)

	key := file.dir + "\x00" + file.pkgName
	pkg, ok := ex.packages[key]
	if !ok {
		pkg = &packageInfo{dir: file.dir, name: file.pkgName}
		ex.packages[key] = pkg
	}
	pkg.files = append(pkg.files, file)
}

func (ex *extractor) buildNodes() {
	for _, file := range ex.files {
		for _, sym := range file.symbols {
			id := file.rel + "." + sym.name
			file.nodeIDs = append(file.nodeIDs, id)
			ex.nodes = append(ex.nodes, node{
				ID:       id,
				Position: position{X: 0, Y: 0},
				Type:     "endpoint",
				Data: nodeData{
					Label:      sym.name,
					File:       path.Base(file.rel),
					Folder:     file.dir,
					SymbolType: sym.kind,
					IsExport:   sym.exported,
				},
			})

			key := file.dir + "\x00" + file.pkgName
			pkg := ex.packages[key]
			pkg.nodes = append(pkg.nodes, id)
			// _test.go symbols are not part of the importable package.
			if sym.exported && !file.isTest {
				pkg.exported = append(pkg.exported, id)
			}
		}
	}
}

func (ex *extractor) addEdge(source, target, edgeType, label string) {
	key := source + "\x00" + target + "\x00" + edgeType
	if ex.edgeKeys[key] {
		return
	}
	ex.edgeKeys[key] = true
	ex.edges = append(ex.edges, edge{
		ID:     "e-" + source + "-" + target,
		Source: source,
		Target: target,
		Type:   edgeType,
		Label:  label,
	})
}

func (ex *extractor) buildIntraPackageEdges() {
	for _, pkg := range ex.packages {
		nodeFile := map[string]string{}
		for _, file := range pkg.files {
			for _, id := range file.nodeIDs {
				nodeFile[id] = file.rel
			}
		}
		for i := 0; i < len(pkg.nodes); i++ {
			for j := i + 1; j < len(pkg.nodes); j++ {
				a, b := pkg.nodes[i], pkg.nodes[j]
				edgeType, label := "intra-package", "package"
				if nodeFile[a] == nodeFile[b] {
					edgeType, label = "intra-file", "file"
				}
				ex.addEdge(a, b, edgeType, label)
				ex.addEdge(b, a, edgeType, label)
			}
		}
	}
}

func (ex *extractor) importIndex() map[string]*packageInfo {
	index := map[string]*packageInfo{}
	if ex.modulePath == "" {
		return index
	}
	for _, pkg := range ex.packages {
		if strings.HasSuffix(pkg.name, "_test") || pkg.name == "main" {
			continue // test-only and main packages cannot be imported
		}
		importPath := ex.modulePath
		if pkg.dir != "" {
			importPath += "/" + pkg.dir
		}
		// Prefer a stable package if several share a path (should not happen).
		if _, exists := index[importPath]; !exists {
			index[importPath] = pkg
		}
	}
	return index
}

func (ex *extractor) buildCrossPackageEdges() {
	index := ex.importIndex()

	for _, file := range ex.files {
		for _, imp := range file.imports {
			targetPkg, ok := index[imp.path]
			if !ok {
				// Only report internal module imports; external packages are
				// outside the scanned project by design.
				if ex.modulePath != "" && (imp.path == ex.modulePath || strings.HasPrefix(imp.path, ex.modulePath+"/")) {
					ex.addUnresolved(file.rel, imp.path, strings.TrimPrefix(strings.TrimPrefix(imp.path, ex.modulePath), "/"))
				}
				continue
			}
			if targetPkg.dir == file.dir {
				continue
			}
			for _, sourceID := range file.nodeIDs {
				for _, targetID := range targetPkg.exported {
					ex.addEdge(sourceID, targetID, "import", "import")
				}
			}
		}
	}
}

func (ex *extractor) addUnresolved(source, specifier, target string) {
	key := source + "\x00" + specifier
	if ex.seenUnres[key] {
		return
	}
	ex.seenUnres[key] = true
	ex.unresolved = append(ex.unresolved, unresolvedImport{
		Source:    source,
		Specifier: specifier,
		Target:    target,
	})
}

func (ex *extractor) sortOutput() {
	sort.Slice(ex.nodes, func(i, j int) bool { return ex.nodes[i].ID < ex.nodes[j].ID })
	sort.Slice(ex.edges, func(i, j int) bool {
		if ex.edges[i].Source != ex.edges[j].Source {
			return ex.edges[i].Source < ex.edges[j].Source
		}
		if ex.edges[i].Target != ex.edges[j].Target {
			return ex.edges[i].Target < ex.edges[j].Target
		}
		return ex.edges[i].Type < ex.edges[j].Type
	})
	sort.Slice(ex.unresolved, func(i, j int) bool {
		if ex.unresolved[i].Source != ex.unresolved[j].Source {
			return ex.unresolved[i].Source < ex.unresolved[j].Source
		}
		return ex.unresolved[i].Specifier < ex.unresolved[j].Specifier
	})
}

func marshal(doc *document) ([]byte, error) {
	return json.MarshalIndent(doc, "", "  ")
}
