import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import * as d3 from "d3";
import {
  groupCohesionForce,
  crossFileEdgeForce,
  twoLevelLayoutForce,
} from "./layoutForces";
import {
  EyeOff,
  CopyPlus,
  CopyMinus,
  Menu,
  Eye as EyeOpen,
  Lock,
  Unlock,
  Play,
  Pause,
  RefreshCw,
  Settings,
  Folder,
  FolderGit2,
  FolderOpen,
  X,
  FileBox,
  FileCode2,
  Circle,
  ChevronRight,
  FunctionSquare,
  Asterisk,
  Box,
  ListOrdered,
  Cuboid,
  Layers2,
  Search,
  Download,
  FileJson,
} from "lucide-react";
import "./index.css";
import type { ParsedData, UnresolvedImport } from "./browserParser";
import { parseProjectInWorker } from "./parserClient";
import {
  createGraphDocument,
  parseGraphDocument,
  parsedDataFromNodes,
  type GraphDocument,
} from "./graphDocument";
import {
  shouldSkipDirectory,
  isIgnoredPath,
  isTypeScriptSource,
  isRootTsConfig,
} from "./projectFiles";
import {
  loadProjectUiState,
  saveProjectUiState,
  uiStateKeyForDirectory,
  uiStateKeyForGraphJson,
} from "./uiState";
import {
  DEFAULT_EDGE_FILTERS,
  EDGE_CATEGORIES,
  EDGE_CATEGORY_LABELS,
  filterEdgesByCategory,
  parseEdgeFilters,
  type EdgeFilters,
} from "./edgeFilters";
import {
  isTauri,
  pickNativeDirectory,
  loadNativeProject as loadTauriProject,
  stopWatching,
  listenProjectChanges,
} from "./tauri";

// Migrate the old single intra-edge toggle into category filters.
function loadInitialEdgeFilters(): EdgeFilters {
  const saved = localStorage.getItem("edgeFilters");
  if (saved !== null) return parseEdgeFilters(saved);

  const legacy =
    localStorage.getItem("showIntraEdges") ??
    localStorage.getItem("showIntraFileEdges");
  if (legacy === "false") {
    return {
      ...DEFAULT_EDGE_FILTERS,
      "intra-file": false,
      "intra-package": false,
    };
  }
  return { ...DEFAULT_EDGE_FILTERS };
}
import {
  Tree,
  Tooltip,
  ModuleListItem,
  ViewModeButton,
  type TreeNode,
  type TreeConfig,
} from "./components/ui";
import { openDirectoryDB } from "./directoryStore";
import { Application, Container, Graphics } from "pixi.js";

// Remember the project to reopen after a reload. The browser path stores the
// IndexedDB record id; the desktop shell stores the native directory path.
const LAST_DIRECTORY_KEY = "symbol-explorer:last-directory";
const LAST_NATIVE_PROJECT_KEY = "symbol-explorer:last-native-project";

// Shared empty array so clearing hover does not allocate or re-render.
const NO_HOVERED_EDGES: any[] = [];

function sameHoveredEdges(a: any[], b: any[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const aId = a[i]?.id ?? a[i]?.key;
    const bId = b[i]?.id ?? b[i]?.key;
    if (aId !== bId) return false;
  }
  return true;
}

