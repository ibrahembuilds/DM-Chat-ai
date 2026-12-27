"use client";

// The n8n-style automation canvas. Nodes are placed freely and joined by connections.
// Drag a node from the left panel (or click it to add after the selected node), drag from a dot to connect,
// click a node to edit it on the right, and test the whole flow in the Test tab.

import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  getBezierPath,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/style.css";
import { CopyPlus, LayoutGrid, Maximize2, MousePointer2, Plus, Trash2, TriangleAlert, Undo2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { ChannelLogo } from "@/components/logos";
import { Button, Input, Select, Tabs, Textarea, cx } from "@/components/ui";
import type { AgentWithStats } from "@/lib/client";
import { GoogleStepFields, SequenceFields } from "./google-fields";
import { CONDITION_LABEL, CONDITION_NEEDS_VALUE, COL, STEP_META, STEP_ORDER, TRIGGER_CHANNELS, autoLayout, describeStep, newStep, outputsOf, problemsOf, reachable, type Problem } from "@/lib/flows";
import type { Automation, Channel, ConditionCheck, FlowEdge, Step, StepType, Trigger } from "@/lib/types";
import { CHANNELS, CHANNEL_LABEL, CONTACT_FIELDS, STAGES, STAGE_LABEL, TRIGGER_LABEL } from "@/lib/types";
import { NodeIcon } from "./node-icons";
import { TestPanel } from "./test-panel";

type TriggerData = { trigger: Trigger; keywords: string[]; channels: Channel[] };
type StepData = { step: Step };
type TriggerNodeT = Node<TriggerData, "trigger">;
type StepNodeT = Node<StepData, "step">;
type FlowNode = TriggerNodeT | StepNodeT;

const DND = "application/x-dmaichat-node";
const rid = () => Math.random().toString(36).slice(2, 10);

// ---------- Converting between the saved automation and the canvas ----------

const edgeStyle = { type: "removable", animated: false } as const;

/** A connection with a small × in the middle to remove it. */
function RemovableEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, markerEnd, selected }: EdgeProps) {
  const { setEdges } = useReactFlow();
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} interactionWidth={24} />
      <EdgeLabelRenderer>
        <button
          onClick={() => setEdges((es) => es.filter((e) => e.id !== id))}
          title="Remove this connection"
          aria-label="Remove this connection"
          className={cx(
            "nodrag nopan pointer-events-auto absolute grid h-5 w-5 place-items-center rounded-full border border-line bg-bg text-faint shadow-soft transition hover:border-danger hover:text-danger",
            selected ? "opacity-100" : "opacity-60 hover:opacity-100",
          )}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          <X size={11} strokeWidth={2.5} />
        </button>
      </EdgeLabelRenderer>
    </>
  );
}
const edgeTypes = { removable: RemovableEdge };

function toFlow(a: Automation): { nodes: FlowNode[]; edges: Edge[] } {
  const pos = (id: string, i: number) => a.layout?.[id] ?? { x: (i + 1) * COL, y: 0 };
  return {
    nodes: [
      { id: "trigger", type: "trigger", position: pos("trigger", -1), data: { trigger: a.trigger, keywords: a.keywords, channels: a.channels ?? [] }, deletable: false },
      ...a.steps.map((s, i): StepNodeT => ({ id: s.id, type: "step", position: pos(s.id, i), data: { step: s } })),
    ],
    edges: a.edges.map((e) => ({ id: e.id, source: e.from, sourceHandle: e.handle, target: e.to, ...edgeStyle })),
  };
}

function fromFlow(base: Automation, nodes: FlowNode[], edges: Edge[]): Automation {
  const trig = nodes.find((n): n is TriggerNodeT => n.type === "trigger");
  return {
    ...base,
    trigger: trig?.data.trigger ?? base.trigger,
    keywords: trig?.data.keywords ?? base.keywords,
    channels: trig?.data.channels ?? base.channels ?? [],
    steps: nodes.filter((n): n is StepNodeT => n.type === "step").map((n) => n.data.step),
    edges: edges.map((e): FlowEdge => ({ id: e.id, from: e.source, handle: e.sourceHandle ?? "out", to: e.target })),
    layout: Object.fromEntries(nodes.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])),
  };
}

// Node components read shared things (agents, which nodes are connected) from context.
interface Shared {
  agents: AgentWithStats[];
  live: Set<string>;
  problems: Map<string, Problem[]>;
  /** Steps the last test message went through. */
  ran: Set<string>;
  /** Custom answers this automation saves, offered as {placeholders}. */
  saved: string[];
}
const CanvasCtx = createContext<Shared>({ agents: [], live: new Set(), problems: new Map(), ran: new Set(), saved: [] });

const nodeFrame = (selected: boolean | undefined, ran: boolean) =>
  cx("w-[260px] rounded-xl border bg-bg shadow-soft transition", selected ? "border-text ring-4 ring-text/5" : ran ? "border-ok ring-4 ring-ok/15" : "border-line");

