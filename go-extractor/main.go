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

	jsonToStdout := out == "-"

	if jsonToStdout {
		if _, err := os.Stdout.Write(append(data, '\n')); err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
	} else {
		outPath, err := filepath.Abs(out)
		if err != nil {
			outPath = out
		}
		if err := os.WriteFile(outPath, append(data, '\n'), 0o644); err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		out = outPath
	}

	for _, warning := range summary.Warnings {
		fmt.Fprintln(os.Stderr, "warning:", warning)
	}

	// Keep stdout clean when the document is written there.
	report := os.Stdout
	if jsonToStdout {
		report = os.Stderr
	}
	fmt.Fprintf(report, "Extracted %d files in %d packages\n", summary.Files, summary.Packages)
	fmt.Fprintf(report, "  %d nodes, %d edges\n", summary.Nodes, summary.Edges)
	if summary.Unresolved > 0 {
		fmt.Fprintf(report, "  %d unresolved internal imports\n", summary.Unresolved)
	}
	if summary.ModulePath == "" {
		fmt.Fprintln(report, "  module: (none)")
	} else {
		fmt.Fprintf(report, "  module: %s\n", summary.ModulePath)
	}
	if jsonToStdout {
		fmt.Fprintf(report, "Wrote JSON to stdout (schema v%d)\n", doc.SchemaVersion)
	} else {
		fmt.Fprintf(report, "Wrote %s (schema v%d)\n", out, doc.SchemaVersion)
	}
}
