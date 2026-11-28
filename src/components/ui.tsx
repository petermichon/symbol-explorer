import { Fragment, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

// Generic tree data structure
export interface TreeNode<T = any> {
  id: string;
  data: T;
  children: TreeNode<T>[];
  isExpanded?: boolean;
  isHidden?: boolean;
}

export interface TreeConfig<T = any> {
  renderNode: (node: TreeNode<T>) => React.ReactNode;
  expandedNodes: Set<string>;
  hiddenNodes: Set<string>;
}

// Generic Tree component
export function Tree<T>({
  nodes,
  config,
}: {
  nodes: TreeNode<T>[];
  config: TreeConfig<T>;
}) {
  const { renderNode, expandedNodes, hiddenNodes } = config;

  function renderTreeNode(
    node: TreeNode<T>,
    depth: number = 0,
    parentHidden: boolean = false,
  ): React.ReactNode {
    const isExpanded = expandedNodes.has(node.id);
    // Normalize node ID for hidden check (remove .ts extension)
    const normalizedId = node.id.replace(".ts", "");
    const isHidden = parentHidden || hiddenNodes.has(normalizedId);

    return (
      <>
        <div style={{ marginLeft: `${depth * 16}px` }}>
          {renderNode({
            ...node,
            isExpanded,
            isHidden,
          })}
        </div>
        {isExpanded && node.children.length > 0 && (
          <>
            {node.children.map((child) => (
              <Fragment key={child.id}>
                {renderTreeNode(child, depth + 1, isHidden)}
              </Fragment>
            ))}
          </>
        )}
      </>
    );
  }

  return <>{nodes.map((node) => <Fragment key={node.id}>{renderTreeNode(node)}</Fragment>)}</>;
}

export function ViewModeButton({
  mode,
  label,
  currentViewMode,
  onClick,
}: {
  mode: string;
  label: string;
  currentViewMode: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-2 rounded text-sm cursor-pointer ${currentViewMode === mode ? "bg-neutral-700 text-neutral-50" : "bg-neutral-800 text-neutral-400 hover:bg-neutral-700"}`}
    >
      {label}
    </button>
  );
}

export function Tooltip({
  children,
  content,
}: {
  children: React.ReactNode;
  content: string;
}) {
  const [isVisible, setIsVisible] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLDivElement>(null);

  const handleMouseEnter = () => {
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setPosition({
        top: rect.bottom + 4,
        left: rect.left + rect.width / 2,
      });
    }
    setIsVisible(true);
  };

  return (
    <>
      <div
        ref={triggerRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={() => setIsVisible(false)}
        className="relative inline-block"
      >
        {children}
      </div>
      {isVisible && (
        <div
          className="fixed z-9999 px-3 py-1.5 text-xs text-white bg-neutral-800 rounded-lg shadow-lg border border-neutral-700 whitespace-nowrap pointer-events-none"
          style={{
            top: position.top,
            left: position.left,
            transform: "translateX(-50%)",
            animation: "fadeIn 0.15s ease-out",
          }}
        >
          {content}
        </div>
      )}
    </>
  );
}

export function ModuleListItem({
  name,
  icon,
  count,
  type,
  isHidden,
  onClick,
  onHover,
  onLeave,
  onToggleVisibility,
  chevron,
}: any) {
  return (
    <div
      onClick={onClick}
      className="w-full text-left px-2 py-1 text-sm font-medium text-neutral-300 hover:bg-neutral-700 rounded flex items-center justify-between cursor-pointer group"
      style={{ opacity: isHidden ? 0.5 : 1, userSelect: "none" }}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
    >
      <div className="flex items-center gap-1 overflow-hidden">
        <span
          className="shrink-0"
          style={{
            width: 14,
            display: "inline-flex",
            justifyContent: "center",
          }}
        >
          {chevron}
        </span>
        <span className="shrink-0">{icon}</span>
        <span className="truncate text-neutral-300">{name}</span>
        {count !== undefined && (
          <span className="text-neutral-500 text-sm shrink-0">({count})</span>
        )}
        {type && (
          <span className="text-neutral-600 text-xs shrink-0">{type}</span>
        )}
      </div>
      {onToggleVisibility && (
        <Tooltip content={isHidden ? "Show" : "Hide"}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleVisibility();
            }}
            className={`${isHidden ? "block" : "hidden group-hover:block"} cursor-pointer text-neutral-300`}
          >
            {isHidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </Tooltip>
      )}
    </div>
  );
}