/** What's wrong with a step, shown on its card. */
function NodeProblems({ id }: { id: string }) {
  const problems = useContext(CanvasCtx).problems.get(id);
  if (!problems) return null;
  const first = problems.find((p) => p.level === "fix") ?? problems[0];
  return (
    <p className="flex gap-1.5 border-t border-line px-3.5 py-2 text-[11px] leading-snug text-warn">
      <TriangleAlert size={12} className="mt-px shrink-0" />
      <span className="line-clamp-3">{first.text}</span>
    </p>
  );
}

// ---------- Node cards ----------

function TriggerNodeView({ data, selected }: NodeProps<TriggerNodeT>) {
  const { ran } = useContext(CanvasCtx);
  return (
    <div className={nodeFrame(selected, ran.has("trigger"))}>
      <div className="flex items-start gap-3 p-3.5">
        <NodeIcon type="trigger" size={34} />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold tracking-wide text-[#f97316] uppercase">Trigger</p>
          <p className="text-[13px] font-semibold">When someone {TRIGGER_LABEL[data.trigger]}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3.5 py-2.5">
        {(data.channels.length ? data.channels : TRIGGER_CHANNELS[data.trigger]).map((c) => (
          <ChannelLogo key={c} channel={c} size={14} />
        ))}
        <span className="mx-1 h-3 w-px bg-line" />
        {data.keywords.length ? (
          data.keywords.map((k) => (
            <span key={k} className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[11px]">
              {k}
            </span>
          ))
        ) : (
          <span className="text-xs text-muted">any message</span>
        )}
      </div>
      <NodeProblems id="trigger" />
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
}

function StepNodeView({ id, data, selected }: NodeProps<StepNodeT>) {
  const { agents, live, ran } = useContext(CanvasCtx);
  const step = data.step;
  const meta = STEP_META[step.type];
  const outs = outputsOf(step);
  const branching = outs.length > 1;
  const updateInternals = useUpdateNodeInternals();
  const handleKey = outs.map((o) => o.id).join();
  useEffect(() => {
    updateInternals(id); // handles were added/removed (e.g. a new Choice option)
  }, [id, handleKey, updateInternals]);
  const agentName = (aid: string | null) => agents.find((a) => a.id === aid)?.name ?? "The channel's agent";

  return (
    <div
      className={cx(nodeFrame(selected, ran.has(id)), !live.has(id) && "opacity-55")}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flex items-start gap-3 p-3.5">
        <NodeIcon type={step.type} size={34} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold">{meta.label}</p>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted">{describeStep(step, agentName)}</p>
        </div>
      </div>
      {!live.has(id) && <p className="-mt-1 px-3.5 pb-2 text-[11px] text-warn">Not connected: this never runs</p>}
      <NodeProblems id={id} />
      {branching && (
        <div className="border-t border-line py-1">
          {outs.map((o) => (
            <div key={o.id} className="relative flex h-8 items-center justify-end pr-4 pl-3.5 text-xs">
              <span className={cx("truncate", o.id === "other" ? "text-faint" : "font-medium")}>{o.label}</span>
              <Handle type="source" position={Position.Right} id={o.id} />
            </div>
          ))}
        </div>
      )}
      {outs.length === 1 && <Handle type="source" position={Position.Right} id="out" />}
      {outs.length === 0 && <p className="border-t border-line px-3.5 py-2 text-[11px] text-faint">Ends the automation</p>}
    </div>
  );
}

const nodeTypes = { trigger: TriggerNodeView, step: StepNodeView };

// ---------- The editor ----------

export function CanvasEditor(props: { initial: Automation; agents: AgentWithStats[]; onChange: (a: Automation) => void }) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

function Editor({ initial, agents, onChange }: { initial: Automation; agents: AgentWithStats[]; onChange: (a: Automation) => void }) {
  const start = useMemo(() => toFlow(initial), [initial]);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(start.edges);
  const [tab, setTab] = useState<"edit" | "test">("edit");
  // The last deleted steps (and their connections), so a slip can be undone.
  const [removed, setRemoved] = useState<{ nodes: FlowNode[]; edges: Edge[] } | null>(null);
  const { screenToFlowPosition, fitView, getZoom, getNode, setViewport } = useReactFlow();
  const pane = useRef<HTMLDivElement>(null);

  // Once every node has been measured (only on open): show the whole flow, or, if that makes it too small to read,
  // the start of it.
  const measured = useNodesInitialized();
  const [fitted, setFitted] = useState(false);
  if (measured && !fitted) setFitted(true);
  useEffect(() => {
    if (!fitted) return;
    fitView({ padding: "6%", maxZoom: 1 }).then(() => {
      const first = getNode("trigger")?.position;
      if (!first || getZoom() >= 0.55) return;
      const zoom = 0.75;
      setViewport({ zoom, x: 32 - first.x * zoom, y: (pane.current?.clientHeight ?? 600) * 0.4 - first.y * zoom });
    });
  }, [fitted, fitView, getNode, getZoom, setViewport]);

  const current = useMemo(() => fromFlow(initial, nodes, edges), [initial, nodes, edges]);
  const [ran, setRan] = useState<string[]>([]);
  const problems = useMemo(() => problemsOf(current, agents), [current, agents]);
  const shared = useMemo<Shared>(
    () => ({
      agents,
      live: reachable(current.edges),
      problems: problems.reduce((m, p) => m.set(p.node, [...(m.get(p.node) ?? []), p]), new Map<string, Problem[]>()),
      ran: new Set(tab === "test" ? ran : []),
      saved: [...new Set(current.steps.flatMap((s) => ((s.type === "ask" || s.type === "choice") && s.field && !CONTACT_FIELDS.some((f) => f.id === s.field) ? [s.field] : [])))],
    }),
    [agents, current, problems, ran, tab],
  );
  useEffect(() => {
    onChange(current);
  }, [current, onChange]);

  const selected = nodes.find((n) => n.selected);

  const onConnect = useCallback(
    (c: Connection) =>
      // One connection per output: connecting again replaces the old path.
      setEdges((es) => addEdge({ ...c, id: rid(), ...edgeStyle }, es.filter((e) => !(e.source === c.source && (e.sourceHandle ?? "out") === (c.sourceHandle ?? "out"))))),
    [setEdges],
  );

  function select(id: string) {
    setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === id })));
    setTab("edit");
    // On phones the panel covers half the canvas, so bring the step into the part you can still see.
    if (window.matchMedia("(max-width: 767px)").matches) show(id);
  }

  /** Moves the canvas to a step, once the panel next to it has its new size. */
  function show(id: string) {
    setTimeout(() => fitView({ nodes: [{ id }], maxZoom: Math.max(0.75, Math.min(1, getZoom())), padding: "6%", duration: 250 }), 80);
  }

  /** Adds a node. If `after` is given, it's placed to the right and connected from that output. */
  function addNode(type: StepType, at?: { x: number; y: number }, after?: { node: string; handle: string }) {
    const step = newStep(type);
    const from = after && nodes.find((n) => n.id === after.node);
    const position = at ?? (from ? { x: from.position.x + COL, y: from.position.y } : { x: 0, y: 200 });
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { id: step.id, type: "step", position, data: { step }, selected: true } as StepNodeT]);
    if (after) setEdges((es) => [...es.filter((e) => !(e.source === after.node && (e.sourceHandle ?? "out") === after.handle)), { id: rid(), source: after.node, sourceHandle: after.handle, target: step.id, ...edgeStyle }]);
    setTab("edit");
  }

  /** Palette click: add after the selected node's first free output (or after the last node). */
  function quickAdd(type: StepType) {
    const base = selected ?? [...nodes].sort((a, b) => b.position.x - a.position.x)[0];
    if (!base) return addNode(type);
    const outs = base.type === "trigger" ? [{ id: "out" }] : outputsOf((base as StepNodeT).data.step);
    const free = outs.find((o) => !edges.some((e) => e.source === base.id && (e.sourceHandle ?? "out") === o.id));
    if (free) addNode(type, undefined, { node: base.id, handle: free.id });
    else addNode(type, { x: base.position.x + COL, y: base.position.y + 160 });
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    const type = e.dataTransfer.getData(DND) as StepType;
    if (!type) return;
    addNode(type, screenToFlowPosition({ x: e.clientX - 130, y: e.clientY - 30 }));
  }

  /** A copy next to the original, ready to connect. */
  function copyNode(id: string) {
    const from = nodes.find((n): n is StepNodeT => n.id === id && n.type === "step");
    if (!from) return;
    const step = structuredClone(from.data.step);
    step.id = rid();
    if (step.type === "choice") step.options = step.options.map((o) => ({ ...o, id: rid() }));
    const copy: StepNodeT = { id: step.id, type: "step", position: { x: from.position.x + 40, y: from.position.y + 170 }, data: { step }, selected: true };
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), copy]);
  }

  function updateStep(id: string, patch: Partial<Step>) {
    setNodes((ns) => ns.map((n) => (n.id === id && n.type === "step" ? ({ ...n, data: { step: { ...n.data.step, ...patch } as Step } } as StepNodeT) : n)));
  }
  function updateTrigger(patch: Partial<TriggerData>) {
    setNodes((ns) => ns.map((n) => (n.type === "trigger" ? ({ ...n, data: { ...n.data, ...patch } } as TriggerNodeT) : n)));
  }
  function removeNode(id: string) {
    setRemoved({ nodes: nodes.filter((n) => n.id === id), edges: edges.filter((e) => e.source === id || e.target === id) });
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
  }
  function undo() {
    if (!removed) return;
    setNodes((ns) => [...ns, ...removed.nodes.filter((r) => !ns.some((n) => n.id === r.id)).map((n) => ({ ...n, selected: false }))]);
    setEdges((es) => [...es, ...removed.edges.filter((r) => !es.some((e) => e.id === r.id))]);
    setRemoved(null);
  }
  function removeOutput(nodeId: string, handle: string) {
    setEdges((es) => es.filter((e) => !(e.source === nodeId && e.sourceHandle === handle)));
  }

  function tidy() {
    const layout = autoLayout(current);
    setNodes((ns) => ns.map((n) => ({ ...n, position: layout[n.id] ?? n.position })));
    setTimeout(() => fitView({ padding: "6%", duration: 300 }), 50);
  }

  return (
    <CanvasCtx.Provider value={shared}>
      {/* On phones the editor panel is a sheet under the canvas: it opens when you pick a step or start testing. */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <Palette onAdd={quickAdd} />

        <div ref={pane} className="relative min-h-0 min-w-0 flex-1" onDragOver={(e) => (e.preventDefault(), (e.dataTransfer.dropEffect = "copy"))} onDrop={onDrop}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onDelete={({ nodes: gone, edges: cut }) => gone.length && setRemoved({ nodes: gone as FlowNode[], edges: cut })}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, n) => select(n.id)}
            isValidConnection={(c) => c.source !== c.target && c.target !== "trigger"}
            defaultEdgeOptions={edgeStyle}
            minZoom={0.25}
            maxZoom={1.75}
            proOptions={{ hideAttribution: true }}
            deleteKeyCode={["Backspace", "Delete"]}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} />
            <Controls showInteractive={false} position="bottom-left" />
            <MiniMap className="hidden md:block" pannable zoomable position="bottom-right" nodeBorderRadius={10} style={{ width: 168, height: 112 }} />
            <Panel position="top-right" className="flex gap-1.5">
              <Button variant="secondary" size="sm" onClick={tidy} title="Arrange nodes neatly">
                <LayoutGrid size={14} /> Tidy up
              </Button>
              <Button variant="secondary" size="sm" onClick={() => fitView({ padding: "6%", duration: 300 })} title="Fit everything on screen">
                <Maximize2 size={14} /> Fit
              </Button>
            </Panel>
            {removed && (
              <Panel position="bottom-center" className="flex items-center gap-3 rounded-full border border-line bg-bg px-4 py-1.5 text-[13px] shadow-soft">
                {removed.nodes.length === 1 ? "Step deleted" : `${removed.nodes.length} steps deleted`}
                <button onClick={undo} className="inline-flex items-center gap-1 font-medium hover:underline">
                  <Undo2 size={13} /> Undo
                </button>
                <button onClick={() => setRemoved(null)} aria-label="Dismiss" className="text-faint hover:text-text">
                  <X size={13} />
                </button>
              </Panel>
            )}
            <Panel position="top-left" className="flex flex-col items-start gap-2">
              <AddMenu onAdd={quickAdd} />
              {problems.length > 0 ? (
                <ProblemList problems={problems} nameOf={(id) => (id === "trigger" ? "Trigger" : STEP_META[current.steps.find((s) => s.id === id)?.type ?? "message"].label)} onPick={(id) => (select(id), show(id))} />
              ) : (
                <span className="pointer-events-none hidden items-center gap-1.5 rounded-full border border-line bg-bg/90 px-3 py-1 text-[11px] whitespace-nowrap text-muted shadow-soft backdrop-blur xl:flex">
                  <MousePointer2 size={12} /> Drag from a dot to connect
                </span>
              )}
            </Panel>
          </ReactFlow>
        </div>

        <aside
          className={cx(
            "flex w-full shrink-0 flex-col border-t border-line bg-bg md:h-auto md:w-[340px] md:border-t-0 md:border-l",
            tab === "test" || selected ? "h-[56%]" : "h-auto",
          )}
        >
          <div className="px-4 pt-2">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "edit", label: "Edit" },
                { id: "test", label: "Test" },
              ]}
            />
          </div>
          <div className={cx("min-h-0 flex-1 overflow-auto p-4", tab === "edit" && !selected && "hidden md:block")}>
            {tab === "test" ? (
              <TestPanel key={initial.id} automation={current} agents={agents} onRan={setRan} />
            ) : !selected ? (
              <EmptyInspector onPick={() => select("trigger")} />
            ) : selected.type === "trigger" ? (
              <TriggerInspector data={(selected as TriggerNodeT).data} onChange={updateTrigger} />
            ) : (
              <StepInspector
                key={selected.id}
                step={(selected as StepNodeT).data.step}
                agents={agents}
                edges={edges}
                onChange={(p) => updateStep(selected.id, p)}
                onCopy={() => copyNode(selected.id)}
                onRemove={() => removeNode(selected.id)}
                onRemoveOutput={(h) => removeOutput(selected.id, h)}
                onAddAfter={(handle, type) => addNode(type, undefined, { node: selected.id, handle })}
              />
            )}
          </div>
        </aside>
      </div>
    </CanvasCtx.Provider>
  );
}

