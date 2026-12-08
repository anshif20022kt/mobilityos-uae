import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { ShowcaseCarItem } from "./CarShowcaseRow";

interface HeroThreeStageProps {
  car: ShowcaseCarItem;
  onUnavailable: () => void;
  onSwipeNext: () => void;
  onSwipePrev: () => void;
}

function resolveCarHex(colour?: string | null): number {
  const c = (colour || "").toLowerCase();
  if (c.includes("black") || c.includes("obsidian")) return 0x161b26;
  if (c.includes("blue") || c.includes("midnight")) return 0x1b3a6f;
  if (c.includes("red") || c.includes("crimson")) return 0x9b1c24;
  if (c.includes("silver") || c.includes("metallic")) return 0xc2cad6;
  if (c.includes("sand") || c.includes("desert")) return 0xc6a982;
  if (c.includes("slate") || c.includes("grey")) return 0x4b5563;
  return 0xeef2f7;
}

function buildProceduralCarMesh(car: ShowcaseCarItem): THREE.Group {
  const group = new THREE.Group();
  const cat = (car.category || "sedan").toLowerCase();
  const isSuv = cat === "suv" || cat === "luxury";
  const isPickup = cat === "pickup";

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: resolveCarHex(car.colour),
    metalness: 0.72,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.15,
    roughness: 0.06,
    transmission: 0.25,
    clearcoat: 1.0,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x181c24,
    metalness: 0.4,
    roughness: 0.65,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee9,
    metalness: 0.92,
    roughness: 0.22,
  });

  // Sculpted lower body silhouette extruded cleanly across width
  const shape = new THREE.Shape();
  if (isSuv) {
    shape.moveTo(-2.1, 0.28);
    shape.lineTo(2.05, 0.28);
    shape.lineTo(2.15, 0.66);
    shape.lineTo(1.22, 0.92);
    shape.lineTo(0.65, 1.46);
    shape.lineTo(-1.45, 1.44);
    shape.lineTo(-2.02, 0.88);
    shape.closePath();
  } else if (isPickup) {
    shape.moveTo(-2.2, 0.30);
    shape.lineTo(2.1, 0.30);
    shape.lineTo(2.15, 0.82);
    shape.lineTo(1.05, 0.92);
    shape.lineTo(0.62, 1.48);
    shape.lineTo(-0.45, 1.46);
    shape.lineTo(-0.62, 0.88);
    shape.lineTo(-2.15, 0.88);
    shape.closePath();
  } else {
    shape.moveTo(-2.12, 0.24);
    shape.lineTo(2.08, 0.24);
    shape.lineTo(2.16, 0.56);
    shape.lineTo(1.08, 0.82);
    shape.lineTo(0.32, 1.28);
    shape.lineTo(-1.05, 1.24);
    shape.lineTo(-1.92, 0.80);
    shape.closePath();
  }

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.08,
    bevelThickness: 0.09,
  });
  extrudeGeo.translate(0, 0, -0.86);
  const bodyMesh = new THREE.Mesh(extrudeGeo, paintMat);
  bodyMesh.castShadow = true;
  group.add(bodyMesh);

  // Dark glass cabin insert
  const cabinGeo = new THREE.BoxGeometry(isSuv ? 1.85 : 1.55, isSuv ? 0.42 : 0.34, 1.62);
  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.position.set(isSuv ? -0.35 : -0.25, isSuv ? 1.18 : 1.02, 0);
  group.add(cabin);

  // Wheels + machined alloy rims
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 28);
  tireGeo.rotateX(Math.PI / 2);
  const alloyGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.26, 20);
  alloyGeo.rotateX(Math.PI / 2);

  const wheelPositions: Array<[number, number]> = [
    [-1.32, 0.90],
    [-1.32, -0.90],
    [1.30, 0.90],
    [1.30, -0.90],
  ];
  for (const [wx, wz] of wheelPositions) {
    const tire = new THREE.Mesh(tireGeo, trimMat);
    tire.position.set(wx, 0.36, wz);
    tire.castShadow = true;
    const alloy = new THREE.Mesh(alloyGeo, rimMat);
    alloy.position.set(wx, 0.36, wz);
    group.add(tire, alloy);
  }

  // Headlight DRL strips
  const drlMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const drlGeo = new THREE.BoxGeometry(0.06, 0.08, 0.38);
  for (const lz of [-0.62, 0.62]) {
    const lamp = new THREE.Mesh(drlGeo, drlMat);
    lamp.position.set(2.19, 0.56, lz);
    group.add(lamp);
  }

  // Gold studio turntable plinth ring under chassis
  const plinthGeo = new THREE.RingGeometry(2.35, 2.48, 64);
  plinthGeo.rotateX(-Math.PI / 2);
  const plinthMat = new THREE.MeshBasicMaterial({
    color: 0xd97706,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  });
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = 0.02;
  group.add(plinth);

  return group;
}

