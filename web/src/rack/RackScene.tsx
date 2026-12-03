import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import type { RackProduct } from './catalog'
import type { Rect } from './layout'
import { BAR_Y, RackController, rackGeometry, REST_YAW } from './rackController'

const BG = '#f7f6f2'

export interface RackSceneProps {
  products: RackProduct[]
  colors: Record<string, string>
  touch: boolean
  active: boolean
  checkFps: boolean
  surface: RefObject<HTMLDivElement | null>
  label: RefObject<HTMLDivElement | null>
  onOpen: (product: number | null) => void
  onSelect: (product: number, origin?: Rect) => void
  onSlow: () => void
  onReady?: () => void
}

/** Cảnh giá treo, tải riêng khỏi phần trang HTML. */
export default function RackScene(props: RackSceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.5]}
      frameloop={props.active ? 'always' : 'never'}
      camera={{ fov: props.touch ? 36 : 30, near: 0.05, far: 40, position: [0, 1, 3] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NeutralToneMapping
        gl.toneMappingExposure = 1.16
      }}
    >
      <color attach="background" args={[BG]} />
      <Rack {...props} />
    </Canvas>
  )
}

function Rack({ products, colors, touch, checkFps, surface, label, onOpen, onSelect, onSlow, onReady }: RackSceneProps) {
  const loopProducts = useMemo(
    () => (products.length > 0 && products.length < 18 ? [...products, ...products] : products),
    [products],
  )
  const [ctl] = useState(() => new RackController(loopProducts.length, checkFps))
  const ready = useRef(false)
  const geo = useMemo(() => rackGeometry(ctl.hangers), [ctl])
  const gl = useThree((s) => s.gl)

  useEffect(
    () =>
      ctl.configure({
        touch,
        onOpen: (p) => onOpen(p == null ? null : p % products.length),
        onSelect: (p, origin) => onSelect(p % products.length, origin),
        onSlow,
      }),
    [ctl, touch, onOpen, onSelect, onSlow, products.length],
  )
  useEffect(() => ctl.attach(surface.current, label.current), [ctl, surface, label])
  useEffect(() => ctl.applyColors(loopProducts, colors, gl), [ctl, loopProducts, colors, gl])
  useEffect(() => ctl.exposeDebug(), [ctl])
  useEffect(() => () => geo.dispose(), [geo])
  useFrame((state, dt) => {
    ctl.frame(state, dt)
    if (onReady && !ready.current && ctl.isReady()) {
      ready.current = true
      onReady()
    }
  })

  return (
    <>
      <hemisphereLight args={['#ffffff', '#ebe6dc', 1.72]} />
      {/* đèn chính chếch phải-trên-trước: mép áo chìa ra đổ bóng lên áo kế bên phía sau → chiều sâu chồng lớp */}
      <directionalLight
        position={[1.5, 3.0, 3.1]}
        intensity={1.52}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-radius={8}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-camera-left={-3.2}
        shadow-camera-right={3.2}
        shadow-camera-top={2.6}
        shadow-camera-bottom={-2.6}
        shadow-camera-near={0.5}
        shadow-camera-far={12}
      />
      <directionalLight position={[-2.6, 1.4, 2.4]} intensity={0.48} />

      {/* tường + sàn chỉ hứng bóng (cùng màu nền) */}
      <mesh position={[0, 2, -0.55]} receiveShadow>
        <planeGeometry args={[30, 4]} />
        <shadowMaterial opacity={0.11} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[30, 24]} />
        <shadowMaterial opacity={0.08} />
      </mesh>

      {/* giá: thanh ngang + 2 trụ + chân */}
      <mesh geometry={geo.bar} material={geo.metal} position={[0, BAR_Y, 0]} />
      {[-1, 1].map((sgn) => (
        <group key={sgn} position={[(sgn * geo.len) / 2, 0, 0]}>
          <mesh geometry={geo.post} material={geo.metal} />
          <mesh geometry={geo.foot} material={geo.metal} />
        </group>
      ))}

      {ctl.items.map((it, i) => (
        <group key={i} ref={(g) => ctl.bind('item', i, g)} position={[it.rest, BAR_Y, 0]}>
          <mesh geometry={geo.hook} material={geo.chrome} />
          <group ref={(g) => ctl.bind('swivel', i, g)} rotation-y={REST_YAW}>
            <mesh geometry={geo.stem} material={geo.chrome} />
            <mesh ref={(m) => ctl.bind('arms', i, m)} geometry={geo.arms} material={geo.wood} castShadow />
          </group>
        </group>
      ))}

      {loopProducts.map((p, i) => (
        <group key={`${p.slug}-${i}`} ref={(g) => ctl.bind('shirt', i, g)}>
          <mesh ref={(m) => ctl.bind('front', i, m)} geometry={geo.plane} visible={false} castShadow receiveShadow />
          <mesh ref={(m) => ctl.bind('back', i, m)} geometry={geo.plane} visible={false} receiveShadow />
        </group>
      ))}
    </>
  )
}
