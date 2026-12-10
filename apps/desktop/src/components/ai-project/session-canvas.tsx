import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useStore,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef } from "react";
import { pickedImageIndex } from "@/lib/ai-project-generate";
import type { AiProjectGraph } from "@/lib/ai-project-storage";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { type SessionFlowNode, SessionNode } from "./session-node";

const nodeTypes = { generation: SessionNode };

const FIT = { padding: 0.25, maxZoom: 1, duration: 250 } as const;

interface SessionCanvasProps {
  graph: AiProjectGraph;
  images: ReadonlyMap<string, (string | null)[]>;
  onPick: (nodeId: string, imageIndex: number) => void;
}

/** The ids of the active generation and every generation above it. */
const pathToActive = (graph: AiProjectGraph): Set<string> => {
  const parents = new Map(graph.nodes.map((n) => [n.id, n.parentId]));
  const path = new Set<string>();
  let id = graph.activeNodeId;
  while (id && !path.has(id)) {
    path.add(id);
    id = parents.get(id) ?? null;
  }
  return path;
};

function Flow({ graph, images, onPick }: SessionCanvasProps) {
  const theme = useAppSettingsStore((s) => s.theme);
  const { fitView } = useReactFlow();
  const initialized = useNodesInitialized();
  const [nodes, setNodes, onNodesChange] = useNodesState<SessionFlowNode>([]);

  const activeIndex = pickedImageIndex(graph);

  // Each node keeps what React Flow learnt about it (its measured size):
  // a node without it is hidden until measured again, and the tree would
  // flicker and lose its view on every pick and every image that loads.
  useEffect(() => {
    setNodes((prev) => {
      const before = new Map(prev.map((n) => [n.id, n]));
      return graph.nodes.map(
        (n): SessionFlowNode => ({
          ...before.get(n.id),
          id: n.id,
          type: "generation",
          position: n.position,
          data: {
            node: n,
            images: images.get(n.id),
            pickedIndex: n.id === graph.activeNodeId ? activeIndex : null,
            onPick: (imageIndex: number) => onPick(n.id, imageIndex),
          },
        })
      );
    });
  }, [graph, images, activeIndex, onPick, setNodes]);

  const edges = useMemo<Edge[]>(() => {
    const path = pathToActive(graph);
    return graph.nodes.flatMap((n) =>
      n.parentId
        ? [
            {
              id: `${n.parentId}-${n.id}`,
              source: n.parentId,
              target: n.id,
              type: "smoothstep",
              style: path.has(n.id)
                ? { stroke: "var(--primary)", strokeWidth: 2 }
                : undefined,
            },
          ]
        : []
    );
  }, [graph]);

  // Bring a new generation into view once it has been measured. Only a new
  // node moves the view; picks and loaded images leave the user's pan and
  // zoom alone.
  const nodeCount = graph.nodes.length;
  const fittedCount = useRef(0);
  useEffect(() => {
    if (initialized && nodeCount > 0 && nodeCount !== fittedCount.current) {
      fittedCount.current = nodeCount;
      fitView(FIT);
    }
  }, [initialized, nodeCount, fitView]);

  // Keep the tree in view when the window (and so the canvas) changes size.
  const width = useStore((s) => s.width);
  const height = useStore((s) => s.height);
  const lastSize = useRef<string | null>(null);
  useEffect(() => {
    if (!(width > 0 && height > 0)) {
      return;
    }
    const size = `${width}x${height}`;
    if (size === lastSize.current) {
      return;
    }
    const resized = lastSize.current !== null;
    lastSize.current = size;
    if (resized && fittedCount.current > 0) {
      fitView(FIT);
    }
  }, [width, height, fitView]);

  return (
    <ReactFlow
      className="[--xy-background-color:transparent]"
      colorMode={theme}
      edges={edges}
      edgesFocusable={false}
      elementsSelectable={false}
      fitView
      fitViewOptions={FIT}
      minZoom={0.2}
      nodes={nodes}
      nodesConnectable={false}
      nodesDraggable={false}
      nodeTypes={nodeTypes}
      onNodeClick={(_, node) => {
        if (node.id !== graph.activeNodeId) {
          onPick(node.id, 0);
        }
      }}
      onNodesChange={onNodesChange}
    >
      <Background
        color="color-mix(in oklab, var(--muted-foreground) 35%, transparent)"
        variant={BackgroundVariant.Dots}
      />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

/** The session's tree of generations. Picking an image branches from it. */
export function SessionCanvas(props: SessionCanvasProps) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  );
}
