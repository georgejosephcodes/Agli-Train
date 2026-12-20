import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, PerformanceMonitor } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useReducedMotion, type MotionValue } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useText } from "../lib/i18n";
import { clock, day, type Night } from "../lib/time";
import { plan as makePlan, type Plan, type Step, type YardState } from "../lib/yard";
import { Coaches } from "./Coaches";
import { Concourse, Labels, Surroundings, Tracks } from "./Station";
import { useTime } from "./useTime";

const AIR = "#0a0e13", THICK = new THREE.Color("#1b2733"), CLEAR = new THREE.Color(AIR); // AIR is --bg in styles.css

// Where the camera stands. `fit` is how much of the yard's width must be in the picture.
interface Shot { turn: number; tilt: number; fit: number; z: number; focus?: "due" | "gap" }
const STORY: Shot[] = [
  { turn: -0.42, tilt: 0.15, fit: 1.06, z: -3 },
  { turn: -0.66, tilt: 0.2, fit: 0.62, z: -8, focus: "due" },
  { turn: -0.3, tilt: 0.5, fit: 1.2, z: -11 },
  { turn: -0.46, tilt: 0.34, fit: 1.08, z: -9 },
  { turn: -0.78, tilt: 0.13, fit: 0.42, z: 0, focus: "gap" },
];
const SIDE: Shot = { turn: -0.46, tilt: 0.34, fit: 1.12, z: -8 };

function Rig({ plan, story, start, calm }: { plan: Plan; story: MotionValue<number>; start: boolean; calm: boolean }) {
  const camera = useThree(s => s.camera) as THREE.PerspectiveCamera, size = useThree(s => s.size);
  const now = useRef<Record<string, number> | null>(null), look = useMemo(() => new THREE.Vector3(), []), time = useTime();
  useFrame(({ pointer }, delta) => {
    const wide = size.width >= 900, at = start ? Math.min(4, Math.max(0, story.get())) : 0;
    const a = start ? STORY[Math.floor(at)] : SIDE, b = start ? STORY[Math.ceil(at)] : SIDE, part = THREE.MathUtils.smoothstep(at % 1, 0.15, 0.85);
    const mix = (pick: (s: Shot) => number) => THREE.MathUtils.lerp(pick(a), pick(b), part);
    const hero = start ? 1 - Math.min(1, at) : 0;
    // Keep the yard clear of the words: beside them on wide screens, above or between them on phones.
    const words = wide ? Math.min(0.6, (size.width * 0.04 + (start ? 480 : 560)) / size.width) : 0; // share of the width they take
    const want: Record<string, number> = {
      turn: mix(s => s.turn), tilt: mix(s => s.tilt), z: mix(s => s.z), span: plan.width * mix(s => s.fit),
      x: mix(s => (s.focus === "due" ? plan.dueLane : s.focus === "gap" ? plan.gap : 0)),
      dx: THREE.MathUtils.lerp(-words / 2, 0, hero), dy: wide ? -0.05 + 0.2 * hero : start ? 0.2 + 0.1 * hero : 0.3,
      room: wide ? THREE.MathUtils.lerp((1 - words) * 0.98, 1, hero) : 1,
    };
    const ease = calm || !now.current ? 1 : 1 - Math.exp(-Math.min(delta, 0.05) * 3.2);
    const n = (now.current ??= { ...want, px: 0, py: 0 });
    for (const key in want) n[key] += (want[key] - n[key]) * ease;
    n.px += ((calm ? 0 : pointer.x) - n.px) * ease * 0.6;
    n.py += ((calm ? 0 : pointer.y) - n.py) * ease * 0.6;
    const away = n.span / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(camera.aspect, 0.62) * n.room);
    const turn = n.turn + (calm ? 0 : Math.sin(time.current * 0.12) * 0.025) + n.px * 0.05, tilt = n.tilt + n.py * 0.025;
    look.set(n.x, 0.4, n.z);
    camera.position.set(n.x + Math.sin(turn) * Math.cos(tilt) * away, 0.4 + Math.sin(tilt) * away, n.z + Math.cos(turn) * Math.cos(tilt) * away);
    camera.setViewOffset(size.width, size.height, n.dx * size.width, n.dy * size.height, size.width, size.height);
    camera.lookAt(look);
  });
  return null;
}