// ---------- Left: node palette ----------

function Palette({ onAdd }: { onAdd: (t: StepType) => void }) {
  const groups = [...new Set(STEP_ORDER.map((t) => STEP_META[t].group))];
  return (
    <aside className="hidden w-[184px] shrink-0 overflow-auto border-r border-line bg-bg p-3 md:block">
      <p className="px-1 pb-3 text-xs text-muted">Drag onto the canvas or click to add.</p>
      {groups.map((g) => (
        <div key={g} className="mb-3">
          <p className="px-1 pb-1.5 text-[11px] font-semibold tracking-wide text-faint uppercase">{g}</p>
          <div className="space-y-1">
            {STEP_ORDER.filter((t) => STEP_META[t].group === g).map((t) => (
              <button
                key={t}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(DND, t);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onAdd(t)}
                title={STEP_META[t].blurb}
                className="flex w-full cursor-grab items-center gap-2.5 rounded-lg border border-transparent p-1.5 text-left transition hover:border-line hover:bg-panel active:cursor-grabbing"
              >
                <NodeIcon type={t} size={26} />
                <span className="truncate text-[13px] font-medium">{STEP_META[t].label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </aside>
  );
}

/** Phones have no room for the palette, so steps are added from a menu. */
function AddMenu({ onAdd }: { onAdd: (t: StepType) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative md:hidden">
      <Button size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Plus size={14} /> Add step
      </Button>
      {open && (
        <div className="nowheel absolute top-9 left-0 z-20 max-h-[50vh] w-56 overflow-auto rounded-xl border border-line bg-bg p-1 shadow-soft">
          {STEP_ORDER.map((t) => (
            <button key={t} onClick={() => (onAdd(t), setOpen(false))} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] hover:bg-hover">
              <NodeIcon type={t} size={24} />
              {STEP_META[t].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "2 things to fix": opens a list, and each line jumps to its step. */
function ProblemList({ problems, nameOf, onPick }: { problems: Problem[]; nameOf: (id: string) => string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const fixes = problems.filter((p) => p.level === "fix").length;
  const n = fixes || problems.length;
  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border border-line bg-bg px-3 py-1 text-xs font-medium text-warn shadow-soft hover:border-line-strong"
      >
        <TriangleAlert size={13} />
        {fixes ? `${n} ${n === 1 ? "thing" : "things"} to fix` : `${n} ${n === 1 ? "note" : "notes"}`}
      </button>
      {open && (
        <ul className="nowheel absolute top-8 left-0 z-20 max-h-[40vh] w-72 space-y-0.5 overflow-auto rounded-xl border border-line bg-bg p-1 shadow-soft">
          {problems.map((p) => (
            <li key={p.node + p.text}>
              <button onClick={() => (onPick(p.node), setOpen(false))} className="w-full rounded-lg px-2.5 py-2 text-left text-xs hover:bg-hover">
                <span className="font-medium">{nameOf(p.node)}</span>
                <span className="mt-0.5 block text-muted">{p.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Right: inspectors ----------

function EmptyInspector({ onPick }: { onPick: () => void }) {
  return (
    <div className="space-y-4 text-[13px] text-muted">
      <p className="font-medium text-text">Nothing selected</p>
      <p>Click a node on the canvas to edit it. Start with the trigger: it decides when this automation runs.</p>
      <Button variant="secondary" size="sm" onClick={onPick}>
        Edit the trigger
      </Button>
      <ul className="space-y-2 border-t border-line pt-4 text-xs">
        <li>• Drag a node from the left onto the canvas.</li>
        <li>• Drag from a node&apos;s right dot to another node&apos;s left dot to connect them.</li>
        <li>• Choice and If / else nodes have one dot per path.</li>
        <li>• Select a connection and press Backspace to remove it.</li>
      </ul>
    </div>
  );
}

function InspectorHeader({ type, title, onCopy, onRemove }: { type: StepType | "trigger"; title: string; onCopy?: () => void; onRemove?: () => void }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <NodeIcon type={type} size={36} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-xs text-muted">{type === "trigger" ? "When this automation starts" : STEP_META[type].blurb}</p>
      </div>
      {onCopy && (
        <button onClick={onCopy} title="Duplicate step" aria-label="Duplicate step" className="rounded-md p-1.5 text-faint hover:bg-hover hover:text-text">
          <CopyPlus size={16} />
        </button>
      )}
      {onRemove && (
        <button onClick={onRemove} title="Delete node" aria-label="Delete node" className="rounded-md p-1.5 text-faint hover:bg-danger-soft hover:text-danger">
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );
}

const label = "mb-1.5 block text-[13px] font-medium";

function InspectorProblems({ id }: { id: string }) {
  const problems = useContext(CanvasCtx).problems.get(id) ?? [];
  return problems.map((p) => (
    <p key={p.text} className="flex gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs text-warn">
      <TriangleAlert size={14} className="mt-px shrink-0" />
      {p.text}
    </p>
  ));
}

/** Buttons that add {name} and saved answers to the end of a text. */
function Placeholders({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const { saved } = useContext(CanvasCtx);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-muted">
      Add
      {["first name", "email", ...saved].map((k) => (
        <button key={k} onClick={() => onChange(`${text}${text && !/\s$/.test(text) ? " " : ""}{${k}}`)} className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-text hover:bg-hover">
          {`{${k}}`}
        </button>
      ))}
    </div>
  );
}

function TriggerInspector({ data, onChange }: { data: TriggerData; onChange: (p: Partial<TriggerData>) => void }) {
  const [keywords, setKeywords] = useState(data.keywords.join(", "));
  return (
    <div className="space-y-4">
      <InspectorHeader type="trigger" title="Trigger" />
      <InspectorProblems id="trigger" />
      <div>
        <span className={label}>When someone…</span>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(TRIGGER_LABEL) as Trigger[]).map((t) => (
            <button
              key={t}
              onClick={() => onChange({ trigger: t, channels: data.channels.filter((c) => TRIGGER_CHANNELS[t].includes(c)) })}
              className={cx("rounded-lg border p-2.5 text-left text-xs transition", data.trigger === t ? "border-text bg-hover" : "border-line hover:border-line-strong")}
            >
              <span className="mb-1.5 flex gap-1">
                {TRIGGER_CHANNELS[t].map((c) => (
                  <ChannelLogo key={c} channel={c} size={12} />
                ))}
              </span>
              <span className="font-medium">{TRIGGER_LABEL[t]}</span>
            </button>
          ))}
        </div>
      </div>
      {TRIGGER_CHANNELS[data.trigger].length > 1 && (
        <div>
          <span className={label}>On these chats</span>
          <div className="flex flex-wrap gap-1.5">
            {TRIGGER_CHANNELS[data.trigger].map((c) => {
              const on = data.channels.length === 0 || data.channels.includes(c);
              return (
                <button
                  key={c}
                  aria-pressed={on}
                  onClick={() => {
                    const all = TRIGGER_CHANNELS[data.trigger];
                    const current = data.channels.length ? data.channels : all;
                    const next = on ? current.filter((x) => x !== c) : [...current, c];
                    // Every chat picked (or none left) means "all chats".
                    onChange({ channels: next.length === all.length || next.length === 0 ? [] : next });
                  }}
                  className={cx(
                    "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition",
                    on ? "border-text bg-hover" : "border-line text-faint hover:border-line-strong",
                  )}
                >
                  <ChannelLogo channel={c} size={13} mono={!on} />
                  {CHANNEL_LABEL[c]}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-muted">{data.channels.length ? "Only these chats start this automation." : "All of these chats start it. Click one to leave it out."}</p>
        </div>
      )}
      <div>
        <label className={label} htmlFor="kw">
          Containing these words
        </label>
        <Input
          id="kw"
          value={keywords}
          placeholder="any message"
          onChange={(e) => {
            setKeywords(e.target.value);
            onChange({ keywords: e.target.value.split(",").map((k) => k.trim()).filter(Boolean) });
          }}
        />
        <p className="mt-1.5 text-xs text-muted">Separate with commas. Leave empty to run on any message.</p>
      </div>
    </div>
  );
}

function StepInspector({
  step,
  agents,
  edges,
  onChange,
  onCopy,
  onRemove,
  onRemoveOutput,
  onAddAfter,
}: {
  step: Step;
  agents: AgentWithStats[];
  edges: Edge[];
  onChange: (p: Partial<Step>) => void;
  onCopy: () => void;
  onRemove: () => void;
  onRemoveOutput: (handle: string) => void;
  onAddAfter: (handle: string, type: StepType) => void;
}) {
  const outs = outputsOf(step);
  return (
    <div className="space-y-4">
      <InspectorHeader type={step.type} title={STEP_META[step.type].label} onCopy={onCopy} onRemove={onRemove} />
      <InspectorProblems id={step.id} />
      <StepFields step={step} agents={agents} onChange={onChange} onRemoveOutput={onRemoveOutput} />
      {outs.length > 0 && (
        <div className="space-y-1.5 border-t border-line pt-4">
          <p className="text-[13px] font-medium">{outs.length > 1 ? "Paths" : "Next step"}</p>
          {outs.map((o) => {
            const connected = edges.some((e) => e.source === step.id && (e.sourceHandle ?? "out") === o.id);
            return <NextRow key={o.id} label={o.label} connected={connected} onAdd={(t) => onAddAfter(o.id, t)} />;
          })}
        </div>
      )}
    </div>
  );
}

function NextRow({ label: text, connected, onAdd }: { label: string; connected: boolean; onAdd: (t: StepType) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex items-center gap-2 rounded-lg bg-panel px-2.5 py-1.5 text-xs">
      <span className="min-w-0 flex-1 truncate">{text || "Then"}</span>
      <span className={connected ? "text-ok" : "text-faint"}>{connected ? "Connected" : "Not connected"}</span>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium hover:bg-hover" aria-label="Add a node on this path">
        <Plus size={13} /> Add
      </button>
      {open && (
        <div className="absolute top-8 right-0 z-20 w-56 rounded-xl border border-line bg-bg p-1 shadow-soft" onMouseLeave={() => setOpen(false)}>
          {STEP_ORDER.map((t) => (
            <button key={t} onClick={() => (onAdd(t), setOpen(false))} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-hover">
              <NodeIcon type={t} size={22} />
              {STEP_META[t].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FieldSelect({ value, onChange, allowNone }: { value: string; onChange: (v: string) => void; allowNone?: boolean }) {
  const builtIn = value === "" || CONTACT_FIELDS.some((f) => f.id === value);
  return (
    <div className="flex gap-2">
      <Select aria-label="Save the answer as" value={builtIn ? value : "custom"} onChange={(e) => onChange(e.target.value === "custom" ? "custom_field" : e.target.value)}>
        {allowNone && <option value="">Don&apos;t save</option>}
        {CONTACT_FIELDS.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}
          </option>
        ))}
        <option value="custom">Custom field…</option>
      </Select>
      {!builtIn && <Input aria-label="Custom field name" className="w-36" value={value} onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s+/g, "_"))} />}
    </div>
  );
}

function StepFields({
  step,
  agents,
  onChange,
  onRemoveOutput,
}: {
  step: Step;
  agents: AgentWithStats[];
  onChange: (p: Partial<Step>) => void;
  onRemoveOutput: (handle: string) => void;
}) {
  switch (step.type) {
    case "gmail":
    case "book":
    case "sheet":
    case "event":
      return <GoogleStepFields step={step} onChange={onChange} />;
    case "sequence":
      return <SequenceFields step={step} onChange={onChange} />;
    case "message":
      return (
        <>
          <div>
            <label className={label} htmlFor="msg">
              Message
            </label>
            <Textarea id="msg" rows={4} value={step.text} placeholder="Write the DM…" onChange={(e) => onChange({ text: e.target.value })} />
            <Placeholders text={step.text} onChange={(text) => onChange({ text })} />
          </div>
          <div>
            <label className={label} htmlFor="lnk">
              Link <span className="font-normal text-faint">(optional)</span>
            </label>
            <Input id="lnk" value={step.link} placeholder="https://" onChange={(e) => onChange({ link: e.target.value })} />
          </div>
        </>
      );
    case "ask":
      return (
        <>
          <div>
            <label className={label} htmlFor="q">
              Question
            </label>
            <Textarea id="q" rows={2} value={step.question} onChange={(e) => onChange({ question: e.target.value })} />
            <Placeholders text={step.question} onChange={(question) => onChange({ question })} />
          </div>
          <div>
            <span className={label}>Save the answer as</span>
            <FieldSelect value={step.field} onChange={(field) => onChange({ field })} />
            <p className="mt-1.5 text-xs text-muted">Waits for the answer. Emails and phone numbers are checked, and the customer is asked again if they look wrong.</p>
          </div>
        </>
      );
    case "choice":
      return (
        <>
          <div>
            <label className={label} htmlFor="cq">
              Question
            </label>
            <Textarea id="cq" rows={2} value={step.question} onChange={(e) => onChange({ question: e.target.value })} />
            <Placeholders text={step.question} onChange={(question) => onChange({ question })} />
          </div>
          <div>
            <span className={label}>Buttons</span>
            <div className="space-y-1.5">
              {step.options.map((o, i) => (
                <div key={o.id} className="flex gap-1.5">
                  <span className="grid w-6 shrink-0 place-items-center text-xs text-faint">{i + 1}</span>
                  <Input aria-label={`Option ${i + 1}`} value={o.label} onChange={(e) => onChange({ options: step.options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)) })} />
                  <button
                    aria-label="Remove option"
                    disabled={step.options.length <= 2}
                    onClick={() => {
                      onRemoveOutput(o.id);
                      onChange({ options: step.options.filter((x) => x.id !== o.id) });
                    }}
                    className="rounded-md px-1.5 text-faint hover:bg-hover hover:text-text disabled:opacity-30"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
            {step.options.length < 6 && (
              <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => onChange({ options: [...step.options, { id: rid(), label: `Option ${step.options.length + 1}` }] })}>
                <Plus size={13} /> Add button
              </Button>
            )}
            <p className="mt-1 text-xs text-muted">Each button gets its own path. Answers that match no button go down “Anything else”.</p>
          </div>
          <div>
            <span className={label}>Save the picked button as</span>
            <FieldSelect value={step.field} onChange={(field) => onChange({ field })} allowNone />
          </div>
        </>
      );
    case "condition":
      return (
        <>
          <div>
            <label className={label} htmlFor="chk">
              Check if…
            </label>
            <Select id="chk" value={step.check} onChange={(e) => onChange({ check: e.target.value as ConditionCheck, value: "" })}>
              {(Object.keys(CONDITION_LABEL) as ConditionCheck[]).map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABEL[c]}
                </option>
              ))}
            </Select>
          </div>
          {CONDITION_NEEDS_VALUE[step.check] && (
            <div>
              <label className={label} htmlFor="val">
                {step.check === "has_tag" ? "Tag" : step.check === "message_contains" ? "Word or phrase" : step.check === "channel_is" ? "Channel" : "Stage"}
              </label>
              {step.check === "channel_is" ? (
                <Select id="val" value={step.value} onChange={(e) => onChange({ value: e.target.value })}>
                  <option value="">Pick a channel</option>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABEL[c]}
                    </option>
                  ))}
                </Select>
              ) : step.check === "stage_is" ? (
                <Select id="val" value={step.value} onChange={(e) => onChange({ value: e.target.value })}>
                  <option value="">Pick a stage</option>
                  {STAGES.map((s) => (
                    <option key={s} value={s}>
                      {STAGE_LABEL[s]}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input id="val" value={step.value} onChange={(e) => onChange({ value: e.target.value })} />
              )}
            </div>
          )}
          <p className="text-xs text-muted">Goes down “Yes” when true, “No” otherwise.</p>
        </>
      );
    case "wait":
      return (
        <>
          <div>
            <span className={label}>Wait for</span>
            <div className="flex gap-2">
              <Input aria-label="Amount" type="number" min={1} className="w-24" value={step.amount} onChange={(e) => onChange({ amount: Math.max(1, Number(e.target.value) || 1) })} />
              <Select aria-label="Unit" value={step.unit} onChange={(e) => onChange({ unit: e.target.value as "minutes" | "hours" | "days" })}>
                <option value="minutes">minutes</option>
                <option value="hours">hours</option>
                <option value="days">days</option>
              </Select>
            </div>
          </div>
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" checked={step.cancelOnReply} onChange={(e) => onChange({ cancelOnReply: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--text)]" />
            <span>
              Only continue if they don&apos;t reply
              <span className="block text-xs text-muted">Turns this into a follow-up: a nudge for leads who went quiet. If they reply first, the rest is cancelled.</span>
            </span>
          </label>
          <p className="text-xs text-muted">Instagram, Messenger and WhatsApp only deliver messages within 24 hours of the person&apos;s last one.</p>
          <p className="text-xs text-muted">In the Test tab, waits are skipped so you can see the whole flow right away.</p>
        </>
      );
    case "webhook":
      return (
        <>
          <div>
            <label className={label} htmlFor="hook">
              Webhook URL
            </label>
            <Input id="hook" value={step.url} placeholder="https://hooks.zapier.com/…" onChange={(e) => onChange({ url: e.target.value.trim() })} />
          </div>
          <p className="text-xs text-muted">
            Sends the contact (name, email, phone, tags, fields) and the chat as JSON. Paste a webhook from Zapier, Make, n8n, Google Apps Script (for Google Sheets) or
            your CRM.
          </p>
        </>
      );
    case "tag":
      return (
        <div>
          <label className={label} htmlFor="tag">
            Tag
          </label>
          <Input id="tag" value={step.tag} placeholder="e.g. lead" onChange={(e) => onChange({ tag: e.target.value })} />
        </div>
      );
    case "stage":
      return (
        <div>
          <label className={label} htmlFor="stg">
            Move the lead to
          </label>
          <Select id="stg" value={step.stage} onChange={(e) => onChange({ stage: e.target.value as (typeof STAGES)[number] })}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
      );
    case "agent":
      return (
        <>
          <div>
            <label className={label} htmlFor="ag">
              Agent
            </label>
            <Select id="ag" value={step.agentId ?? ""} onChange={(e) => onChange({ agentId: e.target.value || null })}>
              <option value="">The channel&apos;s default agent</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={step.replyNow} onChange={(e) => onChange({ replyNow: e.target.checked })} className="h-4 w-4 accent-[var(--text)]" />
            Agent sends a message right away
          </label>
        </>
      );
    case "human":
      return <p className="text-[13px] text-muted">The chat shows up in your Inbox under “Needs you”, and agents stop replying until you hand it back.</p>;
  }
}
