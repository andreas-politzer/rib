import type { FileTreeNode } from "../types/contract";

interface FileTreeProps {
  node: FileTreeNode;
  depth?: number;
}

export function FileTree({ node, depth = 0 }: FileTreeProps) {
  const isDir = node.type === "dir";
  return (
    <div className="filetree-node" style={{ paddingLeft: depth === 0 ? 0 : 14 }}>
      <div className={`filetree-row ${isDir ? "is-dir" : "is-file"}`}>
        <span className="filetree-glyph">{isDir ? "▸" : "·"}</span>
        <span className="filetree-name">
          {node.name}
          {isDir ? "/" : ""}
        </span>
      </div>
      {node.children && node.children.length > 0 && (
        <div className="filetree-children">
          {node.children.map((child) => (
            <FileTree
              key={`${depth}-${child.name}`}
              node={child}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}