const MIST = {
  vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
  fragmentShader: `uniform float time, thick, seed; uniform vec3 air; varying vec2 at;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      vec2 p = at * vec2(9., 2.2) + vec2(time * .05 + seed * 7., seed);
      float n = noise(p) * .5 + noise(p * 2.1 + time * .04) * .3 + noise(p * 4.3) * .2;
      float edge = smoothstep(0., .25, at.x) * smoothstep(1., .75, at.x) * smoothstep(0., .12, at.y) * smoothstep(1., .25, at.y);
      gl_FragColor = vec4(air, smoothstep(.3, .85, n) * edge * thick);
      #include <colorspace_fragment>
    }`,
};

/** Fog between the sidings: more of it, and denser air, as the chance falls. */
function Fog({ risk, calm }: { risk: number; calm: boolean }) {
  const scene = useThree(s => s.scene), tone = useRef(0);
  const sheets = useMemo(() => [-4, -12, -21, -33, -48].map((z, i) => ({
    z, uniforms: { time: { value: 0 }, thick: { value: 0.3 }, seed: { value: i * 1.7 }, air: { value: new THREE.Color("#7d95a8") } } })), []);
  const time = useTime();
  useFrame(({ camera }, delta) => {
    const ease = calm ? 1 : 1 - Math.exp(-Math.min(delta, 0.05) * 1.6), fog = scene.fog as THREE.FogExp2;
    // Phones stand further back, so the same fog must be thinner per metre there.
    const want = (0.0052 + 0.0095 * risk) * Math.min(1.3, 48 / camera.position.length());
    fog.density += (want - fog.density) * ease;
    tone.current += (risk * risk - tone.current) * ease;
    fog.color.lerpColors(CLEAR, THICK, tone.current); // station light caught in thick fog
    (scene.background as THREE.Color).copy(fog.color);
    for (const s of sheets) {
      s.uniforms.thick.value += (0.05 + 0.3 * risk * risk - s.uniforms.thick.value) * ease;
      if (!calm) s.uniforms.time.value = time.current;
    }
  });
  return sheets.map(s => (
    <mesh key={s.z} position={[0, 3.4, s.z]} raycast={() => null} renderOrder={2}>
      <planeGeometry args={[90, 8]} />
      <shaderMaterial args={[{ ...MIST, uniforms: s.uniforms, transparent: true, depthWrite: false }]} />
    </mesh>
  ));
}

function Light({ shadows }: { shadows: boolean }) {
  const sun = useRef<THREE.DirectionalLight>(null), scene = useThree(s => s.scene);
  useEffect(() => {
    const target = sun.current!.target;
    target.position.set(0, 0, -12);
    scene.add(target);
    return () => { scene.remove(target); };
  }, [scene]);
  return (
    <>
      <hemisphereLight args={["#a9bcd2", "#3a3b3d", 1.15]} />
      <directionalLight ref={sun} position={[-26, 24, -16]} intensity={2.1} color="#cbd9f2" castShadow={shadows}
        shadow-mapSize={[2048, 2048]} shadow-normalBias={0.05} shadow-bias={-0.0004} shadow-radius={4}>
        <orthographicCamera attach="shadow-camera" args={[-34, 34, 30, -30, 1, 110]} />
      </directionalLight>
      <Environment resolution={128} frames={1} environmentIntensity={0.55}>
        <color attach="background" args={["#0c131b"]} />
        <Lightformer form="rect" intensity={1.1} color="#b8d0f0" position={[0, 9, 0]} rotation-x={Math.PI / 2} scale={[30, 14, 1]} />
        <Lightformer form="rect" intensity={2.2} color="#ffc07a" position={[-14, 4, 6]} rotation-y={Math.PI / 2} scale={[14, 5, 1]} />
        <Lightformer form="rect" intensity={0.7} color="#5f8fd0" position={[14, 2, 0]} rotation-y={-Math.PI / 2} scale={[20, 4, 1]} />
      </Environment>
    </>
  );
}

// High: everything. Medium: no after-effects. Low: no shadows either. `?quality=low` in the address forces one.
const forced = ["low", "medium", "high"].indexOf(new URLSearchParams(location.search).get("quality") ?? "");