function App() {
  const runningInTauri = isTauri();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const pixiHostRef = useRef<HTMLDivElement>(null);
  const geometryVersionRef = useRef(0);
  const lastEdgeBuildVersionRef = useRef(-1);
  const canvasRectRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const pixiAppRef = useRef<Application | null>(null);
  const pixiLayerRef = useRef<Container | null>(null);
  const pixiReadyRef = useRef(false);
  const resizeRef = useRef<(() => void) | null>(null);
  const sidebarOpenRef = useRef(false);
  const simulationRef = useRef<any>(null);
  const polyBlocksDataRef = useRef<any[] | null>(null);
  const polyBlocksRectsRef = useRef<{ treemapSize: number; rects: Map<string, { x0: number; y0: number; x1: number; y1: number }> }>({ treemapSize: 0, rects: new Map() });
  const emptyModulePositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const drawRef = useRef<(() => void) | null>(null);
  const hoveredNodeRef = useRef<any>(null);
  const hoverFromTreeRef = useRef(false);
  const mousePositionRef = useRef({ x: 0, y: 0 });
  const mouseOverCanvasRef = useRef(false);
  const selectedNodeRef = useRef<string | null>(null);
  const transformRef = useRef({ x: 0, y: 0, k: 1 });
  const panSnapshotRef = useRef<HTMLCanvasElement | null>(null);
  const panOriginRef = useRef({ x: 0, y: 0 });
  const dprRef = useRef(window.devicePixelRatio || 1);
  const fileLevelEdgesRef = useRef<{
    key: string;
    sx: number;
    sy: number;
    tx: number;
    ty: number;
    label: string;
    sourceKey: string;
    color: string;
    width: number;
    dashed: boolean;
  }[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    const saved = localStorage.getItem("sidebarOpen");
    return saved !== null ? JSON.parse(saved) : true;
  });
  const [rightSidebarOpen, setRightSidebarOpen] = useState(() => {
    const saved = localStorage.getItem("rightSidebarOpen");
    return saved !== null ? JSON.parse(saved) : false;
  });
  const rightSidebarOpenRef = useRef(false);
  const [uiStateKey, setUiStateKey] = useState("default");
  const [expandedModules, setExpandedModules] = useState<Set<string>>(
    () => loadProjectUiState("default").expandedModules,
  );
  const [hiddenPaths, setHiddenPaths] = useState<Set<string>>(
    () => loadProjectUiState("default").hiddenPaths,
  );
  const [hiddenSymbols, setHiddenSymbols] = useState<Set<string>>(
    () => loadProjectUiState("default").hiddenSymbols,
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [webglEdges, setWebglEdges] = useState(
    () => localStorage.getItem("webglEdges") !== "0",
  );
  const webglEdgesRef = useRef(webglEdges);
  const [symbolSearch, setSymbolSearch] = useState("");
  const hoveredEdgesRef = useRef<any[]>(NO_HOVERED_EDGES);
  const [simulationLocked, setSimulationLocked] = useState(false);
  const simulationLockedRef = useRef(false);
  const [forcesEnabled, setForcesEnabled] = useState(false);
  const forcesEnabledRef = useRef(false);
  const [chargeStrength, setChargeStrength] = useState(() => {
    const saved = localStorage.getItem("chargeStrength");
    return saved !== null ? JSON.parse(saved) : -1000;
  });
  const [linkDistance, setLinkDistance] = useState(() => {
    const saved = localStorage.getItem("linkDistance");
    return saved !== null ? JSON.parse(saved) : 30;
  });
  const [alphaDecayValue, setAlphaDecayValue] = useState(() => {
    const saved = localStorage.getItem("alphaDecayValue");
    return saved !== null ? JSON.parse(saved) : 0.0228;
  });
  const [edgeOpacity, setEdgeOpacity] = useState(() => {
    const saved = localStorage.getItem("edgeOpacity");
    return saved !== null ? JSON.parse(saved) : 0.5;
  });
  const [edgeFilters, setEdgeFilters] = useState<EdgeFilters>(
    loadInitialEdgeFilters,
  );
  const [groupCohesionStrength, setGroupCohesionStrength] = useState(1);
  const [collisionStrength, setCollisionStrength] = useState(1);
  const [repelStrength, setRepelStrength] = useState(0);
  const [crossFileEdgeStrength, setCrossFileEdgeStrength] = useState(0.3);
  const [viewMode, setViewMode] = useState<
    | "edges"
    | "circles"
    | "boxes"
    | "para-fillet"
    | "para-bezier"
    | "para-subdiv"
    | "expand-poly"
    | "circle-poly"
    | "ellipse-wrap"
    | "oriented-rect"
    | "oriented-rect-rounded"
    | "oriented-rect-roundpoly"
    | "oriented-rect-roundpoly2"
    | "poly-solid"
    | "poly-blocks"
  >("poly-blocks");


  function initPolyBlocksNodes(nodes: any[], spacing: number, rectStore?: { treemapSize: number; rects: Map<string, { x0: number; y0: number; x1: number; y1: number }> }, emptyFileKeys: string[] = []) {
    const groupKeyToName: string[] = [];
    const groups: { members: any[] }[] = [];
    const groupKey = new Map<string, number>();
    nodes.forEach((n: any) => {
      const file = n.data?.file;
      const folder = n.data?.folder || "";
      const key = file ? (folder ? `${folder}/${file}` : file) : "";
      if (key) {
        if (!groupKey.has(key)) { groupKey.set(key, groups.length); groups.push({ members: [] }); groupKeyToName.push(key); }
        groups[groupKey.get(key)!].members.push(n);
      }
    });
    // Empty files (no symbols) still get a treemap cell so they appear as isolated blocks
    emptyFileKeys.forEach((key) => {
      if (key && !groupKey.has(key)) {
        groupKey.set(key, groups.length);
        groups.push({ members: [] });
        groupKeyToName.push(key);
      }
    });
    if (groups.length === 0) return;
    if (rectStore) rectStore.rects.clear();

    const globalUsed = new Set<string>();

    try {
      const rootData: any = { id: "root", children: [] };
      groups.forEach((g, i) => rootData.children.push({ id: String(i), value: Math.max(1, g.members.length) }));
      const root = d3.hierarchy(rootData).sum(d => d.value);
      const rawSize = Math.max(600, Math.ceil(Math.sqrt(nodes.length + emptyFileKeys.length) * spacing * 2.5));
      const treemapSize = Math.ceil(rawSize / (spacing * 2)) * (spacing * 2);
      d3.treemap<any>().size([treemapSize, treemapSize]).padding(16).round(true)(root);

      if (rectStore) rectStore.treemapSize = treemapSize;

      root.children?.forEach((child: any) => {
        const gi = Number(child.data.id);
        const g = groups[gi];
        const [x0, y0, x1, y1] = [child.x0, child.y0, child.x1, child.y1];
        const slots: [number, number][] = [];
        const gx0 = Math.floor(x0 / spacing) * spacing;
        const gy0 = Math.floor(y0 / spacing) * spacing;
        const gx1 = Math.ceil(x1 / spacing) * spacing;
        const gy1 = Math.ceil(y1 / spacing) * spacing;
        for (let x = gx0; x < gx1; x += spacing)
          for (let y = gy0; y < gy1; y += spacing)
            if (x >= x0 && x < x1 && y >= y0 && y < y1) slots.push([x - treemapSize / 2, y - treemapSize / 2]);
        slots.sort((a, b) => (a[0] - slots[0][0]) ** 2 + (a[1] - slots[0][1]) ** 2 - (b[0] - slots[0][0]) ** 2 - (b[1] - slots[0][1]) ** 2);
        const offX = Math.round((x0 + x1) / 2 / spacing) * spacing - treemapSize / 2;
        const offY = Math.round((y0 + y1) / 2 / spacing) * spacing - treemapSize / 2;
        if (rectStore && groupKeyToName[gi]) {
          const half = treemapSize / 2;
          if (g.members.length === 0) {
            // Empty module: same footprint as a 1-symbol block, centered on a grid point
            const s = 15; // matches block padding around a symbol node
            emptyModulePositionsRef.current.set(groupKeyToName[gi], { x: offX, y: offY });
            rectStore.rects.set(groupKeyToName[gi], { x0: offX - s, y0: offY - s, x1: offX + s, y1: offY + s });
          } else {
            rectStore.rects.set(groupKeyToName[gi], { x0: child.x0 - half, y0: child.y0 - half, x1: child.x1 - half, y1: child.y1 - half });
          }
        }
        const boundCheck = (sx: number, sy: number) => {
          const rx = sx + treemapSize / 2, ry = sy + treemapSize / 2;
          return rx >= x0 && rx < x1 && ry >= y0 && ry < y1;
        };
        const findSlot = (taken: Set<string>, cx: number, cy: number) => {
          for (let ring = 0; ring < 30; ring++) {
            for (let dx = -ring; dx <= ring; dx++) {
              for (let dy = -ring; dy <= ring; dy++) {
                if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
                const sx = Math.round((cx + dx * spacing) / spacing) * spacing;
                const sy = Math.round((cy + dy * spacing) / spacing) * spacing;
                if (boundCheck(sx, sy) && !taken.has(`${sx},${sy}`)) return [sx, sy] as [number, number];
              }
            }
          }
          return null;
        };

        let fallbackIdx = 0;
        g.members.forEach((n, i) => {
          if (i < slots.length) {
            const sk = `${slots[i][0]},${slots[i][1]}`;
            if (!globalUsed.has(sk)) {
              globalUsed.add(sk); n.x = slots[i][0]; n.y = slots[i][1]; n.vx = 0; n.vy = 0; return;
            }
          }
          let found = findSlot(globalUsed, offX, offY);
          if (!found) {
            for (let ring = 0; !found && ring < 30; ring++) {
              for (let dx = -ring; dx <= ring && !found; dx++) {
                for (let dy = -ring; dy <= ring && !found; dy++) {
                  if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
                  const sx = offX + dx * spacing, sy = offY + dy * spacing;
                  if (!globalUsed.has(`${sx},${sy}`)) { found = [sx, sy]; }
                }
              }
            }
          }
          if (found) { globalUsed.add(`${found[0]},${found[1]}`); n.x = found[0]; n.y = found[1]; }
          else { fallbackIdx++; n.x = offX + (fallbackIdx % 5) * (spacing / 2); n.y = offY + Math.floor(fallbackIdx / 5) * (spacing / 2); }
          n.vx = 0; n.vy = 0;
        });
      });
    } catch {
      nodes.forEach((n: any, i) => { n.x = (i % 10) * spacing - 200; n.y = Math.floor(i / 10) * spacing - 200; n.vx = 0; n.vy = 0; });
    }
  }

  function getPolyBlocksStorageKey(): string {
    const id = localStorage.getItem("polyBlocksCurrentProjectId");
    return "polyBlocksPositions_" + (id || "default");
  }

  function setCurrentProjectId(id: string) {
    console.log("[uuid] setCurrentProjectId", id);
    localStorage.setItem("polyBlocksCurrentProjectId", id);
  }

  const applyProjectUiState = useCallback((key: string) => {
    const state = loadProjectUiState(key);
    setUiStateKey(key);
    setHiddenPaths(state.hiddenPaths);
    setHiddenSymbols(state.hiddenSymbols);
    setExpandedModules(state.expandedModules);
  }, []);

  const applyGraphDocument = useCallback(
    (
      document: GraphDocument,
      stateKey: string,
      options: { applyState?: boolean; resetSelection?: boolean } = {},
    ) => {
      setParsedData(
        document.parsed ??
          parsedDataFromNodes(document.nodes, document.edges),
      );
      setCustomData({ nodes: document.nodes, edges: document.edges });
      setUnresolvedImports(document.diagnostics?.unresolvedImports ?? []);
      setProjectRoot(document.root);
      setDirectoryHandle(null);
      if (options.resetSelection !== false) {
        setSelectedNodeId(null);
      }
      if (options.applyState !== false) {
        setCurrentProjectId(stateKey);
        applyProjectUiState(stateKey);
      }
    },
    [applyProjectUiState],
  );



  function savePolyBlocksPositions(nodes: any[]) {
    const storageKey = getPolyBlocksStorageKey();
    const positions: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n: any) => { positions[n.id] = { x: n.x, y: n.y }; });
    const emptyModules: Record<string, { x: number; y: number }> = {};
    emptyModulePositionsRef.current.forEach((pos, key) => { emptyModules[key] = { x: pos.x, y: pos.y }; });
    localStorage.setItem(storageKey, JSON.stringify({ positions, emptyModules }));
    console.log("[pos] saved", Object.keys(positions).length, "nodes,", Object.keys(emptyModules).length, "empty modules for", storageKey);
  }

  function applySavedPositions(nodes: any[]): void {
    const storageKey = getPolyBlocksStorageKey();
    const saved = localStorage.getItem(storageKey);
    console.log("[uuid] loading positions for:", storageKey);
    if (!saved) {
      console.log("[pos] no saved positions for", storageKey);
      return;
    }
    try {
      const data = JSON.parse(saved);
      let count = 0;
      nodes.forEach((n: any) => {
        const pos = data.positions?.[n.id];
        if (pos) {
          n.x = pos.x;
          n.y = pos.y;
          n.vx = 0;
          n.vy = 0;
          count++;
        }
      });
      if (data.emptyModules) {
        emptyModulePositionsRef.current.forEach((_, key) => {
          const pos = data.emptyModules[key];
          if (pos) {
            const s = 15;
            emptyModulePositionsRef.current.set(key, { x: pos.x, y: pos.y });
            polyBlocksRectsRef.current.rects.set(key, { x0: pos.x - s, y0: pos.y - s, x1: pos.x + s, y1: pos.y + s });
          }
        });
      }
      console.log("[pos] restored", count, "of", nodes.length, "nodes for", storageKey);
    } catch (e) { console.error("[pos] error", e); }
  }

  function updatePolyBlocksGroupRect(fileKey: string) {
    const members = filteredNodes.filter((n: any) => {
      const f = n.data?.file;
      const d = n.data?.folder || "";
      const k = f ? (d ? `${d}/${f}` : f) : "";
      return k === fileKey;
    });
    if (members.length === 0) return;
    const padding = 15;
    const minX = Math.min(...members.map((n: any) => n.x)) - padding;
    const maxX = Math.max(...members.map((n: any) => n.x)) + padding;
    const minY = Math.min(...members.map((n: any) => n.y)) - padding;
    const maxY = Math.max(...members.map((n: any) => n.y)) + padding;
    polyBlocksRectsRef.current.rects.set(fileKey, { x0: minX, y0: minY, x1: maxX, y1: maxY });
  }

  function rebuildPolyBlocksRects() {
    const rects = polyBlocksRectsRef.current.rects;
    const prevRects = new Map(rects);
    rects.clear();
    const groups = new Map<string, any[]>();
    filteredNodes.forEach((n: any) => {
      const f = n.data?.file;
      const d = n.data?.folder || "";
      const k = f ? (d ? `${d}/${f}` : f) : "";
      if (!k) return;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(n);
    });
    const padding = 15;
    groups.forEach((members, key) => {
      const minX = Math.min(...members.map((n: any) => n.x)) - padding;
      const maxX = Math.max(...members.map((n: any) => n.x)) + padding;
      const minY = Math.min(...members.map((n: any) => n.y)) - padding;
      const maxY = Math.max(...members.map((n: any) => n.y)) + padding;
      rects.set(key, { x0: minX, y0: minY, x1: maxX, y1: maxY });
    });
    // Empty files have no member nodes, so keep their treemap cells from the last init
    emptyGroupsRef.current.forEach((g) => {
      if (!rects.has(g.key) && prevRects.has(g.key)) {
        rects.set(g.key, prevRects.get(g.key)!);
      }
    });
  }

  const [customData, setCustomData] = useState<{
    nodes: any[];
    edges: any[];
  } | null>(null);
  const [parsedData, setParsedData] = useState<ParsedData | null>(null);
  const [unresolvedImports, setUnresolvedImports] = useState<UnresolvedImport[]>([]);
  const [projectRoot, setProjectRoot] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [directoryHandle, setDirectoryHandle] = useState<any>(null);
  const [nativeProjectRoot, setNativeProjectRoot] = useState<string | null>(null);
  const nativeProjectRootRef = useRef<string | null>(null);
  const restoredNativeRef = useRef(false);
  const reloadingRef = useRef(false);
  const [savedDirectories, setSavedDirectories] = useState<any[]>([]);
  const [showDirectoryDropdown, setShowDirectoryDropdown] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
  const folderButtonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const graphJsonInputRef = useRef<HTMLInputElement>(null);
  const supportsFileSystemAccess = "showDirectoryPicker" in window;

  // Most recently opened directory, used for the one-click reopen affordance.
  const lastDirectory =
    savedDirectories.find(
      (dir) => dir.id === localStorage.getItem(LAST_DIRECTORY_KEY),
    ) ??
    savedDirectories[0] ??
    null;

  const { nodes: generatedNodes, edges: generatedEdges } = useMemo(
    () => (customData ? customData : { nodes: [], edges: [] }),
    [customData],
  );

  // Filter nodes and edges based on hidden folders, files, and symbols
  // Files with no symbols (empty modules/scripts, e.g. pure barrel index.ts).
  // In poly-blocks they render as isolated blocks, mirroring filteredNodes' visibility rules.
  const emptyFileGroups = useMemo(() => {
    if (!parsedData) return [];
    const groups: { key: string; file: string; folder: string }[] = [];
    const hiddenSet = hiddenPaths;
    [...parsedData.modules, ...parsedData.scripts].forEach((m) => {
      if (m.symbols.length > 0) return;
      const pathParts = m.path.split("/");
      const file = pathParts[pathParts.length - 1] || m.path;
      const folder = pathParts.slice(0, -1).join("/");
      const key = folder ? `${folder}/${file}` : file;

      // Check if this folder or any parent folder is hidden
      const folderParts = folder.split("/").filter(Boolean);
      let hidden = false;
      for (let i = 0; i < folderParts.length; i++) {
        const parentPath = folderParts.slice(0, i + 1).join("/");
        if (hiddenSet.has(parentPath)) {
          hidden = true;
          break;
        }
      }
      if (hidden) return;

      // Check if this specific file is hidden
      if (hiddenSet.has(key.replace(".ts", ""))) return;

      groups.push({ key, file, folder });
    });
    return groups;
  }, [parsedData, hiddenPaths]);

  const emptyGroupsRef = useRef(emptyFileGroups);
  emptyGroupsRef.current = emptyFileGroups;

  const { filteredNodes, filteredEdges } = useMemo(() => {
    const hiddenSet = hiddenPaths;

    const visibleNodes = generatedNodes.filter((node: any) => {
      const folder = node.data.folder || "root";
      const file = node.data.file || "";

      // Check if this specific symbol is hidden
      if (hiddenSymbols.has(node.id)) {
        return false;
      }

      // Check if this folder or any parent folder is hidden
      const folderParts = folder.split("/");
      for (let i = 0; i < folderParts.length; i++) {
        const parentPath = folderParts.slice(0, i + 1).join("/");
        if (hiddenSet.has(parentPath)) {
          return false;
        }
      }

      // Check if this specific file is hidden
      const rawFolder = node.data.folder || "";
      const filePath = file ? (rawFolder ? `${rawFolder}/${file}` : file) : rawFolder;
      const filePathWithoutExt = filePath.replace(".ts", "");
      if (hiddenSet.has(filePathWithoutExt)) {
        return false;
      }

      return true;
    });

    const visibleNodeIds = new Set(visibleNodes.map((n: any) => n.id));
    const visibleEmptyFileKeys = new Set(emptyFileGroups.map((g) => g.key));

    const categoryEdges = filterEdgesByCategory(generatedEdges, edgeFilters);
    const visibleEdges = categoryEdges.filter((edge: any) => {
      // Module-level source: the source file is a visible empty module
      if (edge.moduleSource) {
        const targetId =
          typeof edge.target === "string" ? edge.target : edge.target.id;
        return visibleNodeIds.has(targetId) && visibleEmptyFileKeys.has(edge.source);
      }
      // Handle both string IDs and D3 node objects
      const sourceId =
        typeof edge.source === "string" ? edge.source : edge.source.id;
      const targetId =
        typeof edge.target === "string" ? edge.target : edge.target.id;
      return visibleNodeIds.has(sourceId) && visibleNodeIds.has(targetId);
    });

    return { filteredNodes: visibleNodes, filteredEdges: visibleEdges };
  }, [generatedNodes, generatedEdges, hiddenPaths, hiddenSymbols, emptyFileGroups, edgeFilters]);

  // Module-level edges belong to empty files, which are rendered as blocks and
  // are not part of the force simulation. D3's link force throws if they are
  // passed along with symbol endpoints, so keep them out of the physics.
  const simulationEdges = useMemo(
    () => filteredEdges.filter((edge: any) => !edge.moduleSource),
    [filteredEdges],
  );

  const handleHoverPath = useCallback(
    (path: string | null, isFolder: boolean = false) => {
      hoverFromTreeRef.current = path !== null;
      if (path === null) {
        hoveredNodeRef.current = null;
      } else if (isFolder) {
        const nodesInFolder = filteredNodes.filter((n: any) => {
          const folder = n.data.folder || "";
          return folder === path || folder.startsWith(path + "/");
        });
        hoveredNodeRef.current = nodesInFolder.length > 0 ? nodesInFolder : null;
      } else {
        const nodesInFile = filteredNodes.filter((n: any) => {
          const lastDotIndex = n.id.lastIndexOf(".");
          const nodeFilePath = n.id.substring(0, lastDotIndex);
          return nodeFilePath === path;
        });
        hoveredNodeRef.current = nodesInFile.length > 0 ? nodesInFile : null;
      }
      if (drawRef.current) {
        drawRef.current();
      }
    },
    [filteredNodes],
  );

  const handleHoverSymbol = useCallback(
    (symbolName: string | null, modulePath?: string) => {
      hoverFromTreeRef.current = symbolName !== null;
      if (symbolName === null || !modulePath) {
        hoveredNodeRef.current = null;
      } else {
        const node = filteredNodes.find((n: any) => {
          const nodeFilePath = n.data.folder
            ? `${n.data.folder}/${n.data.file}`
            : n.data.file;
          return n.data.label === symbolName && nodeFilePath === modulePath;
        });
        hoveredNodeRef.current = node || null;
      }
      if (drawRef.current) {
        drawRef.current();
      }
    },
    [filteredNodes],
  );

  const handleSelectSymbol = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
  }, []);

  const symbolSearchResults = useMemo(() => {
    const query = symbolSearch.trim().toLowerCase();
    if (!query) return [];

    const matches: { node: any; rank: number }[] = [];
    for (const node of generatedNodes) {
      const label: string = node.data.label ?? "";
      const index = label.toLowerCase().indexOf(query);
      if (index === -1) continue;
      matches.push({ node, rank: index === 0 ? 0 : 1 });
    }

    matches.sort(
      (a, b) =>
        a.rank - b.rank ||
        a.node.data.label.localeCompare(b.node.data.label),
    );
    return matches.slice(0, 50).map((match) => match.node);
  }, [symbolSearch, generatedNodes]);

  // Reveal the node's symbol, file and ancestor folders, then center the view
  // on it. Search covers hidden symbols too.
  const handleSearchJump = useCallback(
    (node: any) => {
      setHiddenSymbols((prev) => {
        if (!prev.has(node.id)) return prev;
        const next = new Set(prev);
        next.delete(node.id);
        return next;
      });
      setHiddenPaths((prev) => {
        const folder: string = node.data.folder || "";
        const file: string = node.data.file || "";
        const filePath = file ? (folder ? `${folder}/${file}` : file) : folder;
        const keys = [filePath.replace(".ts", "")];
        const parts = folder.split("/");
        for (let i = 1; i <= parts.length; i++) {
          keys.push(parts.slice(0, i).join("/"));
        }

        let changed = false;
        const next = new Set(prev);
        for (const key of keys) {
          if (next.delete(key)) changed = true;
        }
        return changed ? next : prev;
      });

      setSelectedNodeId(node.id);
      setSymbolSearch("");

      if (typeof node.x === "number" && typeof node.y === "number") {
        const current = transformRef.current;
        const centerX = window.innerWidth / 2 - (sidebarOpen ? 150 : 0);
        transformRef.current = {
          x: centerX - node.x * current.k,
          y: window.innerHeight / 2 - node.y * current.k,
          k: current.k,
        };
      }
      if (drawRef.current) {
        drawRef.current();
      }
    },
    [sidebarOpen],
  );

  // Sync selectedNodeId to ref for use in draw function
  useEffect(() => {
    selectedNodeRef.current = selectedNodeId;
    geometryVersionRef.current++;
    if (drawRef.current) {
      drawRef.current();
    }
  }, [selectedNodeId]);

  // Extract folder names for coloring (based on all nodes for consistent colors)
  const { folderMap, colorScale } = useMemo(() => {
    const map = new Map<string, string>();
    generatedNodes.forEach((node: any) => {
      const folder = node.data.folder || "root";
      map.set(node.id, folder);
    });

    // Use folder paths for coloring (modules are grouped by folder)
    const folderList = Array.from(new Set(Array.from(map.values())));
    const scale = d3.scaleOrdinal(d3.schemeSet3).domain(folderList);

    return { folderMap: map, colorScale: scale };
  }, [generatedNodes]);

  // Build path-based tree structure from modules and scripts
  const treeData = useMemo(() => {
    if (!parsedData) return [];

    const treeRoot = new Map<string, TreeNode<any>>();

    function getPathSegments(path: string): string[] {
      return path.split("/").filter(Boolean);
    }

    function getOrCreateNode(
      path: string,
      type: "path" | "file" | "symbol",
    ): TreeNode<any> {
      if (treeRoot.has(path)) {
        return treeRoot.get(path)!;
      }

      const segments = getPathSegments(path);
      const name = segments[segments.length - 1];
      const node: TreeNode<any> = {
        id: path,
        data: {
          name,
          path,
          type,
        },
        children: [],
      };

      treeRoot.set(path, node);

      // Create parent nodes if they don't exist (only for path and file types, not symbols)
      if (type !== "symbol" && segments.length > 1) {
        const parentPath = segments.slice(0, -1).join("/");
        const parentNode = getOrCreateNode(parentPath, "path");
        parentNode.children.push(node);
      }

      return node;
    }

    // Add modules
    parsedData.modules.forEach((module) => {
      const fileNode = getOrCreateNode(module.path, "file");
      fileNode.data.symbolCount = module.symbols.length;
      fileNode.data.fileType = "module";

      module.symbols.forEach((symbol) => {
        const symbolPath = `${module.path}::${symbol.name}`;
        const symbolNode = getOrCreateNode(symbolPath, "symbol");
        symbolNode.data.symbolType = symbol.type;
        symbolNode.data.modulePath = module.path;
        symbolNode.data.name = symbol.name; // Explicitly set the symbol name
        fileNode.children.push(symbolNode);
      });
    });

    // Add scripts
    parsedData.scripts.forEach((script) => {
      const fileNode = getOrCreateNode(script.path, "file");
      fileNode.data.symbolCount = script.symbols.length;
      fileNode.data.fileType = "script";

      script.symbols.forEach((symbol) => {
        const symbolPath = `${script.path}::${symbol.name}`;
        const symbolNode = getOrCreateNode(symbolPath, "symbol");
        symbolNode.data.symbolType = symbol.type;
        symbolNode.data.modulePath = script.path;
        symbolNode.data.name = symbol.name; // Explicitly set the symbol name
        fileNode.children.push(symbolNode);
      });
    });

    // Get root nodes (nodes without parents in the tree)
    const rootNodes: TreeNode<any>[] = [];
    const allPaths = new Set(treeRoot.keys());
    const childPaths = new Set<string>();

    treeRoot.forEach((node) => {
      node.children.forEach((child) => {
        childPaths.add(child.id);
      });
    });

    allPaths.forEach((path) => {
      if (!childPaths.has(path)) {
        rootNodes.push(treeRoot.get(path)!);
      }
    });

    // Sort root nodes by path
    return rootNodes.sort((a, b) => a.data.path.localeCompare(b.data.path));
  }, [parsedData]);

  const togglePathVisibility = useCallback((path: string) => {
    if (!path) return;
    setHiddenPaths((prev: Set<string>) => {
      const next = new Set(prev);
      const normalizedPath = path.replace(".ts", "");
      if (next.has(normalizedPath)) {
        next.delete(normalizedPath);
      } else {
        next.add(normalizedPath);
      }
      return next;
    });
  }, []);

  const toggleSymbolVisibility = useCallback((modulePath: string, symbolName: string) => {
    const pathParts = modulePath.split("/");
    const fileName = pathParts[pathParts.length - 1];
    const folder = pathParts.slice(0, -1).join("/");
    const graphNodeId = folder ? `${folder}/${fileName}.${symbolName}` : `${fileName}.${symbolName}`;

    setHiddenSymbols((prev: Set<string>) => {
      const next = new Set(prev);
      if (next.has(graphNodeId)) {
        next.delete(graphNodeId);
      } else {
        next.add(graphNodeId);
      }
      return next;
    });
  }, []);

  const toggleModule = useCallback((moduleId: string) => {
    setExpandedModules((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) {
        next.delete(moduleId);
      } else {
        next.add(moduleId);
      }
      return next;
    });
  }, []);

  const expandAllModules = useCallback(() => {
    if (!parsedData) return;
    // Collect all expandable node IDs (path and file nodes)
    const allExpandableIds = new Set<string>();

    // Add all module and script file IDs
    [...parsedData.modules, ...parsedData.scripts].forEach((m) => {
      allExpandableIds.add(m.id);
      // Add all parent path nodes
      const segments = m.path.split("/").filter(Boolean);
      for (let i = 1; i < segments.length; i++) {
        const parentPath = segments.slice(0, i).join("/");
        allExpandableIds.add(parentPath);
      }
    });

    setExpandedModules(allExpandableIds);
  }, [parsedData]);

  const collapseAllModules = useCallback(() => {
    setExpandedModules(new Set());
  }, []);

  const showAll = useCallback(() => {
    setHiddenPaths(new Set());
    setHiddenSymbols(new Set());
  }, []);

  const hideAll = useCallback(() => {
    const pathsToHide = new Set<string>();
    if (!parsedData) return;

    [...parsedData.modules, ...parsedData.scripts].forEach((module) => {
      pathsToHide.add(module.path.replace(".ts", ""));
    });
    setHiddenPaths(pathsToHide);
  }, [parsedData]);

  // Tree configuration for rendering
  const treeConfig = useMemo<TreeConfig<any>>(
    () => ({
      renderNode: (node) => {
        const { data, isExpanded } = node;
        const isHidden = data.type === "symbol"
          ? (() => {
              const pathParts = (data.modulePath || "").split("/");
              const fileName = pathParts[pathParts.length - 1];
              const folder = pathParts.slice(0, -1).join("/");
              const graphNodeId = folder ? `${folder}/${fileName}.${data.name}` : `${fileName}.${data.name}`;
              return hiddenSymbols.has(graphNodeId);
            })()
          : node.isHidden;
        // Extract path for coloring
        const fullPath = data.path || data.modulePath || "root";
        // For path nodes (folders), use their own path for coloring
        // For file nodes, use their parent folder path for coloring
        const colorPath =
          data.type === "path"
            ? fullPath
            : fullPath.split("/").slice(0, -1).join("/") || "root";
        const itemColor = colorScale(colorPath) as string;

        // Choose icon based on type
        let icon;
        if (data.type === "path") {
          // Path node - use folder icon (open if expanded)
          icon = isExpanded ? (
            <FolderOpen size={16} style={{ color: itemColor }} />
          ) : (
            <Folder size={16} style={{ color: itemColor }} />
          );
        } else if (data.type === "file") {
          // File node
          icon =
            data.fileType === "module" ? (
              <FileBox size={16} style={{ color: itemColor }} />
            ) : (
              <FileCode2 size={16} style={{ color: itemColor }} />
            );
        } else if (data.type === "symbol") {
          // Symbol node - use different icons based on symbol type
          if (data.symbolType === "function") {
            icon = <FunctionSquare size={16} style={{ color: itemColor }} />;
          } else if (data.symbolType === "variable") {
            icon = <Asterisk size={16} style={{ color: itemColor }} />;
          } else if (data.symbolType === "class") {
            icon = <Box size={16} style={{ color: itemColor }} />;
          } else if (data.symbolType === "interface") {
            icon = <Layers2 size={16} style={{ color: itemColor }} />;
          } else if (data.symbolType === "type") {
            icon = <Cuboid size={16} style={{ color: itemColor }} />;
          } else if (data.symbolType === "enum") {
            icon = <ListOrdered size={16} style={{ color: itemColor }} />;
          } else {
            icon = <Circle size={16} style={{ color: itemColor }} />;
          }
        }

        // Chevron for expandable nodes (path and file)
        const chevron =
          data.type === "path" || data.type === "file" ? (
            <ChevronRight
              size={14}
              style={{
                color: "#a1a1aa",
                transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)",
              }}
            />
          ) : null;

        return (
          <ModuleListItem
            name={data.name}
            icon={icon}
            color={itemColor}
            count={data.symbolCount}
            type={
              data.type === "file"
                ? data.fileType === "module"
                  ? "module"
                  : "script"
                : data.type === "symbol"
                  ? data.symbolType
                  : undefined
            }
            isHidden={isHidden}
            onClick={() => {
              if (data.type === "path" || data.type === "file") {
                toggleModule(node.id);
              } else if (data.type === "symbol") {
                handleSelectSymbol(node.id);
              }
            }}
            onHover={() => {
              if (data.type === "symbol") {
                handleHoverSymbol(data.name, data.modulePath);
              } else {
                handleHoverPath(data.path, data.type === "path");
              }
            }}
            onLeave={() => {
              if (data.type === "symbol") {
                handleHoverSymbol(null);
              } else {
                handleHoverPath(null);
              }
            }}
            onToggleVisibility={
              data.type === "path" || data.type === "file"
                ? () => togglePathVisibility(data.path)
                : data.type === "symbol"
                  ? () => toggleSymbolVisibility(data.modulePath, data.name)
                  : undefined
            }
            chevron={chevron}
          />
        );
      },
      expandedNodes: expandedModules,
      hiddenNodes: hiddenPaths,
    }),
    [
      colorScale,
      toggleModule,
      handleHoverPath,
      togglePathVisibility,
      toggleSymbolVisibility,
      expandedModules,
      hiddenPaths,
      hiddenSymbols,
      handleSelectSymbol,
    ],
  );

  const toggleSimulationLock = useCallback(() => {
    setSimulationLocked((prev) => {
      const newLocked = !prev;
      if (simulationRef.current) {
        if (newLocked) {
          simulationRef.current.stop();
        } else {
          simulationRef.current.alpha(0.3).restart();
        }
      }
      return newLocked;
    });
  }, []);

  const toggleForces = useCallback(() => {
    setForcesEnabled((prev) => {
      const newEnabled = !prev;
      forcesEnabledRef.current = newEnabled;
      if (simulationRef.current) {
        if (newEnabled) {
          // Run forces: set alphaDecay to 0 so it doesn't decay
          simulationRef.current.alphaDecay(0).alpha(0.3).restart();
        } else {
          // Stop forces: restore normal alphaDecay
          simulationRef.current.alphaDecay(0.0228);
        }
      }
      return newEnabled;
    });
  }, []);

  const resetGraph = useCallback(() => {
    if (simulationRef.current) {
      if (viewMode === "poly-blocks") {
        initPolyBlocksNodes(filteredNodes, 40, polyBlocksRectsRef.current, emptyGroupsRef.current.map((g) => g.key));
        rebuildPolyBlocksRects();
      } else {
        filteredNodes.forEach((node: any) => {
          node.x = (Math.random() - 0.5) * 100;
          node.y = (Math.random() - 0.5) * 100;
          node.vx = 0;
          node.vy = 0;
        });
      }
      // Reset transform to center
      transformRef.current = {
        x: window.innerWidth / 2 - (sidebarOpenRef.current ? 150 : 0),
        y: window.innerHeight / 2,
        k: 1,
      };
      simulationRef.current.alpha(1).restart();
      if (drawRef.current) {
        drawRef.current();
      }
    }
  }, [filteredNodes]);

  const loadDirectoryData = useCallback(
    async (
      dirHandle: any | null,
      fallbackFiles?: { path: string; content: string }[],
      fallbackConfigs?: Map<string, string>,
      fallbackRoot?: string,
    ) => {
      try {
        setIsLoading(true);
        const files: { path: string; content: string }[] = [];
        const configFiles = fallbackConfigs ?? new Map<string, string>();

        if (dirHandle) {
          async function* getFiles(
            dirHandle: any,
            path: string = "",
          ): AsyncGenerator<{ path: string; content: string }> {
            for await (const entry of dirHandle.values()) {
              const entryPath = path ? `${path}/${entry.name}` : entry.name;
              if (entry.kind === "directory") {
                if (shouldSkipDirectory(entry.name, path === "")) continue;
                yield* getFiles(entry, entryPath);
              } else if (isRootTsConfig(entryPath)) {
                const file = await entry.getFile();
                configFiles.set(entryPath, await file.text());
              } else if (isTypeScriptSource(entry.name)) {
                const file = await entry.getFile();
                yield { path: entryPath, content: await file.text() };
              }
            }
          }

          for await (const file of getFiles(dirHandle)) {
            files.push(file);
          }
        } else if (fallbackFiles) {
          files.push(...fallbackFiles);
        }

        setProjectRoot(dirHandle?.name ?? fallbackRoot ?? "");

        const { data, graph, aliases, unresolved } = await parseProjectInWorker(
          files,
          configFiles,
        );
        console.log(
          `Loaded ${files.length} TypeScript files` +
            (aliases ? ` with path aliases ${JSON.stringify(aliases)}` : " without path aliases"),
        );
        console.log(
          `Parsed ${data.modules.length} modules, ${data.scripts.length} scripts, and ${data.imports.length} imports`,
        );

        setParsedData(data);
        setUnresolvedImports(unresolved);

        console.log(
          `Built ${graph.nodes.length} nodes and ${graph.edges.length} edges`,
        );

        setCustomData(graph);
      } catch (err) {
        const errorMessage = (err as Error).message;
        // Don't alert for permission errors - they're expected when handles lack user gesture
        if (
          errorMessage.includes("not allowed") ||
          errorMessage.includes("permission")
        ) {
          console.warn(
            "Permission error loading directory (user gesture required):",
            err,
          );
        } else {
          console.error("Error loading directory data:", err);
          alert("Error loading directory data: " + errorMessage);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  const loadNativeProject = useCallback(
    async (root: string, silent = false) => {
      setIsLoading(true);
      try {
        const project = await loadTauriProject(root);
        setNativeProjectRoot(root);
        nativeProjectRootRef.current = root;
        localStorage.setItem(LAST_NATIVE_PROJECT_KEY, root);

        if (project.kind === "go") {
          if (!project.graph) throw new Error("Go extractor returned no graph");
          const document = parseGraphDocument(project.graph);
          applyGraphDocument(
            document,
            uiStateKeyForDirectory(`tauri:${root}`),
          );
          return;
        }

        const stateKey = uiStateKeyForDirectory(`tauri:${root}`);
        setCurrentProjectId(stateKey);
        applyProjectUiState(stateKey);

        const rootName =
          root.split(/[\\/]/).filter(Boolean).pop() || root;
        await loadDirectoryData(
          null,
          project.files,
          new Map(project.configs.map((file) => [file.path, file.content])),
          rootName,
        );
      } catch (err) {
        console.error("Error loading native project:", err);
        const message = err instanceof Error ? err.message : String(err);
        if (!silent) {
          alert("Error loading project: " + message);
        } else if (message.startsWith("Not a directory")) {
          // The remembered project is gone; stop trying to reopen it.
          localStorage.removeItem(LAST_NATIVE_PROJECT_KEY);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [applyGraphDocument, applyProjectUiState, loadDirectoryData],
  );

  const reloadNativeProject = useCallback(
    async (root: string) => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      try {
        const project = await loadTauriProject(root);

        if (project.kind === "go") {
          if (!project.graph) return;
          applyGraphDocument(
            parseGraphDocument(project.graph),
            uiStateKeyForDirectory(`tauri:${root}`),
            { applyState: false, resetSelection: false },
          );
          return;
        }

        const rootName =
          root.split(/[\\/]/).filter(Boolean).pop() || root;
        await loadDirectoryData(
          null,
          project.files,
          new Map(project.configs.map((file) => [file.path, file.content])),
          rootName,
        );
      } catch (err) {
        console.error("Error refreshing native project:", err);
      } finally {
        reloadingRef.current = false;
      }
    },
    [applyGraphDocument, loadDirectoryData],
  );

  useEffect(() => {
    if (!runningInTauri) return;

    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void listenProjectChanges((root) => {
      if (nativeProjectRootRef.current === root) {
        void reloadNativeProject(root);
      }
    }).then((stop) => {
      if (cancelled) stop();
      else unlisten = stop;
    }).catch((error) => {
      console.error("Failed to listen for project changes:", error);
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [reloadNativeProject, runningInTauri]);

  const handleDirectoryPicker = useCallback(async () => {
    if (runningInTauri) {
      try {
        const root = await pickNativeDirectory();
        if (root) await loadNativeProject(root);
      } catch (err) {
        console.error("Native directory picker error:", err);
        alert("Error opening project: " + (err as Error).message);
      }
      return;
    }

    try {
      setIsLoading(true);
      const dirHandle = await (window as any).showDirectoryPicker({
        mode: "read",
      });
      setDirectoryHandle(dirHandle);

      // Reuse the saved id when this directory was opened before, so
      // per-project UI state (hidden/expanded) survives re-picking it.
      let id = crypto.randomUUID();
      try {
        const db = await openDirectoryDB();
        const existing = await new Promise<any[]>((resolve, reject) => {
          const request = db
            .transaction("directories", "readonly")
            .objectStore("directories")
            .getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        for (const entry of existing) {
          try {
            if (await dirHandle.isSameEntry(entry.handle)) {
              id = entry.id;
              break;
            }
          } catch {
            // Stale handle; ignore.
          }
        }
      } catch (err) {
        console.warn("Failed to inspect saved directories:", err);
      }

      setCurrentProjectId(id);
      applyProjectUiState(uiStateKeyForDirectory(id));
      localStorage.setItem(LAST_DIRECTORY_KEY, id);

      // Save to IndexedDB
      try {
        const db = await openDirectoryDB();
        const tx = db.transaction("directories", "readwrite");
        const store = tx.objectStore("directories");
        await store.put({
          id,
          handle: dirHandle,
          name: dirHandle.name,
          timestamp: Date.now(),
        });

        // Refresh saved directories list
        const getAllRequest = store.getAll();
        const directories = await new Promise<any[]>((resolve, reject) => {
          getAllRequest.onsuccess = () => resolve(getAllRequest.result);
          getAllRequest.onerror = () => reject(getAllRequest.error);
        });
        setSavedDirectories(
          directories.sort((a, b) => b.timestamp - a.timestamp),
        );
      } catch (err) {
        console.warn("Failed to save directory handle:", err);
      }

      await loadDirectoryData(dirHandle);
    } catch (err) {
      console.error("Directory picker error:", err);
      if ((err as Error).name !== "AbortError") {
        alert("Error picking directory: " + (err as Error).message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [applyProjectUiState, loadDirectoryData, loadNativeProject, runningInTauri]);

  const handleFallbackFileSelect = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (!files || files.length === 0) return;

      setShowDirectoryDropdown(false);
      setIsLoading(true);

      try {
        const fileData: { path: string; content: string }[] = [];
        const configFiles = new Map<string, string>();
        let rootName = "";

        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          // webkitRelativePath includes the selected root folder; strip it so
          // paths match the directory-picker flow.
          const fullPath = file.webkitRelativePath || file.name;
          if (!rootName && fullPath.includes("/")) {
            rootName = fullPath.split("/")[0];
          }
          const path = fullPath.includes("/")
            ? fullPath.split("/").slice(1).join("/")
            : fullPath;

          if (isRootTsConfig(path)) {
            configFiles.set(path, await file.text());
            continue;
          }
          if (!isTypeScriptSource(file.name) || isIgnoredPath(path)) continue;

          const content = await file.text();
          fileData.push({ path, content });
        }

        console.log(`Loaded ${fileData.length} TypeScript files via fallback`);
        const id = `fallback:${rootName || "untitled"}`;
        setCurrentProjectId(id);
        applyProjectUiState(uiStateKeyForDirectory(id));
        await loadDirectoryData(null, fileData, configFiles, rootName);
      } catch (err) {
        console.error("Error loading files:", err);
        alert("Error loading files: " + (err as Error).message);
      } finally {
        setIsLoading(false);
        // Reset input
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    },
    [applyProjectUiState, loadDirectoryData],
  );

  const handleExportGraphJson = useCallback(() => {
    if (!parsedData || !customData) {
      alert("No graph data to export");
      return;
    }

    const document = createGraphDocument({
      root: projectRoot,
      parsed: parsedData,
      nodes: customData.nodes,
      edges: customData.edges,
      unresolved: unresolvedImports,
    });

    const blob = new Blob([JSON.stringify(document, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = `${projectRoot || "symbol-graph"}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setShowDirectoryDropdown(false);
  }, [parsedData, customData, projectRoot, unresolvedImports]);

  const handleGraphJsonSelect = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;

      try {
        setIsLoading(true);
        const document = parseGraphDocument(await file.text());
        if (runningInTauri) {
          void stopWatching();
          nativeProjectRootRef.current = null;
          setNativeProjectRoot(null);
        }
        applyGraphDocument(
          document,
          uiStateKeyForGraphJson(document.root),
        );
        setShowDirectoryDropdown(false);
        console.log(
          `Loaded graph JSON ${file.name}: ${document.nodes.length} nodes, ${document.edges.length} edges`,
        );
      } catch (err) {
        alert("Error loading graph JSON: " + (err as Error).message);
      } finally {
        setIsLoading(false);
      }
    },
    [applyGraphDocument, runningInTauri],
  );

  const handleToggleDropdown = useCallback(() => {
    if (!showDirectoryDropdown && folderButtonRef.current) {
      const rect = folderButtonRef.current.getBoundingClientRect();
      setDropdownPosition({ top: rect.bottom + 4, left: rect.left });
    }
    setShowDirectoryDropdown(!showDirectoryDropdown);
  }, [showDirectoryDropdown]);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!showDirectoryDropdown) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        folderButtonRef.current &&
        !folderButtonRef.current.contains(event.target as Node) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setShowDirectoryDropdown(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showDirectoryDropdown]);

  // Load saved directories on mount and reopen the last project when the
  // browser still grants read access. A fresh page load has no user
  // activation, so if the grant lapsed we leave a one-click reopen button in
  // the empty state instead of prompting.
  useEffect(() => {
    if (runningInTauri) return;
    let cancelled = false;

    const loadSavedDirectories = async () => {
      try {
        const db = await openDirectoryDB();
        const tx = db.transaction("directories", "readonly");
        const store = tx.objectStore("directories");
        const request = store.getAll();

        const directories = await new Promise<any[]>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });

        const sortedDirectories = directories.sort(
          (a, b) => b.timestamp - a.timestamp,
        );
        setSavedDirectories(sortedDirectories);
        if (cancelled) return;

        const lastId = localStorage.getItem(LAST_DIRECTORY_KEY);
        const mostRecent =
          sortedDirectories.find((dir) => dir.id === lastId) ??
          sortedDirectories[0];
        if (!mostRecent) return;

        try {
          const permission = await mostRecent.handle.queryPermission({
            mode: "read",
          });
          if (cancelled || permission !== "granted") return;

          // A granted handle can still point at a moved or deleted directory.
          try {
            await mostRecent.handle.values().next();
          } catch {
            localStorage.removeItem(LAST_DIRECTORY_KEY);
            return;
          }

          setDirectoryHandle(mostRecent.handle);
          setCurrentProjectId(mostRecent.id);
          applyProjectUiState(uiStateKeyForDirectory(mostRecent.id));
          localStorage.setItem(LAST_DIRECTORY_KEY, mostRecent.id);
          await loadDirectoryData(mostRecent.handle);
        } catch (err) {
          console.warn("Permission check failed:", err);
        }
      } catch (err) {
        console.warn("Failed to load saved directories:", err);
      }
    };

    loadSavedDirectories();
    return () => {
      cancelled = true;
    };
  }, [applyProjectUiState, loadDirectoryData, runningInTauri]);

  // Desktop shell: reopen the last native project. There is no permission
  // gesture to wait for, so this can happen on load.
  useEffect(() => {
    if (!runningInTauri || restoredNativeRef.current) return;
    restoredNativeRef.current = true;
    const root = localStorage.getItem(LAST_NATIVE_PROJECT_KEY);
    if (root) void loadNativeProject(root, true);
  }, [loadNativeProject, runningInTauri]);

  const handleLoadSavedDirectory = useCallback(
    async (id: string) => {
      const dir = savedDirectories.find((d) => d.id === id);
      if (!dir) return;

      try {
        setIsLoading(true);

        // Reopening from a click provides the activation a lapsed permission
        // grant needs; queryPermission alone cannot recover it.
        if (typeof dir.handle.requestPermission === "function") {
          const permission = await dir.handle.requestPermission({
            mode: "read",
          });
          if (permission !== "granted") {
            console.warn(`Read access to "${dir.name}" was not granted`);
            return;
          }
        }

        setDirectoryHandle(dir.handle);
        setCurrentProjectId(dir.id);
        applyProjectUiState(uiStateKeyForDirectory(dir.id));
        localStorage.setItem(LAST_DIRECTORY_KEY, dir.id);
        await loadDirectoryData(dir.handle);

        // Update timestamp to move to top
        try {
          const db = await openDirectoryDB();
          const tx = db.transaction("directories", "readwrite");
          const store = tx.objectStore("directories");
          await store.put({
            ...dir,
            timestamp: Date.now(),
          });

          // Refresh list
          const getAllRequest = store.getAll();
          const directories = await new Promise<any[]>((resolve, reject) => {
            getAllRequest.onsuccess = () => resolve(getAllRequest.result);
            getAllRequest.onerror = () => reject(getAllRequest.error);
          });
          setSavedDirectories(
            directories.sort((a, b) => b.timestamp - a.timestamp),
          );
        } catch (err) {
          console.warn("Failed to update directory timestamp:", err);
        }
      } catch (err) {
        console.error("Error loading saved directory:", err);
        alert("Error loading directory: " + (err as Error).message);
      } finally {
        setIsLoading(false);
      }
    },
    [savedDirectories, applyProjectUiState, loadDirectoryData],
  );

  const handleRemoveDirectory = useCallback(async (id: string) => {
    try {
      const db = await openDirectoryDB();
      const tx = db.transaction("directories", "readwrite");
      const store = tx.objectStore("directories");
      await store.delete(id);

      if (localStorage.getItem(LAST_DIRECTORY_KEY) === id) {
        localStorage.removeItem(LAST_DIRECTORY_KEY);
      }
      setSavedDirectories((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      console.error("Error removing directory:", err);
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    if (runningInTauri) {
      if (!nativeProjectRoot) {
        alert("No project selected. Please open a project first.");
        return;
      }
      await loadNativeProject(nativeProjectRoot);
      return;
    }

    if (!directoryHandle) {
      alert("No directory selected. Please select a directory first.");
      return;
    }
    // Save current visibility states
    const savedHiddenPaths = new Set(hiddenPaths);

    await loadDirectoryData(directoryHandle);

    // Restore visibility states
    setHiddenPaths(savedHiddenPaths);
  }, [
    directoryHandle,
    hiddenPaths,
    loadDirectoryData,
    loadNativeProject,
    nativeProjectRoot,
    runningInTauri,
  ]);

  useEffect(() => {
    webglEdgesRef.current = webglEdges;
    localStorage.setItem("webglEdges", webglEdges ? "1" : "0");
    // Force a fresh Pixi build when the layer is re-enabled.
    lastEdgeBuildVersionRef.current = -1;
    drawRef.current?.();
  }, [webglEdges]);

  function syncPixiCamera(): boolean {
    const app = pixiAppRef.current;
    const layer = pixiLayerRef.current;
    if (!pixiReadyRef.current || !webglEdgesRef.current || !app || !layer) {
      return false;
    }
    layer.position.set(transformRef.current.x, transformRef.current.y);
    layer.scale.set(transformRef.current.k);
    app.renderer.render(app.stage);
    return true;
  }

  function syncPixiEdges(
    links: typeof fileLevelEdgesRef.current,
    selectedFileKey: string | null,
    mode: string,
  ) {
    const app = pixiAppRef.current;
    const layer = pixiLayerRef.current;
    if (!pixiReadyRef.current || !app || !layer) return;

    if (!webglEdgesRef.current) {
      app.canvas.style.display = "none";
      const stale = layer.removeChildren();
      for (const child of stale) child.destroy();
      return;
    }

    const visible = links.length > 0 && mode === "poly-blocks";
    // A full-size transparent WebGL layer still costs compositing time.
    app.canvas.style.display = visible ? "block" : "none";

    const children = layer.removeChildren();
    for (const child of children) child.destroy();
    if (!visible) return;

    {
      const byStyle = new Map<
        string,
        { graphics: Graphics; alpha: number }
      >();
      const addLine = (
        graphics: Graphics,
        sx: number,
        sy: number,
        tx: number,
        ty: number,
        dashed: boolean,
      ) => {
        if (!dashed) {
          graphics.moveTo(sx, sy).lineTo(tx, ty);
          return;
        }
        const dx = tx - sx;
        const dy = ty - sy;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length === 0) return;
        const ux = dx / length;
        const uy = dy / length;
        for (let start = 0; start < length; start += 8) {
          const end = Math.min(start + 4, length);
          graphics
            .moveTo(sx + ux * start, sy + uy * start)
            .lineTo(sx + ux * end, sy + uy * end);
        }
      };

      for (const link of links) {
        const highlighted = selectedFileKey === link.sourceKey;
        const alpha = highlighted ? 1 : 0.6;
        const key = `${link.color}|${link.width}|${link.dashed ? 1 : 0}|${alpha}`;
        let entry = byStyle.get(key);
        if (!entry) {
          const graphics = new Graphics();
          entry = { graphics, alpha };
          byStyle.set(key, entry);
          layer.addChild(graphics);
        }
        addLine(
          entry.graphics,
          link.sx,
          link.sy,
          link.tx,
          link.ty,
          link.dashed,
        );
      }

      for (const [key, entry] of byStyle) {
        const [color, width] = key.split("|");
        entry.graphics.stroke({
          width: Number(width),
          color,
          alpha: entry.alpha,
          cap: "butt",
        });
      }
    }

    syncPixiCamera();
  }

  useEffect(() => {
    const host = pixiHostRef.current;
    if (!host) return;
    let cancelled = false;

    const init = async () => {
      const instance = new Application();
      await instance.init({
        width: Math.max(1, host.clientWidth || window.innerWidth),
        height: Math.max(1, host.clientHeight || window.innerHeight),
        backgroundAlpha: 0,
        antialias: false,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
        preference: "webgl",
        powerPreference: "high-performance",
      });
      if (cancelled) {
        instance.destroy(true, { children: true });
        return;
      }
      const layer = new Container();
      instance.stage.addChild(layer);
      instance.canvas.style.position = "absolute";
      instance.canvas.style.inset = "0";
      instance.canvas.style.pointerEvents = "none";
      host.appendChild(instance.canvas);
      instance.ticker.stop();
      pixiAppRef.current = instance;
      pixiLayerRef.current = layer;
      pixiReadyRef.current = true;
      lastEdgeBuildVersionRef.current = -1;
      drawRef.current?.();
    };
    void init().catch((error) => console.error("Pixi init failed:", error));

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const instance = pixiAppRef.current;
      if (!entry || !instance) return;
      instance.renderer.resize(
        Math.max(1, entry.contentRect.width),
        Math.max(1, entry.contentRect.height),
        window.devicePixelRatio || 1,
      );
      drawRef.current?.();
    });
    observer.observe(host);

    return () => {
      cancelled = true;
      observer.disconnect();
      pixiReadyRef.current = false;
      pixiLayerRef.current = null;
      pixiAppRef.current?.destroy(true, { children: true });
      pixiAppRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!canvasRef.current) return;

    const canvas = canvasRef.current;
    const context = canvas.getContext("2d");
    if (!context) return;
    const overlay = overlayCanvasRef.current;
    const overlayContext = overlay?.getContext("2d") ?? null;

    // Data, filters or view mode changed: force a fresh edge build.
    geometryVersionRef.current++;

    const dpr = window.devicePixelRatio || 1;
    dprRef.current = dpr;
    const widthRef = {
      current:
        window.innerWidth -
        (sidebarOpenRef.current ? 300 : 0) -
        (rightSidebarOpenRef.current ? 300 : 0),
    };
    const heightRef = { current: window.innerHeight };
    let width = widthRef.current;
    let height = heightRef.current;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.scale(dpr, dpr);

    const syncOverlaySize = () => {
      if (!overlay) return;
      overlay.width = canvas.width;
      overlay.height = canvas.height;
      overlay.style.width = canvas.style.width;
      overlay.style.height = canvas.style.height;
    };
    syncOverlaySize();

    // Reading the canvas rect on every wheel/pointer event forces a layout
    // query; the position only changes on resize/sidebar changes.
    const syncCanvasRect = () => {
      const rect = canvas.getBoundingClientRect();
      canvasRectRef.current = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      };
    };
    syncCanvasRect();

    const handleResize = () => {
      const newDpr = window.devicePixelRatio || 1;
      const dprChanged = newDpr !== dprRef.current;

      if (dprChanged) {
        dprRef.current = newDpr;
      }

      width =
        window.innerWidth -
        (sidebarOpenRef.current ? 300 : 0) -
        (rightSidebarOpenRef.current ? 300 : 0);
      height = window.innerHeight;
      widthRef.current = width;
      heightRef.current = height;
      canvas.width = width * newDpr;
      canvas.height = height * newDpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      syncOverlaySize();
      syncCanvasRect();
      context.setTransform(newDpr, 0, 0, newDpr, 0, 0);
      transformRef.current.x = width / 2;
      transformRef.current.y = height / 2;
      if (simulationRef.current) {
        simulationRef.current.alpha(0.3).restart();
      }
    };

    const handleSidebarResize = () => {
      const newDpr = dprRef.current;
      const newWidth =
        window.innerWidth -
        (sidebarOpenRef.current ? 300 : 0) -
        (rightSidebarOpenRef.current ? 300 : 0);
      widthRef.current = newWidth;
      canvas.width = newWidth * newDpr;
      canvas.style.width = `${newWidth}px`;
      syncOverlaySize();
      syncCanvasRect();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.scale(newDpr, newDpr);
      transformRef.current.x = newWidth / 2;
      if (drawRef.current) {
        drawRef.current();
      }
    };

    resizeRef.current = handleSidebarResize;

    window.addEventListener("resize", handleResize);

    // Initialize transform if not set
    if (transformRef.current.x === 0 && transformRef.current.y === 0) {
      transformRef.current = { x: width / 2, y: height / 2, k: 1 };
    }

    // Manual zoom/pan handling
    let isPanning = false;
    let panStart = { x: 0, y: 0 };
    let draggedNode: any = null;
    let draggedGroup: any[] | null = null;
    let draggedEmptyModule: string | null = null;
    let draggedEmptyOffset: { x: number; y: number } | null = null;

    // Coalesce interaction redraws into one per animation frame.
    let drawFrame: number | null = null;
    let lastDrawAt = 0;
    const requestDraw = () => {
      if (drawFrame !== null) return;
      drawFrame = requestAnimationFrame(() => {
        drawFrame = null;
        draw();
      });
    };

    // Direct manipulation should not wait a whole frame for feedback. Draw
    // immediately when the previous frame is done; otherwise coalesce into
    // the next animation frame.
    const drawInteractive = () => {
      if (!pixiReadyRef.current && filteredEdges.length > 1500) {
        requestDraw();
        return;
      }
      if (performance.now() - lastDrawAt < 8) {
        requestDraw();
        return;
      }
      if (drawFrame !== null) {
        cancelAnimationFrame(drawFrame);
        drawFrame = null;
      }
      draw();
    };

    const clearOverlay = () => {
      if (!overlay || !overlayContext) return;
      overlayContext.setTransform(1, 0, 0, 1, 0, 0);
      overlayContext.clearRect(0, 0, overlay.width, overlay.height);
      // Transparent layers still cost compositing time; only show it while
      // there is a hover highlight to draw.
      overlay.style.display = "none";
    };

    // Hover highlights are hidden while zooming: they are not useful during
    // the gesture and redrawing the overlay doubles the per-frame compositing.
    let wheelActive = false;
    let wheelTimer: number | null = null;
    let dragActive = false;

    let overlayFrame: number | null = null;
    const requestOverlayDraw = () => {
      if (overlayFrame !== null) return;
      overlayFrame = requestAnimationFrame(() => {
        overlayFrame = null;
        drawOverlay();
      });
    };

    // Panning only translates the scene, so keep the rendered pixels and
    // offset them instead of repainting every edge. The scene is redrawn in
    // full when the pan ends.
    const capturePanSnapshot = () => {
      const snapshot = document.createElement("canvas");
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      snapshot.getContext("2d")?.drawImage(canvas, 0, 0);
      panSnapshotRef.current = snapshot;
      panOriginRef.current = {
        x: transformRef.current.x,
        y: transformRef.current.y,
      };
    };

    const blitPanSnapshot = (): boolean => {
      const snapshot = panSnapshotRef.current;
      if (!snapshot) return false;
      const dpr = dprRef.current;
      const dx = Math.round(
        (transformRef.current.x - panOriginRef.current.x) * dpr,
      );
      const dy = Math.round(
        (transformRef.current.y - panOriginRef.current.y) * dpr,
      );
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(snapshot, dx, dy);
      context.restore();
      return true;
    };

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvasRectRef.current ?? canvas.getBoundingClientRect();
      const mouseX = event.clientX - rect.left;
      const mouseY = event.clientY - rect.top;

      const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1;
      // Keep the camera in a sane range; runaway zoom also makes the
      // screen-space hairline width meaningless.
      const newK = Math.min(
        20,
        Math.max(0.05, transformRef.current.k * zoomFactor),
      );

      // Zoom towards mouse position
      transformRef.current.x =
        mouseX -
        (mouseX - transformRef.current.x) * (newK / transformRef.current.k);
      transformRef.current.y =
        mouseY -
        (mouseY - transformRef.current.y) * (newK / transformRef.current.k);
      transformRef.current.k = newK;

      if (!wheelActive) {
        wheelActive = true;
        clearOverlay();
      }
      if (wheelTimer !== null) clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => {
        wheelTimer = null;
        wheelActive = false;
        draw();
      }, 160);

      drawInteractive();
    };

    canvas.addEventListener("wheel", handleWheel, { passive: false });

    if (viewMode === "poly-blocks") {
      const needsInit = filteredNodes.length > 0 && (
        polyBlocksDataRef.current !== generatedNodes ||
        Math.abs(filteredNodes[0].x % 40) > 0.1
      );
      if (needsInit) {
        initPolyBlocksNodes(filteredNodes, 40, polyBlocksRectsRef.current, emptyGroupsRef.current.map((g) => g.key));
      }
      rebuildPolyBlocksRects();
      polyBlocksDataRef.current = generatedNodes;
    }

    const isGroupingMode = viewMode !== "edges";
    const isLegacy = viewMode === "oriented-rect-roundpoly" || viewMode === "oriented-rect-roundpoly2" || viewMode === "poly-blocks";

    const simulation = d3
      .forceSimulation(filteredNodes as any)
      .alphaDecay(forcesEnabled ? 0 : alphaDecayValue);

    const boundaryRadius = 600;
    if (viewMode !== "poly-blocks") {
      simulation.force("boundary", (alpha: number) => {
        filteredNodes.forEach((node: any) => {
          const d = Math.sqrt(node.x * node.x + node.y * node.y);
          if (d > boundaryRadius) {
            const overlap = d - boundaryRadius;
            const f = overlap * 0.5 * alpha;
            node.vx -= (node.x / d) * f;
            node.vy -= (node.y / d) * f;
          }
        });
      });
    }

    if (viewMode === "poly-blocks") {
      // no forces
    } else if (isGroupingMode) {
      if (isLegacy) {
        simulation.force("twoLevel", twoLevelLayoutForce(filteredEdges as any, {
          groupStrength: groupCohesionStrength,
          crossFileStrength: crossFileEdgeStrength,
          collisionStrength,
          repelStrength,
        }, 0));
        simulation.force("collide", d3.forceCollide(15));
      } else {
        simulation.force("group", groupCohesionForce(groupCohesionStrength, collisionStrength, repelStrength, isLegacy));
        simulation.force("crossFile", crossFileEdgeForce(filteredEdges as any, crossFileEdgeStrength, isLegacy));
        simulation.force("collide", d3.forceCollide(15));
      }
    } else {
      simulation.force(
        "link",
        d3
          .forceLink(simulationEdges as any)
          .id((d: any) => d.id)
          .distance(linkDistance),
      );
    }

    simulationRef.current = simulation;

    simulation.on("tick", () => {
      geometryVersionRef.current++;
      if (viewMode === "poly-blocks") {
        filteredNodes.forEach((node: any) => {
          if (node._snapTarget) {
            const dx = node._snapTarget.x - node.x;
            const dy = node._snapTarget.y - node.y;
            if (dx * dx + dy * dy < 0.5) {
              node.x = node._snapTarget.x;
              node.y = node._snapTarget.y;
              node._snapTarget = null;
              savePolyBlocksPositions(filteredNodes);
              const f = node.data?.file;
              const d = node.data?.folder || "";
              const k = f ? (d ? `${d}/${f}` : f) : "";
              if (k) updatePolyBlocksGroupRect(k);
            } else {
              node.x += dx * 0.2;
              node.y += dy * 0.2;
            }
          }
        });
      }
      draw();
    });

    // Stop simulation if locked
    if (simulationLocked) {
      simulation.stop();
    }

    // Initial draw
    draw();

    function drawBase() {
      if (!context) return;
      // The base layer never reflects hover; that lives on the overlay so a
      // hover change does not repaint thousands of edges.
      const savedHoveredNode = hoveredNodeRef.current;
      const savedHoveredEdges = hoveredEdgesRef.current;
      hoveredNodeRef.current = null;
      hoveredEdgesRef.current = NO_HOVERED_EDGES;
      context.save();
      context.clearRect(0, 0, widthRef.current, heightRef.current);
      context.translate(transformRef.current.x, transformRef.current.y);
      context.scale(transformRef.current.k, transformRef.current.k);

        // Visible world rectangle (with a margin) for culling.
        const viewTransform = transformRef.current;
        const viewMargin = 80;
        const viewLeft = -viewTransform.x / viewTransform.k - viewMargin;
        const viewTop = -viewTransform.y / viewTransform.k - viewMargin;
        const viewRight =
          (widthRef.current - viewTransform.x) / viewTransform.k + viewMargin;
        const viewBottom =
          (heightRef.current - viewTransform.y) / viewTransform.k + viewMargin;

        const rectInView = (
          minX: number,
          minY: number,
          maxX: number,
          maxY: number,
        ) =>
          maxX >= viewLeft &&
          minX <= viewRight &&
          maxY >= viewTop &&
          minY <= viewBottom;

        const segmentInView = (
          p1: { x: number; y: number },
          p2: { x: number; y: number },
        ) =>
          rectInView(
            Math.min(p1.x, p2.x),
            Math.min(p1.y, p2.y),
            Math.max(p1.x, p2.x),
            Math.max(p1.y, p2.y),
          );

      // Draw boundary circle
      if (viewMode !== "poly-blocks") {
        context.beginPath();
        context.arc(0, 0, boundaryRadius, 0, 2 * Math.PI);
        context.strokeStyle = "rgba(255, 0, 0, 0.3)";
        context.lineWidth = 1;
        context.setLineDash([6, 4]);
        context.stroke();
        context.setLineDash([]);
      }

      // Background grid for poly-blocks mode
      if (viewMode === "poly-blocks") {
        const gs = 40;
        const t = transformRef.current;
        const minX = Math.floor((-t.x) / t.k / gs) * gs;
        const maxX = Math.ceil((widthRef.current - t.x) / t.k / gs) * gs;
        const minY = Math.floor((-t.y) / t.k / gs) * gs;
        const maxY = Math.ceil((heightRef.current - t.y) / t.k / gs) * gs;
        const cols = Math.round((maxX - minX) / gs) + 1;
        const rows = Math.round((maxY - minY) / gs) + 1;
        if (cols * rows < 5000) {
          context.fillStyle = "rgba(255, 255, 255, 0.06)";
          context.beginPath();
          for (let x = minX; x <= maxX; x += gs)
            for (let y = minY; y <= maxY; y += gs) {
              context.moveTo(x + 1.5, y);
              context.arc(x, y, 1.5, 0, 2 * Math.PI);
            }
          context.fill();
        }
      }

      // Draw polygons/circles/boxes/offsets around nodes from the same file
      // Store hull paths for clipping edges inside groups
      const groupHulls = new Map<string, [number, number][]>();

      if (
        viewMode === "circles" ||
        viewMode === "boxes" ||
        viewMode === "para-fillet" ||
        viewMode === "para-bezier" ||
        viewMode === "para-subdiv" ||
        viewMode === "expand-poly" ||
        viewMode === "circle-poly" ||
        viewMode === "ellipse-wrap" ||
        viewMode === "oriented-rect" ||
        viewMode === "oriented-rect-rounded" ||
        viewMode === "oriented-rect-roundpoly" ||
        viewMode === "oriented-rect-roundpoly2" ||
        viewMode === "poly-solid" ||
        viewMode === "poly-blocks"
      ) {
        const nodesByFile = new Map<string, any[]>();
        filteredNodes.forEach((node: any) => {
          const file = node.data.file;
          const folder = node.data.folder || "";
          const uniqueKey = folder ? `${folder}/${file}` : file;
          if (!nodesByFile.has(uniqueKey)) {
            nodesByFile.set(uniqueKey, []);
          }
          nodesByFile.get(uniqueKey)!.push(node);
        });

        // Empty modules (0 symbols) join the normal grouping so they render
        // through the same path, using their treemap cell as geometry
        if (viewMode === "poly-blocks") {
          emptyGroupsRef.current.forEach((g) => {
            if (!nodesByFile.has(g.key)) {
              nodesByFile.set(g.key, []);
            }
          });
        }

        nodesByFile.forEach((nodes, uniqueKey) => {
          // Skip groups entirely outside the visible world rectangle.
          if (nodes.length > 0) {
            let minX = Infinity, minY = Infinity;
            let maxX = -Infinity, maxY = -Infinity;
            for (const node of nodes) {
              if (node.x < minX) minX = node.x;
              if (node.y < minY) minY = node.y;
              if (node.x > maxX) maxX = node.x;
              if (node.y > maxY) maxY = node.y;
            }
            if (!rectInView(minX - 40, minY - 40, maxX + 40, maxY + 40)) {
              return;
            }
          }

          // Get folder color for this group
          const folder =
            nodes.length > 0
              ? nodes[0].data.folder || "root"
              : uniqueKey.includes("/")
                ? uniqueKey.slice(0, uniqueKey.lastIndexOf("/"))
                : "root";
          const folderColor = colorScale(folder) as string;

          // Convert hex to rgba with 0.15 opacity
          const hexToRgba = (hex: string, alpha: number): string => {
            const r = parseInt(hex.slice(1, 3), 16);
            const g = parseInt(hex.slice(3, 5), 16);
            const b = parseInt(hex.slice(5, 7), 16);
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
          };
          const fillColor = hexToRgba(folderColor, 0.15);
          const strokeColor = hexToRgba(folderColor, 0.3);

          if (viewMode === "para-fillet") {
            // Parallel offset with fillet (45-degree chamfer)
            if (nodes.length < 3) return;

            const points: [number, number][] = nodes.map((n) => [n.x, n.y]);
            const hull = d3.polygonHull(points);

            if (hull && hull.length >= 3) {
              // Store hull for clipping
              groupHulls.set(uniqueKey, hull);
              const nodeRadius = 10;
              const padding = 5;
              const offset = nodeRadius + padding;
              const chamferSize = 8;
              const offsetPoints: [number, number][] = [];

              for (let i = 0; i < hull.length; i++) {
                const current = hull[i];
                const prev = hull[(i - 1 + hull.length) % hull.length];
                const next = hull[(i + 1) % hull.length];

                const edge1 = [next[0] - current[0], next[1] - current[1]];
                const edge2 = [current[0] - prev[0], current[1] - prev[1]];

                const len1 = Math.sqrt(
                  edge1[0] * edge1[0] + edge1[1] * edge1[1],
                );
                const len2 = Math.sqrt(
                  edge2[0] * edge2[0] + edge2[1] * edge2[1],
                );
                const norm1 = [edge1[0] / len1, edge1[1] / len1];
                const norm2 = [edge2[0] / len2, edge2[1] / len2];

                const perp1 = [-norm1[1], norm1[0]];
                const perp2 = [-norm2[1], norm2[0]];

                const avgPerp = [
                  (perp1[0] + perp2[0]) / 2,
                  (perp1[1] + perp2[1]) / 2,
                ];
                const avgLen = Math.sqrt(
                  avgPerp[0] * avgPerp[0] + avgPerp[1] * avgPerp[1],
                );
                const normalizedAvg = [
                  avgPerp[0] / avgLen,
                  avgPerp[1] / avgLen,
                ];

                offsetPoints.push([
                  current[0] + normalizedAvg[0] * offset,
                  current[1] + normalizedAvg[1] * offset,
                ] as [number, number]);
              }

              context.beginPath();

              for (let i = 0; i < offsetPoints.length; i++) {
                const current = offsetPoints[i];
                const prev =
                  offsetPoints[
                    (i - 1 + offsetPoints.length) % offsetPoints.length
                  ];
                const next = offsetPoints[(i + 1) % offsetPoints.length];

                const v1 = [prev[0] - current[0], prev[1] - current[1]];
                const v2 = [next[0] - current[0], next[1] - current[1]];

                const len1 = Math.sqrt(v1[0] * v1[0] + v1[1] * v1[1]);
                const len2 = Math.sqrt(v2[0] * v2[0] + v2[1] * v2[1]);
                const n1 = [v1[0] / len1, v1[1] / len1];
                const n2 = [v2[0] / len2, v2[1] / len2];

                const chamferDist = Math.min(
                  chamferSize,
                  Math.min(len1, len2) / 2,
                );
                const chamferStart = [
                  current[0] + n1[0] * chamferDist,
                  current[1] + n1[1] * chamferDist,
                ];
                const chamferEnd = [
                  current[0] + n2[0] * chamferDist,
                  current[1] + n2[1] * chamferDist,
                ];

                if (i === 0) {
                  context.moveTo(chamferStart[0], chamferStart[1]);
                } else {
                  context.lineTo(chamferStart[0], chamferStart[1]);
                }
                context.lineTo(chamferEnd[0], chamferEnd[1]);
              }

              context.closePath();
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
            }
          } else if (viewMode === "para-bezier") {
            // Parallel offset with Bezier curve smoothing
            if (nodes.length < 3) return;

            const points: [number, number][] = nodes.map((n) => [n.x, n.y]);
            const hull = d3.polygonHull(points);

            if (hull && hull.length >= 3) {
              // Store hull for clipping
              groupHulls.set(uniqueKey, hull);
              const nodeRadius = 10;
              const padding = 5;
              const offset = nodeRadius + padding;
              const smoothness = 0.3;
              const offsetPoints: [number, number][] = [];

              for (let i = 0; i < hull.length; i++) {
                const current = hull[i];
                const prev = hull[(i - 1 + hull.length) % hull.length];
                const next = hull[(i + 1) % hull.length];

                const edge1 = [next[0] - current[0], next[1] - current[1]];
                const edge2 = [current[0] - prev[0], current[1] - prev[1]];

                const len1 = Math.sqrt(
                  edge1[0] * edge1[0] + edge1[1] * edge1[1],
                );
                const len2 = Math.sqrt(
                  edge2[0] * edge2[0] + edge2[1] * edge2[1],
                );
                const norm1 = [edge1[0] / len1, edge1[1] / len1];
                const norm2 = [edge2[0] / len2, edge2[1] / len2];

                const perp1 = [-norm1[1], norm1[0]];
                const perp2 = [-norm2[1], norm2[0]];

                const avgPerp = [
                  (perp1[0] + perp2[0]) / 2,
                  (perp1[1] + perp2[1]) / 2,
                ];
                const avgLen = Math.sqrt(
                  avgPerp[0] * avgPerp[0] + avgPerp[1] * avgPerp[1],
                );
                const normalizedAvg = [
                  avgPerp[0] / avgLen,
                  avgPerp[1] / avgLen,
                ];

                offsetPoints.push([
                  current[0] + normalizedAvg[0] * offset,
                  current[1] + normalizedAvg[1] * offset,
                ] as [number, number]);
              }

              context.beginPath();

              for (let i = 0; i < offsetPoints.length; i++) {
                const current = offsetPoints[i];
                const prev =
                  offsetPoints[
                    (i - 1 + offsetPoints.length) % offsetPoints.length
                  ];
                const next = offsetPoints[(i + 1) % offsetPoints.length];

                if (i === 0) {
                  context.moveTo(current[0], current[1]);
                } else {
                  const cp1x = prev[0] + (current[0] - prev[0]) * smoothness;
                  const cp1y = prev[1] + (current[1] - prev[1]) * smoothness;
                  const cp2x = current[0] - (next[0] - current[0]) * smoothness;
                  const cp2y = current[1] - (next[1] - current[1]) * smoothness;
                  context.bezierCurveTo(
                    cp1x,
                    cp1y,
                    cp2x,
                    cp2y,
                    current[0],
                    current[1],
                  );
                }
              }

              const first = offsetPoints[0];
              const last = offsetPoints[offsetPoints.length - 1];
              const second = offsetPoints[1];
              const cp1x = last[0] + (first[0] - last[0]) * smoothness;
              const cp1y = last[1] + (first[1] - last[1]) * smoothness;
              const cp2x = first[0] - (second[0] - first[0]) * smoothness;
              const cp2y = first[1] - (second[1] - first[1]) * smoothness;
              context.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, first[0], first[1]);

              context.closePath();
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
            }
          } else if (viewMode === "para-subdiv") {
            // Parallel offset with subdivision smoothing (Chaikin's algorithm)
            if (nodes.length < 3) return;

            const points: [number, number][] = nodes.map((n) => [n.x, n.y]);
            const hull = d3.polygonHull(points);

            if (hull && hull.length >= 3) {
              // Store hull for clipping
              groupHulls.set(uniqueKey, hull);
              const nodeRadius = 10;
              const padding = 5;
              const offset = nodeRadius + padding;
              const iterations = 2;
              const offsetPoints: [number, number][] = [];

              for (let i = 0; i < hull.length; i++) {
                const current = hull[i];
                const prev = hull[(i - 1 + hull.length) % hull.length];
                const next = hull[(i + 1) % hull.length];

                const edge1 = [next[0] - current[0], next[1] - current[1]];
                const edge2 = [current[0] - prev[0], current[1] - prev[1]];

                const len1 = Math.sqrt(
                  edge1[0] * edge1[0] + edge1[1] * edge1[1],
                );
                const len2 = Math.sqrt(
                  edge2[0] * edge2[0] + edge2[1] * edge2[1],
                );
                const norm1 = [edge1[0] / len1, edge1[1] / len1];
                const norm2 = [edge2[0] / len2, edge2[1] / len2];

                const perp1 = [-norm1[1], norm1[0]];
                const perp2 = [-norm2[1], norm2[0]];

                const avgPerp = [
                  (perp1[0] + perp2[0]) / 2,
                  (perp1[1] + perp2[1]) / 2,
                ];
                const avgLen = Math.sqrt(
                  avgPerp[0] * avgPerp[0] + avgPerp[1] * avgPerp[1],
                );
                const normalizedAvg = [
                  avgPerp[0] / avgLen,
                  avgPerp[1] / avgLen,
                ];

                offsetPoints.push([
                  current[0] + normalizedAvg[0] * offset,
                  current[1] + normalizedAvg[1] * offset,
                ] as [number, number]);
              }

              // Chaikin's subdivision
              let smoothed = [...offsetPoints];
              for (let iter = 0; iter < iterations; iter++) {
                const newPoints: [number, number][] = [];
                for (let i = 0; i < smoothed.length; i++) {
                  const current = smoothed[i];
                  const next = smoothed[(i + 1) % smoothed.length];
                  const q = [
                    0.75 * current[0] + 0.25 * next[0],
                    0.75 * current[1] + 0.25 * next[1],
                  ] as [number, number];
                  const r = [
                    0.25 * current[0] + 0.75 * next[0],
                    0.25 * current[1] + 0.75 * next[1],
                  ] as [number, number];
                  newPoints.push(q, r);
                }
                smoothed = newPoints;
              }

              context.beginPath();
              smoothed.forEach((point, i) => {
                if (i === 0) context.moveTo(point[0], point[1]);
                else context.lineTo(point[0], point[1]);
              });
              context.closePath();
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
            }
          } else if (viewMode === "expand-poly") {
            // Expand point to regular polygon
            const nodeRadius = 10;
            const padding = 5;
            const radius = nodeRadius + padding;
            const sides = 8;

            let basePoints: [number, number][] = [];

            if (nodes.length === 1) {
              // Single node: create regular polygon around it
              const centerX = nodes[0].x;
              const centerY = nodes[0].y;
              for (let i = 0; i < sides; i++) {
                const angle = (i / sides) * 2 * Math.PI;
                basePoints.push([
                  centerX + Math.cos(angle) * radius,
                  centerY + Math.sin(angle) * radius,
                ]);
              }
            } else if (nodes.length === 2) {
              // Two nodes: create capsule polygon
              const p1 = nodes[0];
              const p2 = nodes[1];
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const angle = Math.atan2(dy, dx);
              const dist = Math.sqrt(dx * dx + dy * dy);

              for (let i = 0; i < sides; i++) {
                const theta = (i / sides) * 2 * Math.PI;
                const x = (dist / 2) * Math.cos(theta);
                const y = radius * Math.sin(theta);
                const rotatedX = x * Math.cos(angle) - y * Math.sin(angle);
                const rotatedY = x * Math.sin(angle) + y * Math.cos(angle);
                basePoints.push([
                  p1.x + dx / 2 + rotatedX,
                  p1.y + dy / 2 + rotatedY,
                ]);
              }
            } else {
              // 3+ nodes: use convex hull
              const points: [number, number][] = nodes.map((n) => [n.x, n.y]);
              const hull = d3.polygonHull(points);
              if (hull) {
                basePoints = hull;
                groupHulls.set(uniqueKey, hull);
              }
            }

            if (basePoints.length > 0) {
              context.beginPath();
              basePoints.forEach((point, i) => {
                if (i === 0) context.moveTo(point[0], point[1]);
                else context.lineTo(point[0], point[1]);
              });
              context.closePath();
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
            }
          } else if (viewMode === "circle-poly") {
            // Circle as polygon
            const nodeRadius = 10;
            const padding = 5;
            const circleRadius = nodeRadius + padding;
            const segments = 32;

            let basePoints: [number, number][] = [];

            if (nodes.length === 1) {
              const centerX = nodes[0].x;
              const centerY = nodes[0].y;
              for (let i = 0; i < segments; i++) {
                const angle = (i / segments) * 2 * Math.PI;
                basePoints.push([
                  centerX + Math.cos(angle) * circleRadius,
                  centerY + Math.sin(angle) * circleRadius,
                ]);
              }
            } else if (nodes.length === 2) {
              const p1 = nodes[0];
              const p2 = nodes[1];
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const angle = Math.atan2(dy, dx);
              const dist = Math.sqrt(dx * dx + dy * dy);

              for (let i = 0; i < segments; i++) {
                const theta = (i / segments) * 2 * Math.PI;
                const x = (dist / 2) * Math.cos(theta);
                const y = circleRadius * Math.sin(theta);
                const rotatedX = x * Math.cos(angle) - y * Math.sin(angle);
                const rotatedY = x * Math.sin(angle) + y * Math.cos(angle);
                basePoints.push([
                  p1.x + dx / 2 + rotatedX,
                  p1.y + dy / 2 + rotatedY,
                ]);
              }
            } else {
              const points: [number, number][] = nodes.map((n) => [n.x, n.y]);
              const hull = d3.polygonHull(points);
              if (hull) {
                basePoints = hull;
                groupHulls.set(uniqueKey, hull);
              }
            }

            if (basePoints.length > 0) {
              context.beginPath();
              basePoints.forEach((point, i) => {
                if (i === 0) context.moveTo(point[0], point[1]);
                else context.lineTo(point[0], point[1]);
              });
              context.closePath();
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
            }
          } else if (viewMode === "ellipse-wrap") {
            // Minimum bounding ellipse
            const nodeRadius = 10;
            const padding = 5;
            const bufferDistance = nodeRadius + padding;
            const segments = 32;

            let centerX, centerY, radiusX, radiusY, angle;

            if (nodes.length === 1) {
              centerX = nodes[0].x;
              centerY = nodes[0].y;
              radiusX = bufferDistance;
              radiusY = bufferDistance;
              angle = 0;
            } else if (nodes.length === 2) {
              const p1 = nodes[0];
              const p2 = nodes[1];
              centerX = (p1.x + p2.x) / 2;
              centerY = (p1.y + p2.y) / 2;
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const dist = Math.sqrt(dx * dx + dy * dy);
              radiusX = dist / 2 + bufferDistance;
              radiusY = bufferDistance;
              angle = Math.atan2(dy, dx);
            } else {
              // 3+ nodes: compute oriented bounding ellipse using PCA
              const points: [number, number][] = nodes.map((n) => [n.x, n.y]);

              // Compute centroid
              const cx =
                points.reduce((sum, p) => sum + p[0], 0) / points.length;
              const cy =
                points.reduce((sum, p) => sum + p[1], 0) / points.length;

              // Compute covariance matrix
              let covXX = 0,
                covYY = 0,
                covXY = 0;
              points.forEach((p) => {
                const dx = p[0] - cx;
                const dy = p[1] - cy;
                covXX += dx * dx;
                covYY += dy * dy;
                covXY += dx * dy;
              });
              covXX /= points.length;
              covYY /= points.length;
              covXY /= points.length;

              // Compute eigenvalues and eigenvectors
              const trace = covXX + covYY;
              const det = covXX * covYY - covXY * covXY;
              const discriminant = Math.sqrt(trace * trace - 4 * det);
              const lambda1 = (trace + discriminant) / 2;

              // Eigenvector for lambda1
              let ev1x, ev1y;
              if (Math.abs(covXY) < 0.0001) {
                ev1x = 1;
                ev1y = 0;
              } else {
                ev1x = lambda1 - covYY;
                ev1y = covXY;
                const len = Math.sqrt(ev1x * ev1x + ev1y * ev1y);
                ev1x /= len;
                ev1y /= len;
              }

              // Compute spread along principal axes
              let maxDist1 = 0,
                maxDist2 = 0;
              points.forEach((p) => {
                const dx = p[0] - cx;
                const dy = p[1] - cy;
                const proj1 = dx * ev1x + dy * ev1y;
                const proj2 = -dx * ev1y + dy * ev1x;
                maxDist1 = Math.max(maxDist1, Math.abs(proj1));
                maxDist2 = Math.max(maxDist2, Math.abs(proj2));
              });

              centerX = cx;
              centerY = cy;
              radiusX = maxDist1 + bufferDistance;
              radiusY = maxDist2 + bufferDistance;
              angle = Math.atan2(ev1y, ev1x);
            }

            // Draw ellipse as polygon
            const basePoints: [number, number][] = [];
            for (let i = 0; i < segments; i++) {
              const theta = (i / segments) * 2 * Math.PI;
              const x = radiusX * Math.cos(theta);
              const y = radiusY * Math.sin(theta);
              const rotatedX = x * Math.cos(angle) - y * Math.sin(angle);
              const rotatedY = x * Math.sin(angle) + y * Math.cos(angle);
              basePoints.push([centerX + rotatedX, centerY + rotatedY]);
            }

            // Store hull for clipping
            groupHulls.set(uniqueKey, basePoints);

            context.beginPath();
            basePoints.forEach((point, i) => {
              if (i === 0) context.moveTo(point[0], point[1]);
              else context.lineTo(point[0], point[1]);
            });
            context.closePath();
            context.fillStyle = fillColor;
            context.fill();
            context.strokeStyle = strokeColor;
            context.lineWidth = 1;
            context.stroke();
          } else if (viewMode === "oriented-rect") {
            // PCA-based oriented bounding rectangle with rounded corners
            const nodeRadius = 10;
            const padding = 5;
            const bufferDistance = nodeRadius + padding;
            const cornerRadius = 8;

            let centerX, centerY, width, height, angle;

            if (nodes.length === 1) {
              centerX = nodes[0].x;
              centerY = nodes[0].y;
              width = bufferDistance * 2;
              height = bufferDistance * 2;
              angle = 0;
            } else if (nodes.length === 2) {
              const p1 = nodes[0];
              const p2 = nodes[1];
              centerX = (p1.x + p2.x) / 2;
              centerY = (p1.y + p2.y) / 2;
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const dist = Math.sqrt(dx * dx + dy * dy);
              width = dist + bufferDistance * 2;
              height = bufferDistance * 2;
              angle = Math.atan2(dy, dx);
            } else {
              // 3+ nodes: compute oriented bounding box using PCA
              const points: [number, number][] = nodes.map((n) => [n.x, n.y]);

              // Compute centroid
              const cx =
                points.reduce((sum, p) => sum + p[0], 0) / points.length;
              const cy =
                points.reduce((sum, p) => sum + p[1], 0) / points.length;

              // Compute covariance matrix
              let covXX = 0,
                covYY = 0,
                covXY = 0;
              points.forEach((p) => {
                const dx = p[0] - cx;
                const dy = p[1] - cy;
                covXX += dx * dx;
                covYY += dy * dy;
                covXY += dx * dy;
              });
              covXX /= points.length;
              covYY /= points.length;
              covXY /= points.length;

              // Compute eigenvectors
              const trace = covXX + covYY;
              const det = covXX * covYY - covXY * covXY;
              const discriminant = Math.sqrt(trace * trace - 4 * det);
              const lambda1 = (trace + discriminant) / 2;

              // Eigenvector for lambda1
              let ev1x, ev1y;
              if (Math.abs(covXY) < 0.0001) {
                ev1x = 1;
                ev1y = 0;
              } else {
                ev1x = lambda1 - covYY;
                ev1y = covXY;
                const len = Math.sqrt(ev1x * ev1x + ev1y * ev1y);
                ev1x /= len;
                ev1y /= len;
              }

              // Project points onto principal axes
              let minProj1 = Infinity,
                maxProj1 = -Infinity;
              let minProj2 = Infinity,
                maxProj2 = -Infinity;
              points.forEach((p) => {
                const dx = p[0] - cx;
                const dy = p[1] - cy;
                const proj1 = dx * ev1x + dy * ev1y;
                const proj2 = -dx * ev1y + dy * ev1x;
                minProj1 = Math.min(minProj1, proj1);
                maxProj1 = Math.max(maxProj1, proj1);
                minProj2 = Math.min(minProj2, proj2);
                maxProj2 = Math.max(maxProj2, proj2);
              });

              centerX = cx;
              centerY = cy;
              width = maxProj1 - minProj1 + bufferDistance * 2;
              height = maxProj2 - minProj2 + bufferDistance * 2;
              angle = Math.atan2(ev1y, ev1x);
            }

            // Draw oriented rounded rectangle
            context.save();
            context.translate(centerX, centerY);
            context.rotate(angle);

            context.beginPath();
            context.roundRect(
              -width / 2,
              -height / 2,
              width,
              height,
              cornerRadius,
            );
            context.fillStyle = fillColor;
            context.fill();
            context.strokeStyle = strokeColor;
            context.lineWidth = 1;
            context.stroke();

            context.restore();

            // Store hull for clipping (convert rect to polygon)
            const rectHull: [number, number][] = [
              [-width / 2, -height / 2],
              [width / 2, -height / 2],
              [width / 2, height / 2],
              [-width / 2, height / 2],
            ].map(([x, y]) => {
              const rotatedX = x * Math.cos(angle) - y * Math.sin(angle);
              const rotatedY = x * Math.sin(angle) + y * Math.cos(angle);
              return [centerX + rotatedX, centerY + rotatedY] as [
                number,
                number,
              ];
            });
            groupHulls.set(uniqueKey, rectHull);
          } else if (viewMode === "oriented-rect-rounded") {
            // PCA-based oriented bounding rectangle with adaptive rounding
            const nodeRadius = 10;
            const padding = 5;
            const bufferDistance = nodeRadius + padding;
            const cornerRadius = 8;

            let centerX, centerY, width, height, angle, adaptiveCornerRadius;

            if (nodes.length === 1) {
              // Circle for 1 node
              centerX = nodes[0].x;
              centerY = nodes[0].y;
              const radius = bufferDistance;

              context.beginPath();
              context.arc(centerX, centerY, radius, 0, 2 * Math.PI);
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
              return;
            } else if (nodes.length === 2) {
              const p1 = nodes[0];
              const p2 = nodes[1];
              centerX = (p1.x + p2.x) / 2;
              centerY = (p1.y + p2.y) / 2;
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const dist = Math.sqrt(dx * dx + dy * dy);
              width = dist + bufferDistance * 2;
              height = bufferDistance * 2;
              angle = Math.atan2(dy, dx);
              adaptiveCornerRadius = height / 2; // Fully rounded (capsule)
            } else {
              // 3+ nodes: compute oriented bounding box using PCA
              const points: [number, number][] = nodes.map((n) => [n.x, n.y]);

              // Compute centroid
              const cx =
                points.reduce((sum, p) => sum + p[0], 0) / points.length;
              const cy =
                points.reduce((sum, p) => sum + p[1], 0) / points.length;

              // Compute covariance matrix
              let covXX = 0,
                covYY = 0,
                covXY = 0;
              points.forEach((p) => {
                const dx = p[0] - cx;
                const dy = p[1] - cy;
                covXX += dx * dx;
                covYY += dy * dy;
                covXY += dx * dy;
              });
              covXX /= points.length;
              covYY /= points.length;
              covXY /= points.length;

              // Compute eigenvectors
              const trace = covXX + covYY;
              const det = covXX * covYY - covXY * covXY;
              const discriminant = Math.sqrt(trace * trace - 4 * det);
              const lambda1 = (trace + discriminant) / 2;

              // Eigenvector for lambda1
              let ev1x, ev1y;
              if (Math.abs(covXY) < 0.0001) {
                ev1x = 1;
                ev1y = 0;
              } else {
                ev1x = lambda1 - covYY;
                ev1y = covXY;
                const len = Math.sqrt(ev1x * ev1x + ev1y * ev1y);
                ev1x /= len;
                ev1y /= len;
              }

              // Project points onto principal axes
              let minProj1 = Infinity,
                maxProj1 = -Infinity;
              let minProj2 = Infinity,
                maxProj2 = -Infinity;
              points.forEach((p) => {
                const dx = p[0] - cx;
                const dy = p[1] - cy;
                const proj1 = dx * ev1x + dy * ev1y;
                const proj2 = -dx * ev1y + dy * ev1x;
                minProj1 = Math.min(minProj1, proj1);
                maxProj1 = Math.max(maxProj1, proj1);
                minProj2 = Math.min(minProj2, proj2);
                maxProj2 = Math.max(maxProj2, proj2);
              });

              centerX = cx;
              centerY = cy;
              width = maxProj1 - minProj1 + bufferDistance * 2;
              height = maxProj2 - minProj2 + bufferDistance * 2;
              angle = Math.atan2(ev1y, ev1x);
              adaptiveCornerRadius = cornerRadius;
            }

            // Draw oriented rounded rectangle
            context.save();
            context.translate(centerX, centerY);
            context.rotate(angle);

            context.beginPath();
            context.roundRect(
              -width / 2,
              -height / 2,
              width,
              height,
              adaptiveCornerRadius,
            );
            context.fillStyle = fillColor;
            context.fill();
            context.strokeStyle = strokeColor;
            context.lineWidth = 1;
            context.stroke();

            context.restore();

            // Store hull for clipping (convert rect to polygon)
            const rectHull2: [number, number][] = [
              [-width / 2, -height / 2],
              [width / 2, -height / 2],
              [width / 2, height / 2],
              [-width / 2, height / 2],
            ].map(([x, y]) => {
              const rotatedX = x * Math.cos(angle) - y * Math.sin(angle);
              const rotatedY = x * Math.sin(angle) + y * Math.cos(angle);
              return [centerX + rotatedX, centerY + rotatedY] as [
                number,
                number,
              ];
            });
            groupHulls.set(uniqueKey, rectHull2);
          } else if (viewMode === "oriented-rect-roundpoly" || viewMode === "poly-solid") {
            // Adaptive rounding with Para+ polygons for 3+ nodes
            const nodeRadius = 10;
            const padding = 5;
            const bufferDistance = nodeRadius + padding;

            if (nodes.length === 1) {
              // Circle for 1 node
              const centerX = nodes[0].x;
              const centerY = nodes[0].y;
              const radius = bufferDistance;

              context.beginPath();
              context.arc(centerX, centerY, radius, 0, 2 * Math.PI);
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
              return;
            } else if (nodes.length === 2) {
              // Capsule for 2 nodes
              const p1 = nodes[0];
              const p2 = nodes[1];
              const centerX = (p1.x + p2.x) / 2;
              const centerY = (p1.y + p2.y) / 2;
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const dist = Math.sqrt(dx * dx + dy * dy);
              const width = dist + bufferDistance * 2;
              const height = bufferDistance * 2;
              const angle = Math.atan2(dy, dx);
              const adaptiveCornerRadius = height / 2;

              context.save();
              context.translate(centerX, centerY);
              context.rotate(angle);

              context.beginPath();
              context.roundRect(
                -width / 2,
                -height / 2,
                width,
                height,
                adaptiveCornerRadius,
              );
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();

              context.restore();
            } else {
              // 3+ nodes: Minkowski sum with circle for proper rounded corners
              const points: [number, number][] = nodes.map((n) => [n.x, n.y]);
              const hull = d3.polygonHull(points);

              if (hull && hull.length >= 3) {
                // Store hull for clipping
                groupHulls.set(uniqueKey, hull);
                const offset = bufferDistance;
                const radius = bufferDistance;

                // Helper to normalize vector
                const normalize = (v: [number, number]): [number, number] => {
                  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
                  return [v[0] / len, v[1] / len];
                };

                // Helper to get perpendicular (rotated 90 degrees counter-clockwise)
                const perpendicular = (
                  v: [number, number],
                ): [number, number] => {
                  return [-v[1], v[0]];
                };

                context.beginPath();

                // Process each vertex of the hull
                for (let i = 0; i < hull.length; i++) {
                  const current = hull[i];
                  const prev = hull[(i - 1 + hull.length) % hull.length];
                  const next = hull[(i + 1) % hull.length];

                  // Edge vectors (pointing away from current)
                  const edge1 = [
                    prev[0] - current[0],
                    prev[1] - current[1],
                  ] as [number, number];
                  const edge2 = [
                    next[0] - current[0],
                    next[1] - current[1],
                  ] as [number, number];

                  // Normalize edge vectors
                  const norm1 = normalize(edge1);
                  const norm2 = normalize(edge2);

                  // Outward perpendicular normals
                  const perp1 = perpendicular(norm1);
                  const perp2 = perpendicular(norm2);

                  // Check if normals point outward (away from polygon center)
                  const centroid: [number, number] = [
                    hull.reduce((sum, p) => sum + p[0], 0) / hull.length,
                    hull.reduce((sum, p) => sum + p[1], 0) / hull.length,
                  ];
                  const toCenter: [number, number] = [
                    centroid[0] - current[0],
                    centroid[1] - current[1],
                  ];

                  if (perp1[0] * toCenter[0] + perp1[1] * toCenter[1] > 0) {
                    perp1[0] = -perp1[0];
                    perp1[1] = -perp1[1];
                  }
                  if (perp2[0] * toCenter[0] + perp2[1] * toCenter[1] > 0) {
                    perp2[0] = -perp2[0];
                    perp2[1] = -perp2[1];
                  }

                  // Compute offset edge lines
                  const offsetEdge1_p1 = [
                    prev[0] + perp1[0] * offset,
                    prev[1] + perp1[1] * offset,
                  ] as [number, number];
                  const offsetEdge1_p2 = [
                    current[0] + perp1[0] * offset,
                    current[1] + perp1[1] * offset,
                  ] as [number, number];

                  if (i === 0) {
                    // Start at the first offset edge point
                    context.moveTo(offsetEdge1_p1[0], offsetEdge1_p1[1]);
                  }

                  // Draw line to the start of the arc (along offset edge 1)
                  context.lineTo(offsetEdge1_p2[0], offsetEdge1_p2[1]);

                  // Draw circular arc centered at the original vertex
                  // The arc connects the two offset edges
                  const angle1 = Math.atan2(perp1[1], perp1[0]);
                  const angle2 = Math.atan2(perp2[1], perp2[0]);

                  // Determine arc direction (should go around the outside)
                  const cross = perp1[0] * perp2[1] - perp1[1] * perp2[0];
                  let startAngle = angle1;
                  let endAngle = angle2;

                  if (cross < 0) {
                    // Arc goes counter-clockwise
                    if (endAngle < startAngle) endAngle += 2 * Math.PI;
                  } else {
                    // Arc goes clockwise
                    if (endAngle > startAngle) endAngle -= 2 * Math.PI;
                  }

                  context.arc(
                    current[0],
                    current[1],
                    radius,
                    startAngle,
                    endAngle,
                    cross < 0,
                  );
                }

                context.closePath();
                context.fillStyle = fillColor;
                context.fill();
                context.strokeStyle = strokeColor;
                context.lineWidth = 1;
                context.stroke();
              }
            }
          } else if (viewMode === "oriented-rect-roundpoly2") {
            // Adaptive rounding with Para+ polygons for 3+ nodes (Polygon2 - copy of Polygon)
            const nodeRadius = 10;
            const padding = 5;
            const bufferDistance = nodeRadius + padding;

            if (nodes.length === 1) {
              // Circle for 1 node
              const centerX = nodes[0].x;
              const centerY = nodes[0].y;
              const radius = bufferDistance;

              context.beginPath();
              context.arc(centerX, centerY, radius, 0, 2 * Math.PI);
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();
              return;
            } else if (nodes.length === 2) {
              // Capsule for 2 nodes
              const p1 = nodes[0];
              const p2 = nodes[1];
              const centerX = (p1.x + p2.x) / 2;
              const centerY = (p1.y + p2.y) / 2;
              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const dist = Math.sqrt(dx * dx + dy * dy);
              const width = dist + bufferDistance * 2;
              const height = bufferDistance * 2;
              const angle = Math.atan2(dy, dx);
              const adaptiveCornerRadius = height / 2;

              context.save();
              context.translate(centerX, centerY);
              context.rotate(angle);

              context.beginPath();
              context.roundRect(
                -width / 2,
                -height / 2,
                width,
                height,
                adaptiveCornerRadius,
              );
              context.fillStyle = fillColor;
              context.fill();
              context.strokeStyle = strokeColor;
              context.lineWidth = 1;
              context.stroke();

              context.restore();
            } else {
              // 3+ nodes: Minkowski sum with circle for proper rounded corners
              const points: [number, number][] = nodes.map((n) => [n.x, n.y]);
              const hull = d3.polygonHull(points);

              if (hull && hull.length >= 3) {
                // Store hull for clipping
                groupHulls.set(uniqueKey, hull);
                const offset = bufferDistance;
                const radius = bufferDistance;

                // Helper to normalize vector
                const normalize = (v: [number, number]): [number, number] => {
                  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
                  return [v[0] / len, v[1] / len];
                };

                // Helper to get perpendicular (rotated 90 degrees counter-clockwise)
                const perpendicular = (
                  v: [number, number],
                ): [number, number] => {
                  return [-v[1], v[0]];
                };

                context.beginPath();

                // Process each vertex of the hull
                for (let i = 0; i < hull.length; i++) {
                  const current = hull[i];
                  const prev = hull[(i - 1 + hull.length) % hull.length];
                  const next = hull[(i + 1) % hull.length];

                  // Edge vectors (pointing away from current)
                  const edge1 = [
                    prev[0] - current[0],
                    prev[1] - current[1],
                  ] as [number, number];
                  const edge2 = [
                    next[0] - current[0],
                    next[1] - current[1],
                  ] as [number, number];

                  // Normalize edge vectors
                  const norm1 = normalize(edge1);
                  const norm2 = normalize(edge2);

                  // Outward perpendicular normals
                  const perp1 = perpendicular(norm1);
                  const perp2 = perpendicular(norm2);

                  // Check if normals point outward (away from polygon center)
                  const centroid: [number, number] = [
                    hull.reduce((sum, p) => sum + p[0], 0) / hull.length,
                    hull.reduce((sum, p) => sum + p[1], 0) / hull.length,
                  ];
                  const toCenter: [number, number] = [
                    centroid[0] - current[0],
                    centroid[1] - current[1],
                  ];

                  if (perp1[0] * toCenter[0] + perp1[1] * toCenter[1] > 0) {
                    perp1[0] = -perp1[0];
                    perp1[1] = -perp1[1];
                  }
                  if (perp2[0] * toCenter[0] + perp2[1] * toCenter[1] > 0) {
                    perp2[0] = -perp2[0];
                    perp2[1] = -perp2[1];
                  }

                  // Compute offset edge lines
                  const offsetEdge1_p1 = [
                    prev[0] + perp1[0] * offset,
                    prev[1] + perp1[1] * offset,
                  ] as [number, number];
                  const offsetEdge1_p2 = [
                    current[0] + perp1[0] * offset,
                    current[1] + perp1[1] * offset,
                  ] as [number, number];

                  if (i === 0) {
                    // Start at the first offset edge point
                    context.moveTo(offsetEdge1_p1[0], offsetEdge1_p1[1]);
                  }

                  // Draw line to the start of the arc (along offset edge 1)
                  context.lineTo(offsetEdge1_p2[0], offsetEdge1_p2[1]);

                  // Draw circular arc centered at the original vertex
                  // The arc connects the two offset edges
                  const angle1 = Math.atan2(perp1[1], perp1[0]);
                  const angle2 = Math.atan2(perp2[1], perp2[0]);

                  // Determine arc direction (should go around the outside)
                  const cross = perp1[0] * perp2[1] - perp1[1] * perp2[0];
                  let startAngle = angle1;
                  let endAngle = angle2;

                  if (cross < 0) {
                    // Arc goes counter-clockwise
                    if (endAngle < startAngle) endAngle += 2 * Math.PI;
                  } else {
                    // Arc goes clockwise
                    if (endAngle > startAngle) endAngle -= 2 * Math.PI;
                  }

                  context.arc(
                    current[0],
                    current[1],
                    radius,
                    startAngle,
                    endAngle,
                    cross < 0,
                  );
                }

                context.closePath();
                context.fillStyle = fillColor;
                context.fill();
                context.strokeStyle = strokeColor;
                context.lineWidth = 1;
                context.stroke();
              }
            }
          } else if (viewMode === "circles") {
            // Circle enclosure for circles mode
            if (nodes.length < 1) return;

            // Calculate centroid
            const sumX = nodes.reduce((sum, n) => sum + n.x, 0);
            const sumY = nodes.reduce((sum, n) => sum + n.y, 0);
            const centerX = sumX / nodes.length;
            const centerY = sumY / nodes.length;

            // Calculate max distance from centroid
            const maxDistance = Math.max(
              ...nodes.map((n) =>
                Math.sqrt((n.x - centerX) ** 2 + (n.y - centerY) ** 2),
              ),
            );

            // Add padding
            const circlePadding = 15;
            const radius = maxDistance + circlePadding;

            context.beginPath();
            context.arc(centerX, centerY, radius, 0, 2 * Math.PI);
            context.fillStyle = fillColor;
            context.fill();
            context.strokeStyle = strokeColor;
            context.lineWidth = 1;
            context.stroke();

            // Store hull for clipping (convert circle to polygon)
            const circleHull: [number, number][] = [];
            const segments = 32;
            for (let i = 0; i < segments; i++) {
              const theta = (i / segments) * 2 * Math.PI;
              circleHull.push([
                centerX + radius * Math.cos(theta),
                centerY + radius * Math.sin(theta),
              ]);
            }
            groupHulls.set(uniqueKey, circleHull);
          } else if (viewMode === "boxes" || viewMode === "poly-blocks") {
            // Bounding box with rounded corners for boxes mode
            const padding = 15;
            let minX: number;
            let minY: number;
            let maxX: number;
            let maxY: number;

            if (nodes.length > 0) {
              minX = Math.min(...nodes.map((n) => n.x)) - padding;
              maxX = Math.max(...nodes.map((n) => n.x)) + padding;
              minY = Math.min(...nodes.map((n) => n.y)) - padding;
              maxY = Math.max(...nodes.map((n) => n.y)) + padding;
            } else {
              // Empty module: use its treemap cell as the block geometry
              const rect = polyBlocksRectsRef.current.rects.get(uniqueKey);
              if (!rect) return;
              minX = rect.x0;
              minY = rect.y0;
              maxX = rect.x1;
              maxY = rect.y1;
            }
            const width = maxX - minX;
            const height = maxY - minY;
            const radius = 8;

            context.beginPath();
            context.roundRect(minX, minY, width, height, radius);
            context.fillStyle = fillColor;
            context.fill();
            context.strokeStyle = strokeColor;
            context.lineWidth = 1;
            context.stroke();

            // Store hull for clipping (convert rect to polygon)
            const boxHull: [number, number][] = [
              [minX, minY],
              [maxX, minY],
              [maxX, maxY],
              [minX, maxY],
            ];
            groupHulls.set(uniqueKey, boxHull);
          }
        });

        // Draw module name just above each group's shape
        groupHulls.forEach((hull, key) => {
          const xs = hull.map((p) => p[0]);
          const ys = hull.map((p) => p[1]);
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
          const top = Math.min(...ys);
          const folder = key.includes("/")
            ? key.slice(0, key.lastIndexOf("/"))
            : "root";
          const folderColor = colorScale(folder) as string;

          context.font =
            '10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          context.fillStyle = folderColor;
          context.textAlign = "center";
          context.textBaseline = "bottom";
          context.fillText(key, cx, top - 6);
          context.textAlign = "left";
          context.textBaseline = "alphabetic";
        });
      }

      // Pre-build node id map for O(1) lookups
      const nodeById = new Map<string, any>();
      filteredNodes.forEach((n: any) => nodeById.set(n.id, n));

      // Pre-compute hovered edge id set to avoid .some() closures per edge
      const hoveredEdgeIds = new Set<string>();
      hoveredEdgesRef.current.forEach((e: any) => {
        if (e) {
          if (e.id) hoveredEdgeIds.add(e.id);
          if (e.source?.id) hoveredEdgeIds.add(e.source.id);
        }
      });

      // Draw edges
      // One device pixel: canvas strokes at 1 physical pixel use a much
      // cheaper raster path than 2 CSS pixels (which is 4 device pixels at
      // DPR 2), and thin edges read better on dense graphs.
      const edgeLineWidth =
        1 / (dprRef.current * transformRef.current.k);
      // Dense graphs repaint the edge layer for every wheel frame or drag
      // move, which is the difference between ~30 fps and ~60 fps in
      // WebKitGTK. Zoom detail returns 160 ms after the last wheel event;
      // drag detail returns on mouseup.
      const pixiEdgeMode =
        pixiReadyRef.current && webglEdgesRef.current;
      const denseGraph = filteredEdges.length > 1500;
      const drawEdges =
        (pixiEdgeMode && !(dragActive && denseGraph)) ||
        !(wheelActive || dragActive) ||
        !denseGraph;
      const geometryChanged =
        lastEdgeBuildVersionRef.current !== geometryVersionRef.current;
      // On camera-only changes (zoom) the cached WebGL geometry is reused.
      const buildEdges =
        drawEdges && (!pixiEdgeMode || geometryChanged);
      const hoveredNodes = hoveredNodeRef.current;
      const hoveredNodeId = Array.isArray(hoveredNodes)
        ? hoveredNodes[0]?.id
        : hoveredNodes?.id;
      const selectedNodeId = selectedNodeRef.current;

      // Helper to get file key for a node (matching grouping key format)
      const getFileKey = (node: any) => {
        const f = node?.data?.folder || "";
        const file = node?.data?.file || "";
        return f ? `${f}/${file}` : file;
      };

      // File-level hover/selection for grouping mode
      const hoveredFileKey = hoveredNodeId
        ? getFileKey(nodeById.get(hoveredNodeId))
        : null;
      const selectedFileKey = selectedNodeId
        ? getFileKey(nodeById.get(selectedNodeId))
        : null;

      // Check if we're in a grouping mode
      const isGroupingMode =
        viewMode === "circles" ||
        viewMode === "boxes" ||
        viewMode === "para-fillet" ||
        viewMode === "para-bezier" ||
        viewMode === "para-subdiv" ||
        viewMode === "expand-poly" ||
        viewMode === "circle-poly" ||
        viewMode === "ellipse-wrap" ||
        viewMode === "oriented-rect" ||
        viewMode === "oriented-rect-rounded" ||
        viewMode === "oriented-rect-roundpoly" ||
        viewMode === "oriented-rect-roundpoly2" ||
        viewMode === "poly-solid" ||
        viewMode === "poly-blocks";

      if (!buildEdges && pixiEdgeMode) {
        if (dragActive) {
          // Dense node/group drag: hide the edge layer instead of rebuilding
          // all of its geometry on every pointer move.
          syncPixiEdges([], null, viewMode);
        } else {
          // Camera-only zoom: only move the cached geometry.
          syncPixiCamera();
        }
      }
      if (buildEdges) {
      if (isGroupingMode) {
        // Group edges by file-to-file connections for namespace imports
        const fileToNodes = new Map<string, any[]>();
        filteredNodes.forEach((node: any) => {
          const file = node.data.file;
          const folder = node.data.folder || "";
          const uniqueKey = folder ? `${folder}/${file}` : file;
          if (!fileToNodes.has(uniqueKey)) {
            fileToNodes.set(uniqueKey, []);
          }
          fileToNodes.get(uniqueKey)!.push(node);
        });

        // Calculate centers for each file
        const fileCentroids = new Map<string, { x: number; y: number }>();
        fileToNodes.forEach((nodes, file) => {
          if (viewMode === "poly-blocks") {
            const xs = nodes.map((n: any) => n.x);
            const ys = nodes.map((n: any) => n.y);
            fileCentroids.set(file, {
              x: (Math.min(...xs) + Math.max(...xs)) / 2,
              y: (Math.min(...ys) + Math.max(...ys)) / 2,
            });
          } else {
            const sumX = nodes.reduce((sum, n) => sum + n.x, 0);
            const sumY = nodes.reduce((sum, n) => sum + n.y, 0);
            fileCentroids.set(file, {
              x: sumX / nodes.length,
              y: sumY / nodes.length,
            });
          }
        });

        // Module centroid: from member nodes, or from the block rect for empty modules
        const getModuleCentroid = (fileKey: string): { x: number; y: number } | undefined => {
          const centroid = fileCentroids.get(fileKey);
          if (centroid) return centroid;
          const rect = polyBlocksRectsRef.current.rects.get(fileKey);
          if (rect) {
            return {
              x: (rect.x0 + rect.x1) / 2,
              y: (rect.y0 + rect.y1) / 2,
            };
          }
          return undefined;
        };

        // Segments shared between pass-through connections are stroked only once
        const strokedSegments = new Set<string>();


        // Batch segments by paint style and flush once per style. This turns
        // thousands of individual stroke() calls into a few dozen.
        const segmentBuckets = new Map<
          string,
          {
            color: string;
            width: number;
            alpha: number;
            dashed: boolean;
            points: number[];
          }
        >();

        const queueSegment = (
          p1: { x: number; y: number },
          p2: { x: number; y: number },
          color: string,
          width: number,
          alpha: number,
          dashed: boolean = false,
        ) => {
          if (!segmentInView(p1, p2)) return;

          const key = `${p1.x},${p1.y}->${p2.x},${p2.y}${dashed ? "|dashed" : ""}`;
          if (strokedSegments.has(key)) return;
          strokedSegments.add(key);

          const styleKey = `${color}|${width}|${alpha}|${dashed ? 1 : 0}`;
          let bucket = segmentBuckets.get(styleKey);
          if (!bucket) {
            bucket = { color, width, alpha, dashed, points: [] };
            segmentBuckets.set(styleKey, bucket);
          }
          bucket.points.push(p1.x, p1.y, p2.x, p2.y);
        };

        const flushSegments = () => {
          if (
            pixiReadyRef.current &&
            webglEdgesRef.current &&
            viewMode === "poly-blocks"
          ) {
            return;
          }
          segmentBuckets.forEach((bucket) => {
            const points = bucket.points;
            if (points.length === 0) return;
            context.beginPath();
            for (let i = 0; i < points.length; i += 4) {
              context.moveTo(points[i], points[i + 1]);
              context.lineTo(points[i + 2], points[i + 3]);
            }
            context.setLineDash(bucket.dashed ? [4, 4] : []);
            context.strokeStyle = bucket.color;
            context.lineWidth = bucket.width;
            context.globalAlpha = bucket.alpha;
            context.stroke();
          });
          context.setLineDash([]);
          context.globalAlpha = 1;
        };

        // Resolve edge source/target from string IDs to node objects
        const nodeMap = new Map<string, any>();
        filteredNodes.forEach((node: any) => nodeMap.set(node.id, node));

        const resolvedEdges = filteredEdges
          .map((edge: any) => {
            let source =
              typeof edge.source === "string"
                ? nodeMap.get(edge.source)
                : edge.source;
            // Module-level source: anchor at the source file (empty module)
            if (!source && edge.moduleSource) {
              const parts = edge.source.split("/");
              const file = parts.pop() || "";
              const folder = parts.join("/");
              source = { id: edge.source, data: { file, folder }, x: 0, y: 0 };
            }
            const target =
              typeof edge.target === "string"
                ? nodeMap.get(edge.target)
                : edge.target;
            return { ...edge, source, target };
          })
          .filter((edge: any) => edge.source && edge.target);

        // Separate edge types for polygon view:
        // - Wildcard imports: source file centroid -> target file centroid
        // - Named imports: source file centroid -> target symbol node
        // - Symbol-level dynamic imports: source symbol node -> target file centroid
        const fileConnections = new Map<
          string,
          Map<string, { count: number; types: Set<string>; via: Set<string> }>
        >();
        const namedImportEdges: any[] = []; // source file -> target symbol
        const symbolLevelEdges: any[] = []; // source symbol -> target file
        const processedEdges = new Set<string>();

        resolvedEdges.forEach((edge: any) => {
          // Skip intra-file edges in grouping modes
          const sourceFolder = edge.source.data.folder || "";
          const targetFolder = edge.target.data.folder || "";
          const sourceKey = sourceFolder
            ? `${sourceFolder}/${edge.source.data.file}`
            : edge.source.data.file;
          const targetKey = targetFolder
            ? `${targetFolder}/${edge.target.data.file}`
            : edge.target.data.file;

          if (sourceKey === targetKey) {
            return;
          }

          // Symbol-level: dynamic imports from specific functions
          if (edge.sourceSymbolType === "function") {
            symbolLevelEdges.push(edge);
            processedEdges.add(edge.id);
          }
          // Named imports: source file -> target symbol (not wildcard, not symbol-level)
          else if (
            edge.type === "import" ||
            edge.type === "type" ||
            edge.type === "re-export"
          ) {
            namedImportEdges.push(edge);
            processedEdges.add(edge.id);
          }
          // Wildcard and module-level: aggregate by file-to-file
          else {
            if (!fileConnections.has(sourceKey)) {
              fileConnections.set(sourceKey, new Map());
            }
            const targetMap = fileConnections.get(sourceKey)!;
            if (!targetMap.has(targetKey)) {
              targetMap.set(targetKey, {
                count: 0,
                types: new Set(),
                via: new Set(),
              });
            }
            const connection = targetMap.get(targetKey)!;
            connection.count++;
            connection.types.add(edge.type);
            if (edge.via && edge.via.length > 0) {
              edge.via.forEach((b: string) => connection.via.add(b));
            }
            processedEdges.add(edge.id);
          }
        });

        // Build file-level edge lines for hover detection in grouping mode
        const fileEdgeLines: {
          key: string;
          sx: number;
          sy: number;
          tx: number;
          ty: number;
          label: string;
          sourceKey: string;
          color: string;
          width: number;
          dashed: boolean;
        }[] = [];

        // Draw single edges for file-to-file connections between file centroids
        fileConnections.forEach((targetMap, sourceFile) => {
          const sourceCentroid = getModuleCentroid(sourceFile);
          if (!sourceCentroid) return;

          // Get folder color for the source file
          const sourcePathParts = sourceFile.split("/");
          const sourceFolder = sourcePathParts.slice(0, -1).join("/") || "root";
          const sourceColor = colorScale(sourceFolder) as string;

          // Convert hex to rgba
          const hexToRgba = (hex: string, alpha: number): string => {
            const r = parseInt(hex.slice(1, 3), 16);
            const g = parseInt(hex.slice(3, 5), 16);
            const b = parseInt(hex.slice(5, 7), 16);
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
          };
          const edgeColor = hexToRgba(sourceColor, 1);

          targetMap.forEach((connection, targetFile) => {
            const targetCentroid = getModuleCentroid(targetFile);
            if (!targetCentroid) return;

            const edgeKey = `${sourceFile}||${targetFile}`;
            const label = connection.types.has("wildcard")
              ? "namespace import"
              : connection.types.has("dynamic")
                ? "dynamic import"
                : Array.from(connection.types).join(", ");

            // Route through intermediate barrels (re-export pass-through)
            const points: { x: number; y: number }[] = [
              { x: sourceCentroid.x, y: sourceCentroid.y },
            ];
            Array.from(connection.via).forEach((barrel) => {
              const barrelCentroid = getModuleCentroid(barrel);
              if (barrelCentroid) points.push(barrelCentroid);
            });
            points.push({ x: targetCentroid.x, y: targetCentroid.y });

            const isHoveredFile =
              hoveredFileKey && sourceFile === hoveredFileKey;
            const isSelectedFile =
              selectedFileKey && sourceFile === selectedFileKey;
            const isEdgeHovered = hoveredEdgeIds.has(edgeKey);

            // Use line width based on edge count (min 2, max 8)
            const lineWidth = Math.min(
              8,
              Math.max(2, Math.log2(connection.count) + 2),
            );
            const isWildcard = connection.types.has("wildcard");

            // Register each segment for hover detection (same key) and stroke,
            // deduplicating segments shared between pass-through connections
            for (let i = 0; i < points.length - 1; i++) {
              fileEdgeLines.push({
                key: edgeKey,
                sx: points[i].x,
                sy: points[i].y,
                tx: points[i + 1].x,
                ty: points[i + 1].y,
                label: i === 0 ? label : "",
                sourceKey: sourceFile,
                color: edgeColor,
                width: isWildcard ? 5 : lineWidth,
                dashed: false,
              });
              queueSegment(
                points[i],
                points[i + 1],
                edgeColor,
                isWildcard ? 5 : lineWidth,
                isHoveredFile || isSelectedFile || isEdgeHovered ? 1 : edgeOpacity,
              );
            }
          });
        });

        // Deduplicate named import edges: same source file → same target symbol = one line
        const seenNamedEdges = new Set<string>();
        const dedupedNamedEdges = namedImportEdges.filter((edge: any) => {
          const sourceFolder = edge.source.data.folder || "";
          const sourceKey = sourceFolder
            ? `${sourceFolder}/${edge.source.data.file}`
            : edge.source.data.file;
          const key = `${sourceKey}->${edge.target.id}`;
          if (seenNamedEdges.has(key)) return false;
          seenNamedEdges.add(key);
          return true;
        });

        // Draw named import edges from source file centroid to target symbol node
        dedupedNamedEdges.forEach((edge: any) => {
          const sourceFolder = edge.source.data.folder || "";
          const sourceKey = sourceFolder
            ? `${sourceFolder}/${edge.source.data.file}`
            : edge.source.data.file;
          const sourceCentroid = getModuleCentroid(sourceKey);

          if (!sourceCentroid) return;

          const offset = 12;

          // Route through intermediate barrels (re-export pass-through)
          const points: { x: number; y: number }[] = [
            { x: sourceCentroid.x, y: sourceCentroid.y },
          ];
          (edge.via || []).forEach((barrel: string) => {
            const barrelCentroid = getModuleCentroid(barrel);
            if (barrelCentroid) points.push(barrelCentroid);
          });
          points.push({ x: edge.target.x, y: edge.target.y });

          // Shorten the last segment so the line stops before the target symbol
          if (points.length >= 2) {
            const last = points[points.length - 1];
            const prev = points[points.length - 2];
            const segDx = last.x - prev.x;
            const segDy = last.y - prev.y;
            const segDist = Math.sqrt(segDx * segDx + segDy * segDy);
            if (segDist > 0) {
              last.x = prev.x + (segDx / segDist) * Math.max(0, segDist - offset);
              last.y = prev.y + (segDy / segDist) * Math.max(0, segDist - offset);
            }
          }

          const namedKey = `named:${sourceKey}->${edge.target.id}`;
          const namedColor = colorScale(
            folderMap.get(edge.source.id) ||
              (sourceKey.includes("/")
                ? sourceKey.slice(0, sourceKey.lastIndexOf("/"))
                : "root"),
          ) as string;
          const isTypeOnly = edge.type === "type";
          const isOutgoingFromHovered =
            hoveredFileKey && sourceKey === hoveredFileKey;
          const isOutgoingFromSelected =
            selectedFileKey && sourceKey === selectedFileKey;
          const isEdgeHovered = hoveredEdgeIds.has(namedKey);
          const namedAlpha =
            isOutgoingFromHovered || isOutgoingFromSelected || isEdgeHovered
              ? 1
              : edgeOpacity;
          for (let i = 0; i < points.length - 1; i++) {
            fileEdgeLines.push({
              key: namedKey,
              sx: points[i].x,
              sy: points[i].y,
              tx: points[i + 1].x,
              ty: points[i + 1].y,
              label: i === 0 ? edge.label : "",
              sourceKey,
              color: namedColor,
              width: edgeLineWidth,
              dashed: isTypeOnly,
            });
            queueSegment(
              points[i],
              points[i + 1],
              namedColor,
              edgeLineWidth,
              namedAlpha,
              isTypeOnly,
            );
          }
        });

        // Draw symbol-level edges from specific symbol nodes to target file centroids
        symbolLevelEdges.forEach((edge: any) => {
          const targetFolder = edge.target.data.folder || "";
          const targetKey = targetFolder
            ? `${targetFolder}/${edge.target.data.file}`
            : edge.target.data.file;
          const targetCentroid = fileCentroids.get(targetKey);

          if (!targetCentroid) return;

          const dx = targetCentroid.x - edge.source.x;
          const dy = targetCentroid.y - edge.source.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          const offset = 12;

          let targetX = targetCentroid.x;
          let targetY = targetCentroid.y;

          if (distance > 0) {
            targetX = edge.source.x + (dx / distance) * (distance - offset);
            targetY = edge.source.y + (dy / distance) * (distance - offset);
          }

          const symbolKey = `symbol:${edge.source.id}->${targetKey}`;
          const sourceFolder = edge.source.data.folder || "";
          const sourceKey = sourceFolder
            ? `${sourceFolder}/${edge.source.data.file}`
            : edge.source.data.file;
          const symbolColor = colorScale(
            folderMap.get(edge.source.id) || "root",
          ) as string;
          fileEdgeLines.push({
            key: symbolKey,
            sx: edge.source.x,
            sy: edge.source.y,
            tx: targetX,
            ty: targetY,
            label: edge.label,
            sourceKey,
            color: symbolColor,
            width: edgeLineWidth,
            dashed: false,
          });
          const isOutgoingFromHovered =
            hoveredNodeId && edge.source.id === hoveredNodeId;
          const isOutgoingFromSelected =
            selectedNodeId && edge.source.id === selectedNodeId;
          const isEdgeHovered = hoveredEdgeIds.has(symbolKey);
          queueSegment(
            { x: edge.source.x, y: edge.source.y },
            { x: targetX, y: targetY },
            colorScale(folderMap.get(edge.source.id) || "root") as string,
            edgeLineWidth,
            isOutgoingFromHovered || isOutgoingFromSelected || isEdgeHovered
              ? 1
              : edgeOpacity,
          );
        });

        flushSegments();

        fileLevelEdgesRef.current = fileEdgeLines;
        syncPixiEdges(fileEdgeLines, selectedFileKey, viewMode);

        // Draw edge labels for hovered file-level edges
        fileEdgeLines.forEach((flEdge) => {
          if (flEdge.label && hoveredEdgeIds.has(flEdge.key)) {
            const midX = (flEdge.sx + flEdge.tx) / 2;
            const midY = (flEdge.sy + flEdge.ty) / 2;

            context.font =
              '10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
            const textWidth = context.measureText(flEdge.label).width;
            const padding = 6;
            const rectWidth = textWidth + padding * 2;
            const rectHeight = 20;
            const rectX = midX - rectWidth / 2;
            const rectY = midY - rectHeight / 2;

            context.fillStyle = "rgba(9, 9, 11, 0.5)";
            context.beginPath();
            context.roundRect(rectX, rectY, rectWidth, rectHeight, 4);
            context.fill();

            context.fillStyle = "#fafafa";
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText(flEdge.label, midX, midY);
          }
        });

        // Clip edges inside groups using destination-out compositing
        // Only apply clipping for Polygon2 (oriented-rect-roundpoly2), not for Polygon
        if (groupHulls.size > 0 && viewMode === "oriented-rect-roundpoly2") {
          context.save();
          context.globalCompositeOperation = "destination-out";

          groupHulls.forEach((hull) => {
            context.beginPath();
            hull.forEach((point, i) => {
              if (i === 0) context.moveTo(point[0], point[1]);
              else context.lineTo(point[0], point[1]);
            });
            context.closePath();
            context.fill();
          });

          context.restore();
        }
      } else {
        // Edges mode: draw all individual edges
        filteredEdges.forEach((edge: any) => {
          const dx = edge.target.x - edge.source.x;
          const dy = edge.target.y - edge.source.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          const offset = 12;

          let targetX = edge.target.x;
          let targetY = edge.target.y;

          if (distance > 0) {
            targetX = edge.source.x + (dx / distance) * (distance - offset);
            targetY = edge.source.y + (dy / distance) * (distance - offset);
          }

          context.beginPath();
          context.moveTo(edge.source.x, edge.source.y);
          context.lineTo(targetX, targetY);
          context.strokeStyle = colorScale(
            folderMap.get(edge.source.id) || "root",
          ) as string;
          context.lineWidth = edgeLineWidth;
          const isOutgoingFromHovered =
            hoveredNodeId && edge.source.id === hoveredNodeId;
          const isOutgoingFromSelected =
            selectedNodeId && edge.source.id === selectedNodeId;
          const isHoveredEdge = hoveredEdgeIds.has(edge.id);
          context.globalAlpha =
            isOutgoingFromHovered || isOutgoingFromSelected || isHoveredEdge
              ? 1
              : edgeOpacity;
          context.stroke();
          context.globalAlpha = 1;
        });
      }
      } else if (!pixiEdgeMode) {
        // Canvas2D gesture LOD: the cached WebGL geometry does not exist.
        fileLevelEdgesRef.current = [];
      }
      if (buildEdges) {
        lastEdgeBuildVersionRef.current = geometryVersionRef.current;
      }
      if (pixiReadyRef.current && viewMode !== "poly-blocks") {
        syncPixiEdges([], null, viewMode);
      }

      // Draw collision and group bounding circles in polygon view
      if (viewMode !== "edges" && viewMode !== "poly-blocks") {
        filteredNodes.forEach((node: any) => {
          context.beginPath();
          context.arc(node.x, node.y, 15, 0, 2 * Math.PI);
          context.strokeStyle = "rgba(255, 0, 0, 0.4)";
          context.lineWidth = 1;
          context.stroke();
        });
      }

      // Draw nodes
      filteredNodes.forEach((node: any) => {
        const isSelected = node.id === selectedNodeRef.current;
        const hoveredNodes = hoveredNodeRef.current;
        const isHovered = Array.isArray(hoveredNodes)
          ? hoveredNodes.some((n: any) => n.id === node.id)
          : hoveredNodes?.id === node.id;
          const isEdgeSource = hoveredEdgeIds.has(node.id);
        const hasUnknownDynamicImport = node.data.hasUnknownDynamicImport;

        context.beginPath();
        context.arc(node.x, node.y, isSelected ? 7 : 5, 0, 2 * Math.PI);
        context.fillStyle = colorScale(
          folderMap.get(node.id) || "root",
        ) as string;
        context.fill();

        // Use orange border for nodes with unknown dynamic imports
        if (hasUnknownDynamicImport && !isSelected) {
          context.strokeStyle = "#f97316"; // orange-500
          context.lineWidth = 2;
        } else {
          context.strokeStyle = isSelected ? "#ffffff" : "#171717";
          context.lineWidth = isSelected ? 2.5 : 1.5;
        }
        context.stroke();

        // Draw hover overlay (50% opacity neutral-50) on top of border
        if ((isHovered || isEdgeSource) && !isSelected) {
          context.beginPath();
          context.arc(node.x, node.y, 8, 0, 2 * Math.PI);
          context.fillStyle = "rgba(250, 250, 250, 0.5)";
          context.fill();
        }

        // Draw warning indicator for unknown dynamic imports
        if (hasUnknownDynamicImport) {
          context.beginPath();
          context.arc(node.x + 4, node.y - 4, 3, 0, 2 * Math.PI);
          context.fillStyle = "#f97316";
          context.fill();
        }
        // Debug: draw force vectors
        const debugForces: { key: string; vx: number; vy: number; color: string }[] = [
          { key: "edgePush", vx: node._debug?.edgePush?.[0] || 0, vy: node._debug?.edgePush?.[1] || 0, color: "rgba(0, 200, 0, 0.9)" },
          { key: "groupPush", vx: node._debug?.groupPush?.[0] || 0, vy: node._debug?.groupPush?.[1] || 0, color: "rgba(0, 100, 255, 0.9)" },
          { key: "crossFile", vx: node._debug?.crossFile?.[0] || 0, vy: node._debug?.crossFile?.[1] || 0, color: "rgba(255, 150, 0, 0.9)" },
        ];
        for (const f of debugForces) {
          const len = Math.sqrt(f.vx * f.vx + f.vy * f.vy);
          if (len > 0.01) {
            const scale = 100;
            const drawLen = Math.min(len * scale, 40);
            const nx = f.vx / len, ny = f.vy / len;
            context.beginPath();
            context.moveTo(node.x, node.y);
            context.lineTo(node.x + nx * drawLen, node.y + ny * drawLen);
            context.strokeStyle = f.color;
            context.lineWidth = 1.5;
            context.stroke();
            const tipX = node.x + nx * drawLen, tipY = node.y + ny * drawLen;
            const angle = Math.atan2(ny, nx);
            context.beginPath();
            context.moveTo(tipX, tipY);
            context.lineTo(tipX - 5 * Math.cos(angle - 0.4), tipY - 5 * Math.sin(angle - 0.4));
            context.moveTo(tipX, tipY);
            context.lineTo(tipX - 5 * Math.cos(angle + 0.4), tipY - 5 * Math.sin(angle + 0.4));
            context.stroke();
          }
        }
      });

      // Draw edge labels (on top of everything)
      filteredEdges.forEach((edge: any) => {
        if (edge.label && hoveredEdgeIds.has(edge.id)) {
          const dx = edge.target.x - edge.source.x;
          const dy = edge.target.y - edge.source.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          const offset = 12;

          let targetX = edge.target.x;
          let targetY = edge.target.y;

          if (distance > 0) {
            targetX = edge.source.x + (dx / distance) * (distance - offset);
            targetY = edge.source.y + (dy / distance) * (distance - offset);
          }

          const midX = (edge.source.x + targetX) / 2;
          const midY = (edge.source.y + targetY) / 2;

          // Measure text
          context.font =
            '10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          const textWidth = context.measureText(edge.label).width;
          const padding = 6;
          const rectWidth = textWidth + padding * 2;
          const rectHeight = 20;
          const rectX = midX - rectWidth / 2;
          const rectY = midY - rectHeight / 2;

          // Draw rounded rectangle background
          context.fillStyle = "rgba(9, 9, 11, 0.5)";
          context.beginPath();
          context.roundRect(rectX, rectY, rectWidth, rectHeight, 4);
          context.fill();

          // Draw text
          context.fillStyle = "#fafafa";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(edge.label, midX, midY);
        }
      });

      // Draw selected label (always shows if node is selected)
      if (selectedNodeRef.current) {
        const selectedNode = filteredNodes.find(
          (n: any) => n.id === selectedNodeRef.current,
        );
        if (selectedNode) {
          const lastDotIndex = selectedNode.id.lastIndexOf(".");
          const symbolPart = selectedNode.id.substring(lastDotIndex + 1);

          // Measure symbol part with bold font
          context.font =
            'bold 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          const symbolWidth = context.measureText(symbolPart).width;

          const totalWidth = symbolWidth;
          const startX = selectedNode.x - totalWidth / 2;
          const padding = 6;
          const rectWidth = totalWidth + padding * 2;
          const rectHeight = 20;
          const rectX = startX - padding;
          const rectY = selectedNode.y - 12 - rectHeight;
          const textY = rectY + rectHeight / 2 + 3; // Center text vertically with slight offset for baseline

          // Draw rounded rectangle background (zinc-950 transparent)
          context.fillStyle = "rgba(9, 9, 11, 0.5)";
          context.beginPath();
          context.roundRect(rectX, rectY, rectWidth, rectHeight, 4);
          context.fill();

          // Draw symbol (bold, white)
          context.font =
            'bold 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          context.fillStyle = "#fafafa"; // neutral-50
          context.fillText(symbolPart, startX, textY);
        }
      }

      // Draw hover label (shows if hovering directly on canvas and different from selected)
      if (
        hoveredNodeRef.current &&
        !Array.isArray(hoveredNodeRef.current) &&
        hoveredNodeRef.current.id !== selectedNodeRef.current &&
        !hoverFromTreeRef.current
      ) {
        const lastDotIndex = hoveredNodeRef.current.id.lastIndexOf(".");
        const symbolPart = hoveredNodeRef.current.id.substring(
          lastDotIndex + 1,
        );

        // Measure symbol part with bold font
        context.font =
          'bold 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const symbolWidth = context.measureText(symbolPart).width;

        const totalWidth = symbolWidth;
        const startX = hoveredNodeRef.current.x - totalWidth / 2;
        const padding = 6;
        const rectWidth = totalWidth + padding * 2;
        const rectHeight = 20;
        const rectX = startX - padding;
        const rectY = hoveredNodeRef.current.y - 10 - rectHeight;
        const textY = rectY + rectHeight / 2 + 3; // Center text vertically with slight offset for baseline

        // Draw rounded rectangle background (zinc-950 transparent)
        context.fillStyle = "rgba(9, 9, 11, 0.5)";
        context.beginPath();
        context.roundRect(rectX, rectY, rectWidth, rectHeight, 4);
        context.fill();

        // Draw symbol (bold, white)
        context.font =
          'bold 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        context.fillStyle = "#fafafa"; // neutral-50
        context.fillText(symbolPart, startX, textY);
      }

      context.restore();
      hoveredNodeRef.current = savedHoveredNode;
      hoveredEdgesRef.current = savedHoveredEdges;
    }

    function draw() {
      drawBase();
      drawOverlay();
      lastDrawAt = performance.now();
    }

    function drawOverlay() {
      if (!overlayContext || !overlay) return;
      if (wheelActive || dragActive) return;

      const hoveredNode = hoveredNodeRef.current;
      const hoveredEdges = hoveredEdgesRef.current;
      if (!hoveredNode && hoveredEdges.length === 0) {
        clearOverlay();
        return;
      }

      const dpr = dprRef.current;
      overlay.style.display = "block";
      overlayContext.setTransform(1, 0, 0, 1, 0, 0);
      overlayContext.clearRect(0, 0, overlay.width, overlay.height);

      overlayContext.save();
      overlayContext.setTransform(dpr, 0, 0, dpr, 0, 0);
      overlayContext.translate(
        transformRef.current.x,
        transformRef.current.y,
      );
      overlayContext.scale(transformRef.current.k, transformRef.current.k);

      const hoveredNodeList: any[] = Array.isArray(hoveredNode)
        ? hoveredNode
        : hoveredNode
          ? [hoveredNode]
          : [];
      const hoveredNodeIds = new Set<string>(
        hoveredNodeList.map((node: any) => node.id),
      );

      const hoveredEdgeIds = new Set<string>();
      hoveredEdges.forEach((edge: any) => {
        if (edge?.id) hoveredEdgeIds.add(edge.id);
        if (edge?.source?.id) hoveredEdgeIds.add(edge.source.id);
      });

      const fileKeyOf = (node: any) => {
        const folder = node?.data?.folder || "";
        const file = node?.data?.file || "";
        return folder ? `${folder}/${file}` : file;
      };
      const hoveredFileKeys = new Set(
        hoveredNodeList.map(fileKeyOf).filter(Boolean),
      );

      if (viewMode === "edges") {
        // Edges mode draws every symbol link, so highlight the hovered ones
        // from the same data instead of the grouping-mode segment cache.
        const hairline = 1 / (dpr * transformRef.current.k);
        for (const edge of filteredEdges as any[]) {
          const source = edge.source;
          const target = edge.target;
          if (!source || !target) continue;
          if (
            !hoveredEdgeIds.has(edge.id) &&
            !hoveredNodeIds.has(source.id) &&
            !hoveredFileKeys.has(fileKeyOf(source))
          ) {
            continue;
          }

          const dx = target.x - source.x;
          const dy = target.y - source.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          const offset = 12;
          let targetX = target.x;
          let targetY = target.y;
          if (distance > 0) {
            targetX = source.x + (dx / distance) * (distance - offset);
            targetY = source.y + (dy / distance) * (distance - offset);
          }

          overlayContext.beginPath();
          overlayContext.moveTo(source.x, source.y);
          overlayContext.lineTo(targetX, targetY);
          overlayContext.strokeStyle = colorScale(
            folderMap.get(source.id) || "root",
          ) as string;
          overlayContext.lineWidth = hairline;
          overlayContext.globalAlpha = 1;
          overlayContext.stroke();
        }
      } else {
        for (const link of fileLevelEdgesRef.current) {
          if (
            !hoveredEdgeIds.has(link.key) &&
            !hoveredFileKeys.has(link.sourceKey)
          ) {
            continue;
          }
          overlayContext.beginPath();
          overlayContext.moveTo(link.sx, link.sy);
          overlayContext.lineTo(link.tx, link.ty);
          overlayContext.strokeStyle = link.color;
          overlayContext.lineWidth = link.width;
          overlayContext.globalAlpha = 1;
          overlayContext.setLineDash(link.dashed ? [4, 4] : []);
          overlayContext.stroke();
        }
        overlayContext.setLineDash([]);
      }
      overlayContext.globalAlpha = 1;

      // Hover rings for the hovered node and the endpoints of a hovered edge.
      const nodeById = new Map<string, any>();
      filteredNodes.forEach((node: any) => nodeById.set(node.id, node));
      const ringIds = new Set<string>([...hoveredNodeIds, ...hoveredEdgeIds]);
      for (const id of ringIds) {
        if (id === selectedNodeRef.current) continue;
        const node = nodeById.get(id);
        if (!node) continue;
        overlayContext.beginPath();
        overlayContext.arc(node.x, node.y, 8, 0, 2 * Math.PI);
        overlayContext.fillStyle = "rgba(250, 250, 250, 0.5)";
        overlayContext.fill();
      }

      const drawEdgeLabel = (label: string, midX: number, midY: number) => {
        overlayContext.font =
          '10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const textWidth = overlayContext.measureText(label).width;
        const padding = 6;
        const rectWidth = textWidth + padding * 2;
        const rectHeight = 20;
        overlayContext.fillStyle = "rgba(9, 9, 11, 0.5)";
        overlayContext.beginPath();
        overlayContext.roundRect(
          midX - rectWidth / 2,
          midY - rectHeight / 2,
          rectWidth,
          rectHeight,
          4,
        );
        overlayContext.fill();
        overlayContext.fillStyle = "#fafafa";
        overlayContext.textAlign = "center";
        overlayContext.textBaseline = "middle";
        overlayContext.fillText(label, midX, midY);
      };

      if (hoveredEdgeIds.size > 0) {
        if (viewMode === "edges") {
          for (const edge of filteredEdges as any[]) {
            if (!edge.label || !hoveredEdgeIds.has(edge.id)) continue;
            const target = edge.target;
            const midX = (edge.source.x + target.x) / 2;
            const midY = (edge.source.y + target.y) / 2;
            drawEdgeLabel(edge.label, midX, midY);
          }
        } else {
          for (const link of fileLevelEdgesRef.current) {
            if (!link.label || !hoveredEdgeIds.has(link.key)) continue;
            drawEdgeLabel(
              link.label,
              (link.sx + link.tx) / 2,
              (link.sy + link.ty) / 2,
            );
          }
        }
      }

      // Hover label for the node under the cursor.
      if (
        !Array.isArray(hoveredNode) &&
        hoveredNode &&
        hoveredNode.id !== selectedNodeRef.current &&
        !hoverFromTreeRef.current
      ) {
        const lastDotIndex = hoveredNode.id.lastIndexOf(".");
        const symbolPart = hoveredNode.id.substring(lastDotIndex + 1);
        overlayContext.font =
          'bold 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const symbolWidth = overlayContext.measureText(symbolPart).width;
        const startX = hoveredNode.x - symbolWidth / 2;
        const padding = 6;
        const rectWidth = symbolWidth + padding * 2;
        const rectHeight = 20;
        const rectX = startX - padding;
        const rectY = hoveredNode.y - 10 - rectHeight;

        overlayContext.fillStyle = "rgba(9, 9, 11, 0.5)";
        overlayContext.beginPath();
        overlayContext.roundRect(rectX, rectY, rectWidth, rectHeight, 4);
        overlayContext.fill();
        overlayContext.fillStyle = "#fafafa";
        overlayContext.fillText(
          symbolPart,
          startX,
          rectY + rectHeight / 2 + 3,
        );
      }

      overlayContext.restore();
    }

    drawRef.current = draw;

    // Combined mousemove handler for hover, drag, and pan
    const handleMouseMove = (event: MouseEvent) => {
      // Handle pan
      if (isPanning) {
        const dx = event.clientX - panStart.x;
        const dy = event.clientY - panStart.y;
        transformRef.current.x += dx;
        transformRef.current.y += dy;
        panStart = { x: event.clientX, y: event.clientY };
        if (blitPanSnapshot()) {
          // The base snapshot covers groups/nodes; move the WebGL edges by
          // the same camera transform instead of rebuilding them.
          syncPixiCamera();
        } else {
          drawInteractive();
        }
        return;
      }

      const rect = canvasRectRef.current ?? canvas.getBoundingClientRect();
      const mouseX =
        (event.clientX - rect.left - transformRef.current.x) /
        transformRef.current.k;
      const mouseY =
        (event.clientY - rect.top - transformRef.current.y) /
        transformRef.current.k;
      mousePositionRef.current = { x: mouseX, y: mouseY };

      // Handle drag
      if (draggedEmptyModule || draggedGroup || draggedNode) {
        if (!dragActive) {
          dragActive = true;
          clearOverlay();
          // Freeze the layout while dragging; restart it on drop. The node
          // position is driven directly by the pointer, so there is no need
          // for the simulation to reflow the graph under the cursor.
          if (!simulationLockedRef.current && simulationRef.current) {
            simulationRef.current.stop();
          }
        }
      }
      if (draggedEmptyModule || draggedGroup || draggedNode) {
        geometryVersionRef.current++;
      }
      if (draggedEmptyModule) {
        const anchor = emptyModulePositionsRef.current.get(draggedEmptyModule);
        if (anchor && draggedEmptyOffset) {
          anchor.x = mouseX + draggedEmptyOffset.x;
          anchor.y = mouseY + draggedEmptyOffset.y;
          const s = 15;
          polyBlocksRectsRef.current.rects.set(draggedEmptyModule, { x0: anchor.x - s, y0: anchor.y - s, x1: anchor.x + s, y1: anchor.y + s });
        }
        drawInteractive();
        return;
      }
      if (draggedGroup) {
        draggedGroup.forEach((n: any) => {
          if (n._dragOffset) {
            n.x = mouseX + n._dragOffset.x;
            n.y = mouseY + n._dragOffset.y;
          }
        });
        drawInteractive();
        return;
      }
      if (draggedNode) {
        const nextX = draggedNode._dragOffset
          ? mouseX + draggedNode._dragOffset.x
          : mouseX;
        const nextY = draggedNode._dragOffset
          ? mouseY + draggedNode._dragOffset.y
          : mouseY;
        draggedNode.fx = nextX;
        draggedNode.fy = nextY;
        // The simulation is stopped during the drag, so apply the position
        // directly instead of waiting for a tick to copy fx/fy to x/y.
        draggedNode.x = nextX;
        draggedNode.y = nextY;
        drawInteractive();
        return;
      }

      // Handle hover
      const hoverRadius = viewMode === "poly-blocks" ? 225 : 100;
      let found = null;
      for (const node of filteredNodes) {
        const dx = mouseX - node.x;
        const dy = mouseY - node.y;
        if (dx * dx + dy * dy < hoverRadius) {
          found = node;
          break;
        }
      }

      // Empty module hover (poly-blocks): pointer cursor over an empty block
      let hoveredEmptyModule = false;
      if (!found && viewMode === "poly-blocks") {
        const pad = 15;
        for (const [key, r] of polyBlocksRectsRef.current.rects) {
          if (
            emptyModulePositionsRef.current.has(key) &&
            mouseX >= r.x0 - pad && mouseX <= r.x1 + pad &&
            mouseY >= r.y0 - pad && mouseY <= r.y1 + pad
          ) {
            hoveredEmptyModule = true;
            break;
          }
        }
      }

      // Check for edge hover (only in non-grouping mode — grouping mode draws file-level edges)
      let hoveredEdgesList = [];
      const isEdgeMode =
        viewMode !== "circles" &&
        viewMode !== "boxes" &&
        viewMode !== "para-fillet" &&
        viewMode !== "para-bezier" &&
        viewMode !== "para-subdiv" &&
        viewMode !== "expand-poly" &&
        viewMode !== "circle-poly" &&
        viewMode !== "ellipse-wrap" &&
        viewMode !== "oriented-rect" &&
        viewMode !== "oriented-rect-rounded" &&
        viewMode !== "oriented-rect-roundpoly" &&
        viewMode !== "oriented-rect-roundpoly2" &&
        viewMode !== "poly-solid" &&
        viewMode !== "poly-blocks";
      if (!found && isEdgeMode) {
        for (const edge of filteredEdges) {
          const dx = edge.target.x - edge.source.x;
          const dy = edge.target.y - edge.source.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (distance === 0) continue;

          // Calculate distance from point to line segment
          const t = Math.max(
            0,
            Math.min(
              1,
              ((mouseX - edge.source.x) * dx + (mouseY - edge.source.y) * dy) /
                (distance * distance),
            ),
          );
          const projX = edge.source.x + t * dx;
          const projY = edge.source.y + t * dy;
          const distToLine = Math.sqrt(
            (mouseX - projX) ** 2 + (mouseY - projY) ** 2,
          );

          if (distToLine < 5) {
            hoveredEdgesList.push(edge);
          }
        }
      } else if (!found && !isEdgeMode) {
        // Grouping mode: check proximity to file-level centroid-to-centroid edges
        for (const flEdge of fileLevelEdgesRef.current) {
          const dx = flEdge.tx - flEdge.sx;
          const dy = flEdge.ty - flEdge.sy;
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (distance === 0) continue;

          const t = Math.max(
            0,
            Math.min(
              1,
              ((mouseX - flEdge.sx) * dx + (mouseY - flEdge.sy) * dy) /
                (distance * distance),
            ),
          );
          const projX = flEdge.sx + t * dx;
          const projY = flEdge.sy + t * dy;
          const distToLine = Math.sqrt(
            (mouseX - projX) ** 2 + (mouseY - projY) ** 2,
          );

          if (distToLine < 5) {
            hoveredEdgesList.push({ id: flEdge.key });
          }
        }
      }

      // Only redraw when the drawn hover state actually changed. Moving over
      // empty space used to repaint the whole scene (and re-render React) on
      // every mousemove.
      const nodeChanged = found !== hoveredNodeRef.current;
      if (nodeChanged) {
        hoverFromTreeRef.current = false;
        hoveredNodeRef.current = found;
      }

      const edgesChanged = !sameHoveredEdges(
        hoveredEdgesRef.current,
        hoveredEdgesList,
      );
      if (edgesChanged) {
        hoveredEdgesRef.current = hoveredEdgesList;
      }

      canvas.style.cursor =
        found || hoveredEmptyModule || hoveredEdgesList.length > 0
          ? "pointer"
          : "default";

      if (nodeChanged || edgesChanged) requestOverlayDraw();
    };

    canvas.addEventListener("mousemove", handleMouseMove);
    canvas.addEventListener("mouseenter", () => {
      mouseOverCanvasRef.current = true;
    });

    const handleMouseDown = (event: MouseEvent) => {
      // Check if middle mouse button or shift key for panning
      if (event.button === 1 || event.shiftKey) {
        capturePanSnapshot();
        clearOverlay();
        isPanning = true;
        panStart = { x: event.clientX, y: event.clientY };
        event.preventDefault();
        return;
      }

      const rect = canvasRectRef.current ?? canvas.getBoundingClientRect();
      const mouseX =
        (event.clientX - rect.left - transformRef.current.x) /
        transformRef.current.k;
      const mouseY =
        (event.clientY - rect.top - transformRef.current.y) /
        transformRef.current.k;

      const pickRadius = viewMode === "poly-blocks" ? 225 : 100;

      // Check for node click (selection)
      let nodeClicked = false;
      for (const node of filteredNodes) {
        const dx = mouseX - node.x;
        const dy = mouseY - node.y;
        if (dx * dx + dy * dy < pickRadius) {
          handleSelectSymbol(node.id);
          nodeClicked = true;
          requestDraw();
          break;
        }
      }

      // Deselect if clicking on empty space
      if (!nodeClicked) {
        setSelectedNodeId(null);
        requestDraw();
      }

      // Check for node hit → single drag
      for (const node of filteredNodes) {
        const dx = mouseX - node.x;
        const dy = mouseY - node.y;
        if (dx * dx + dy * dy < pickRadius) {
          draggedNode = node;
          node._snapTarget = null;
          node._dragOffset = { x: node.x - mouseX, y: node.y - mouseY };
          draggedNode.fx = node.x;
          draggedNode.fy = node.y;
          break;
        }
      }

      // Poly-blocks: if no node hit, check for click within a group's treemap rect
      if (viewMode === "poly-blocks" && !draggedNode) {
        const rects = polyBlocksRectsRef.current.rects;
        const pad = 15;
        for (const [fileKey, r] of rects) {
          if (mouseX >= r.x0 - pad && mouseX <= r.x1 + pad && mouseY >= r.y0 - pad && mouseY <= r.y1 + pad) {
            draggedGroup = filteredNodes.filter((n: any) => {
              const f = n.data?.file;
              const d = n.data?.folder || "";
              const k = f ? (d ? `${d}/${f}` : f) : "";
              return k === fileKey;
            });
            if (draggedGroup.length > 0) {
              draggedGroup.forEach((n: any) => {
                n._snapTarget = null;
                n._dragOffset = { x: n.x - mouseX, y: n.y - mouseY };
              });
            } else {
              draggedGroup = null;
              // Empty module: drag its anchor position instead
              const anchor = emptyModulePositionsRef.current.get(fileKey);
              if (anchor) {
                draggedEmptyModule = fileKey;
                draggedEmptyOffset = { x: anchor.x - mouseX, y: anchor.y - mouseY };
              }
            }
            break;
          }
        }
      }
    };

    canvas.addEventListener("mousedown", handleMouseDown);

    const snapToGrid = (node: any) => {
      if (viewMode !== "poly-blocks") return;
      const gx = Math.round(node.x / 40) * 40;
      const gy = Math.round(node.y / 40) * 40;
      if (gx === node.x && gy === node.y) return;

      const file = node.data?.file;
      const folder = node.data?.folder || "";
      const nodeKey = file ? (folder ? `${folder}/${file}` : file) : "";
      if (!nodeKey) { node._snapTarget = { x: gx, y: gy }; return; }

      const boxes = new Map<string, { minX: number; maxX: number; minY: number; maxY: number }>();
      filteredNodes.forEach((n: any) => {
        const f = n.data?.file;
        const d = n.data?.folder || "";
        const k = f ? (d ? `${d}/${f}` : f) : "";
        if (!k) return;
        if (!boxes.has(k)) boxes.set(k, { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
        const b = boxes.get(k)!;
        if (n.x < b.minX) b.minX = n.x; if (n.x > b.maxX) b.maxX = n.x;
        if (n.y < b.minY) b.minY = n.y; if (n.y > b.maxY) b.maxY = n.y;
      });

      type Box = { minX: number; maxX: number; minY: number; maxY: number };
      const inside = (bx: Box, x: number, y: number) => x >= bx.minX && x <= bx.maxX && y >= bx.minY && y <= bx.maxY;
      const occ = new Set<string>();
      filteredNodes.forEach((o: any) => {
        if (o === node) return;
        if (o._snapTarget) {
          occ.add(`${Math.round(o._snapTarget.x / 40) * 40},${Math.round(o._snapTarget.y / 40) * 40}`);
        } else {
          occ.add(`${Math.round(o.x / 40) * 40},${Math.round(o.y / 40) * 40}`);
        }
      });

      const inForeign = (x: number, y: number) => {
        let result = false;
        boxes.forEach((bx, k) => { if (k !== nodeKey && inside(bx, x, y)) result = true; });
        return result;
      };

      if (!inForeign(gx, gy) && !occ.has(`${gx},${gy}`)) { node._snapTarget = { x: gx, y: gy }; return; }
      const own = boxes.get(nodeKey);
      const cx = own ? (own.minX + own.maxX) / 2 : 0;
      const cy = own ? (own.minY + own.maxY) / 2 : 0;
      for (let ring = 0; ring < 30; ring++) {
        for (let dx = -ring; dx <= ring; dx++) {
          for (let dy = -ring; dy <= ring; dy++) {
            if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
            const sx = Math.round((cx + dx * 40) / 40) * 40;
            const sy = Math.round((cy + dy * 40) / 40) * 40;
            if (inForeign(sx, sy)) continue;
            if (!occ.has(`${sx},${sy}`)) { node._snapTarget = { x: sx, y: sy }; return; }
          }
        }
      }
    };

    const restartSim = () => {
      if (!simulationLockedRef.current && simulationRef.current && simulationRef.current.alpha() < 0.001) {
        simulationRef.current.alpha(0.3).restart();
      }
    };

    const handleMouseUp = () => {
      const wasPanning = isPanning;
      const wasDragging = dragActive;
      isPanning = false;
      if (draggedEmptyModule) {
        const anchor = emptyModulePositionsRef.current.get(draggedEmptyModule);
        if (anchor) {
          anchor.x = Math.round(anchor.x / 40) * 40;
          anchor.y = Math.round(anchor.y / 40) * 40;
          const s = 15;
          polyBlocksRectsRef.current.rects.set(draggedEmptyModule, { x0: anchor.x - s, y0: anchor.y - s, x1: anchor.x + s, y1: anchor.y + s });
        }
        if (viewMode === "poly-blocks") savePolyBlocksPositions(filteredNodes);
        draggedEmptyModule = null;
        draggedEmptyOffset = null;
        requestDraw();
      } else if (draggedGroup) {
        draggedGroup.forEach((n: any) => {
          n._dragOffset = undefined;
          snapToGrid(n);
        });
        if (viewMode === "poly-blocks") savePolyBlocksPositions(filteredNodes);
        draggedGroup = null;
        draggedNode = null;
        if (!simulationLockedRef.current && simulationRef.current) {
          simulationRef.current.alphaTarget(0);
          restartSim();
        }
      } else if (draggedNode) {
        draggedNode.fx = null;
        draggedNode.fy = null;
        snapToGrid(draggedNode);
        if (viewMode === "poly-blocks") savePolyBlocksPositions(filteredNodes);
        draggedNode = null;
        if (!simulationLockedRef.current && simulationRef.current) {
          simulationRef.current.alphaTarget(0);
          restartSim();
        }
      }
      if (wasPanning) {
        panSnapshotRef.current = null;
        draw();
      }
      if (wasDragging) {
        dragActive = false;
        requestDraw();
        if (!simulationLockedRef.current && simulationRef.current) {
          simulationRef.current.alphaTarget(0).alpha(0.3).restart();
        }
      }
    };

    canvas.addEventListener("mouseup", handleMouseUp);

    const handleMouseLeave = () => {
      const wasDragging = dragActive;
      mouseOverCanvasRef.current = false;
      isPanning = false;
      dragActive = false;
      panSnapshotRef.current = null;
      hoveredNodeRef.current = null;
      if (hoveredEdgesRef.current.length > 0) {
        hoveredEdgesRef.current = NO_HOVERED_EDGES;
      }
      if (draggedEmptyModule) {
        const anchor = emptyModulePositionsRef.current.get(draggedEmptyModule);
        if (anchor) {
          anchor.x = Math.round(anchor.x / 40) * 40;
          anchor.y = Math.round(anchor.y / 40) * 40;
          const s = 15;
          polyBlocksRectsRef.current.rects.set(draggedEmptyModule, { x0: anchor.x - s, y0: anchor.y - s, x1: anchor.x + s, y1: anchor.y + s });
        }
        if (viewMode === "poly-blocks") savePolyBlocksPositions(filteredNodes);
        draggedEmptyModule = null;
        draggedEmptyOffset = null;
      } else if (draggedGroup) {
        draggedGroup.forEach((n: any) => {
          n._dragOffset = undefined;
          snapToGrid(n);
        });
        draggedGroup = null;
        draggedNode = null;
        restartSim();
        if (!simulationLockedRef.current && simulationRef.current) {
          simulationRef.current.alphaTarget(0);
        }
      } else if (draggedNode) {
        draggedNode.fx = null;
        draggedNode.fy = null;
        snapToGrid(draggedNode);
        draggedNode = null;
        restartSim();
        if (!simulationLockedRef.current && simulationRef.current) {
          simulationRef.current.alphaTarget(0);
        }
      }
      requestDraw();
      if (wasDragging && !simulationLockedRef.current && simulationRef.current) {
        simulationRef.current.alpha(0.3).restart();
      }
    };

    canvas.addEventListener("mouseleave", handleMouseLeave);

    const handleContextMenu = (event: Event) => {
      event.preventDefault();
    };

    canvas.addEventListener("contextmenu", handleContextMenu);

    return () => {
      if (drawFrame !== null) {
        cancelAnimationFrame(drawFrame);
        drawFrame = null;
      }
      if (overlayFrame !== null) {
        cancelAnimationFrame(overlayFrame);
        overlayFrame = null;
      }
      if (wheelTimer !== null) {
        clearTimeout(wheelTimer);
        wheelTimer = null;
      }
      window.removeEventListener("resize", handleResize);
      if (simulationRef.current) {
        simulationRef.current.stop();
      }
      canvas.removeEventListener("wheel", handleWheel);
      canvas.removeEventListener("mousemove", handleMouseMove);
      canvas.removeEventListener("mousedown", handleMouseDown);
      canvas.removeEventListener("mouseup", handleMouseUp);
      canvas.removeEventListener("mouseleave", handleMouseLeave);
      canvas.removeEventListener("contextmenu", handleContextMenu);
    };
  }, [
    filteredNodes,
    filteredEdges,
    folderMap,
    colorScale,
    hiddenPaths,
    edgeOpacity,
    viewMode,
  ]);

  // Apply saved poly-blocks positions when data becomes available
  useEffect(() => {
    if (viewMode === "poly-blocks" && filteredNodes.length > 0 && parsedData) {
      applySavedPositions(filteredNodes);
      savePolyBlocksPositions(filteredNodes);
    }
  }, [parsedData, viewMode, filteredNodes]);

  // Handle sidebar resize without re-initializing simulation
  useEffect(() => {
    sidebarOpenRef.current = sidebarOpen;
    localStorage.setItem("sidebarOpen", JSON.stringify(sidebarOpen));
    if (resizeRef.current) {
      resizeRef.current();
    }
  }, [sidebarOpen]);

  // Handle right sidebar resize without re-initializing simulation
  useEffect(() => {
    rightSidebarOpenRef.current = rightSidebarOpen;
    localStorage.setItem("rightSidebarOpen", JSON.stringify(rightSidebarOpen));
    if (resizeRef.current) {
      resizeRef.current();
    }
  }, [rightSidebarOpen]);

  // Persist per-project UI state
  useEffect(() => {
    saveProjectUiState("hiddenPaths", uiStateKey, hiddenPaths);
  }, [hiddenPaths, uiStateKey]);

  useEffect(() => {
    saveProjectUiState("hiddenSymbols", uiStateKey, hiddenSymbols);
  }, [hiddenSymbols, uiStateKey]);

  useEffect(() => {
    saveProjectUiState("expandedModules", uiStateKey, expandedModules);
  }, [expandedModules, uiStateKey]);

  // Persist D3 parameters to localStorage
  useEffect(() => {
    localStorage.setItem("chargeStrength", JSON.stringify(chargeStrength));
  }, [chargeStrength]);

  useEffect(() => {
    localStorage.setItem("linkDistance", JSON.stringify(linkDistance));
  }, [linkDistance]);

  useEffect(() => {
    localStorage.setItem("alphaDecayValue", JSON.stringify(alphaDecayValue));
  }, [alphaDecayValue]);

  useEffect(() => {
    localStorage.setItem("edgeOpacity", JSON.stringify(edgeOpacity));
  }, [edgeOpacity]);

  useEffect(() => {
    localStorage.setItem("edgeFilters", JSON.stringify(edgeFilters));
  }, [edgeFilters]);

  useEffect(() => {
    localStorage.setItem("groupCohesionStrength", JSON.stringify(groupCohesionStrength));
  }, [groupCohesionStrength]);

  useEffect(() => {
    localStorage.setItem("collisionStrength", JSON.stringify(collisionStrength));
  }, [collisionStrength]);

  useEffect(() => {
    localStorage.setItem("repelStrength", JSON.stringify(repelStrength));
  }, [repelStrength]);

  useEffect(() => {
    localStorage.setItem("crossFileEdgeStrength", JSON.stringify(crossFileEdgeStrength));
  }, [crossFileEdgeStrength]);

  // Update simulation forces when D3 parameters change
  useEffect(() => {
    if (simulationRef.current) {
      const linkForce = simulationRef.current.force("link");
      if (linkForce) {
        (linkForce as any).distance(linkDistance);
      }
      simulationRef.current.alpha(0.3).restart();
    }
  }, [linkDistance]);

  // Update charge strength for legacy modes
  useEffect(() => {
    if (simulationRef.current) {
      const chargeForce = simulationRef.current.force("charge");
      if (chargeForce) {
        (chargeForce as any).strength(chargeStrength);
        simulationRef.current.alpha(0.3).restart();
      }
    }
  }, [chargeStrength]);

  // Update group cohesion / collision strength when parameters change
  useEffect(() => {
    if (simulationRef.current) {
      const existingGroup = simulationRef.current.force("group");
      const existingTwoLevel = simulationRef.current.force("twoLevel");
      if (existingGroup) {
        simulationRef.current.force("group", null);
        simulationRef.current.force("group", groupCohesionForce(groupCohesionStrength, collisionStrength, repelStrength, viewMode === "oriented-rect-roundpoly" || viewMode === "oriented-rect-roundpoly2"));
        simulationRef.current.alpha(1).restart();
      }
      if (existingTwoLevel) {
        simulationRef.current.force("twoLevel", null);
        simulationRef.current.force("twoLevel", twoLevelLayoutForce(filteredEdges as any, {
          groupStrength: groupCohesionStrength,
          crossFileStrength: crossFileEdgeStrength,
          collisionStrength,
          repelStrength,
        }, viewMode === "poly-blocks" ? 40 : 0));
        simulationRef.current.alpha(1).restart();
      }
    }
  }, [groupCohesionStrength, collisionStrength, repelStrength, crossFileEdgeStrength, filteredEdges]);

  // Update cross-file edge strength when parameter changes
  useEffect(() => {
    if (simulationRef.current) {
      const existingCrossFile = simulationRef.current.force("crossFile");
      const existingTwoLevel = simulationRef.current.force("twoLevel");
      if (existingCrossFile) {
        simulationRef.current.force("crossFile", null);
        simulationRef.current.force("crossFile", crossFileEdgeForce(filteredEdges as any, crossFileEdgeStrength, viewMode === "oriented-rect-roundpoly" || viewMode === "oriented-rect-roundpoly2"));
        simulationRef.current.alpha(1).restart();
      }
      if (existingTwoLevel) {
        simulationRef.current.force("twoLevel", null);
        simulationRef.current.force("twoLevel", twoLevelLayoutForce(filteredEdges as any, {
          groupStrength: groupCohesionStrength,
          crossFileStrength: crossFileEdgeStrength,
          collisionStrength,
          repelStrength,
        }, viewMode === "poly-blocks" ? 40 : 0));
        simulationRef.current.alpha(1).restart();
      }
    }
  }, [crossFileEdgeStrength, filteredEdges]);

  // Update simulation forces when view mode changes
  useEffect(() => {
    if (simulationRef.current) {
      const isGroupingMode = viewMode !== "edges";
      const isLegacy = viewMode === "oriented-rect-roundpoly" || viewMode === "oriented-rect-roundpoly2";
      const existingLink = simulationRef.current.force("link");
      const existingGroup = simulationRef.current.force("group");
      const existingCrossFile = simulationRef.current.force("crossFile");
      const existingCollide = simulationRef.current.force("collide");
      const existingCharge = simulationRef.current.force("charge");
      const existingX = simulationRef.current.force("x");
      const existingY = simulationRef.current.force("y");
      const existingTwoLevel = simulationRef.current.force("twoLevel");
      if (viewMode === "poly-blocks") {
        if (existingLink) simulationRef.current.force("link", null);
        if (existingGroup) simulationRef.current.force("group", null);
        if (existingCrossFile) simulationRef.current.force("crossFile", null);
        if (existingCollide) simulationRef.current.force("collide", null);
        if (existingCharge) simulationRef.current.force("charge", null);
        if (existingX) simulationRef.current.force("x", null);
        if (existingY) simulationRef.current.force("y", null);
        if (existingTwoLevel) simulationRef.current.force("twoLevel", null);
        const needsInit = filteredNodes.length > 0 && (
          polyBlocksDataRef.current !== generatedNodes ||
          Math.abs(filteredNodes[0].x % 40) > 0.1
        );
        if (needsInit) {
          initPolyBlocksNodes(filteredNodes, 40, polyBlocksRectsRef.current, emptyGroupsRef.current.map((g) => g.key));
        }
        applySavedPositions(filteredNodes);
        rebuildPolyBlocksRects();
        polyBlocksDataRef.current = generatedNodes;
      } else if (isGroupingMode) {
        if (existingLink) simulationRef.current.force("link", null);
        if (existingTwoLevel && !isLegacy) {
          simulationRef.current.force("twoLevel", null);
        }
        if (isLegacy) {
          if (existingGroup) simulationRef.current.force("group", null);
          if (existingCrossFile) simulationRef.current.force("crossFile", null);
          if (existingCharge) simulationRef.current.force("charge", null);
          if (existingX) simulationRef.current.force("x", null);
          if (existingY) simulationRef.current.force("y", null);
          if (!existingTwoLevel) {
            simulationRef.current.force("twoLevel", twoLevelLayoutForce(filteredEdges as any, {
              groupStrength: groupCohesionStrength,
              crossFileStrength: crossFileEdgeStrength,
              collisionStrength,
              repelStrength,
            }, 0));
          }
        } else {
          if (existingTwoLevel) simulationRef.current.force("twoLevel", null);
          if (!existingGroup) {
            simulationRef.current.force("group", groupCohesionForce(groupCohesionStrength, collisionStrength, repelStrength, isLegacy));
          }
          if (!existingCrossFile) {
            simulationRef.current.force("crossFile", crossFileEdgeForce(filteredEdges as any, crossFileEdgeStrength, isLegacy));
          }
          if (existingCharge) {
            simulationRef.current.force("charge", null);
            simulationRef.current.force("x", null);
            simulationRef.current.force("y", null);
          }
        }
        if (!existingCollide) {
          simulationRef.current.force("collide", d3.forceCollide(15));
        }
      } else {
        if (existingGroup) simulationRef.current.force("group", null);
        if (existingCrossFile) simulationRef.current.force("crossFile", null);
        if (existingCollide) simulationRef.current.force("collide", null);
        if (existingCharge) simulationRef.current.force("charge", null);
        if (existingX) simulationRef.current.force("x", null);
        if (existingY) simulationRef.current.force("y", null);
        if (existingTwoLevel) simulationRef.current.force("twoLevel", null);
        if (!existingLink) {
          simulationRef.current.force(
            "link",
            d3
              .forceLink(simulationEdges as any)
              .id((d: any) => d.id)
              .distance(linkDistance),
          );
        }
      }
      simulationRef.current.alpha(1).restart();
    }
  }, [viewMode, filteredEdges, linkDistance, groupCohesionStrength, collisionStrength, repelStrength, chargeStrength, crossFileEdgeStrength]);

  // Update alpha decay when parameter changes
  useEffect(() => {
    if (simulationRef.current) {
      simulationRef.current.alphaDecay(forcesEnabled ? 0 : alphaDecayValue);
      simulationRef.current.alpha(0.3).restart();
    }
  }, [alphaDecayValue, forcesEnabled]);

  // Handle simulation lock state
  useEffect(() => {
    simulationLockedRef.current = simulationLocked;
    if (simulationRef.current) {
      if (simulationLocked) {
        simulationRef.current.stop();
      } else {
        simulationRef.current.alpha(0.3).restart();
      }
    }
  }, [simulationLocked]);

  // Update simulation when data changes
  useEffect(() => {
    if (simulationRef.current && filteredNodes.length > 0) {
      simulationRef.current.nodes(filteredNodes as any);
      const linkForce = simulationRef.current.force("link");
      if (linkForce) {
        (linkForce as any).links(simulationEdges as any);
      }
      const isGroupingMode = viewMode !== "edges";
      const isLegacy = viewMode === "oriented-rect-roundpoly" || viewMode === "oriented-rect-roundpoly2";
      if (viewMode === "poly-blocks") {
        simulationRef.current.force("group", null);
        simulationRef.current.force("crossFile", null);
        simulationRef.current.force("charge", null);
        simulationRef.current.force("x", null);
        simulationRef.current.force("y", null);
        simulationRef.current.force("twoLevel", null);
        simulationRef.current.force("collide", null);
        const needsInit = filteredNodes.length > 0 && (
          polyBlocksDataRef.current !== generatedNodes ||
          Math.abs(filteredNodes[0].x % 40) > 0.1
        );
        if (needsInit) {
          initPolyBlocksNodes(filteredNodes, 40, polyBlocksRectsRef.current, emptyGroupsRef.current.map((g) => g.key));
        }
        applySavedPositions(filteredNodes);
        rebuildPolyBlocksRects();
        polyBlocksDataRef.current = generatedNodes;
      } else if (isGroupingMode) {
        if (isLegacy) {
          simulationRef.current.force("group", null);
          simulationRef.current.force("crossFile", null);
          simulationRef.current.force("charge", null);
          simulationRef.current.force("x", null);
          simulationRef.current.force("y", null);
          simulationRef.current.force("twoLevel", null);
          simulationRef.current.force("twoLevel", twoLevelLayoutForce(filteredEdges as any, {
            groupStrength: groupCohesionStrength,
            crossFileStrength: crossFileEdgeStrength,
            collisionStrength,
            repelStrength,
          }));
        } else {
          simulationRef.current.force("twoLevel", null);
          simulationRef.current.force("group", null);
          simulationRef.current.force("group", groupCohesionForce(groupCohesionStrength, collisionStrength, repelStrength, isLegacy));
          simulationRef.current.force("crossFile", null);
          simulationRef.current.force("crossFile", crossFileEdgeForce(filteredEdges as any, crossFileEdgeStrength, isLegacy));
          simulationRef.current.force("charge", null);
          simulationRef.current.force("x", null);
          simulationRef.current.force("y", null);
        }
        simulationRef.current.force("collide", null);
        simulationRef.current.force("collide", d3.forceCollide(15));
      } else {
        simulationRef.current.force("twoLevel", null);
        simulationRef.current.force("group", null);
        simulationRef.current.force("crossFile", null);
        simulationRef.current.force("collide", null);
        simulationRef.current.force("charge", null);
        simulationRef.current.force("x", null);
        simulationRef.current.force("y", null);
      }
      simulationRef.current.alpha(1).restart();
    }
  }, [filteredNodes, filteredEdges, groupCohesionStrength, collisionStrength, repelStrength, chargeStrength, crossFileEdgeStrength, viewMode]);

  return (
    <div className="h-screen w-screen bg-neutral-900 flex overflow-hidden">
      {/* Sidebar */}
      <div
        className={`bg-neutral-900 overflow-hidden flex flex-col h-full ${sidebarOpen ? "border-r border-neutral-700" : ""}`}
        style={{ width: sidebarOpen ? "300px" : "0px" }}
      >
        <div className="p-4 flex-shrink-0">
          <div
            className="flex items-center gap-2 cursor-pointer hover:bg-neutral-800 p-2 rounded-lg select-none"
            onClick={() => setSidebarOpen(false)}
            style={{ maxWidth: "fit-content" }}
          >
            <Menu size={24} className="text-neutral-50" />
            <h1 className="font-semibold text-neutral-50">Symbol Explorer</h1>
          </div>
        </div>
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex flex-col h-full">
            <div className="pr-4 flex justify-end gap-1 mb-2 flex-shrink-0">
              <div>
                <Tooltip content="Open Directory">
                  <button
                    ref={folderButtonRef}
                    onClick={handleToggleDropdown}
                    disabled={isLoading}
                    className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <FolderOpen size={16} />
                  </button>
                </Tooltip>
              </div>
              <Tooltip content="Refresh">
                <button
                  onClick={handleRefresh}
                  disabled={isLoading || (!directoryHandle && !nativeProjectRoot)}
                  className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={16} />
                </button>
              </Tooltip>
            </div>
            {generatedNodes.length > 0 && (
              <div className="px-2 pb-2 relative shrink-0">
                <div className="flex items-center gap-2 rounded-lg bg-neutral-800 px-2 py-1.5">
                  <Search size={14} className="shrink-0 text-neutral-500" />
                  <input
                    value={symbolSearch}
                    onChange={(event) => setSymbolSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && symbolSearchResults.length > 0) {
                        handleSearchJump(symbolSearchResults[0]);
                      } else if (event.key === "Escape") {
                        setSymbolSearch("");
                      }
                    }}
                    placeholder="Find symbol..."
                    className="w-full bg-transparent text-sm text-neutral-200 placeholder:text-neutral-500 outline-none"
                  />
                  {symbolSearch && (
                    <button
                      onClick={() => setSymbolSearch("")}
                      className="text-neutral-500 hover:text-neutral-200 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                {symbolSearch.trim() && (
                  <div className="absolute left-2 right-2 top-full z-30 max-h-72 overflow-y-auto rounded-lg border border-neutral-700 bg-neutral-800 shadow-xl">
                    {symbolSearchResults.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-neutral-500">
                        No symbols match
                      </div>
                    ) : (
                      symbolSearchResults.map((node: any) => {
                        const filePath = node.data.folder
                          ? `${node.data.folder}/${node.data.file}`
                          : node.data.file;
                        return (
                          <button
                            key={node.id}
                            onClick={() => handleSearchJump(node)}
                            className="flex w-full flex-col items-start px-3 py-1.5 text-left hover:bg-neutral-700 cursor-pointer"
                          >
                            <span className="text-sm text-neutral-100">
                              {node.data.label}
                            </span>
                            <span className="w-full truncate text-xs text-neutral-500">
                              {filePath}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
            {parsedData && (
              <div className="flex flex-col flex-1 min-h-0">
                <div className="pr-4 flex justify-end gap-1 shrink-0">
                  <Tooltip content="Show All">
                    <button
                      onClick={showAll}
                      className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700 rounded-lg cursor-pointer"
                    >
                      <EyeOpen size={16} />
                    </button>
                  </Tooltip>
                  <Tooltip content="Hide All">
                    <button
                      onClick={hideAll}
                      className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700 rounded-lg cursor-pointer"
                    >
                      <EyeOff size={16} />
                    </button>
                  </Tooltip>
                  <Tooltip content="Expand All">
                    <button
                      onClick={expandAllModules}
                      className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700 rounded-lg cursor-pointer"
                    >
                      <CopyPlus size={16} />
                    </button>
                  </Tooltip>
                  <Tooltip content="Collapse All">
                    <button
                      onClick={collapseAllModules}
                      className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700 rounded-lg cursor-pointer"
                    >
                      <CopyMinus size={16} />
                    </button>
                  </Tooltip>
                </div>
                <div className="p-2 pb-6 overflow-y-scroll flex-1 min-h-0">
                  <Tree nodes={treeData} config={treeConfig} />
                </div>
                {unresolvedImports.length > 0 && (
                  <details className="shrink-0 border-t border-neutral-700 px-2 py-1 text-xs text-neutral-400">
                    <summary className="cursor-pointer select-none hover:text-neutral-200">
                      Unresolved imports ({unresolvedImports.length})
                    </summary>
                    <div className="mt-1 max-h-40 overflow-y-auto">
                      {unresolvedImports.map((item, index) => (
                        <div
                          key={`${item.source}-${item.specifier}-${index}`}
                          className="truncate py-0.5"
                          title={`${item.source} → ${item.specifier}`}
                        >
                          <span className="text-neutral-300">
                            {item.specifier}
                          </span>
                          <span className="text-neutral-500">
                            {" "}
                            in {item.source}
                          </span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                <div className="h-[22px] border-t border-neutral-700 flex items-center px-2 text-xs text-neutral-500 shrink-0">
                  {/* Footer content */}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 relative">
        <div className="absolute top-4 left-4 z-10 flex items-center gap-2">
          {!sidebarOpen && (
            <div
              className="flex items-center gap-2 cursor-pointer p-2 rounded-lg select-none"
              style={{ maxWidth: "fit-content" }}
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={24} className="text-neutral-50" />
              <h1 className="font-semibold text-neutral-50">Symbol Explorer</h1>
            </div>
          )}
        </div>
        <div className="absolute top-6 right-6 z-10">
          {!rightSidebarOpen && (
            <div
              onClick={() => setRightSidebarOpen(!rightSidebarOpen)}
              className="cursor-pointer select-none"
            >
              <Settings size={24} className="text-neutral-400" />
            </div>
          )}
        </div>
        <div
          ref={pixiHostRef}
          className="absolute inset-0 pointer-events-none"
          style={{ zIndex: 0 }}
        />
        <canvas
          ref={canvasRef}
          width="100%"
          height="100%"
          style={{ position: "relative", zIndex: 1, touchAction: "none" }}
        />
        <canvas
          ref={overlayCanvasRef}
          className="absolute inset-0 pointer-events-none"
          style={{ zIndex: 2 }}
        />
        {isLoading && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-800/95 px-3 py-2 text-sm text-neutral-200 shadow-lg">
            <RefreshCw size={14} className="animate-spin" />
            Loading project…
          </div>
        )}
        {generatedNodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-center">
              <FolderOpen size={64} className="text-neutral-600 mx-auto mb-4" />
              <p className="text-neutral-400 text-lg mb-2">No data loaded</p>
              {lastDirectory ? (
                <>
                  <p className="text-neutral-500 text-sm mb-3">
                    Reopen your last project to restore the graph
                  </p>
                  <button
                    onClick={() => {
                      void handleLoadSavedDirectory(lastDirectory.id);
                    }}
                    className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-700 cursor-pointer"
                  >
                    <FolderGit2 size={14} />
                    <span>Reopen {lastDirectory.name}</span>
                  </button>
                </>
              ) : (
                <p className="text-neutral-500 text-sm">
                  {runningInTauri
                    ? "Click the folder icon in the sidebar to open a project"
                    : "Click the folder icon in the sidebar to import a directory"}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Directory dropdown portal */}
      {showDirectoryDropdown &&
        createPortal(
          <div
            ref={dropdownRef}
            className="fixed w-64 bg-neutral-800 border border-neutral-700 rounded-lg shadow-xl z-50"
            style={{ top: dropdownPosition.top, left: dropdownPosition.left }}
          >
            <div className="p-2 border-b border-neutral-700">
              <button
                onClick={handleDirectoryPicker}
                disabled={!supportsFileSystemAccess && !runningInTauri}
                className="w-full text-left px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-700 rounded flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-default"
              >
                <FolderGit2 size={14} />
                <span>
                  {runningInTauri ? "Open Project" : "Connect Folder"}
                </span>
              </button>
              {!runningInTauri && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    {...({ webkitdirectory: "" } as any)}
                    multiple
                    onChange={handleFallbackFileSelect}
                    className="hidden"
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full text-left px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-700 rounded cursor-pointer flex items-center gap-2"
                  >
                    <FolderOpen size={14} />
                    <span>Open Folder</span>
                  </button>
                </>
              )}
              <input
                ref={graphJsonInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleGraphJsonSelect}
                className="hidden"
              />
              <button
                onClick={() => graphJsonInputRef.current?.click()}
                className="w-full text-left px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-700 rounded cursor-pointer flex items-center gap-2"
              >
                <FileJson size={14} />
                <span>Load Graph JSON</span>
              </button>
              <button
                onClick={handleExportGraphJson}
                disabled={!parsedData || !customData}
                className="w-full text-left px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-700 rounded cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-default"
              >
                <Download size={14} />
                <span>Export Graph JSON</span>
              </button>
            </div>
            {savedDirectories.length > 0 && (
              <>
                <div className="px-3 py-2 text-xs text-neutral-500 font-medium">
                  Recent directories
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {savedDirectories.map((dir) => (
                    <div
                      key={dir.id}
                      className="px-3 py-2 hover:bg-neutral-700 cursor-pointer flex items-center justify-between group"
                    >
                      <button
                        onClick={() => {
                          handleLoadSavedDirectory(dir.id);
                          setShowDirectoryDropdown(false);
                        }}
                        className="flex-1 text-left text-sm text-neutral-300 truncate cursor-pointer"
                      >
                        {dir.name}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveDirectory(dir.id);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-neutral-600 rounded text-neutral-400 hover:text-neutral-200"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {savedDirectories.length === 0 && (
              <div className="p-3 text-sm text-neutral-500 text-center">
                No saved directories
              </div>
            )}
          </div>,
          document.body,
        )}

      {/* Right sidebar */}
      <div
        className={`bg-neutral-900 flex flex-col h-full ${rightSidebarOpen ? "border-l border-neutral-700" : ""}`}
        style={{ width: rightSidebarOpen ? "300px" : "0px" }}
      >
        <div className="p-4 flex-shrink-0">
          <div className="p-2 flex items-center justify-between">
            <h1 className="font-semibold text-neutral-50">Settings</h1>
            <div
              onClick={() => setRightSidebarOpen(false)}
              className="cursor-pointer select-none"
            >
              <Settings size={24} className="text-neutral-400" />
            </div>
          </div>
        </div>
        <div className="px-4 pb-4 flex-1 overflow-y-auto min-h-0">
          <div className="flex justify-end gap-1">
            <Tooltip content="Lock Simulation">
              <button
                onClick={() => !simulationLocked && toggleSimulationLock()}
                disabled={simulationLocked}
                className={`p-2 rounded-lg cursor-pointer ${simulationLocked ? "text-neutral-600 cursor-not-allowed" : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700"}`}
              >
                <Lock size={16} />
              </button>
            </Tooltip>
            <Tooltip content="Unlock Simulation">
              <button
                onClick={() => simulationLocked && toggleSimulationLock()}
                disabled={!simulationLocked}
                className={`p-2 rounded-lg cursor-pointer ${!simulationLocked ? "text-neutral-600 cursor-not-allowed" : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700"}`}
              >
                <Unlock size={16} />
              </button>
            </Tooltip>
            <Tooltip content="Run Forces">
              <button
                onClick={() => !forcesEnabled && toggleForces()}
                disabled={forcesEnabled}
                className={`p-2 rounded-lg cursor-pointer ${forcesEnabled ? "text-neutral-600 cursor-not-allowed" : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700"}`}
              >
                <Play size={16} />
              </button>
            </Tooltip>
            <Tooltip content="Stop Forces">
              <button
                onClick={() => forcesEnabled && toggleForces()}
                disabled={!forcesEnabled}
                className={`p-2 rounded-lg cursor-pointer ${!forcesEnabled ? "text-neutral-600 cursor-not-allowed" : "text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700"}`}
              >
                <Pause size={16} />
              </button>
            </Tooltip>
            <Tooltip content="Reset Graph">
              <button
                onClick={resetGraph}
                className="p-2 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-700 rounded-lg cursor-pointer"
              >
                <RefreshCw size={16} />
              </button>
            </Tooltip>
          </div>
          <div className="space-y-4 mt-4">
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              View Mode
            </label>
            <div className="flex flex-wrap gap-2">
              <ViewModeButton
                mode="oriented-rect-roundpoly"
                label="Polygon"
                currentViewMode={viewMode}
                onClick={() => setViewMode("oriented-rect-roundpoly")}
              />
              <ViewModeButton
                mode="poly-blocks"
                label="Poly Blocks"
                currentViewMode={viewMode}
                onClick={() => setViewMode("poly-blocks")}
              />
              <ViewModeButton
                mode="edges"
                label="Edges"
                currentViewMode={viewMode}
                onClick={() => setViewMode("edges")}
              />
            </div>
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">Edges</label>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {EDGE_CATEGORIES.map((category) => (
                <label
                  key={category}
                  className="flex items-center gap-2 text-sm text-neutral-300 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={edgeFilters[category]}
                    onChange={(event) =>
                      setEdgeFilters((prev) => ({
                        ...prev,
                        [category]: event.target.checked,
                      }))
                    }
                    className="h-4 w-4 shrink-0 accent-neutral-400 cursor-pointer"
                  />
                  <span className="truncate">
                    {EDGE_CATEGORY_LABELS[category]}
                  </span>
                </label>
              ))}
            </div>
            <label
              className="mt-3 flex items-start gap-2 text-sm text-neutral-300 cursor-pointer select-none"
              title="Use the PixiJS/WebGL edge layer in Poly Blocks. Turn off if WebKitGTK on Linux feels smoother with Canvas2D."
            >
              <input
                type="checkbox"
                checked={webglEdges}
                onChange={(event) => setWebglEdges(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-neutral-400 cursor-pointer"
              />
              <span>
                WebGL edges
                <span className="block text-xs text-neutral-500">
                  Uncheck if the desktop app feels smoother without it
                </span>
              </span>
            </label>
          </div>
          <div>
            <label className="block text-sm text-neutral-500 mb-2 text-xs uppercase tracking-wide">
              Experimental
            </label>
            <div className="flex flex-wrap gap-2">
              <ViewModeButton
                mode="ellipse-wrap"
                label="Ellipse"
                currentViewMode={viewMode}
                onClick={() => setViewMode("ellipse-wrap")}
              />
              <ViewModeButton
                mode="circles"
                label="Circles"
                currentViewMode={viewMode}
                onClick={() => setViewMode("circles")}
              />
              <ViewModeButton
                mode="boxes"
                label="Blocks"
                currentViewMode={viewMode}
                onClick={() => setViewMode("boxes")}
              />
              <ViewModeButton
                mode="oriented-rect"
                label="Rectangles"
                currentViewMode={viewMode}
                onClick={() => setViewMode("oriented-rect")}
              />
              <ViewModeButton
                mode="oriented-rect-rounded"
                label="Capsules"
                currentViewMode={viewMode}
                onClick={() => setViewMode("oriented-rect-rounded")}
              />
              <ViewModeButton
                mode="para-fillet"
                label="Fillet"
                currentViewMode={viewMode}
                onClick={() => setViewMode("para-fillet")}
              />
              <ViewModeButton
                mode="para-bezier"
                label="Bezier"
                currentViewMode={viewMode}
                onClick={() => setViewMode("para-bezier")}
              />
              <ViewModeButton
                mode="para-subdiv"
                label="Subdiv"
                currentViewMode={viewMode}
                onClick={() => setViewMode("para-subdiv")}
              />
              <ViewModeButton
                mode="expand-poly"
                label="ExpPoly"
                currentViewMode={viewMode}
                onClick={() => setViewMode("expand-poly")}
              />
              <ViewModeButton
                mode="circle-poly"
                label="CirPoly"
                currentViewMode={viewMode}
                onClick={() => setViewMode("circle-poly")}
              />
              <ViewModeButton
                mode="oriented-rect-roundpoly2"
                label="Polygon2"
                currentViewMode={viewMode}
                onClick={() => setViewMode("oriented-rect-roundpoly2")}
              />
              <ViewModeButton
                mode="poly-solid"
                label="PolySolid"
                currentViewMode={viewMode}
                onClick={() => setViewMode("poly-solid")}
              />
            </div>
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Charge Strength
            </label>
            <input
              type="number"
              value={chargeStrength}
              onChange={(e) => setChargeStrength(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Link Distance
            </label>
            <input
              type="number"
              value={linkDistance}
              onChange={(e) => setLinkDistance(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Alpha Decay
            </label>
            <input
              type="number"
              step="0.0001"
              value={alphaDecayValue}
              onChange={(e) => setAlphaDecayValue(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Edge Opacity
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="1"
              value={edgeOpacity}
              onChange={(e) => setEdgeOpacity(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Group Cohesion
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max="1"
              value={groupCohesionStrength}
              onChange={(e) => setGroupCohesionStrength(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Collision Strength
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max="5"
              value={collisionStrength}
              onChange={(e) => setCollisionStrength(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Repel Strength
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              value={repelStrength}
              onChange={(e) => setRepelStrength(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-neutral-400 mb-2">
              Cross-File Edge Strength
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max="1"
              value={crossFileEdgeStrength}
              onChange={(e) => setCrossFileEdgeStrength(Number(e.target.value))}
              className="w-full bg-neutral-800 text-neutral-50 rounded px-3 py-2 text-sm"
            />
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}

export default App;
