import { Html, MeshReflectorMaterial } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useText } from "../lib/i18n";
import type { Bin } from "../lib/time";
import { GAP, type Plan, type Signal } from "../lib/yard";
import { useTime } from "./useTime";
import { facade, glowMap, picture, speckle } from "./models";

const FAR = 170;
const LAMP: Record<Signal, [number, number, number]> = { go: [0.1, 4.2, 1.2], care: [5, 2.4, 0.1], stop: [5, 0.35, 0.25], none: [0.5, 0.56, 0.6] };
const still = new THREE.Matrix4();

/** Many copies of one shape that never move on their own. */
function Copies({ at, children, ...rest }: { at: [number, number, number][]; children: React.ReactNode; castShadow?: boolean; receiveShadow?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    at.forEach((p, i) => ref.current!.setMatrixAt(i, still.makeTranslation(...p)));
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [at]);
  return (
    <instancedMesh key={at.length} ref={ref} args={[undefined, undefined, at.length]} frustumCulled={false} raycast={() => null} {...rest}>
      {children}
    </instancedMesh>
  );
}

function useFont() {
  const ready = useRef<Promise<unknown>>(undefined);
  return (ready.current ??= document.fonts.load('700 100px "Anek Latin Variable"').catch(() => {}));
}

/** A painted board. It paints again once the font is there. */
function Sign({ text, size, background, ink, frame, px = 150, ...rest }: {
  text: string; size: [number, number]; background: string; ink: string; frame?: boolean; px?: number; position?: [number, number, number]; rotation?: [number, number, number];
}) {
  const font = useFont();
  const map = useMemo(() => picture(Math.round(size[0] * px), Math.round(size[1] * px), () => {}), [size[0], size[1], px]);
  useEffect(() => {
    let live = true;
    const paint = () => {
      const c = map.image as HTMLCanvasElement, g = c.getContext("2d")!;
      g.fillStyle = background;
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = g.strokeStyle = ink;
      if (frame) {
        g.lineWidth = c.height * 0.035;
        g.strokeRect(c.height * 0.07, c.height * 0.07, c.width - c.height * 0.14, c.height * 0.86);
      }
      g.textAlign = "center";
      g.textBaseline = "middle";
      let fit = c.height * 0.62;
      do g.font = `700 ${fit}px "Anek Latin Variable", sans-serif`; while (g.measureText(text).width > c.width * 0.86 && (fit *= 0.94) > 8);
      g.fillText(text, c.width / 2, c.height * 0.57);
      map.needsUpdate = true;
    };
    paint();
    font.then(() => live && paint());
    return () => { live = false; };
  }, [text, map, background, ink, frame, font]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh {...rest} castShadow raycast={() => null}>
      <boxGeometry args={[size[0], size[1], 0.07]} />
      {[0, 1, 2, 3].map(i => <meshStandardMaterial key={i} attach={`material-${i}`} color={ink} />)}
      <meshBasicMaterial attach="material-4" map={map} />
      <meshStandardMaterial attach="material-5" color={ink} />
    </mesh>
  );
}

