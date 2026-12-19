import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  HeartPulse,
  RotateCcw,
  X,
} from 'lucide-react';

export type BlastTier = 'critical' | 'standard' | 'internal';
export type BlastNodeKind = 'gateway' | 'data' | 'service';
export type BlastLayout = 'orbital' | 'layered' | 'spread';
export type BlastMode = 'blast' | 'inspect';

export interface BlastNode {
  id: string;
  name: string;
  slug: string;
  tier: BlastTier;
  owner: string;
  missingRunbook?: boolean;
  kind?: BlastNodeKind;
}

export interface BlastEdge {
  from: string;
  to: string;
  type?: string;
}

export interface BlastRadius3DProps {
  nodes?: BlastNode[];
  edges?: BlastEdge[];
  onSelectNode?: (node: BlastNode | null) => void;
  onInspectService?: (serviceId: string) => void;
  className?: string;
}

export const DEFAULT_BLAST_NODES: BlastNode[] = [
  {
    id: 'api-gateway',
    name: 'API Gateway',
    slug: 'api-gateway',
    tier: 'critical',
    owner: 'Platform Edge',
    kind: 'gateway',
  },
  {
    id: 'auth-service',
    name: 'Auth Service',
    slug: 'auth-service',
    tier: 'critical',
    owner: 'Identity Team',
    kind: 'service',
  },
  {
    id: 'billing-api',
    name: 'Billing API',
    slug: 'billing-api',
    tier: 'critical',
    owner: 'Revenue Core',
    kind: 'service',
  },
  {
    id: 'checkout-web',
    name: 'Checkout Web',
    slug: 'checkout-web',
    tier: 'critical',
    owner: 'Storefront Team',
    kind: 'gateway',
  },
  {
    id: 'redis-cache',
    name: 'Redis Cache',
    slug: 'redis-cache',
    tier: 'critical',
    owner: 'Data Infrastructure',
    kind: 'data',
  },
  {
    id: 'user-db',
    name: 'User DB',
    slug: 'user-db',
    tier: 'critical',
    owner: 'Data Infrastructure',
    kind: 'data',
  },
  {
    id: 'notification-worker',
    name: 'Notification Worker',
    slug: 'notification-worker',
    tier: 'standard',
    owner: 'Messaging Team',
    kind: 'service',
  },
  {
    id: 'order-worker',
    name: 'Order Worker',
    slug: 'order-worker',
    tier: 'standard',
    owner: 'Fulfillment Team',
    kind: 'service',
  },
  {
    id: 'webhook-gateway',
    name: 'Webhook Gateway',
    slug: 'webhook-gateway',
    tier: 'standard',
    owner: 'Integrations Team',
    missingRunbook: true,
    kind: 'gateway',
  },
  {
    id: 'admin-portal',
    name: 'Admin Portal',
    slug: 'admin-portal',
    tier: 'internal',
    owner: 'Internal Tools',
    kind: 'gateway',
  },
  {
    id: 'analytics-ingest',
    name: 'Analytics Ingest',
    slug: 'analytics-ingest',
    tier: 'internal',
    owner: 'Data Platform',
    missingRunbook: true,
    kind: 'service',
  },
];

// Directed edges: `from` impacts `to` (canonical BlastRadius impact direction).
export const DEFAULT_BLAST_EDGES: BlastEdge[] = [
  { from: 'user-db', to: 'auth-service', type: 'db' },
  { from: 'user-db', to: 'billing-api', type: 'db' },
  { from: 'user-db', to: 'notification-worker', type: 'db' },
  { from: 'redis-cache', to: 'auth-service', type: 'db' },
  { from: 'redis-cache', to: 'billing-api', type: 'db' },
  { from: 'redis-cache', to: 'analytics-ingest', type: 'db' },
  { from: 'notification-worker', to: 'billing-api', type: 'queue' },
  { from: 'notification-worker', to: 'order-worker', type: 'queue' },
  { from: 'analytics-ingest', to: 'order-worker', type: 'queue' },
  { from: 'analytics-ingest', to: 'webhook-gateway', type: 'queue' },
  { from: 'billing-api', to: 'order-worker', type: 'queue' },
  { from: 'billing-api', to: 'webhook-gateway', type: 'queue' },
  { from: 'billing-api', to: 'api-gateway', type: 'http' },
  { from: 'auth-service', to: 'api-gateway', type: 'http' },
  { from: 'order-worker', to: 'api-gateway', type: 'http' },
  { from: 'api-gateway', to: 'checkout-web', type: 'http' },
  { from: 'api-gateway', to: 'admin-portal', type: 'http' },
];

const TIER_COLORS: Record<BlastTier, string> = {
  critical: '#ef4444',
  standard: '#f59e0b',
  internal: '#10b981',
};

const TIER_LABELS: Record<BlastTier, string> = {
  critical: 'Critical',
  standard: 'Standard',
  internal: 'Internal',
};

const BLAST_COLORS = {
  origin: '#dc2626',
  hop1: '#ea580c',
  hop2: '#f59e0b',
  edgeIdle: '#cbd5e1',
  edgeHover: '#475569',
};

const DEFAULT_CAMERA_POS = new THREE.Vector3(17.5, 13.5, 19.5);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, 2.3, -0.5);

const SURFACE_STYLE: React.CSSProperties = {
  backgroundColor: 'rgba(255, 255, 255, 0.88)',
  borderColor: '#e2e8f0',
  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
};

interface BlastResult {
  originId: string;
  hops: Map<string, number>;
  edgeHops: Map<number, number>;
  startedAt: number;
}

interface NodeVisual {
  node: BlastNode;
  kind: BlastNodeKind;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  bodyMesh: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  collarMesh: THREE.Mesh;
  collarMat: THREE.MeshStandardMaterial;
  guideLine: THREE.Line;
  guidePositions: Float32Array;
  guideMat: THREE.LineBasicMaterial;
  shadowMesh: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  baseColor: THREE.Color;
  targetPos: THREE.Vector3;
  currentPos: THREE.Vector3;
  currentScale: number;
  labelEl: HTMLButtonElement;
  labelDotEl: HTMLSpanElement;
  floatPhase: number;
}

interface EdgeVisual {
  index: number;
  from: string;
  to: string;
  curve: THREE.QuadraticBezierCurve3;
  line: THREE.Line;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  material: THREE.LineBasicMaterial;
  pulseMesh: THREE.Mesh;
  pulseMat: THREE.MeshBasicMaterial;
  pulseT: number;
  pulseSpeed: number;
}

interface WaveRing {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxRadius: number;
  delay: number;
}

const CURVE_SEGMENTS = 36;
const HOP_DELAY_SEC = 0.34;
const NODE_BASE_Y_MIN = 1.65;