export function HeroThreeStage({
  car,
  onUnavailable,
  onSwipeNext,
  onSwipePrev,
}: HeroThreeStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const carGroupRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const dragRef = useRef<{ active: boolean; x: number; rotY: number }>({
    active: false,
    x: 0,
    rotY: -0.58,
  });

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
    } catch {
      onUnavailable();
      return;
    }

    const width = host.clientWidth || 560;
    const height = host.clientHeight || 340;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    camera.position.set(4.8, 2.05, 5.1);
    camera.lookAt(0, 0.65, 0);

    // Radial soft shadow decal canvas texture on floor
    const sCanvas = document.createElement("canvas");
    sCanvas.width = 256;
    sCanvas.height = 256;
    const sCtx = sCanvas.getContext("2d");
    if (sCtx) {
      const grad = sCtx.createRadialGradient(128, 128, 20, 128, 128, 120);
      grad.addColorStop(0, "rgba(2, 4, 12, 0.82)");
      grad.addColorStop(1, "rgba(2, 4, 12, 0)");
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 256, 256);
    }
    const shadowTex = new THREE.CanvasTexture(sCanvas);
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.8, 3.6),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.01;
    scene.add(shadowPlane);

    const mesh = buildProceduralCarMesh(car);
    mesh.rotation.y = dragRef.current.rotY;
    scene.add(mesh);
    carGroupRef.current = mesh;

    const handleResize = () => {
      if (!containerRef.current) return;
      const w = containerRef.current.clientWidth || 560;
      const h = containerRef.current.clientHeight || 340;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    let raf = 0;
    const tick = () => {
      if (carGroupRef.current && !dragRef.current.active) {
        dragRef.current.rotY += 0.0035;
        carGroupRef.current.rotation.y = dragRef.current.rotY;
      }
      renderer.render(scene, camera);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", handleResize);
      pmrem.dispose();
      shadowTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [onUnavailable]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (carGroupRef.current) {
      scene.remove(carGroupRef.current);
    }
    const nextMesh = buildProceduralCarMesh(car);
    nextMesh.rotation.y = dragRef.current.rotY;
    scene.add(nextMesh);
    carGroupRef.current = nextMesh;
  }, [car]);

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => {
        dragRef.current.active = true;
        dragRef.current.x = e.clientX;
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active || !carGroupRef.current) return;
        const dx = e.clientX - dragRef.current.x;
        dragRef.current.x = e.clientX;
        dragRef.current.rotY += dx * 0.01;
        carGroupRef.current.rotation.y = dragRef.current.rotY;
      }}
      onPointerUp={(e) => {
        const dx = e.clientX - dragRef.current.x;
        dragRef.current.active = false;
        if (dx <= -70) onSwipeNext();
        else if (dx >= 70) onSwipePrev();
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      className="relative w-full h-[260px] sm:h-[340px] cursor-grab active:cursor-grabbing select-none"
      aria-label={`${car.year} ${car.make} ${car.model} 3D stage`}
    />
  );
}