export function Tracks({ plan }: { plan: Plan }) {
  const { tracks, width } = plan;
  const ballast = useMemo(() => speckle("#2b3137", 0.4, 3, [2, 90]), []);
  const rails = useMemo(() => tracks.flatMap(t => [-0.42, 0.42].map(s => [t.x + s, 0.16, 0.6 - FAR / 2] as [number, number, number])), [tracks.length]);
  const sleepers = useMemo(() => tracks.flatMap(t => Array.from({ length: 190 }, (_, i) => [t.x, 0.1, 0.4 - i * 0.62] as [number, number, number])), [tracks.length]);
  const beds = useMemo(() => tracks.map(t => [t.x, 0.03, 0.6 - FAR / 2] as [number, number, number]), [tracks.length]);
  const stops = useMemo(() => tracks.map(t => [t.x, 0.55, 0.95] as [number, number, number]), [tracks.length]);
  const posts = useMemo(() => tracks.flatMap(t => [-0.4, 0.4].map(s => [t.x + s, 0.35, 1.05] as [number, number, number])), [tracks.length]);
  const portals = [-13, -40, -67, -94];
  return (
    <>
      <Copies at={beds} receiveShadow><boxGeometry args={[1.75, 0.1, FAR]} /><meshStandardMaterial map={ballast} roughness={1} /></Copies>
      <Copies at={sleepers} receiveShadow><boxGeometry args={[1.3, 0.06, 0.22]} /><meshStandardMaterial color="#23282d" roughness={0.95} /></Copies>
      <Copies at={rails} receiveShadow><boxGeometry args={[0.065, 0.1, FAR]} /><meshStandardMaterial color="#b4c4d2" roughness={0.25} metalness={0.9} /></Copies>
      <Copies at={stops} castShadow><boxGeometry args={[1.15, 0.26, 0.14]} /><meshStandardMaterial color="#20282e" roughness={0.6} /></Copies>
      <Copies at={posts} castShadow><boxGeometry args={[0.1, 0.6, 0.1]} /><meshStandardMaterial color="#20282e" roughness={0.6} /></Copies>
      {/* Overhead line: a portal every 27 metres and one wire per track. */}
      {portals.map(z => (
        <group key={z} position-z={z}>
          {[-1, 1].map(s => <mesh key={s} position={[s * (width / 2 + 0.5), 2.2, 0]} castShadow><boxGeometry args={[0.16, 4.4, 0.16]} /><meshStandardMaterial color="#39444d" roughness={0.5} metalness={0.6} /></mesh>)}
          {[3.9, 4.3].map(y => <mesh key={y} position={[0, y, 0]} castShadow><boxGeometry args={[width + 1.1, 0.07, 0.07]} /><meshStandardMaterial color="#39444d" roughness={0.5} metalness={0.6} /></mesh>)}
          <Copies at={Array.from({ length: Math.round(width) }, (_, i) => [i - width / 2 + 0.5, 4.1, 0])}><boxGeometry args={[0.035, 0.4, 0.035]} /><meshStandardMaterial color="#39444d" metalness={0.6} /></Copies>
        </group>
      ))}
      <Copies at={tracks.map(t => [t.x, 3.55, -FAR / 2])}><boxGeometry args={[0.018, 0.018, FAR]} /><meshBasicMaterial color="#4a5761" /></Copies>
      {tracks.map(t => t.mark && (
        <group key={t.x} position={[t.x, 0, 1.25]}>
          <Sign text={t.mark} size={[1.3, 0.5]} background="#06090c" ink="#ffb52e" position={[0, 1.02, 0]} rotation={[-0.28, 0, 0]} />
        </group>
      ))}
    </>
  );
}

const LEG = 0.27, HIP = 0.31, SHOULDER = 0.555;