function inferNodeKind(node: BlastNode): BlastNodeKind {
  if (node.kind) return node.kind;
  const key = `${node.slug} ${node.name}`.toLowerCase();
  if (key.includes('db') || key.includes('database') || key.includes('redis') || key.includes('cache')) {
    return 'data';
  }
  if (key.includes('gateway') || key.includes('web') || key.includes('portal') || key.includes('edge')) {
    return 'gateway';
  }
  return 'service';
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, size * 0.04, cx, cx, size * 0.48);
    grad.addColorStop(0, 'rgba(100, 116, 139, 0.24)');
    grad.addColorStop(0.55, 'rgba(148, 163, 184, 0.14)');
    grad.addColorStop(0.78, 'rgba(148, 163, 184, 0.05)');
    grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle crisp outer shadow ring
    ctx.beginPath();
    ctx.arc(cx, cx, size * 0.34, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildDataCylinderGeometry(): THREE.LatheGeometry {
  // Smooth rounded bevelled cylinder profile for DB / Cache nodes
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.58),
    new THREE.Vector2(0.46, -0.58),
    new THREE.Vector2(0.58, -0.52),
    new THREE.Vector2(0.62, -0.4),
    new THREE.Vector2(0.62, -0.14),
    new THREE.Vector2(0.57, -0.09),
    new THREE.Vector2(0.57, -0.04),
    new THREE.Vector2(0.62, 0.01),
    new THREE.Vector2(0.62, 0.19),
    new THREE.Vector2(0.57, 0.24),
    new THREE.Vector2(0.57, 0.29),
    new THREE.Vector2(0.62, 0.34),
    new THREE.Vector2(0.62, 0.44),
    new THREE.Vector2(0.58, 0.54),
    new THREE.Vector2(0.46, 0.58),
    new THREE.Vector2(0.0, 0.58),
  ];
  const geo = new THREE.LatheGeometry(pts, 40);
  geo.computeVertexNormals();
  return geo;
}

function computeBlastMap(
  originId: string,
  edges: BlastEdge[]
): { hops: Map<string, number>; edgeHops: Map<number, number> } {
  // Forward adjacency matches server/impact.ts: `from -> to` means `from` impacts `to`.
  const outgoing = new Map<string, Array<{ neighbor: string; edgeIndex: number }>>();
  edges.forEach((edge, edgeIndex) => {
    const list = outgoing.get(edge.from) ?? [];
    list.push({ neighbor: edge.to, edgeIndex });
    outgoing.set(edge.from, list);
  });

  const hops = new Map<string, number>([[originId, 0]]);
  const queue: string[] = [originId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentHop = hops.get(current) ?? 0;
    const nextList = outgoing.get(current) ?? [];
    for (const { neighbor } of nextList) {
      if (!hops.has(neighbor)) {
        hops.set(neighbor, currentHop + 1);
        queue.push(neighbor);
      }
    }
  }

  const edgeHops = new Map<number, number>();
  edges.forEach((edge, edgeIndex) => {
    const fromHop = hops.get(edge.from);
    const toHop = hops.get(edge.to);
    if (fromHop !== undefined && toHop !== undefined && toHop >= fromHop) {
      edgeHops.set(edgeIndex, Math.max(1, toHop));
    }
  });

  return { hops, edgeHops };
}

function computeLayoutPositions(
  nodes: BlastNode[],
  layout: BlastLayout
): Map<string, THREE.Vector3> {
  const positions = new Map<string, THREE.Vector3>();
  const count = nodes.length;
  if (count === 0) return positions;

  if (layout === 'orbital') {
    const dataNodes = nodes.filter((n) => inferNodeKind(n) === 'data');
    const coreCritical = nodes.filter(
      (n) => n.tier === 'critical' && inferNodeKind(n) !== 'data'
    );
    const outerNodes = nodes.filter((n) => n.tier !== 'critical');

    const placeRing = (
      list: BlastNode[],
      radiusX: number,
      radiusZ: number,
      yBase: number,
      angleOffset: number,
      waveAmp: number
    ) => {
      list.forEach((node, i) => {
        const theta = angleOffset + (i / Math.max(1, list.length)) * Math.PI * 2;
        positions.set(
          node.id,
          new THREE.Vector3(
            Math.cos(theta) * radiusX,
            yBase + Math.sin(theta * 2) * waveAmp,
            Math.sin(theta) * radiusZ
          )
        );
      });
    };

    placeRing(dataNodes, 3.3, 3.0, 1.8, 0.35, 0.15);
    placeRing(coreCritical, 6.8, 6.4, 3.05, Math.PI / 4, 0.32);
    placeRing(outerNodes, 10.6, 9.8, 3.75, 0.2, 0.45);
    return positions;
  }

  if (layout === 'layered') {
    // Architectural tiered layout by role & tier
    const rows: Record<string, { z: number; y: number; nodes: BlastNode[] }> = {
      data: { z: 6.4, y: NODE_BASE_Y_MIN, nodes: [] },
      workers: { z: 2.6, y: 2.55, nodes: [] },
      core: { z: -1.4, y: 3.45, nodes: [] },
      gateways: { z: -5.4, y: 4.35, nodes: [] },
      portals: { z: -9.0, y: 5.15, nodes: [] },
    };

    for (const node of nodes) {
      const kind = inferNodeKind(node);
      const key = `${node.slug} ${node.name}`.toLowerCase();
      if (kind === 'data') {
        rows.data.nodes.push(node);
      } else if (key.includes('portal') || key.includes('web')) {
        rows.portals.nodes.push(node);
      } else if (kind === 'gateway') {
        rows.gateways.nodes.push(node);
      } else if (node.tier === 'critical') {
        rows.core.nodes.push(node);
      } else {
        rows.workers.nodes.push(node);
      }
    }

    const activeRows = Object.values(rows).filter((r) => r.nodes.length > 0);
    activeRows.forEach((row) => {
      const spreadX = Math.max(6.2, (row.nodes.length - 1) * 5.2);
      row.nodes.forEach((node, idx) => {
        const x =
          row.nodes.length === 1
            ? 0
            : -spreadX / 2 + (idx / (row.nodes.length - 1)) * spreadX;
        positions.set(node.id, new THREE.Vector3(x, row.y, row.z));
      });
    });
    return positions;
  }

  // Spread layout: generous golden-angle spiral with staggered heights
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  nodes.forEach((node, i) => {
    const kind = inferNodeKind(node);
    const t = count === 1 ? 0 : i / (count - 1);
    const r = 2.8 + Math.sqrt(t) * 9.8;
    const angle = i * goldenAngle + 0.45;
    const tierY =
      kind === 'data'
        ? 1.75
        : node.tier === 'critical'
          ? 3.25
          : node.tier === 'standard'
            ? 2.85
            : 4.15;
    const y = tierY + Math.sin(i * 1.9) * 0.45;
    positions.set(node.id, new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r * 0.88));
  });
  return positions;
}

function disposeObjectMaterial(mat: THREE.Material | THREE.Material[]) {
  if (Array.isArray(mat)) {
    mat.forEach((m) => m.dispose());
  } else {
    mat.dispose();
  }
}

