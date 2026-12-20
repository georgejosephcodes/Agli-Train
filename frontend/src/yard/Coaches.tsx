import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { MOST, YOURS, type Coach, type Kind, type Plan } from "../lib/yard";
import type { Night } from "../lib/time";
import { models, poolMap } from "./models";

const PAINT: Record<Kind, string> = { made: "#2f7bff", late: "#ff6a1a", plain: "#aebac4", yours: "#ffc400" };
const TOTAL = MOST + YOURS;
// Blue and orange carry the meaning, so the paint keeps a little light of its own in the dark.
const glowing = (shader: { fragmentShader: string }) => {
  shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.2;");
};

interface Parked {
  x: number; z: number; size: number; tint: THREE.Color; up: number;
  to: Coach | null; hue: THREE.Color; delay: number;
}

const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), place = new THREE.Vector3(), scale = new THREE.Vector3(), white = new THREE.Color("#fff"), shown = new THREE.Color();

/** Every night is one coach. React hands over a plan, and the frame loop drives each coach to its place. */
export function Coaches({ plan, still, onNight }: { plan: Plan | null; still: boolean; onNight: (night: Night | null) => void }) {
  const { lead, car } = useMemo(models, []), pools = useMemo(poolMap, []);
  const all = useMemo<Parked[]>(() => Array.from({ length: TOTAL }, () => ({
    x: 0, z: -150, size: 0, up: 0, tint: new THREE.Color(PAINT.plain), hue: new THREE.Color(), to: null, delay: 0 })), []);
  const leads = useRef<(THREE.InstancedMesh | null)[]>([]), cars = useRef<(THREE.InstancedMesh | null)[]>([]);
  const drawn = useRef<{ lead: number[]; car: number[] }>({ lead: [], car: [] });
  const busy = useRef(true), hover = useRef(-1);

  useLayoutEffect(() => {
    all.forEach((c, i) => {
      const to = i < MOST ? plan?.coaches[i] : plan?.yours[i - MOST];
      c.to = to ?? null;
      if (!to) return;
      c.hue.set(PAINT[to.kind]);
      if (!c.size) { // a new night rolls in out of the fog
        c.x = to.x;
        c.z = to.z - 70;
        c.tint.copy(c.hue);
      }
      c.delay = still ? 0 : Math.min(0.7, -to.z * 0.006 + Math.abs(to.x - c.x) * 0.02);
    });
    busy.current = true;
  }, [plan, still, all]);

  useFrame((_, delta) => {
    if (!busy.current) return;
    const dt = Math.min(delta, 0.1), go = still ? 1 : 1 - Math.exp(-dt * 3), counts = { lead: 0, car: 0 };
    let far = 0;
    all.forEach((c, i) => {
      if (c.delay > 0) {
        c.delay -= dt;
        far = 1;
      } else {
        const size = c.to ? 1 : 0;
        if (c.to) {
          c.x += (c.to.x - c.x) * go;
          c.z += (c.to.z - c.z) * go;
          far = Math.max(far, Math.abs(c.to.x - c.x), Math.abs(c.to.z - c.z));
        }
        c.size += (size - c.size) * go;
        if (!size && c.size < 0.02) c.size = 0;
        c.tint.lerp(c.hue, go);
        // Coaches that change siding are lifted over the rails. The one under the pointer rises a little.
        const lift = (c.to ? Math.min(1.5, Math.abs(c.to.x - c.x) * 0.35) : 0) + (hover.current === i ? 0.22 : 0);
        c.up += (lift - c.up) * Math.min(1, go * 3);
        far = Math.max(far, Math.abs(size - c.size), Math.abs(lift - c.up));
      }
      if (!c.size) return;
      const group = c.to?.lead ? "lead" : "car", set = group === "lead" ? leads.current : cars.current, n = counts[group]++;
      matrix.compose(place.set(c.x, 0.1 + c.up, c.z), turn, scale.setScalar(c.size));
      for (const mesh of set) mesh?.setMatrixAt(n, matrix);
      set[0]!.setColorAt(n, hover.current === i ? shown.copy(c.tint).lerp(white, 0.35) : c.tint);
      drawn.current[group][n] = i;
    });
    for (const [group, set] of [["lead", leads.current], ["car", cars.current]] as const)
      for (const mesh of set) {
        if (!mesh) continue;
        mesh.count = counts[group];
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.boundingSphere = null; // raycasting needs fresh bounds after a move
      }
    busy.current = far > 0.003;
  });

  const point = (group: "lead" | "car") => ({
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      const i = drawn.current[group][e.instanceId ?? -1] ?? -1;
      if (i === hover.current) return;
      hover.current = i;
      busy.current = true;
      onNight(all[i]?.to?.night ?? null);
    },
    onPointerOut: () => {
      hover.current = -1;
      busy.current = true;
      onNight(null);
    },
  });
  const most = [TOTAL, 40];
  return (
    <>
      {([["lead", lead, leads, most[1]], ["car", car, cars, most[0]]] as const).map(([group, parts, refs, count]) => (
        <group key={group}>
          <instancedMesh ref={m => { refs.current[0] = m; }} args={[parts.paint, undefined, count]} castShadow receiveShadow frustumCulled={false} {...point(group)}>
            <meshPhysicalMaterial roughness={0.34} clearcoat={0.8} clearcoatRoughness={0.18} side={THREE.DoubleSide} onBeforeCompile={glowing} />
          </instancedMesh>
          {([
            [parts.glass, <meshStandardMaterial key="m" color="#20170c" emissive="#ffbe73" emissiveIntensity={1.25} roughness={0.2} />],
            [parts.stripe, <meshStandardMaterial key="m" color="#e9eef2" roughness={0.4} />],
            [parts.trim, <meshStandardMaterial key="m" color="#1d2329" roughness={0.6} metalness={0.5} />],
            [parts.screen, <meshStandardMaterial key="m" color="#05080b" roughness={0.06} metalness={0.6} envMapIntensity={2} />],
            [parts.lamps, <meshBasicMaterial key="m" color={[6, 5.4, 4.2]} toneMapped={false} fog={false} />],
            [parts.pool, <meshBasicMaterial key="m" map={pools} transparent opacity={0.5} depthWrite={false} blending={THREE.AdditiveBlending} />],
          ] as const).map(([shape, material], i) => shape && (
            <instancedMesh key={i} ref={m => { refs.current[i + 1] = m; }} args={[shape, undefined, count]} castShadow={i === 2} frustumCulled={false} raycast={() => null}>{material}</instancedMesh>
          ))}
        </group>
      ))}
    </>
  );
}
