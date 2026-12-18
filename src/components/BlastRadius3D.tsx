import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';

// Types from shared
import type { ServiceRecord, ServiceTier } from '../../shared/types';

// --- Core types matching the design ---
type NodeObject = {
  id: string;
  name: string;
  tier: ServiceTier;
  level: number;
  baseColor: number;
  mesh: THREE.Mesh;
  group: THREE.Group;
  halo: THREE.Mesh;
  halo2?: THREE.Mesh;
  dropLine: THREE.Line;
  floorPad: THREE.Mesh;
  labelEl: HTMLDivElement;
  targetPos: THREE.Vector3;
};

type EdgeObject = {
  from: string;
  to: string;
  t: number;
  curve: THREE.CatmullRomCurve3;
  line: THREE.Line;
  pulse: THREE.Mesh;
  pulseGlow: THREE.Mesh;
  speed: number;
};

type Shockwave = {
  mesh: THREE.Mesh;
  maxAge: number;
  age: number;
  maxScale: number;
};

type BlastState = {
  impactMap: Map<string, number>; // id -> hop count (0 = origin, >0 = impacted)
  selectedId?: string;
  mode: 'simulate' | 'inspect';
  layout: 'orbital' | 'layered' | 'radial';
  theme: 'coral' | 'blueprint' | 'wireframe';
  pulseSpeed: number;
  autoRotate: boolean;
  showLabels: boolean;
  isDragging: boolean;
};

interface BlastRadius3DProps {
  services: ServiceRecord[];
  dependencies: Array<{ fromServiceId: string; toServiceId: string }>;
  selectedServiceId?: string;
  onSelect?: (id: string) => void;
  onBlast?: (id: string) => void;
  onHeal?: (id: string) => void;
  onClose?: () => void;
}

const TIER_COLORS: Record<ServiceTier, number> = {
  critical: 0xff6b5b,
  standard: 0xfb923c,
  internal: 0x4ade80,
  Gateway: 0xffd700,
};

const TIER_LEVELS: Record<ServiceTier, number> = {
  critical: 0,
  standard: 1,
  internal: 2,
  Gateway: 3,
};

const TIER_SHAPE: Record<ServiceTier, 'sphere' | 'cylinder' | 'plane'> = {
  critical: 'sphere',
  standard: 'cylinder',
  internal: 'plane',
  Gateway: 'plane',
};

const LAYOUTS = ['orbital', 'layered', 'radial'] as const;

const FLOOR_Y = -5.8;