export function BlastRadius3D({
  nodes,
  edges,
  onSelectNode,
  onInspectService,
  className = '',
}: BlastRadius3DProps) {
  const usingDefaults = nodes === undefined;
  const activeNodes = useMemo(
    () => (usingDefaults ? DEFAULT_BLAST_NODES : nodes),
    [usingDefaults, nodes]
  );
  const activeEdges = useMemo(() => {
    const idSet = new Set(activeNodes.map((n) => n.id));
    const sourceEdges = edges !== undefined ? edges : usingDefaults ? DEFAULT_BLAST_EDGES : [];
    return sourceEdges.filter((e) => idSet.has(e.from) && idSet.has(e.to) && e.from !== e.to);
  }, [edges, activeNodes, usingDefaults]);

  const graphKey = useMemo(() => {
    const nodeKey = activeNodes
      .map((n) => `${n.id}|${n.name}|${n.tier}|${n.missingRunbook ? 1 : 0}|${n.kind ?? ''}`)
      .join(';');
    const edgeKey = activeEdges.map((e) => `${e.from}>${e.to}`).join(';');
    return `${nodeKey}::${edgeKey}`;
  }, [activeNodes, activeEdges]);

  const [layout, setLayout] = useState<BlastLayout>('orbital');
  const [mode, setMode] = useState<BlastMode>('blast');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [blastOriginId, setBlastOriginId] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);

  const layoutRef = useRef<BlastLayout>(layout);
  const modeRef = useRef<BlastMode>(mode);
  const selectedIdRef = useRef<string | null>(selectedId);
  const hoveredIdRef = useRef<string | null>(null);
  const blastRef = useRef<BlastResult | null>(null);
  const nodeVisualsRef = useRef<Map<string, NodeVisual>>(new Map());
  const onSelectNodeRef = useRef(onSelectNode);
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: DEFAULT_CAMERA_POS.clone(),
    target: DEFAULT_CAMERA_TARGET.clone(),
  });
  const triggerWaveFnRef = useRef<((nodeId: string) => void) | null>(null);
  const clearWavesFnRef = useRef<(() => void) | null>(null);
  const activeNodesRef = useRef(activeNodes);
  const activeEdgesRef = useRef(activeEdges);

  layoutRef.current = layout;
  modeRef.current = mode;
  selectedIdRef.current = selectedId;
  onSelectNodeRef.current = onSelectNode;
  activeNodesRef.current = activeNodes;
  activeEdgesRef.current = activeEdges;

  // Adjacency counts matching server/impact.ts (`from -> to`: upstream -> downstream)
  const adjacency = useMemo(() => {
    const upstream = new Map<string, string[]>(); // services that impact this node
    const downstream = new Map<string, string[]>(); // services impacted by this node
    activeNodes.forEach((n) => {
      upstream.set(n.id, []);
      downstream.set(n.id, []);
    });
    activeEdges.forEach((e) => {
      upstream.get(e.to)?.push(e.from);
      downstream.get(e.from)?.push(e.to);
    });
    return { upstream, downstream };
  }, [activeNodes, activeEdges]);

  const selectedNode = useMemo(
    () => activeNodes.find((n) => n.id === selectedId) ?? null,
    [activeNodes, selectedId]
  );

  const selectedBlastStats = useMemo(() => {
    if (!selectedNode) {
      return { total: 0, hop1: 0, hop2Plus: 0, riskScore: 0, riskLevel: 'low' as const };
    }
    const { hops } = computeBlastMap(selectedNode.id, activeEdges);
    const nodeById = new Map(activeNodes.map((n) => [n.id, n]));
    const tierWeight: Record<BlastTier, number> = { critical: 12, standard: 7, internal: 3 };
    let hop1 = 0;
    let hop2Plus = 0;
    let raw = 0;
    hops.forEach((hop, id) => {
      if (hop === 0) return;
      if (hop === 1) hop1 += 1;
      else hop2Plus += 1;
      const target = nodeById.get(id);
      if (!target) return;
      raw += (1 / hop) * (tierWeight[target.tier] ?? 7);
      if (target.missingRunbook) raw += 5;
    });
    const riskScore = Math.min(100, Math.round(raw));
    const riskLevel: 'high' | 'medium' | 'low' =
      riskScore >= 70 ? 'high' : riskScore >= 35 ? 'medium' : 'low';
    return { total: hop1 + hop2Plus, hop1, hop2Plus, riskScore, riskLevel };
  }, [selectedNode, activeNodes, activeEdges]);

  const triggerBlast = useCallback(
    (nodeId: string) => {
      const { hops, edgeHops } = computeBlastMap(nodeId, activeEdges);
      blastRef.current = {
        originId: nodeId,
        hops,
        edgeHops,
        startedAt: performance.now() / 1000,
      };
      setBlastOriginId(nodeId);
      triggerWaveFnRef.current?.(nodeId);
    },
    [activeEdges]
  );

  const resetBlast = useCallback(() => {
    blastRef.current = null;
    setBlastOriginId(null);
    clearWavesFnRef.current?.();
  }, []);

  const resetCamera = useCallback(() => {
    cameraGoalRef.current = {
      active: true,
      pos: DEFAULT_CAMERA_POS.clone(),
      target: DEFAULT_CAMERA_TARGET.clone(),
    };
  }, []);

  // Re-apply node target positions when layout switches
  useEffect(() => {
    const nextPositions = computeLayoutPositions(activeNodesRef.current, layout);
    nodeVisualsRef.current.forEach((visual, id) => {
      const target = nextPositions.get(id);
      if (target) visual.targetPos.copy(target);
    });
  }, [layout, graphKey]);

  // Clear or recompute active selection/blast if live graph topology changes
  useEffect(() => {
    if (selectedId && !activeNodes.some((n) => n.id === selectedId)) {
      setSelectedId(null);
      onSelectNodeRef.current?.(null);
    }
    if (blastOriginId) {
      if (!activeNodes.some((n) => n.id === blastOriginId)) {
        blastRef.current = null;
        setBlastOriginId(null);
        clearWavesFnRef.current?.();
      } else if (blastRef.current) {
        const { hops, edgeHops } = computeBlastMap(blastOriginId, activeEdges);
        blastRef.current = {
          originId: blastOriginId,
          hops,
          edgeHops,
          startedAt: blastRef.current.startedAt,
        };
      }
    }
  }, [activeNodes, activeEdges, graphKey, selectedId, blastOriginId]);

  useEffect(() => {
    const graphNodes = activeNodesRef.current;
    const graphEdges = activeEdgesRef.current;
    const container = containerRef.current;
    const labelsLayer = labelsLayerRef.current;
    if (!container || !labelsLayer || graphNodes.length === 0) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser.');
      return;
    }

    const gl = renderer.getContext();
    let isSoftwareGl = false;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER));
      isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererStr);
    } catch {
      isSoftwareGl = false;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setClearColor('#f8fafc', 1);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f8fafc');
    scene.fog = new THREE.Fog('#f8fafc', 32, 74);

    // Subtle studio PMREM environment for satin material highlights
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.45;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 150);
    camera.position.copy(DEFAULT_CAMERA_POS);

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(DEFAULT_CAMERA_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 8;
    controls.maxDistance = 42;
    controls.maxPolarAngle = Math.PI * 0.482;
    controls.minPolarAngle = 0.15;
    controls.update();

    const cancelCameraGoal = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelCameraGoal);

    // Crisp light-studio lighting rig
    const hemiLight = new THREE.HemisphereLight('#ffffff', '#dbe4f0', 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fffaf2', 1.2);
    keyLight.position.set(16, 26, 18);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#dbeafe', 0.6);
    fillLight.position.set(-16, 12, -14);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#f8fafc', 0.35);
    rimLight.position.set(0, 12, -22);
    scene.add(rimLight);

    // Subtle architectural floor plane & slate grid (#e2e8f0)
    const floorGeo = new THREE.PlaneGeometry(140, 140);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.95,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.01;
    scene.add(floorMesh);

    const gridHelper = new THREE.GridHelper(64, 32, '#e2e8f0', '#e2e8f0');
    gridHelper.position.y = 0.002;
    const gridMaterials = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    gridMaterials.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.72;
      m.depthWrite = false;
    });
    scene.add(gridHelper);

    // Secondary ultra-fine architectural grid
    const subGrid = new THREE.GridHelper(32, 32, '#edf2f7', '#edf2f7');
    subGrid.position.y = 0.001;
    const subGridMats = Array.isArray(subGrid.material)
      ? subGrid.material
      : [subGrid.material];
    subGridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.5;
      m.depthWrite = false;
    });
    scene.add(subGrid);

    // Shared geometries & procedural soft shadow texture
    const sphereGeo = new THREE.SphereGeometry(0.62, 36, 28);
    const dataGeo = buildDataCylinderGeometry();
    const gatewayGeo = new THREE.OctahedronGeometry(0.72, 0);
    const collarSphereGeo = new THREE.TorusGeometry(0.76, 0.026, 12, 48);
    const collarDataGeo = new THREE.TorusGeometry(0.7, 0.024, 12, 48);
    const collarGatewayGeo = new THREE.TorusGeometry(0.88, 0.024, 12, 48);
    const hitGeo = new THREE.SphereGeometry(0.95, 16, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const shadowGeo = new THREE.PlaneGeometry(1.75, 1.75);
    const shadowTexture = createSoftShadowTexture();
    const pulseGeo = new THREE.SphereGeometry(0.11, 14, 12);
    const waveRingGeo = new THREE.RingGeometry(0.84, 1.0, 56);

    const nodeVisuals = new Map<string, NodeVisual>();
    const hitTargets: THREE.Mesh[] = [];
    const initialPositions = computeLayoutPositions(graphNodes, layoutRef.current);

    // Precompute neighbor map for instant hover dimming
    const neighborMap = new Map<string, Set<string>>();
    graphNodes.forEach((n) => neighborMap.set(n.id, new Set([n.id])));
    graphEdges.forEach((e) => {
      neighborMap.get(e.from)?.add(e.to);
      neighborMap.get(e.to)?.add(e.from);
    });

    const handleSelectFromLabel = (node: BlastNode) => {
      setSelectedId(node.id);
      onSelectNodeRef.current?.(node);
      if (modeRef.current === 'blast') {
        const { hops, edgeHops } = computeBlastMap(node.id, graphEdges);
        blastRef.current = {
          originId: node.id,
          hops,
          edgeHops,
          startedAt: performance.now() / 1000,
        };
        setBlastOriginId(node.id);
        spawnBlastRings(node.id);
      }
    };

    const waveRings: WaveRing[] = [];
    const clearWaveRings = () => {
      while (waveRings.length > 0) {
        const ring = waveRings.pop();
        if (!ring) continue;
        scene.remove(ring.mesh);
        ring.material.dispose();
      }
    };
    const spawnBlastRings = (originId: string) => {
      clearWaveRings();
      const origin = nodeVisuals.get(originId);
      if (!origin) return;
      const configs = [
        { color: BLAST_COLORS.origin, maxRadius: 4.4, maxAge: 1.45, delay: 0 },
        { color: BLAST_COLORS.hop1, maxRadius: 8.6, maxAge: 1.9, delay: 0.3 },
        { color: BLAST_COLORS.hop2, maxRadius: 12.8, maxAge: 2.2, delay: 0.62 },
      ];
      for (const cfg of configs) {
        const mat = new THREE.MeshBasicMaterial({
          color: cfg.color,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(waveRingGeo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(origin.currentPos.x, 0.018, origin.currentPos.z);
        mesh.scale.setScalar(0.1);
        scene.add(mesh);
        waveRings.push({
          mesh,
          material: mat,
          age: 0,
          maxAge: cfg.maxAge,
          maxRadius: cfg.maxRadius,
          delay: cfg.delay,
        });
      }
    };
    triggerWaveFnRef.current = spawnBlastRings;
    clearWavesFnRef.current = clearWaveRings;

    labelsLayer.innerHTML = '';

    graphNodes.forEach((node, index) => {
      const kind = inferNodeKind(node);
      const baseColor = new THREE.Color(TIER_COLORS[node.tier]);
      const pos = initialPositions.get(node.id)?.clone() ?? new THREE.Vector3(0, 2.5, 0);

      const group = new THREE.Group();
      group.position.copy(pos);

      const bodyGeo =
        kind === 'data' ? dataGeo : kind === 'gateway' ? gatewayGeo : sphereGeo;
      const collarGeo =
        kind === 'data'
          ? collarDataGeo
          : kind === 'gateway'
            ? collarGatewayGeo
            : collarSphereGeo;

      const bodyMat = new THREE.MeshStandardMaterial({
        color: baseColor.clone(),
        roughness: kind === 'data' ? 0.3 : kind === 'gateway' ? 0.24 : 0.28,
        metalness: kind === 'data' ? 0.14 : 0.08,
        transparent: true,
        opacity: 1,
        emissive: new THREE.Color('#000000'),
        emissiveIntensity: 0,
      });

      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      group.add(bodyMesh);

      const collarMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#e2e8f0'),
        roughness: 0.3,
        metalness: 0.65,
        transparent: true,
        opacity: 0.9,
      });
      const collarMesh = new THREE.Mesh(collarGeo, collarMat);
      if (kind === 'gateway') {
        collarMesh.rotation.set(Math.PI * 0.36, 0.35, 0);
      } else {
        collarMesh.rotation.x = Math.PI / 2;
      }
      group.add(collarMesh);

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.userData.nodeId = node.id;
      group.add(hitMesh);
      hitTargets.push(hitMesh);

      scene.add(group);

      // Thin vertical guide line to the floor plane
      const guidePositions = new Float32Array([
        pos.x,
        pos.y - 0.6,
        pos.z,
        pos.x,
        0.015,
        pos.z,
      ]);
      const guideGeo = new THREE.BufferGeometry();
      guideGeo.setAttribute('position', new THREE.BufferAttribute(guidePositions, 3));
      const guideMat = new THREE.LineBasicMaterial({
        color: '#cbd5e1',
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      });
      const guideLine = new THREE.Line(guideGeo, guideMat);
      scene.add(guideLine);

      // Soft circular radial contact shadow on the light floor plane
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.set(pos.x, 0.008, pos.z);
      scene.add(shadowMesh);

      // Crisp floating HTML pill label above the node
      const labelEl = document.createElement('button');
      labelEl.type = 'button';
      labelEl.className =
        'absolute left-0 top-0 pointer-events-auto cursor-pointer select-none inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium leading-none tracking-[-0.01em] whitespace-nowrap transition-[opacity,border-color,box-shadow] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400';
      labelEl.style.backgroundColor = 'rgba(255, 255, 255, 0.92)';
      labelEl.style.borderColor = '#e2e8f0';
      labelEl.style.color = '#0f172a';
      labelEl.style.boxShadow = '0 1px 2px rgba(15, 23, 42, 0.06)';
      labelEl.style.fontFamily = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
      labelEl.style.willChange = 'transform, opacity';

      const dotEl = document.createElement('span');
      dotEl.className = 'w-2 h-2 rounded-full shrink-0';
      dotEl.style.backgroundColor = TIER_COLORS[node.tier];
      labelEl.appendChild(dotEl);

      const textEl = document.createElement('span');
      textEl.textContent = node.name;
      labelEl.appendChild(textEl);

      if (node.missingRunbook) {
        const warnEl = document.createElement('span');
        warnEl.title = 'Missing runbook';
        warnEl.className = 'w-1.5 h-1.5 rounded-full shrink-0 ring-2 ring-amber-100';
        warnEl.style.backgroundColor = '#f59e0b';
        labelEl.appendChild(warnEl);
      }

      labelEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        handleSelectFromLabel(node);
      });
      labelEl.addEventListener('pointerenter', () => {
        hoveredIdRef.current = node.id;
      });
      labelEl.addEventListener('pointerleave', () => {
        if (hoveredIdRef.current === node.id) hoveredIdRef.current = null;
      });

      labelsLayer.appendChild(labelEl);

      nodeVisuals.set(node.id, {
        node,
        kind,
        group,
        hitMesh,
        bodyMesh,
        bodyMat,
        collarMesh,
        collarMat,
        guideLine,
        guidePositions,
        guideMat,
        shadowMesh,
        shadowMat,
        baseColor,
        targetPos: pos.clone(),
        currentPos: pos.clone(),
        currentScale: 1,
        labelEl,
        labelDotEl: dotEl,
        floatPhase: index * 0.72,
      });
    });

    nodeVisualsRef.current = nodeVisuals;

    // Curved QuadraticBezierCurve3 dependency edges with pre-allocated Float32Array buffers
    const tmpCurvePoint = new THREE.Vector3();
    const edgeVisuals: EdgeVisual[] = [];
    graphEdges.forEach((edge, index) => {
      const fromNode = nodeVisuals.get(edge.from);
      const toNode = nodeVisuals.get(edge.to);
      if (!fromNode || !toNode) return;

      const mid = fromNode.currentPos
        .clone()
        .add(toNode.currentPos)
        .multiplyScalar(0.5);
      mid.y += 1.15;

      const curve = new THREE.QuadraticBezierCurve3(
        fromNode.currentPos.clone(),
        mid,
        toNode.currentPos.clone()
      );
      const positions = new Float32Array((CURVE_SEGMENTS + 1) * 3);
      for (let s = 0; s <= CURVE_SEGMENTS; s++) {
        curve.getPoint(s / CURVE_SEGMENTS, tmpCurvePoint);
        positions[s * 3] = tmpCurvePoint.x;
        positions[s * 3 + 1] = tmpCurvePoint.y;
        positions[s * 3 + 2] = tmpCurvePoint.z;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({
        color: BLAST_COLORS.edgeIdle,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      scene.add(line);

      const pulseMat = new THREE.MeshBasicMaterial({
        color: BLAST_COLORS.hop1,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
      pulseMesh.visible = false;
      scene.add(pulseMesh);

      edgeVisuals.push({
        index,
        from: edge.from,
        to: edge.to,
        curve,
        line,
        geometry,
        positions,
        material,
        pulseMesh,
        pulseMat,
        pulseT: (index * 0.23) % 1,
        pulseSpeed: 0.52 + (index % 3) * 0.08,
      });
    });

    // Reusable temp objects to avoid per-frame allocations
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const tmpMid = new THREE.Vector3();
    const tmpDir = new THREE.Vector3();
    const tmpProj = new THREE.Vector3();
    const tmpPulsePos = new THREE.Vector3();
    const tmpColorTarget = new THREE.Color();
    const originColor = new THREE.Color(BLAST_COLORS.origin);
    const hop1Color = new THREE.Color(BLAST_COLORS.hop1);
    const hop2Color = new THREE.Color(BLAST_COLORS.hop2);
    const idleEdgeColor = new THREE.Color(BLAST_COLORS.edgeIdle);
    const hoverEdgeColor = new THREE.Color(BLAST_COLORS.edgeHover);
    const defaultCollarColor = new THREE.Color('#e2e8f0');

    let pointerDownX = 0;
    let pointerDownY = 0;
    let pointerIsDown = false;
    let lastRaycastMs = 0;

    const updateNdc = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (event: PointerEvent) => {
      pointerIsDown = true;
      pointerDownX = event.clientX;
      pointerDownY = event.clientY;
    };

    const onPointerMove = (event: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastMs < 24 || pointerIsDown) return;
      lastRaycastMs = now;

      updateNdc(event);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.nodeId as string | undefined;
        hoveredIdRef.current = hitId ?? null;
        canvas.style.cursor = 'pointer';
      } else {
        hoveredIdRef.current = null;
        canvas.style.cursor = 'grab';
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const moved = Math.hypot(
        event.clientX - pointerDownX,
        event.clientY - pointerDownY
      );
      pointerIsDown = false;
      if (moved > 6) return;

      updateNdc(event);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.nodeId as string | undefined;
        const visual = hitId ? nodeVisuals.get(hitId) : undefined;
        if (visual) {
          handleSelectFromLabel(visual.node);
          return;
        }
      }
      setSelectedId(null);
      onSelectNodeRef.current?.(null);
    };

    const onPointerLeave = () => {
      hoveredIdRef.current = null;
      pointerIsDown = false;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target.tagName : '';
      if (target === 'INPUT' || target === 'TEXTAREA' || target === 'SELECT') return;
      if (event.key === 'Escape') {
        setSelectedId(null);
        onSelectNodeRef.current?.(null);
      } else if (event.key.toLowerCase() === 'r') {
        cameraGoalRef.current = {
          active: true,
          pos: DEFAULT_CAMERA_POS.clone(),
          target: DEFAULT_CAMERA_TARGET.clone(),
        };
      }
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      setWebglError('WebGL rendering context was lost.');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    window.addEventListener('keydown', onKeyDown);

    // Responsive ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextW = Math.max(1, Math.round(entry.contentRect.width));
      const nextH = Math.max(1, Math.round(entry.contentRect.height));
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH, false);
    });
    resizeObserver.observe(container);

    // Animation loop with software WebGL pacing
    let rafId = 0;
    let timeoutId: number | null = null;
    let disposed = false;
    let prevTime = performance.now() / 1000;
    let elapsed = 0;
    let loopPaused = false;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const shouldRunLoop = () => !document.hidden && !reducedMotion.matches;

    const scheduleNext = (drawMs: number) => {
      if (disposed || loopPaused) return;
      if (isSoftwareGl && drawMs > 40) {
        timeoutId = window.setTimeout(() => {
          rafId = window.requestAnimationFrame(tick);
        }, Math.min(240, drawMs * 1.4));
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const tick = () => {
      if (disposed) return;
      const drawStart = performance.now();
      const nowSec = drawStart / 1000;
      const dt = Math.min(0.05, Math.max(0.001, nowSec - prevTime));
      prevTime = nowSec;
      elapsed += dt;

      // Smooth camera reset transition
      if (cameraGoalRef.current.active) {
        const lambda = 6.5;
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          cameraGoalRef.current.pos.x,
          lambda,
          dt
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          cameraGoalRef.current.pos.y,
          lambda,
          dt
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          cameraGoalRef.current.pos.z,
          lambda,
          dt
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          cameraGoalRef.current.target.x,
          lambda,
          dt
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          cameraGoalRef.current.target.y,
          lambda,
          dt
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          cameraGoalRef.current.target.z,
          lambda,
          dt
        );
        if (
          camera.position.distanceTo(cameraGoalRef.current.pos) < 0.05 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.05
        ) {
          cameraGoalRef.current.active = false;
        }
      }

      controls.update();

      const hoveredId = hoveredIdRef.current;
      const currentSelectedId = selectedIdRef.current;
      const activeBlast = blastRef.current;
      const blastAge = activeBlast ? nowSec - activeBlast.startedAt : 0;
      const hoveredNeighbors = hoveredId ? neighborMap.get(hoveredId) : null;

      const viewWidth = container.clientWidth || width;
      const viewHeight = container.clientHeight || height;

      // Update nodes + vertical drop lines + soft floor contact shadows + HTML labels
      nodeVisuals.forEach((v, id) => {
        const bob = Math.sin(elapsed * 1.35 + v.floatPhase) * 0.09;
        v.currentPos.x = THREE.MathUtils.damp(v.currentPos.x, v.targetPos.x, 5.5, dt);
        v.currentPos.y = THREE.MathUtils.damp(v.currentPos.y, v.targetPos.y + bob, 5.5, dt);
        v.currentPos.z = THREE.MathUtils.damp(v.currentPos.z, v.targetPos.z, 5.5, dt);
        v.group.position.copy(v.currentPos);

        if (v.kind === 'gateway') {
          v.bodyMesh.rotation.y += dt * 0.22;
          v.collarMesh.rotation.z += dt * 0.35;
        } else {
          v.collarMesh.rotation.z += dt * 0.14;
        }

        const hop = activeBlast ? activeBlast.hops.get(id) : undefined;
        const hopArrived =
          hop !== undefined && blastAge >= hop * HOP_DELAY_SEC;

        const isHovered = hoveredId === id;
        const isSelected = currentSelectedId === id;
        const isNeighbor = hoveredNeighbors ? hoveredNeighbors.has(id) : true;

        let targetOpacity = 1;
        let targetEmissive = 0;
        let targetScale = 1;
        tmpColorTarget.copy(v.baseColor);
        let labelBorder = '#e2e8f0';
        let labelDot = TIER_COLORS[v.node.tier];
        let labelOpacity = 1;

        if (activeBlast) {
          if (hopArrived && hop === 0) {
            tmpColorTarget.copy(originColor);
            targetEmissive = 0.24 + Math.sin(elapsed * 4.5) * 0.07;
            targetScale = 1.14 + Math.sin(elapsed * 4.0) * 0.03;
            labelBorder = '#dc2626';
            labelDot = BLAST_COLORS.origin;
          } else if (hopArrived && hop === 1) {
            tmpColorTarget.copy(hop1Color);
            targetEmissive = 0.14;
            targetScale = 1.06;
            labelBorder = '#fdba74';
            labelDot = BLAST_COLORS.hop1;
          } else if (hopArrived && hop !== undefined && hop >= 2) {
            tmpColorTarget.copy(hop2Color);
            targetEmissive = 0.1;
            targetScale = 1.03;
            labelBorder = '#fcd34d';
            labelDot = BLAST_COLORS.hop2;
          } else {
            targetOpacity = hoveredId && isNeighbor ? 0.85 : 0.28;
            labelOpacity = hoveredId && isNeighbor ? 0.92 : 0.42;
          }
        } else if (hoveredId && !isNeighbor) {
          targetOpacity = 0.28;
          labelOpacity = 0.4;
        }

        if (isHovered || isSelected) {
          targetScale = Math.max(targetScale, isSelected ? 1.12 : 1.09);
          targetOpacity = 1;
          labelOpacity = 1;
          if (!hopArrived) {
            labelBorder = '#94a3b8';
            targetEmissive = Math.max(targetEmissive, 0.12);
          }
        }

        v.currentScale = THREE.MathUtils.damp(v.currentScale, targetScale, 8, dt);
        v.group.scale.setScalar(v.currentScale);

        v.bodyMat.color.lerp(tmpColorTarget, Math.min(1, dt * 8));
        v.bodyMat.emissive.copy(tmpColorTarget);
        v.bodyMat.emissiveIntensity = THREE.MathUtils.damp(
          v.bodyMat.emissiveIntensity,
          targetEmissive,
          8,
          dt
        );
        v.bodyMat.opacity = THREE.MathUtils.damp(v.bodyMat.opacity, targetOpacity, 8, dt);

        v.collarMat.opacity = THREE.MathUtils.damp(
          v.collarMat.opacity,
          targetOpacity * 0.9,
          8,
          dt
        );
        v.collarMat.color.lerp(
          hopArrived ? tmpColorTarget : defaultCollarColor,
          Math.min(1, dt * 6)
        );

        // Update vertical guide line from node bottom down to floor
        const posAttr = v.guideLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        v.guidePositions[0] = v.currentPos.x;
        v.guidePositions[1] = v.currentPos.y - 0.56 * v.currentScale;
        v.guidePositions[2] = v.currentPos.z;
        v.guidePositions[3] = v.currentPos.x;
        v.guidePositions[4] = 0.014;
        v.guidePositions[5] = v.currentPos.z;
        posAttr.needsUpdate = true;

        v.guideMat.opacity = THREE.MathUtils.damp(
          v.guideMat.opacity,
          hopArrived ? 0.72 : targetOpacity * 0.55,
          8,
          dt
        );
        v.guideMat.color.lerp(
          hopArrived ? tmpColorTarget : idleEdgeColor,
          Math.min(1, dt * 6)
        );

        // Update soft circular shadow ring on floor plane
        v.shadowMesh.position.set(v.currentPos.x, 0.008, v.currentPos.z);
        const shadowScale = THREE.MathUtils.clamp(
          1.22 - (v.currentPos.y - 1.5) * 0.075,
          0.72,
          1.25
        );
        v.shadowMesh.scale.setScalar(shadowScale * (hopArrived ? 1.15 : 1));
        v.shadowMat.opacity = THREE.MathUtils.damp(
          v.shadowMat.opacity,
          targetOpacity * 0.85,
          8,
          dt
        );

        // Project label world position to screen coordinates
        tmpProj.set(v.currentPos.x, v.currentPos.y + 0.96 * v.currentScale, v.currentPos.z);
        tmpProj.project(camera);
        if (tmpProj.z < -1 || tmpProj.z > 1) {
          v.labelEl.style.opacity = '0';
          v.labelEl.style.pointerEvents = 'none';
        } else {
          const sx = (tmpProj.x * 0.5 + 0.5) * viewWidth;
          const sy = (-tmpProj.y * 0.5 + 0.5) * viewHeight;
          v.labelEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          v.labelEl.style.opacity = labelOpacity.toFixed(2);
          v.labelEl.style.pointerEvents = labelOpacity > 0.35 ? 'auto' : 'none';
          v.labelEl.style.borderColor = labelBorder;
          v.labelDotEl.style.backgroundColor = labelDot;
        }
      });

      // Update curved QuadraticBezierCurve3 edges + traveling pulse dots
      for (const e of edgeVisuals) {
        const fromV = nodeVisuals.get(e.from);
        const toV = nodeVisuals.get(e.to);
        if (!fromV || !toV) continue;

        tmpMid.copy(fromV.currentPos).add(toV.currentPos).multiplyScalar(0.5);
        tmpDir.copy(fromV.currentPos).sub(toV.currentPos);
        const dist = tmpDir.length();
        tmpMid.y += Math.min(2.1, 0.72 + dist * 0.14);

        e.curve.v0.copy(fromV.currentPos);
        e.curve.v1.copy(tmpMid);
        e.curve.v2.copy(toV.currentPos);
        for (let s = 0; s <= CURVE_SEGMENTS; s++) {
          e.curve.getPoint(s / CURVE_SEGMENTS, tmpCurvePoint);
          e.positions[s * 3] = tmpCurvePoint.x;
          e.positions[s * 3 + 1] = tmpCurvePoint.y;
          e.positions[s * 3 + 2] = tmpCurvePoint.z;
        }
        (e.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

        const edgeHop = activeBlast ? activeBlast.edgeHops.get(e.index) : undefined;
        const edgeArrived =
          edgeHop !== undefined && blastAge >= Math.max(0, edgeHop - 0.55) * HOP_DELAY_SEC;

        const isHoverConnected =
          hoveredId !== null && (e.from === hoveredId || e.to === hoveredId);

        let edgeOpacity = 0.62;
        tmpColorTarget.copy(idleEdgeColor);

        if (activeBlast) {
          if (edgeArrived && edgeHop === 1) {
            tmpColorTarget.copy(hop1Color);
            edgeOpacity = 0.95;
          } else if (edgeArrived && edgeHop !== undefined && edgeHop >= 2) {
            tmpColorTarget.copy(hop2Color);
            edgeOpacity = 0.9;
          } else {
            edgeOpacity = isHoverConnected ? 0.55 : 0.16;
          }
        } else if (hoveredId !== null) {
          if (isHoverConnected) {
            tmpColorTarget.copy(hoverEdgeColor);
            edgeOpacity = 0.94;
          } else {
            edgeOpacity = 0.16;
          }
        }

        e.material.color.lerp(tmpColorTarget, Math.min(1, dt * 8));
        e.material.opacity = THREE.MathUtils.damp(e.material.opacity, edgeOpacity, 8, dt);

        if (activeBlast && edgeArrived && edgeHop !== undefined) {
          e.pulseMesh.visible = true;
          // Pulse travels from `from` (origin/failing dep) -> `to` (impacted downstream consumer)
          e.pulseT = (e.pulseT + dt * e.pulseSpeed) % 1;
          e.curve.getPoint(e.pulseT, tmpPulsePos);
          e.pulseMesh.position.copy(tmpPulsePos);
          e.pulseMat.color.copy(edgeHop === 1 ? hop1Color : hop2Color);
          e.pulseMat.opacity = Math.sin(e.pulseT * Math.PI) * 0.95;
        } else {
          e.pulseMesh.visible = false;
        }
      }

      // Animate expanding blast shockwave rings on the floor plane
      for (let i = waveRings.length - 1; i >= 0; i--) {
        const ring = waveRings[i];
        ring.age += dt;
        if (ring.age < ring.delay) {
          ring.material.opacity = 0;
          continue;
        }
        const progress = (ring.age - ring.delay) / ring.maxAge;
        if (progress >= 1) {
          scene.remove(ring.mesh);
          ring.material.dispose();
          waveRings.splice(i, 1);
          continue;
        }
        const eased = 1 - Math.pow(1 - progress, 3);
        ring.mesh.scale.setScalar(0.35 + eased * ring.maxRadius);
        ring.material.opacity = (1 - progress) * 0.42;
      }

      renderer.render(scene, camera);
      const drawMs = performance.now() - drawStart;
      scheduleNext(drawMs);
    };

    const pauseLoop = () => {
      if (loopPaused || disposed) return;
      loopPaused = true;
      window.cancelAnimationFrame(rafId);
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };
    const resumeLoop = () => {
      if (!loopPaused || disposed || !shouldRunLoop()) return;
      loopPaused = false;
      prevTime = performance.now() / 1000;
      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.hidden) pauseLoop();
      else resumeLoop();
    };
    const onReducedMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) pauseLoop();
      else resumeLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    reducedMotion.addEventListener('change', onReducedMotionChange);

    rafId = window.requestAnimationFrame(tick);
    if (!shouldRunLoop()) pauseLoop();

    return () => {
      disposed = true;
      triggerWaveFnRef.current = null;
      clearWavesFnRef.current = null;
      window.cancelAnimationFrame(rafId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelCameraGoal);
      controls.dispose();

      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('keydown', onKeyDown);

      // Dispose node visuals & remove HTML labels
      nodeVisuals.forEach((v) => {
        v.bodyMat.dispose();
        v.collarMat.dispose();
        v.guideLine.geometry.dispose();
        v.guideMat.dispose();
        v.shadowMat.dispose();
        v.labelEl.remove();
      });
      nodeVisuals.clear();
      nodeVisualsRef.current = new Map();

      // Dispose edge visuals
      edgeVisuals.forEach((e) => {
        e.geometry.dispose();
        e.material.dispose();
        e.pulseMat.dispose();
      });

      // Dispose active wave rings
      waveRings.forEach((r) => {
        scene.remove(r.mesh);
        r.material.dispose();
      });

      // Dispose shared geometries, materials, textures & environment
      sphereGeo.dispose();
      dataGeo.dispose();
      gatewayGeo.dispose();
      collarSphereGeo.dispose();
      collarDataGeo.dispose();
      collarGatewayGeo.dispose();
      hitGeo.dispose();
      hitMat.dispose();
      shadowGeo.dispose();
      shadowTexture.dispose();
      pulseGeo.dispose();
      waveRingGeo.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      gridHelper.geometry.dispose();
      disposeObjectMaterial(gridHelper.material);
      subGrid.geometry.dispose();
      disposeObjectMaterial(subGrid.material);
      envTarget.dispose();

      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      labelsLayer.innerHTML = '';
    };
  }, [graphKey]);

  const upstreamCount = selectedNode
    ? adjacency.upstream.get(selectedNode.id)?.length ?? 0
    : 0;
  const downstreamCount = selectedNode
    ? adjacency.downstream.get(selectedNode.id)?.length ?? 0
    : 0;

  if (webglError) {
    return (
      <div
        className={`relative w-full h-full min-h-[520px] flex items-center justify-center bg-[#f8fafc] border border-slate-200 rounded-2xl p-6 text-center ${className}`}
      >
        <div className="max-w-sm space-y-2">
          <p className="text-sm font-semibold text-slate-900">3D Graph Unavailable</p>
          <p className="text-xs text-slate-500">{webglError}</p>
        </div>
      </div>
    );
  }

  if (activeNodes.length === 0) {
    return (
      <div
        className={`relative w-full h-full min-h-[420px] flex items-center justify-center bg-[#f8fafc] border border-slate-200 rounded-2xl p-6 text-center ${className}`}
        style={{
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}
      >
        <div className="max-w-xs space-y-1.5">
          <p className="text-sm font-semibold text-slate-900">No services to visualize</p>
          <p className="text-xs text-slate-500">
            Add services to the registry or pass nodes into BlastRadius3D to render the 3D graph.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full h-full min-h-[460px] overflow-hidden bg-[#f8fafc] select-none ${className}`}
      style={{
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      {/* WebGL Canvas Host */}
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {/* Projected Floating HTML Pill Labels */}
      <div
        ref={labelsLayerRef}
        aria-label="Service node labels"
        className="absolute inset-0 overflow-hidden pointer-events-none z-10"
      />

      {/* Top-Right Inspector Card (shown only when a node is selected) */}
      {selectedNode && (
        <aside
          aria-label="Selected service inspector"
          className="absolute top-3 left-3 right-3 sm:left-auto sm:top-4 sm:right-4 z-20 sm:w-[276px] max-h-[55%] overflow-y-auto rounded-2xl border shadow-sm p-4 text-slate-900"
          style={SURFACE_STYLE}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: TIER_COLORS[selectedNode.tier] }}
                />
                <h2 className="text-sm font-semibold text-slate-900 truncate">
                  {selectedNode.name}
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] font-mono text-slate-500 truncate">
                {selectedNode.slug}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                onSelectNode?.(null);
              }}
              aria-label="Close inspector"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Tier</span>
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border"
                style={{
                  borderColor: `${TIER_COLORS[selectedNode.tier]}33`,
                  backgroundColor: `${TIER_COLORS[selectedNode.tier]}12`,
                  color:
                    selectedNode.tier === 'critical'
                      ? '#b91c1c'
                      : selectedNode.tier === 'standard'
                        ? '#b45309'
                        : '#047857',
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: TIER_COLORS[selectedNode.tier] }}
                />
                {TIER_LABELS[selectedNode.tier]}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Owner</span>
              <span className="font-medium text-slate-800 truncate">{selectedNode.owner}</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Runbook</span>
              {selectedNode.missingRunbook ? (
                <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Missing
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Linked
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-2">
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">
                  Upstream
                </div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {upstreamCount}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-2">
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">
                  Downstream
                </div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {downstreamCount}
                </div>
              </div>
            </div>

            {blastOriginId === selectedNode.id && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/90 px-2.5 py-2 space-y-1.5 text-[11px] text-orange-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">Blast reach</span>
                  <span className="font-semibold tabular-nums">
                    {selectedBlastStats.total}{' '}
                    {selectedBlastStats.total === 1 ? 'service' : 'services'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-orange-800 tabular-nums">
                  <span>
                    Hop 1: {selectedBlastStats.hop1} · Hop 2+: {selectedBlastStats.hop2Plus}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-semibold uppercase tracking-wide ${
                      selectedBlastStats.riskLevel === 'high'
                        ? 'bg-red-100 text-red-800'
                        : selectedBlastStats.riskLevel === 'medium'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    Risk {selectedBlastStats.riskScore}/100
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => triggerBlast(selectedNode.id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-orange-600 text-white hover:bg-orange-700 transition-colors"
            >
              <Flame className="w-3.5 h-3.5" />
              Trigger Blast
            </button>
            <button
              type="button"
              onClick={resetBlast}
              disabled={!blastOriginId}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:pointer-events-none transition-colors"
            >
              <HeartPulse className="w-3.5 h-3.5" />
              Heal
            </button>
          </div>

          {onInspectService && (
            <button
              type="button"
              onClick={() => onInspectService(selectedNode.id)}
              className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-medium border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <span>Open Impact Report</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </aside>
      )}

      {/* Bottom-Left Compact Frosted Pill Toolbar */}
      <div
        role="toolbar"
        aria-label="3D graph controls"
        className="absolute bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-auto z-20 flex flex-wrap items-center justify-center sm:justify-start gap-1.5 rounded-2xl border shadow-sm p-1.5 max-w-[calc(100%-1.5rem)]"
        style={SURFACE_STYLE}
      >
        {/* Layout Selector */}
        <div className="flex items-center rounded-xl bg-slate-100/90 p-0.5">
          {(['orbital', 'layered', 'spread'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setLayout(opt)}
              aria-pressed={layout === opt}
              className={`px-2.5 py-1 rounded-[10px] text-[11px] font-medium capitalize transition-colors ${
                layout === opt
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>

        <div className="hidden sm:block w-px h-5 bg-slate-200 mx-0.5" aria-hidden="true" />

        {/* Interaction Mode */}
        <div className="flex items-center rounded-xl bg-slate-100/90 p-0.5">
          {(['blast', 'inspect'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setMode(opt)}
              aria-pressed={mode === opt}
              className={`px-2.5 py-1 rounded-[10px] text-[11px] font-medium capitalize transition-colors ${
                mode === opt
                  ? opt === 'blast'
                    ? 'bg-white text-orange-700 shadow-xs'
                    : 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>

        <div className="hidden sm:block w-px h-5 bg-slate-200 mx-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={resetBlast}
          disabled={!blastOriginId}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition-colors"
        >
          <HeartPulse className="w-3.5 h-3.5" />
          Reset Blast
        </button>

        <button
          type="button"
          onClick={resetCamera}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Camera
        </button>
      </div>
    </div>
  );
}

export default BlastRadius3D;