export default function Yard({ state, step, story, start, awake }: {
  state: YardState | null; step: Step; story: MotionValue<number>; start: boolean; awake: boolean;
}) {
  const calm = useReducedMotion() ?? false, { t } = useText();
  const [quality, setQuality] = useState(forced >= 0 ? forced : innerWidth < 900 ? 1 : 2);
  const [night, setNight] = useState<{ night: Night; late: boolean } | null>(null);
  const tip = useRef<HTMLDivElement>(null), marks = useRef<HTMLDivElement>(null);
  // The last yard stays while new numbers load. No bins means no honest answer: then the sidings are empty.
  const kept = useRef<YardState | null>(null);
  if (state?.bins.length) kept.current = state;
  const ground = useMemo(() => kept.current && makePlan({ ...kept.current, gone: state?.gone }, start ? step : 3), [kept.current, state?.gone, step, start]);
  const shown = useMemo(() => ground && (state?.bins.length ? ground : { ...ground, coaches: [] }), [ground, state?.bins.length]);
  useEffect(() => {
    const move = (e: PointerEvent) => tip.current?.style.setProperty("translate", `${Math.min(e.clientX + 18, innerWidth - 260)}px ${e.clientY - 46}px`);
    addEventListener("pointermove", move);
    return () => removeEventListener("pointermove", move);
  }, []);
  if (!ground || !shown) return null;
  const post = quality === 2;
  return (
    <>
      <Canvas
        className="yard" aria-hidden="true" shadows="percentage" dpr={quality === 2 ? [1, 1.75] : quality ? [1, 1.4] : 1}
        camera={{ fov: 26, near: 1, far: 420 }} frameloop={awake ? "always" : "never"}
        gl={{ antialias: !post, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }}
        eventSource={document.getElementById("root")!} eventPrefix="client"
        onCreated={({ gl, events }) => {
          gl.toneMapping = THREE.NeutralToneMapping;
          const compute = events.compute;
          // The page lies on top of the yard: only its empty parts let the pointer through.
          events.compute = (event, root, previous) => {
            compute?.(event, root, previous);
            if ((event.target as HTMLElement).closest(".solid")) root.raycaster.setFromCamera(new THREE.Vector2(9, 9), root.camera);
          };
        }}
      >
        <color attach="background" args={[AIR]} />
        <fogExp2 attach="fog" args={[AIR, 0.008]} />
        {forced < 0 && <PerformanceMonitor ms={300} iterations={8} flipflops={0} bounds={() => [38, 70]} onDecline={() => setQuality(q => Math.max(0, q - 1))} />}
        <Rig plan={ground} story={story} start={start} calm={calm} />
        <Light shadows={quality > 0} />
        <Surroundings plan={ground} />
        <Tracks plan={ground} />
        <Concourse plan={ground} hub={kept.current!.hub} second={kept.current!.second} signal={state?.signal ?? "none"} calm={calm} quality={quality} />
        <Coaches plan={shown} still={calm} onNight={n => setNight(n && { night: n, late: !!kept.current?.bins.find(b => b.nights.includes(n))?.late })} />
        {!!state?.bins.length && !state.gone && <Labels plan={ground} bins={state.bins} second={state.second} sorted={!start || step === 0 || step > 2} close={start && step === 4} portal={marks} />}
        <Fog risk={state?.risk ?? 0.5} calm={calm} />
        {post && (
          <EffectComposer multisampling={0}>
            <N8AO aoRadius={0.9} distanceFalloff={0.6} intensity={1.8} halfRes color="#000000" />
            <Bloom mipmapBlur luminanceThreshold={0.95} luminanceSmoothing={0.25} intensity={0.7} />
            <ToneMapping mode={ToneMappingMode.NEUTRAL} />
            <SMAA />
          </EffectComposer>
        )}
      </Canvas>
      <div ref={marks} className="marks" aria-hidden="true" />
      <div ref={tip} className="tip" hidden={!night} aria-hidden="true">
        {night && <>
          <b>{night.night.date ? t(day(night.night.date)) : t("A past winter night")}</b>
          <span>{t(`Came in at ${clock(night.night.at)}`)}</span>
          <span><i className={night.late ? "late" : "made"} />{t(`${night.late ? "Too late" : "In time"} for ${kept.current?.second}`)}</span>
        </>}
      </div>
    </>
  );
}