export function BlastRadius3D({
  services,
  dependencies,
  selectedServiceId,
  onSelect,
  onBlast,
  onHeal,
  onClose,
}: BlastRadius3DProps) {
  // --- State ---
  const [state, setState] = useState<BlastState>(() => ({
    impactMap: new Map(),
    mode: 'simulate' as const,
    layout: 'orbital' as const,
    theme: 'coral' as const,
    pulseSpeed: 1,
    autoRotate: true,
    showLabels: true,
    isDragging: false,
  }));

  const [shockwaves, setShockwaves] = useState<Shockwave[]>([]);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Nodes are derived from the services prop (single source of truth).
  const nodeDefs = useMemo(
    () => services.map((s) => ({ id: s._id, name: s.name, tier: s.tier })),
    [services]
  );

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const worldRef = useRef<THREE.Group | null>(null);
  const clockRef = useRef<THREE.Clock | null>(null);
  const animateRef = useRef<number | null>(null);
  const nodeObjectsMapRef = useRef<Map<string, NodeObject>>(new Map());

  const domRef = useRef<HTMLDivElement>(null);

  // --- Derived: map services/nodes ---
  const serviceMap = new Map(services.map(s => [s._id, s]));

  // --- Effect: init Three.js scene ---
  useEffect(() => {
    if (nodeDefs.length === 0 || !domRef.current) return;

    const container = domRef.current;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      setWebglError('WebGL is not available in this browser or device.');
      return;
    }
    setWebglError(null);

    const width = container.clientWidth || container.parentElement?.clientWidth || 800;
    const height = container.clientHeight || container.parentElement?.clientHeight || 600;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
    camera.position.set(0, 2, 8);
    cameraRef.current = camera;

    const world = new THREE.Group();
    worldRef.current = world;
    scene.add(world);

    const clock = new THREE.Clock();
    clockRef.current = clock;

    // --- Lights ---
    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambient);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(5, 10, 7);
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0x4ade80, 0.3);
    fillLight.position.set(-5, -5, -5);
    scene.add(fillLight);

    // --- Node creation ---
    const nodeObjectsMap = new Map<string, NodeObject>();
    nodeObjectsMapRef.current = nodeObjectsMap;

    nodeDefs.forEach((node, idx) => {
      const tier = node.tier;
      const color = TIER_COLORS[tier] || 0x38bdf8;
      const level = TIER_LEVELS[tier] || 1;

      // Create group for position lerp
      const group = new THREE.Group();
      world.add(group);

      // Mesh - use tier-appropriate shape
      let mesh: THREE.Mesh;
      const geometryMap = {
        sphere: new THREE.SphereGeometry(1, 32, 32),
        cylinder: new THREE.CylinderGeometry(0.8, 0.8, 2, 32, 32),
        plane: new THREE.PlaneGeometry(2, 2, 32, 32),
      };
      const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color === 0xff6b5b ? 0xff3b4a : color === 0xfb923c ? 0xf57c00 : 0x3a9a6f,
        flatShading: false,
      });

      if (tier === 'Gateway') {
        // Dual-ring gyro halo
        const haloGeometry = new THREE.TorusGeometry(1.5, 0.15, 16, 64, Math.PI * 2);
        const haloMaterial = new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true, opacity: 0.6 });
        const halo = new THREE.Mesh(haloGeometry, haloMaterial);
        halo.position.y = 1.2;
        group.add(halo);

        const innerHaloGeometry = new THREE.TorusGeometry(0.7, 0.1, 16, 32, Math.PI * 2);
        const innerHalo = new THREE.Mesh(innerHaloGeometry, haloMaterial);
        innerHalo.position.y = 1.2;
        group.add(innerHalo);

        // Main sphere for gateway
        mesh = new THREE.Mesh(new THREE.SphereGeometry(1.2, 32, 32), material);
        mesh.position.y = 1.2;
      } else {
        mesh = new THREE.Mesh(geometryMap[TIER_SHAPE[tier] || 'sphere'], material);
      }

      group.add(mesh);

      // Halo mesh (outer glow)
      const haloGeometry = new THREE.SphereGeometry(1.4, 32, 32);
      const haloMaterial = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.3 });
      const halo = new THREE.Mesh(haloGeometry, haloMaterial);
      halo.position.copy(mesh.position);
      group.add(halo);

      // Halo2 mesh (inner glow animation)
      const halo2Geometry = new THREE.SphereGeometry(0.8, 16, 16);
      const halo2Material = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.15 });
      const halo2 = new THREE.Mesh(halo2Geometry, halo2Material);
      halo2.position.copy(mesh.position);
      group.add(halo2);

      // Drop line (from node to floor)
      const dropLineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, FLOOR_Y, 0),
      ]);
      const dropLineMat = new THREE.LineBasicMaterial({ color: color, opacity: 0.4, transparent: true });
      const dropLine = new THREE.Line(dropLineGeo, dropLineMat);
      world.add(dropLine);

      // Floor pad
      const floorPadGeo = new THREE.PlaneGeometry(0.5, 0.5);
      const floorPadMat = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.6 });
      const floorPad = new THREE.Mesh(floorPadGeo, floorPadMat);
      floorPad.position.set(0, FLOOR_Y + 0.05, 0);
      world.add(floorPad);

      // Label element
      const labelEl = document.createElement('div');
      labelEl.className = 'absolute bottom-4 left-1/2 -translate-x-1/2 text-xs font-medium text-slate-300 pointer-events-none';
      labelEl.textContent = node.name;
      (labelEl as any).style.display = 'none';
      document.body.appendChild(labelEl);

      // Target position (for lerp)
      const targetPos = new THREE.Vector3();

      nodeObjectsMap.set(node.id, {
        id: node.id,
        name: node.name,
        tier,
        level,
        baseColor: color,
        mesh,
        group,
        halo,
        halo2,
        dropLine,
        floorPad,
        labelEl,
        targetPos,
      });
    });

    // Deterministic layout positions per layout mode and tier level.
    const levelCounts = new Map<number, number>();
    nodeObjectsMap.forEach((no) => {
      levelCounts.set(no.level, (levelCounts.get(no.level) ?? 0) + 1);
    });
    const levelSeen = new Map<number, number>();
    let nodeIndex = 0;
    nodeObjectsMap.forEach((no) => {
      const idx = nodeIndex++;
      const seen = levelSeen.get(no.level) ?? 0;
      const levelTotal = levelCounts.get(no.level) ?? 1;
      levelSeen.set(no.level, seen + 1);
      const angle = (seen / levelTotal) * Math.PI * 2 + no.level * 0.7;
      const pos = new THREE.Vector3();
      if (state.layout === 'layered') {
        const radius = 3.5 + no.level * 1.6;
        pos.set(Math.cos(angle) * radius, 2.4 - no.level * 1.6, Math.sin(angle) * radius);
      } else if (state.layout === 'radial') {
        const radius = 2.5 + no.level * 2.5;
        pos.set(Math.cos(angle) * radius, 1.2, Math.sin(angle) * radius);
      } else {
        const radius = 4.2 + no.level * 1.5;
        pos.set(
          Math.cos(angle) * radius,
          1.6 + Math.sin((idx / Math.max(nodeObjectsMap.size, 1)) * Math.PI * 2) * 1.1,
          Math.sin(angle) * radius
        );
      }
      no.group.position.copy(pos);
      no.targetPos.copy(pos);
    });

    // --- Edge creation ---
    const edgeObjectsMap = new Map<string, EdgeObject>();

    dependencies.forEach((dep) => {
      const fromService = serviceMap.get(dep.fromServiceId);
      const toService = serviceMap.get(dep.toServiceId);
      if (!fromService || !toService) return;

      const fromNode = nodeObjectsMap.get(dep.fromServiceId);
      const toNode = nodeObjectsMap.get(dep.toServiceId);
      if (!fromNode || !toNode) return;

      // Curve: start at from, control point offset upward based on distance, end at to
      const curve = new THREE.CatmullRomCurve3([
        fromNode.group.position,
        new THREE.Vector3(0, 0, 0), // placeholder, will be updated in animate
        toNode.group.position,
      ], true);

      // Line geometry - 65 points along the curve, updated in animate
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(65 * 3), 3));
      const lineMat = new THREE.LineBasicMaterial({ color: 0x64748b, opacity: 0.5, transparent: true });
      const line = new THREE.Line(lineGeo, lineMat);
      world.add(line);

      // Pulse mesh traveling along curve
      const pulseGeo = new THREE.SphereGeometry(0.2, 12, 12);
      const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true, opacity: 0.8 });
      const pulse = new THREE.Mesh(pulseGeo, pulseMat);
      world.add(pulse);

      // Pulse glow
      const pulseGlowGeo = new THREE.SphereGeometry(0.4, 12, 12);
      const pulseGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd700, transparent: true, opacity: 0.4 });
      const pulseGlow = new THREE.Mesh(pulseGlowGeo, pulseGlowMat);
      world.add(pulseGlow);

      // Speed
      const speed = 1;

      edgeObjectsMap.set(`${dep.fromServiceId}-${dep.toServiceId}`, {
        from: dep.fromServiceId,
        to: dep.toServiceId,
        t: 0,
        curve,
        line,
        pulse,
        pulseGlow,
        speed,
      });
    });

    // --- State initialization ---
    // Compute impact BFS from selected or first critical service
    function computeImpactFrom(selected: string | undefined) {
      const impactMap = new Map<string, number>();

      // Build adjacency: from -> [to, ...] (downstream direction)
      const adj = new Map<string, string[]>();
      dependencies.forEach((e) => {
        const key = e.fromServiceId;
        const arr = adj.get(key) || [];
        arr.push(e.toServiceId);
        adj.set(key, arr);
      });

      // BFS
      const queue: [string, number][] = [];
      if (selected && serviceMap.has(selected)) {
        queue.push([selected, 0]);
        impactMap.set(selected, 0);
      } else if (services.length > 0) {
        // Start from first critical service, then standard, then internal
        for (const s of services) {
          if (s.tier === 'critical') {
            queue.push([s._id, 0]);
            impactMap.set(s._id, 0);
            break;
          }
        }
        if (queue.length === 0) {
          queue.push([services[0]._id, 0]);
          impactMap.set(services[0]._id, 0);
        }
      }

      while (queue.length > 0) {
        const [current, hop] = queue.shift()!;
        const nextHop = hop + 1;
        const neighbors = adj.get(current) || [];
        for (const next of neighbors) {
          if (!impactMap.has(next)) {
            impactMap.set(next, nextHop);
            queue.push([next, nextHop]);
          }
        }
      }

      return impactMap;
    }

    const initialSelected = selectedServiceId || (services.length > 0 ? services[0]._id : undefined);
    const impactMap = initialSelected ? computeImpactFrom(initialSelected) : new Map();

    // Apply impact to node objects
    nodeObjectsMap.forEach((no) => {
      const hop = impactMap.get(no.id) ?? -1;
      no.group.userData.impactHop = hop;
    });

    // --- Orbit controls (manual, no auto-dispose) ---
    let camTheta = 0.68;
    let camPhi = 1.04;
    let camRadius = 21.5;

    function updateCameraPosition() {
      camera.position.x = camRadius * Math.sin(camPhi) * Math.cos(camTheta);
      camera.position.y = camRadius * Math.sin(camPhi) * Math.sin(camTheta);
      camera.position.z = camRadius * Math.cos(camPhi);
      camera.lookAt(world.position);
    }

    updateCameraPosition();

    // --- Event listeners ---
    const resizeHandler = () => {
      const w = container.clientWidth || container.parentElement?.clientWidth || width;
      const h = container.clientHeight || container.parentElement?.clientHeight || height;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', resizeHandler);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resizeHandler) : null;
    resizeObserver?.observe(container);

    // Mouse / touch interaction
    let isMouseDown = false;
    let lastMouse = { x: 0, y: 0 };
    let draggedNodeId: string | null = null;

    const rendererDom = renderer.domElement;

    rendererDom.addEventListener('mousedown', (e) => {
      isMouseDown = true;
      lastMouse = { x: e.clientX, y: e.clientY };
      // Check hit
      const rect = rendererDom.getBoundingClientRect();
      const mouse = new THREE.Vector2();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(
        world.children.filter(c => (c as any).isMesh || (c as any).isLine),
        true
      );

      if (intersects.length > 0) {
        const intersected = intersects[0].object;
        // Find the node whose group contains this mesh
        for (const [id, no] of nodeObjectsMap.entries()) {
          if (no.group.children.includes(intersected) || no.mesh === intersected || no.halo === intersected) {
            draggedNodeId = id;
            break;
          }
        }
        for (const [id, eo] of edgeObjectsMap.entries()) {
          if (eo.line.children.includes(intersected) || eo.pulse.children.includes(intersected)) {
            // handle edge click
          }
        }
      }
    });

    rendererDom.addEventListener('mouseup', (e) => {
      isMouseDown = false;
      if (draggedNodeId) {
        // Reset position on release
        const no = nodeObjectsMap.get(draggedNodeId);
        if (no) {
          no.targetPos.copy(no.group.position);
        }
        draggedNodeId = null;
      }
    });

    rendererDom.addEventListener('mousemove', (e) => {
      if (!isMouseDown || !draggedNodeId) return;
      const no = nodeObjectsMap.get(draggedNodeId);
      if (!no) return;
      const rect = rendererDom.getBoundingClientRect();
      const mouseX = (e.clientX - rect.left) / rect.width;
      const mouseY = (e.clientY - rect.top) / rect.height;
      // Simple orbital move around dragged node
      no.targetPos.x = (mouseX - 0.5) * 10;
      no.targetPos.y = (mouseY - 0.5) * 10;
      no.targetPos.z = (mouseX - 0.5) * 10;
    });

    rendererDom.addEventListener('click', (e) => {
      const rect = rendererDom.getBoundingClientRect();
      const mouse = new THREE.Vector2();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(
        world.children.filter(c => (c as any).isMesh || (c as any).isLine),
        true
      );

      if (intersects.length > 0) {
        const intersected = intersects[0].object;
        let clickedId: string | undefined;

        // Find which node was clicked
        for (const [id, no] of nodeObjectsMap.entries()) {
          // Check if intersected is part of this node's group
          const groupMeshes = [no.mesh, no.halo, ...(no.halo2 ? [no.halo2] : [])];
          if (groupMeshes.some(m => m === intersected)) {
            clickedId = id;
            break;
          }
        }

        if (clickedId && state.mode === 'simulate') {
          onBlast?.(clickedId);
          showToast(`Blast triggered on ${clickedId}`);
        } else if (clickedId && state.mode === 'inspect') {
          onSelect?.(clickedId);
          showToast(`Inspect: traced connections from ${clickedId}`);
        }
      }
    });

    // Keyboard shortcuts
    const keydownHandler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setState(s => {
          const next = !s.autoRotate;
          showToast(next ? 'Auto-rotate ON' : 'Auto-rotate paused');
          return { ...s, autoRotate: next };
        });
      } else if (e.key === 'r' || e.key === 'R') {
        camTheta = 0.68;
        camPhi = 1.04;
        camRadius = 21.5;
        updateCameraPosition();
        showToast('Camera reset');
      } else if (e.key === 'Escape') {
        onHeal?.('all');
        showToast('Heal all triggered');
      } else if (e.key === 'l' || e.key === 'L') {
        const next = LAYOUTS[(LAYOUTS.indexOf(state.layout) + 1) % LAYOUTS.length];
        setState(s => ({ ...s, layout: next }));
        showToast(`Layout: ${next}`);
      }
    };
    window.addEventListener('keydown', keydownHandler);

    // --- Control buttons (from DOM refs) ---
    // These would be wired from the parent App component's UI
    // For now, we expose functions via state setters

    // --- Animation loop ---
    function animate() {
      animateRef.current = requestAnimationFrame(animate);

      const dt = Math.min(clockRef.current!.getDelta(), 0.05);
      const elapsed = clockRef.current!.elapsedTime;

      if (state.autoRotate && !state.isDragging) {
        world.rotation.y += dt * 0.11;
      }

      // Radar sweep
      const radarElement = domRef.current!.querySelector('[data-radar]');
      if (radarElement) {
        // radar sweep logic would go here
      }

      // Smooth node interpolation, depth drop-lines, and glow pulse
      nodeObjectsMap.forEach((o, id) => {
        // Lerp target position
        o.group.position.lerp(o.targetPos, Math.min(1, dt * 4.8));

        // Rotate
        o.mesh.rotation.y += dt * 0.24;

        // Halo rotation
        o.halo.rotation.z += dt * (o.group.userData.impactHop === 0 ? 1.9 : 0.42);

        if (o.halo2) {
          o.halo2.rotation.x += dt * 0.35;
          o.halo2.rotation.z -= dt * 0.28;
        }

        // Scale pulse (origin beats)
        const isOrigin = o.group.userData.impactHop === 0;
        const s = isOrigin ? 1 + Math.sin(elapsed * 5.2) * 0.09 : 1;
        o.mesh.scale.setScalar(s);

        // Update drop line + floor pad
        const dArr = o.dropLine.geometry.attributes.position.array;
        dArr[0] = o.group.position.x; dArr[1] = o.group.position.y; dArr[2] = o.group.position.z;
        dArr[3] = o.group.position.x; dArr[4] = FLOOR_Y; dArr[5] = o.group.position.z;
        o.dropLine.geometry.attributes.position.needsUpdate = true;
        o.floorPad.position.set(o.group.position.x, FLOOR_Y + 0.05, o.group.position.z);
      });

      // Update curved Bezier arcs & glowing pulses
      edgeObjectsMap.forEach(e => {
        const a = nodeObjectsMap.get(e.from);
        const b = nodeObjectsMap.get(e.to);
        if (!a || !b) return;

        // Mid point for curve control
        const dist = a.group.position.distanceTo(b.group.position);
        const midY = Math.min(2.8, dist * 0.22);

        e.curve.points = [
          a.group.position.clone(),
          new THREE.Vector3(0, midY, 0),
          b.group.position.clone(),
        ];

        const pts = e.curve.getPoints(64);
        const posArr = e.line.geometry.attributes.position.array;
        for (let i = 0; i <= 64; i++) {
          posArr[i * 3] = pts[i].x;
          posArr[i * 3 + 1] = pts[i].y;
          posArr[i * 3 + 2] = pts[i].z;
        }
        e.line.geometry.attributes.position.needsUpdate = true;

        // Traveling pulse
        const activeBlast = state.impactMap.has(e.from) && state.impactMap.has(e.to);
        e.t = (e.t + dt * e.speed * state.pulseSpeed * (activeBlast ? 2.2 : 1)) % 1;
        const pt = e.curve.getPointAt(e.t);
        e.pulse.position.copy(pt);
        e.pulseGlow.position.copy(pt);
      });

      // Expanding shockwaves
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.age += dt;
        const progress = sw.age / sw.maxAge;
        if (progress >= 1) {
          world.remove(sw.mesh);
          sw.mesh.geometry.dispose();
          const mats = Array.isArray(sw.mesh.material) ? sw.mesh.material : [sw.mesh.material];
          mats.forEach(mat => mat.dispose());
          shockwaves.splice(i, 1);
        } else {
          const easeOut = 1 - Math.pow(1 - progress, 3);
          const scale = 1 + easeOut * sw.maxScale;
          sw.mesh.scale.set(scale, scale, scale);
          const mats = Array.isArray(sw.mesh.material) ? sw.mesh.material : [sw.mesh.material];
          mats.forEach(mat => (mat as THREE.MeshStandardMaterial).opacity = (1 - progress) * 0.85);
        }
      }

      world.updateMatrixWorld();
      renderer.render(scene, camera);
    }

    // Start animation
    animate();

    // --- Show toast helper (exported for parent use) ---
    function showToast(message: string) {
      // Create toast if not exists
      let toast = document.getElementById('blastradius-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'blastradius-toast';
        toast.style.cssText = `
          position: fixed; bottom: 2rem; left: 50%; transform: translateX(-50%);
          background: #1e293b; color: #f1f5f9; padding: 0.75rem 1.25rem;
          border-radius: 0.5rem; font-size: 0.875rem; z-index: 1000;
          box-shadow: 0 4px 12px rgba(0,0,0,0.5);
        `;
        document.body.appendChild(toast);
      }
      toast.textContent = message;
      toast.style.opacity = '1';
      setTimeout(() => { toast.style.opacity = '0'; }, 3000);
    }

    // --- PNG Snapshot ---
    const generateSnapshot = () => {
      renderer.render(scene, camera);
      const link = document.createElement('a');
      link.download = 'blastradius-3d-canvas.png';
      link.href = renderer.domElement.toDataURL('image/png');
      link.click();
    };

    // We'll expose generateSnapshot via a ref for the parent to wire up

    // --- Cleanup ---
    return () => {
      if (animateRef.current) {
        cancelAnimationFrame(animateRef.current);
      }
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resizeHandler);
      window.removeEventListener('keydown', keydownHandler);
      // Remove label elements
      nodeObjectsMap.forEach(no => {
        if (no.labelEl && no.labelEl.parentNode) {
          no.labelEl.parentNode.removeChild(no.labelEl);
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      worldRef.current = null;
      clockRef.current = null;
    };
  }, [nodeDefs, state.layout, state.theme, selectedServiceId, services, dependencies]);

  // --- Effect: rebuild graph when state or data changes ---
  useEffect(() => {
    // Recompute impact map when selectedServiceId changes
    if (selectedServiceId) {
      function computeImpactFrom(selected: string) {
        const impactMap = new Map<string, number>();
        const adj = new Map<string, string[]>();
        dependencies.forEach((e) => {
          const key = e.fromServiceId;
          const arr = adj.get(key) || [];
          arr.push(e.toServiceId);
          adj.set(key, arr);
        });
        const queue: [string, number][] = [[selected, 0]];
        impactMap.set(selected, 0);
        const visited = new Set([selected]);
        while (queue.length > 0) {
          const [current, hop] = queue.shift()!;
          const nextHop = hop + 1;
          const neighbors = adj.get(current) || [];
          for (const next of neighbors) {
            if (!visited.has(next)) {
              impactMap.set(next, nextHop);
              visited.add(next);
              queue.push([next, nextHop]);
            }
          }
        }
        return impactMap;
      }
      // Apply impact
      const nodeObjectsMap = nodeObjectsMapRef.current;
      nodeObjectsMap.forEach((no: NodeObject) => {
        const hop = computeImpactFrom(selectedServiceId!).get(no.id) ?? -1;
        no.group.userData.impactHop = hop;
      });
    }
  }, [selectedServiceId, dependencies]);

  // --- Expose generateSnapshot ---
  const generateSnapshot = useCallback(() => {
    // TODO: implement snapshot generation
  }, []);
  const snapshotRef = useRef(generateSnapshot);

  // --- Render the canvas container; Three.js mounts into domRef ---
  return (
    <div className="relative w-full h-full min-h-[520px] rounded border border-gray-200 overflow-hidden bg-slate-950">
      {webglError ? (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center p-6 text-center"
        >
          <div>
            <p className="text-sm font-semibold text-slate-100">3D view unavailable</p>
            <p className="mt-1 text-xs text-slate-400">{webglError}</p>
          </div>
        </div>
      ) : (
        <div ref={domRef} className="absolute inset-0" />
      )}
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 z-10 px-3 py-1.5 text-xs font-medium rounded bg-white/90 text-gray-900 hover:bg-white shadow"
        >
          Exit 3D
        </button>
      )}
    </div>
  );
}

// Helper to get the container ref
BlastRadius3D.displayName = 'BlastRadius3D';

export function useBlastRadius3DContainer({
  services,
  dependencies,
  selectedServiceId,
  onSelect,
  onBlast,
  onHeal,
}: BlastRadius3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    // Render the component - the canvas is created inside
    // We just need to ensure the container exists and resize
    const resize = () => {
      if (containerRef.current) {
        containerRef.current.style.height = 'calc(100vh - 4rem)';
        containerRef.current.style.width = '100%';
      }
    };
    resize();

    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  return containerRef;
}