/** A small traveller. `pace` (0 to 1) swings the arms and legs while walking. */
function Person({ coat, bag, pace, ...rest }: {
  coat: string; bag?: string; pace?: React.RefObject<number>; position?: [number, number, number]; rotation?: [number, number, number];
}) {
  const limbs = useRef<(THREE.Group | null)[]>([]), time = useTime();
  useFrame(() => {
    if (!pace) return;
    const swing = Math.sin(time.current * 7) * 0.55 * pace.current;
    limbs.current.forEach((limb, i) => { if (limb) limb.rotation.x = i % 3 ? -swing : swing; }); // opposite arm and leg go together
  });
  const trousers = "#20262e", skin = "#8a5a3c";
  return (
    <group {...rest}>
      {[-1, 1].map((side, i) => (
        <group key={side} ref={g => { limbs.current[i] = g; }} position={[side * 0.05, HIP, 0]}>
          <mesh position-y={-LEG / 2} castShadow><cylinderGeometry args={[0.044, 0.032, LEG, 10]} /><meshStandardMaterial color={trousers} roughness={0.9} /></mesh>
          <mesh position={[0, -LEG - 0.015, 0.025]} castShadow><boxGeometry args={[0.06, 0.04, 0.13]} /><meshStandardMaterial color="#0d0f12" roughness={0.6} /></mesh>
        </group>
      ))}
      <mesh position-y={0.42} scale={[1, 1, 0.72]} castShadow><cylinderGeometry args={[0.1, 0.085, 0.27, 14]} /><meshStandardMaterial color={coat} roughness={0.85} /></mesh>
      <mesh position-y={SHOULDER} scale={[1, 0.45, 0.72]} castShadow><sphereGeometry args={[0.1, 14, 10]} /><meshStandardMaterial color={coat} roughness={0.85} /></mesh>
      {[-1, 1].map((side, i) => (
        <group key={side} ref={g => { limbs.current[i + 2] = g; }} position={[side * 0.122, SHOULDER - 0.01, 0]}>
          <mesh position-y={-0.11} castShadow><cylinderGeometry args={[0.034, 0.026, 0.23, 8]} /><meshStandardMaterial color={coat} roughness={0.85} /></mesh>
          <mesh position-y={-0.24}><sphereGeometry args={[0.028, 8, 8]} /><meshStandardMaterial color={skin} /></mesh>
        </group>
      ))}
      <mesh position-y={0.61}><cylinderGeometry args={[0.03, 0.035, 0.06, 8]} /><meshStandardMaterial color={skin} /></mesh>
      <mesh position-y={0.69} castShadow><sphereGeometry args={[0.07, 16, 12]} /><meshStandardMaterial color={skin} roughness={0.75} /></mesh>
      <mesh position={[0, 0.705, -0.012]}><sphereGeometry args={[0.074, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#15110e" roughness={0.95} /></mesh>
      {bag && <mesh position={[0.2, 0.15, 0]} castShadow><boxGeometry args={[0.09, 0.24, 0.18]} /><meshStandardMaterial color={bag} roughness={0.6} /></mesh>}
    </group>
  );
}

/** The concourse in front of the buffer stops. One passenger crosses it, from the blue sidings to the yellow train. */
export function Concourse({ plan, hub, second, signal, calm, quality }: { plan: Plan; hub: string; second: string; signal: Signal; calm: boolean; quality: number }) {
  const { width, gap } = plan, wide = width + 10;
  const tiles = useMemo(() => picture(256, 256, (g, w) => {
    g.fillStyle = "#59626a"; g.fillRect(0, 0, w, w);
    g.strokeStyle = "#414a52"; g.lineWidth = 3; g.strokeRect(0, 0, w / 2, w / 2); g.strokeRect(w / 2, w / 2, w / 2, w / 2); g.strokeRect(0, 0, w, w);
  }, [28, 4]), []);
  const glow = useMemo(glowMap, []);
  const walker = useRef<THREE.Group>(null), pace = useRef(0), lens = useRef<THREE.MeshBasicMaterial>(null), halo = useRef<THREE.SpriteMaterial>(null), time = useTime();
  useFrame(() => {
    const t = calm ? 0.8 : (time.current * 0.055) % 1, from = -width / 2 + 2, w = walker.current!;
    const along = Math.min(1, t / 0.8); // walks, then waits at the train
    w.position.set(from + (gap - 0.5 - from) * along, 0.42 + (along < 1 && !calm ? Math.abs(Math.sin(time.current * 7)) * 0.015 : 0), 3.1);
    pace.current = along < 1 && !calm ? 1 : 0;
    w.rotation.y = along < 1 ? Math.PI / 2 : Math.PI;
    w.scale.setScalar(Math.min(1, t * 30, (1 - t) * 30));
  });
  useLayoutEffect(() => {
    lens.current!.color.setRGB(...LAMP[signal]);
    halo.current!.color.setRGB(...(LAMP[signal].map(v => Math.min(1, v)) as [number, number, number]));
  }, [signal]);
  return (
    <>
      <mesh position={[0, 0.2, 5.1]} receiveShadow castShadow><boxGeometry args={[wide, 0.42, 7]} /><meshStandardMaterial map={tiles} roughness={0.75} /></mesh>
      {quality === 2 && ( // the platform is damp, so it mirrors the trains and lamps
        <mesh position={[0, 0.4115, 5.1]} rotation-x={-Math.PI / 2} receiveShadow raycast={() => null}><planeGeometry args={[wide, 7]} />
          <MeshReflectorMaterial map={tiles} resolution={768} mixBlur={1} mixStrength={2.2} blur={[260, 90]} mirror={0.55} roughness={0.85} metalness={0.2} /></mesh>
      )}
      <mesh position={[0, 0.415, 2]} receiveShadow><boxGeometry args={[wide, 0.015, 0.24]} /><meshStandardMaterial color="#ffc91a" roughness={0.8} /></mesh>
      <group ref={walker}><Person coat="#ffcf1a" bag="#39434d" pace={pace} /></group>
      {([[-0.32, "#2f4a63"], [-0.24, "#7b3b34"], [0.16, "#3b5a4a"], [0.21, "#2b3138"], [0.33, "#8a7a5c"], [0.4, "#394b6b"]] as const).map(([x, coat], i) => (
        <Person key={x} coat={coat} bag={i % 2 ? "#4b5963" : undefined} position={[x * wide, 0.42, 3.4 + (i * 1.7) % 3]} rotation={[0, i * 1.9, 0]} />
      ))}
      {[-0.28, 0.02, 0.3].map(x => (
        <group key={x} position={[x * wide, 0.42, 6.3]}>
          <mesh position-y={0.2} castShadow><boxGeometry args={[1.5, 0.05, 0.36]} /><meshStandardMaterial color="#a3713c" roughness={0.7} /></mesh>
          {[-0.6, 0.6].map(s => <mesh key={s} position={[s, 0.1, 0]} castShadow><boxGeometry args={[0.06, 0.2, 0.3]} /><meshStandardMaterial color="#20282e" /></mesh>)}
        </group>
      ))}
      {[-0.42, -0.14, 0.14, 0.42].map((x, i) => (
        <group key={x} position={[x * wide, 0.42, 7.6]}>
          <mesh position-y={1.5} castShadow><cylinderGeometry args={[0.04, 0.06, 3, 10]} /><meshStandardMaterial color="#20282e" roughness={0.5} /></mesh>
          <mesh position-y={3.05}><sphereGeometry args={[0.15, 16, 12]} /><meshBasicMaterial color={[5, 3.7, 2.1]} toneMapped={false} /></mesh>
          {(quality > 0 || i % 2 === 1) && <pointLight position={[0, 2.8, -0.6]} color="#ffc182" intensity={34} distance={17} decay={1.8} />}
          <sprite position-y={3.05} scale={2.8} raycast={() => null}><spriteMaterial map={glow} color="#ffd9a0" transparent opacity={0.45} depthWrite={false} fog={false} /></sprite>
        </group>
      ))}
      {/* The next train: its number at the buffer stop and the signal beside it. */}
      <Sign text={second} size={[1.5, 0.6]} background="#ffcf1a" ink="#10161c" position={[gap, 1.08, 1.25]} rotation={[-0.28, 0, 0]} />
      <group position={[gap + GAP_HALF, 0, 1.3]}>
        <mesh position-y={1.6} castShadow><cylinderGeometry args={[0.05, 0.06, 3.2, 12]} /><meshStandardMaterial color="#2a333b" metalness={0.5} roughness={0.5} /></mesh>
        <mesh position-y={3.3} castShadow><boxGeometry args={[0.5, 0.95, 0.22]} /><meshStandardMaterial color="#10161c" roughness={0.6} /></mesh>
        <mesh position={[0, 3.3, 0.13]}><sphereGeometry args={[0.17, 20, 14]} /><meshBasicMaterial ref={lens} toneMapped={false} fog={false} /></mesh>
        <sprite position={[0, 3.3, 0.4]} scale={2} raycast={() => null}><spriteMaterial ref={halo} map={glow} transparent opacity={0.6} depthWrite={false} fog={false} /></sprite>
      </group>
      <group position={[Math.min(gap + 7, width / 2 - 3), 0.42, 6.6]} rotation-y={-0.32}>
        <Sign text={hub.toUpperCase()} size={[4.6, 1.15]} px={220} background="#ffcf1a" ink="#10161c" frame position={[0, 1.35, 0]} />
        {[-1.9, 1.9].map(x => <mesh key={x} position={[x, 0.45, -0.06]} castShadow><boxGeometry args={[0.1, 0.9, 0.1]} /><meshStandardMaterial color="#10161c" /></mesh>)}
      </group>
    </>
  );
}
const GAP_HALF = 1.15;

/** Says in words, on the trains themselves, what each colour means. */
export function Labels({ plan, bins, second, sorted, close, portal }: { plan: Plan; bins: Bin[]; second: string; sorted: boolean; close: boolean; portal: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useText(), count = (late: boolean) => bins.reduce((sum, b) => sum + (b.late === late ? b.nights.length : 0), 0);
  const all = [
    { kind: "made", x: plan.gap - GAP * (close ? 1.5 : 3.4), y: 1.5, text: `${count(false)} nights in time`, more: `You catch ${second}`, show: sorted && count(false) > 0 },
    { kind: "yours", x: plan.gap, y: 1.5, text: second, more: "Your next train", show: true },
    { kind: "late", x: plan.gap + GAP * (close ? 2.4 : 3.4), y: 1.5, text: `${count(true)} nights too late`, more: `You miss ${second}`, show: sorted && count(true) > 0 },
  ];
  return all.filter(l => l.show).map(l => (
    <Html key={l.kind} position={[l.x, l.y, -0.6]} portal={portal as React.RefObject<HTMLElement>} zIndexRange={[1, 0]}>
      <div className={`mark ${l.kind}`}><b>{t(l.text)}</b><span>{t(l.more)}</span></div>
    </Html>
  ));
}

/** A footbridge and the far side of the yard, mostly lost in the fog. */
export function Surroundings({ plan }: { plan: Plan }) {
  const { width } = plan, half = width / 2;
  const frost = useMemo(() => speckle("#272e34", 0.1, 2, [170, 170]), []);
  const fronts = useMemo(() => [1, 2, 3].map(facade), []);
  const trees = useMemo(() => Array.from({ length: 26 }, (_, i) => {
    const side = i % 2 ? 1 : -1, tall = 2.6 + ((i * 13) % 5) * 0.5;
    return { x: side * (half + 5 + ((i * 37) % 17)), z: -15 - i * 4.4, tall };
  }), [half]);
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} receiveShadow raycast={() => null}><planeGeometry args={[700, 700]} /><meshStandardMaterial map={frost} roughness={1} /></mesh>
      <group position-z={-27}>
        <mesh position-y={5.3} castShadow><boxGeometry args={[width + 3, 0.14, 1.8]} /><meshStandardMaterial color="#3b464f" roughness={0.8} /></mesh>
        {[-0.85, 0.85].map(z => <mesh key={z} position={[0, 5.75, z]} castShadow><boxGeometry args={[width + 3, 0.75, 0.05]} /><meshStandardMaterial color="#8c2f22" roughness={0.7} /></mesh>)}
        <mesh position={[0, 6.9, 0.9]}><boxGeometry args={[width + 2.6, 0.05, 0.06]} /><meshBasicMaterial color={[2.6, 2.2, 1.5]} toneMapped={false} /></mesh>
        <mesh position-y={7.05} castShadow><boxGeometry args={[width + 3.6, 0.1, 2.3]} /><meshStandardMaterial color="#2c363e" roughness={0.6} metalness={0.3} /></mesh>
        {Array.from({ length: 7 }, (_, i) => <mesh key={i} position={[(i / 6 - 0.5) * (width + 2.6), i % 6 ? 6.3 : 3.5, -0.8]} castShadow><boxGeometry args={[0.12, i % 6 ? 1.5 : 7, 0.12]} /><meshStandardMaterial color="#39444d" /></mesh>)}
        {[-1, 1].map(s => <mesh key={s} position={[s * (half + 4.1), 2.7, 0]} rotation-z={-s * 0.96} castShadow><boxGeometry args={[6.6, 0.16, 1.6]} /><meshStandardMaterial color="#3b464f" roughness={0.8} /></mesh>)}
      </group>
      {trees.map(t => (
        <group key={t.z} position={[t.x, 0, t.z]}>
          <mesh position-y={t.tall * 0.35} castShadow><cylinderGeometry args={[0.07, 0.12, t.tall * 0.7, 7]} /><meshStandardMaterial color="#1c1a18" roughness={1} /></mesh>
          {[[0, 0.86, 0.34], [0.3, 0.68, 0.25], [-0.28, 0.72, 0.27]].map(([x, y, r]) => (
            <mesh key={x} position={[x * t.tall * 0.8, y * t.tall, x]} castShadow><icosahedronGeometry args={[r * t.tall, 2]} /><meshStandardMaterial color="#1d2c28" roughness={1} /></mesh>
          ))}
        </group>
      ))}
      <group position={[0, 0, -125]}>
        {[[-34, 9, 5], [-23, 8, 9], [-14, 6, 6], [-5, 12, 4.5], [8, 5, 11], [14, 8, 6], [25, 10, 8], [36, 8, 5]].map(([x, w, h], i) => <mesh key={x} position={[x, h / 2, 0]}><boxGeometry args={[w, h, 6]} /><meshBasicMaterial map={fronts[i % 3]} color={[2.4, 2.4, 2.4]} /></mesh>)}
      </group>
    </>
  );
}
