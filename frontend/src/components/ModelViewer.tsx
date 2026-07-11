import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { Geometry, GeomNode } from "../api";

const MM = 0.001; // mm -> scene metres
const DEG = Math.PI / 180;
const INTRO_MS = 4000; // cinematic reveal duration
const WATER_MS = 2400; // water-fill animation duration

const SYSTEM_LABEL: Record<string, string> = {
  // general (any structure)
  superstructure: "Superstructure",
  substructure: "Substructure",
  foundation: "Foundation",
  appurtenance: "Appurtenances",
  other: "Other",
  // water-tank parametric path
  structure: "Structure",
  container: "Container",
  water: "Water",
  access: "Access",
  // building massing
  basement: "Basements",
  floors: "Floors",
  core: "Circulation core",
};

// The vertical half-extent of a node, for placing its floating label at the top.
function topOffset(n: GeomNode): number {
  if (n.shape === "box") return ((n.sy ?? 0) / 2) * MM;
  if (n.shape === "cylinder" || n.shape === "tube") return ((n.height ?? 0) / 2) * MM;
  return 0;
}

// Short "name — key dims" for the floating label.
function labelText(n: GeomNode): string {
  const tail = n.dims_note.includes("—") ? n.dims_note.split("—")[1].trim() : "";
  return tail ? `${n.label}\n${tail}` : n.label;
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

function buildMesh(n: GeomNode): THREE.Mesh | null {
  let geo: THREE.BufferGeometry | null = null;
  const pos = new THREE.Vector3((n.cx ?? 0) * MM, (n.cy ?? 0) * MM, (n.cz ?? 0) * MM);
  let useMeshPosition = false;

  if (n.shape === "box") {
    geo = new THREE.BoxGeometry((n.sx ?? 0) * MM, (n.sy ?? 0) * MM, (n.sz ?? 0) * MM);
    useMeshPosition = true;
  } else if (n.shape === "cylinder") {
    const r = (n.radius ?? 0) * MM;
    geo = new THREE.CylinderGeometry(r, r, (n.height ?? 0) * MM, 48);
    useMeshPosition = true;
  } else if (n.shape === "tube") {
    const outer = (n.radius ?? 0) * MM;
    const inner = (n.inner_radius ?? 0) * MM;
    const h = (n.height ?? 0) * MM;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 48 });
    geo.rotateX(-Math.PI / 2);
    geo.translate((n.cx ?? 0) * MM, (n.cy ?? 0) * MM - h / 2, (n.cz ?? 0) * MM);
  } else if (n.shape === "helix") {
    const pts: THREE.Vector3[] = [];
    const turns = n.turns ?? 3;
    const N = 220;
    const r = (n.radius ?? 0) * MM;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = THREE.MathUtils.lerp((n.y0 ?? 0) * MM, (n.y1 ?? 0) * MM, t);
      const a = t * turns * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N, (n.tube_r ?? 60) * MM, 6, false);
  }
  if (!geo) return null;

  const transparent = n.opacity < 1;
  const side = n.shape === "tube" || n.kind === "water" ? THREE.DoubleSide : THREE.FrontSide;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(n.color),
    roughness: n.kind === "water" ? 0.18 : 0.72,
    metalness: 0.05,
    transparent,
    opacity: n.opacity,
    depthWrite: !transparent,
    side,
  });
  const mesh = new THREE.Mesh(geo, mat);
  if (useMeshPosition) {
    mesh.position.copy(pos);
    if (n.shape === "box" && n.rot_y) mesh.rotation.y = n.rot_y * DEG;
  }
  mesh.castShadow = n.kind !== "water";
  mesh.receiveShadow = true;
  mesh.userData.node = n;
  mesh.userData.origSide = side;

  // Crisp CAD-style edge lines (skip water + helix — they read better smooth).
  if (n.kind !== "water" && n.shape !== "helix") {
    const eg = new THREE.EdgesGeometry(geo, 28);
    const em = new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.35 });
    mesh.add(new THREE.LineSegments(eg, em));
  }
  return mesh;
}

