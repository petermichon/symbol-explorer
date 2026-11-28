package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func usage() {
	fmt.Fprintf(os.Stderr,
		"Usage: go-extractor <project-dir> [-o output.json]\n\n"+
			"  <project-dir>  Go module to scan (its go.mod decides internal imports)\n"+
			"  -o, --out      Output file (default: graph.json)\n")
}

func main() {
	out := "graph.json"
	var positional []string

	args := os.Args[1:]
	for i := 0; i < len(args); i++ {
		arg := args[i]
		switch {
		case arg == "-h" || arg == "--help":
			usage()
			return
		case arg == "-o" || arg == "--out":
			i++
			if i >= len(args) {
				usage()
				os.Exit(2)
			}
			out = args[i]
		case strings.HasPrefix(arg, "-o="):
			out = strings.TrimPrefix(arg, "-o=")
		case strings.HasPrefix(arg, "--out="):
			out = strings.TrimPrefix(arg, "--out=")
		default:
			positional = append(positional, arg)
		}
	}

	if len(positional) != 1 {
		usage()
		os.Exit(2)
	}

	root := positional[0]
	doc, summary, err := Extract(root)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}

	data, err := marshal(doc)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}

	outPath, err := filepath.Abs(out)
	if err != nil {
		outPath = out
	}
	if err := os.WriteFile(outPath, append(data, '\n'), 0o644); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}

	for _, warning := range summary.Warnings {
		fmt.Fprintln(os.Stderr, "warning:", warning)
	}

	fmt.Printf("Extracted %d files in %d packages\n", summary.Files, summary.Packages)
	fmt.Printf("  %d nodes, %d edges\n", summary.Nodes, summary.Edges)
	if summary.Unresolved > 0 {
		fmt.Printf("  %d unresolved internal imports\n", summary.Unresolved)
	}
	if summary.ModulePath == "" {
		fmt.Println("  module: (none)")
	} else {
		fmt.Printf("  module: %s\n", summary.ModulePath)
	}
	fmt.Printf("Wrote %s (schema v%d)\n", outPath, doc.SchemaVersion)
}