export function ModelViewer({
  geometry,
  onGotoPage,
}: {
  geometry: Geometry;
  onGotoPage?: (pageIndex: number, label?: string) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const klRef = useRef<HTMLSpanElement>(null);
  const [selected, setSelected] = useState<GeomNode | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [labels, setLabels] = useState(true);
  const [section, setSection] = useState(false);
  const ctl = useRef<{
    setVisible: (h: Set<string>) => void;
    setLabels: (on: boolean) => void;
    setSection: (on: boolean) => void;
    highlight: (id: string | null) => void;
    reset: () => void;
    replay: () => void;
    snapshot: () => void;
  } | null>(null);

  const systems = useMemo(
    () => (geometry.systems ?? []).filter((s) => geometry.nodes?.some((n) => n.system === s)),
    [geometry],
  );

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !geometry.available || !geometry.nodes?.length) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b1120");

    const groups: Record<string, THREE.Group> = {};
    const pickables: THREE.Mesh[] = [];
    const labelGroup = new THREE.Group();
    const seenLabels = new Set<string>();
    const box = new THREE.Box3();

    for (const n of geometry.nodes) {
      const mesh = buildMesh(n);
      if (!mesh) continue;
      (groups[n.system] ??= new THREE.Group()).add(mesh);
      pickables.push(mesh);
      box.expandByObject(mesh);
      // One floating label per distinct element (at its first instance).
      if (!seenLabels.has(n.label)) {
        seenLabels.add(n.label);
        const div = document.createElement("div");
        div.className = "model-label";
        div.textContent = labelText(n);
        const obj = new CSS2DObject(div);
        obj.position.set((n.cx ?? 0) * MM, (n.cy ?? 0) * MM + topOffset(n) + 0.25, (n.cz ?? 0) * MM);
        labelGroup.add(obj);
      }
    }
    Object.entries(groups).forEach(([sys, g]) => {
      g.name = sys;
      scene.add(g);
    });
    scene.add(labelGroup);

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.5 || 10;
    scene.fog = new THREE.Fog(0x0b1120, radius * 5, radius * 16);

    const cam = new THREE.PerspectiveCamera(45, mount.clientWidth / Math.max(1, mount.clientHeight), 0.1, 2000);
    const homePos = () =>
      cam.position.set(center.x + radius * 1.7, center.y + radius * 1.0, center.z + radius * 2.5);
    homePos();

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.localClippingEnabled = true;
    mount.appendChild(renderer.domElement);

    const labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(mount.clientWidth, mount.clientHeight);
    labelRenderer.domElement.style.position = "absolute";
    labelRenderer.domElement.style.top = "0";
    labelRenderer.domElement.style.left = "0";
    labelRenderer.domElement.style.pointerEvents = "none";
    mount.appendChild(labelRenderer.domElement);

    scene.add(new THREE.HemisphereLight(0xdfe7ff, 0x2a2f3a, 1.0));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(center.x + radius * 2, center.y + radius * 3, center.z + radius * 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -radius * 2.5; sc.right = radius * 2.5; sc.top = radius * 2.5; sc.bottom = -radius * 2.5;
    sc.near = 0.1; sc.far = radius * 14;
    scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 5, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: "#111827", roughness: 1 }),
    );
    ground.position.y = box.min.y;
    ground.receiveShadow = true;
    scene.add(ground);
    const grid = new THREE.GridHelper(radius * 10, 40, 0x334155, 0x1e293b);
    grid.position.y = box.min.y + 0.002;
    scene.add(grid);

    // 1.7 m human silhouette — instant sense of scale next to the structure.
    const figureParts: THREE.Mesh[] = [];
    if (radius > 1.5) {
      const figMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 1.05, 4, 12), figMat);
      body.position.y = 0.69;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), figMat);
      head.position.y = 1.56;
      const fig = new THREE.Group();
      fig.add(body, head);
      figureParts.push(body, head);
      body.castShadow = head.castShadow = true;
      fig.position.set(
        center.x + Math.min(radius * 0.95, Math.max(size.x, size.z) / 2 + 1.4),
        box.min.y,
        center.z + 1.5,
      );
      scene.add(fig);
      const div = document.createElement("div");
      div.className = "model-label";
      div.textContent = "1.7 m";
      const tag = new CSS2DObject(div);
      tag.position.copy(fig.position).y += 1.95;
      labelGroup.add(tag);
    }

    const controls = new OrbitControls(cam, renderer.domElement);
    controls.enableDamping = true;
    controls.target.copy(center);
    controls.maxPolarAngle = Math.PI / 2 + 0.15;
    controls.minDistance = radius * 0.5;
    controls.maxDistance = radius * 10;
    controls.update();

    // ---- cinematic intro orbit (deterministic; click to skip) -------------
    const intro = { active: true, t0: performance.now() };
    controls.enabled = false;
    const END_ANG = Math.atan2(2.5, 1.7); // ends exactly at the home camera pose
    const introPose = (e: number) => {
      const ang = END_ANG - (1 - e) * 4.2; // ~240° sweep
      const dist = radius * (3.02 + 1.3 * (1 - e));
      const y = THREE.MathUtils.lerp(box.min.y + radius * 0.12, center.y + radius * 1.0, e);
      cam.position.set(center.x + Math.cos(ang) * dist, y, center.z + Math.sin(ang) * dist);
      cam.lookAt(center);
    };

    // ---- water-fill animation (tank path only) -----------------------------
    const waterMesh = pickables.find((m) => (m.userData.node as GeomNode).kind === "water") ?? null;
    const wNode = waterMesh?.userData.node as GeomNode | undefined;
    const water = waterMesh && wNode
      ? {
          h: (wNode.height ?? 0) * MM,
          cy: (wNode.cy ?? 0) * MM,
          vol: geometry.meta?.computed_volume_kl ?? null,
          start: null as number | null,
          done: false,
        }
      : null;
    const setWaterLevel = (s: number) => {
      if (!waterMesh || !water) return;
      waterMesh.scale.y = s;
      waterMesh.position.y = water.cy - (water.h / 2) * (1 - s);
      if (klRef.current && water.vol != null) klRef.current.textContent = (water.vol * s).toFixed(1);
    };
    if (water) setWaterLevel(0.02);
    const startWater = (now: number) => {
      if (water && !water.done && water.start == null) water.start = now;
    };
    const endIntro = () => {
      intro.active = false;
      homePos();
      controls.enabled = true;
      controls.target.copy(center);
      controls.update();
      startWater(performance.now());
    };

    // ---- live section cut ---------------------------------------------------
    const clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), center.x);
    const applySection = (on: boolean) => {
      pickables.forEach((m) => {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.clippingPlanes = on ? [clipPlane] : null;
        mat.clipShadows = on;
        mat.side = on ? THREE.DoubleSide : (m.userData.origSide as THREE.Side);
        mat.needsUpdate = true;
        m.children.forEach((c) => {
          const lm = (c as THREE.LineSegments).material as THREE.LineBasicMaterial;
          if (lm) lm.clippingPlanes = on ? [clipPlane] : null;
        });
      });
    };

    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (intro.active) endIntro(); // click skips the cinematic
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      ray.setFromCamera(ndc, cam);
      const hit = ray.intersectObjects(pickables, false).find((h) => h.object.visible);
      setSelected(hit ? (hit.object.userData.node as GeomNode) : null);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    let lit: THREE.Mesh | null = null;
    const highlight = (id: string | null) => {
      if (lit) {
        (lit.material as THREE.MeshStandardMaterial).emissive.setHex(0x000000);
        lit = null;
      }
      if (!id) return;
      const m = pickables.find((p) => (p.userData.node as GeomNode).id === id);
      if (m) {
        (m.material as THREE.MeshStandardMaterial).emissive.setHex(0x2563eb);
        (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6;
        lit = m;
      }
    };

    ctl.current = {
      setVisible: (h) => Object.entries(groups).forEach(([s, g]) => (g.visible = !h.has(s))),
      setLabels: (on) => (labelGroup.visible = on),
      setSection: applySection,
      highlight,
      reset: () => {
        if (intro.active) endIntro();
        homePos();
        controls.target.copy(center);
        controls.update();
      },
      replay: () => {
        intro.active = true;
        intro.t0 = performance.now();
        controls.enabled = false;
        if (water) {
          water.start = null;
          water.done = false;
          setWaterLevel(0.02);
        }
      },
      snapshot: () => {
        renderer.render(scene, cam); // fresh frame in the same task so the buffer is valid
        const a = document.createElement("a");
        a.href = renderer.domElement.toDataURL("image/png");
        a.download = "nirman-truth3d.png";
        a.click();
      },
    };

    const ro = new ResizeObserver(() => {
      const w = mount.clientWidth, h = mount.clientHeight;
      if (!w || !h) return;
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      renderer.setSize(w, h);
      labelRenderer.setSize(w, h);
    });
    ro.observe(mount);

    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (intro.active) {
        const t = Math.min(1, (now - intro.t0) / INTRO_MS);
        introPose(easeInOutCubic(t));
        if (t >= 1) endIntro();
      } else {
        controls.update();
      }
      if (water && water.start != null && !water.done) {
        const t = Math.min(1, (now - water.start) / WATER_MS);
        setWaterLevel(0.02 + 0.98 * easeOutCubic(t));
        if (t >= 1) water.done = true;
      }
      renderer.render(scene, cam);
      labelRenderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      controls.dispose();
      pickables.forEach((m) => {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        m.children.forEach((c) => {
          const ls = c as THREE.LineSegments;
          ls.geometry?.dispose();
          (ls.material as THREE.Material | undefined)?.dispose();
        });
      });
      figureParts.forEach((m) => m.geometry.dispose());
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      mount.removeChild(labelRenderer.domElement);
      ctl.current = null;
    };
  }, [geometry]);

  useEffect(() => {
    ctl.current?.setVisible(hidden);
  }, [hidden]);
  useEffect(() => {
    ctl.current?.highlight(selected?.id ?? null);
  }, [selected]);
  useEffect(() => {
    ctl.current?.setLabels(labels);
  }, [labels]);
  useEffect(() => {
    ctl.current?.setSection(section);
  }, [section]);

  if (!geometry.available) {
    return (
      <div className="flex h-full items-center justify-center bg-surface p-8 text-center">
        <div className="max-w-sm text-sm text-muted">
          No 3D model yet. {geometry.reason ?? "Run structure mapping on this document first."}
        </div>
      </div>
    );
  }

  const meta = geometry.meta;
  const structureType = geometry.structure_type ?? meta?.structure_type;
  const isTank = meta?.capacity_kl != null;
  const toggle = (sys: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(sys)) next.delete(sys);
      else next.add(sys);
      return next;
    });

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b1120]">
      <div ref={mountRef} className="relative h-full w-full" />

      {meta && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white/90 backdrop-blur">
          <div className="font-semibold capitalize">
            Truth-3D · {structureType ?? "structure"}
          </div>
          <div className="mt-0.5 text-white/60">
            {isTank
              ? `${meta.capacity_kl} KL · ${((meta.staging_height_mm ?? 0) / 1000).toFixed(0)} m staging · ${meta.columns} columns`
              : `${meta.element_count ?? 0} main elements`}
            {meta.location ? ` · ${meta.location}` : ""}
          </div>
          {isTank && (
            <div className="mt-0.5 text-[#38bdf8]">
              computed water volume ≈ <span ref={klRef}>{meta.computed_volume_kl}</span> KL
            </div>
          )}
        </div>
      )}

      <div className="absolute right-3 top-3 w-44 rounded-lg border border-white/10 bg-black/40 p-2 text-xs text-white/90 backdrop-blur">
        <div className="mb-1.5 font-semibold uppercase tracking-wide text-white/50">Layers</div>
        {systems.map((s) => (
          <label key={s} className="flex cursor-pointer items-center gap-2 py-0.5">
            <input type="checkbox" checked={!hidden.has(s)} onChange={() => toggle(s)} className="accent-sky-400" />
            <span>{SYSTEM_LABEL[s] ?? s}</span>
          </label>
        ))}
        <label className="mt-1 flex cursor-pointer items-center gap-2 border-t border-white/10 py-1">
          <input type="checkbox" checked={labels} onChange={() => setLabels((v) => !v)} className="accent-sky-400" />
          <span>Labels</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2 py-0.5">
          <input type="checkbox" checked={section} onChange={() => setSection((v) => !v)} className="accent-sky-400" />
          <span>Section cut</span>
        </label>
        <button
          onClick={() => ctl.current?.replay()}
          className="mt-1.5 w-full rounded border border-sky-400/40 bg-sky-400/10 py-1 font-medium text-sky-300 hover:bg-sky-400/20"
        >
          ▶ Cinematic orbit
        </button>
        <div className="mt-1 flex gap-1">
          <button
            onClick={() => ctl.current?.snapshot()}
            className="flex-1 rounded border border-white/15 py-1 text-white/70 hover:bg-white/10"
            title="Download the current view as PNG"
          >
            📸 PNG
          </button>
          <button
            onClick={() => ctl.current?.reset()}
            className="flex-1 rounded border border-white/15 py-1 text-white/70 hover:bg-white/10"
          >
            Reset
          </button>
        </div>
      </div>

      {geometry.legend && geometry.legend.length > 0 && (
        <div className="absolute bottom-3 left-3 rounded-lg border border-white/10 bg-black/40 p-2 text-xs text-white/90 backdrop-blur">
          <div className="mb-1 font-semibold uppercase tracking-wide text-white/50">Grade</div>
          {geometry.legend.map((l) => (
            <div key={l.grade} className="flex items-center gap-2 py-0.5">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ background: l.color }} />
              <span className="text-white/75">{l.label}</span>
            </div>
          ))}
        </div>
      )}

      {selected && (
        <div className="absolute bottom-3 right-3 w-72 rounded-lg border border-white/10 bg-black/60 p-3 text-xs text-white/90 backdrop-blur">
          <div className="flex items-start justify-between gap-2">
            <span className="text-sm font-semibold">{selected.label}</span>
            <button onClick={() => setSelected(null)} className="text-white/50 hover:text-white">
              ✕
            </button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {selected.grade && (
              <span className="rounded px-1.5 py-0.5 text-[10px] font-medium text-black" style={{ background: selected.color }}>
                {selected.grade}
              </span>
            )}
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase text-white/70">
              {selected.kind}
            </span>
            {selected.assumed && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">assumed</span>
            )}
          </div>
          <div className="mt-2 text-white/70">{selected.dims_note}</div>
          {selected.assumed && selected.reason && (
            <div className="mt-1 text-amber-300/80">⚠ {selected.reason}</div>
          )}
          {selected.source_pages.length > 0 && (
            <div className="mt-2">
              <div className="text-white/40">Source</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {selected.source_pages.map((p) => (
                  <button
                    key={p}
                    onClick={() => onGotoPage?.(p, selected.label)}
                    className="rounded border border-sky-400/40 bg-sky-400/10 px-2 py-0.5 text-sky-300 hover:bg-sky-400/20"
                  >
                    View on sheet {p + 1}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {geometry.assumptions && geometry.assumptions.length > 0 && !selected && (
        <div className="absolute bottom-3 left-1/2 max-w-md -translate-x-1/2 rounded-lg border border-amber-400/20 bg-black/40 px-3 py-1.5 text-[11px] text-amber-200/80 backdrop-blur">
          {geometry.assumptions.length} assumption{geometry.assumptions.length > 1 ? "s" : ""} (click a part to inspect):{" "}
          {geometry.assumptions[0]}
        </div>
      )}
    </div>
  );
}
