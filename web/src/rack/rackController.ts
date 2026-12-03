import type { RootState } from '@react-three/fiber'
import * as THREE from 'three'
import { colorOf, type RackProduct } from './catalog'
import type { Rect } from './layout'

/* ------------------------------------------------------------------ kích thước (mét) */

export const BAR_Y = 1.42
const BAR_R = 0.011
const SPACING = 0.24
const SHIRT_H = 0.74
/** mép trên áo so với thanh treo */
const TOP = -0.1
/** nửa độ dày "thân áo": mặt trước/sau phồng ngược chiều, gặp nhau ở hai mép */
const LENS = 0.034
/** nếp rủ dọc (m) — to dần về phía gấu, là phẳng khi áo bay vào khung chi tiết */
const FOLD = 0.009
/** áo xoay chéo, gối lên áo kế bên như xấp bài → luôn thấy mặt áo, không lộ cạnh mỏng */
export const REST_YAW = THREE.MathUtils.degToRad(48)
const LIFT = 0.03
/** áo mở tiến ra trước mép áo bên phải (mép này chìa ra ~0.22m ở góc nghỉ) */
const PULL = 0.28
/** khe hở giữa áo đang mở và mép áo kế bên (đã tính bề rộng thật của cả hai) */
const PART_GAP = 0.05
const BUNCH = 0.2
/** ảnh gốc đã có ánh sáng studio → chỉ thêm một phần ánh sáng 3D: nghỉ 50%, áo mở gần như màu ảnh */
const FLAT_REST = 0.5
const FLAT_OPEN = 0.88

/** con trỏ tới áo nào mở áo đó ngay (kể cả rê nhanh) */
const INTENT_MS = 0
/** rời khỏi giá: chờ chút để đi qua khe giữa hai áo không làm đóng/mở chớp nháy */
const LEAVE_MS = 140
const LOOK_Y = 0.92

/* ------------------------------------------------------------------ hình học dùng chung */

export function rackGeometry(hangers: number) {
  const len = Math.max(hangers, 10) * SPACING + 3.2
  const bar = new THREE.CylinderGeometry(BAR_R, BAR_R, len + 0.03, 16).rotateZ(Math.PI / 2)
  const post = new THREE.CylinderGeometry(0.012, 0.012, BAR_Y, 12).translate(0, BAR_Y / 2, 0)
  const foot = new THREE.CylinderGeometry(0.012, 0.012, 0.46, 12).rotateX(Math.PI / 2).translate(0, 0.012, 0)
  const hookR = 0.017
  const hookY = BAR_R + 0.0026 - hookR
  const hook = new THREE.TorusGeometry(hookR, 0.0026, 6, 28, Math.PI * 1.4).rotateZ(-Math.PI / 2).rotateY(Math.PI / 2).translate(0, hookY, 0)
  const stemTop = hookY - hookR
  const stemBottom = -0.128
  const stem = new THREE.CylinderGeometry(0.0024, 0.0024, stemTop - stemBottom, 6).translate(0, (stemTop + stemBottom) / 2, 0)
  const arms = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.205, -0.196, 0), new THREE.Vector3(-0.1, -0.154, 0), new THREE.Vector3(0, -0.128, 0),
      new THREE.Vector3(0.1, -0.154, 0), new THREE.Vector3(0.205, -0.196, 0),
    ]),
    40, 0.0055, 6,
  )
  const plane = new THREE.PlaneGeometry(1, 1, 24, 32)
  const metal = new THREE.MeshStandardMaterial({ color: '#2d2d2d', metalness: 0.35, roughness: 0.42 })
  const chrome = new THREE.MeshStandardMaterial({ color: '#8c8c8c', metalness: 0.5, roughness: 0.3 })
  const wood = new THREE.MeshStandardMaterial({ color: '#c9b79c', roughness: 0.7 })
  const all = [bar, post, foot, hook, stem, arms, plane, metal, chrome, wood]
  return { len, bar, post, foot, hook, stem, arms, plane, metal, chrome, wood, dispose: () => all.forEach((x) => x.dispose()) }
}

/* ------------------------------------------------------------------ vải: shader */

const sharedTime = { value: 0 }

interface Cloth {
  front: THREE.MeshPhysicalMaterial
  back: THREE.MeshPhysicalMaterial
  depth: THREE.MeshDepthMaterial
  amp: { value: number }
  bend: { value: number }
  flat: { value: number }
}

const CLOTH_VERT = /* glsl */ `
uniform float uTime;
uniform float uAmp;
uniform float uPhase;
uniform float uBend;
uniform float uSide;
// p: toạ độ plane đơn vị (-0.5..0.5). Gợn vải tăng dần về phía gấu, vai đứng yên.
float clothZ(vec2 p) {
  float w = clamp(0.5 - p.y, 0.0, 1.0);
  float hang = w * w;
  float rip = uAmp * hang * (sin(p.y * 9.0 - uTime * 6.5 + p.x * 3.5 + uPhase)
            + 0.5 * sin(p.x * 10.0 + uTime * 4.3 + uPhase * 1.7));
  // thân áo phồng tròn (mặt trước/sau ngược chiều, gặp nhau ở hai mép)
  float vol = uSide * uBend * (1.0 - 4.0 * p.x * p.x);
  // nếp rủ dọc: mềm ở vai, rõ dần về gấu; cùng chiều cho cả hai mặt
  float k = uBend / ${LENS.toFixed(4)};
  float drape = ${FOLD.toFixed(4)} * k * smoothstep(0.05, 1.0, w)
              * (0.6 * sin(p.x * 17.0 + uPhase * 3.1) + 0.4 * sin(p.x * 29.0 + uPhase * 5.3 + p.y * 2.0));
  return rip + vol + drape;
}
`

function makeCloth(map: THREE.Texture, hasBack: boolean, phase: number): Cloth {
  const amp = { value: 0 }
  const bend = { value: LENS }
  const flat = { value: 0 }
  const build = (side: 1 | -1) => {
    // cotton: nhám, có sheen (ánh vải mờ ở góc nghiêng) thay vì bóng kiểu nhựa
    const m = new THREE.MeshPhysicalMaterial({
      map,
      // trong suốt để mép áo mượt; thứ tự vẽ do renderOrder quyết định (xem pose())
      transparent: true,
      opacity: 0,
      alphaTest: 0.04,
      roughness: 0.95,
      metalness: 0,
      sheen: 0.35,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#9a9a9a'),
      side: side > 0 ? THREE.FrontSide : THREE.BackSide,
    })
    if (side < 0) {
      m.defines = { CLOTH_BACK: '' }
      if (!hasBack) m.color.setScalar(0.7) // không có ảnh mặt sau → mặt trước lật ngang, tối đi 30%
    }
    const uSide = { value: side }
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTime: sharedTime, uAmp: amp, uPhase: { value: phase }, uBend: bend, uSide, uFlat: flat })
      s.vertexShader = CLOTH_VERT + s.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  float cz = clothZ(position.xy);
  objectNormal = normalize(vec3(-(clothZ(position.xy + vec2(0.01, 0.0)) - cz) * 100.0,
                                -(clothZ(position.xy + vec2(0.0, 0.01)) - cz) * 100.0, 1.0));`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.xy, position.z + cz);')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef CLOTH_BACK
  vMapUv.x = 1.0 - vMapUv.x;
#endif`)
      // uFlat → 1: bỏ ánh sáng, ra đúng màu ảnh để khớp ảnh DOM ở trang chi tiết
      s.fragmentShader = 'uniform float uFlat;\n' + s.fragmentShader.replace(
        '#include <tonemapping_fragment>',
        '#include <tonemapping_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, diffuseColor.rgb, uFlat);',
      )
    }
    return m
  }
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 })
  return { front: build(1), back: build(-1), depth, amp, bend, flat }
}

/* ------------------------------------------------------------------ texture */

const texCache = new Map<string, Promise<THREE.Texture>>()
function loadTexture(url: string, aniso: number) {
  let p = texCache.get(url)
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(url).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = aniso
      return t
    })
    p.catch(() => texCache.delete(url))
    texCache.set(url, p)
  }
  return p
}

/** Ảnh lỗi → bóng áo xám trung tính để giá không bị "thủng" */
let placeholder: THREE.Texture | null = null
function placeholderTexture() {
  if (placeholder) return placeholder
  const c = document.createElement('canvas')
  c.width = 400
  c.height = 480
  const x = c.getContext('2d')!
  x.fillStyle = '#d9d6cf'
  x.beginPath()
  x.moveTo(140, 8); x.quadraticCurveTo(200, 50, 260, 8); x.lineTo(392, 70); x.lineTo(350, 190); x.lineTo(312, 170)
  x.lineTo(312, 472); x.lineTo(88, 472); x.lineTo(88, 170); x.lineTo(50, 190); x.lineTo(8, 70); x.closePath()
  x.fill()
  placeholder = new THREE.CanvasTexture(c)
  placeholder.colorSpace = THREE.SRGBColorSpace
  return placeholder
}

/* ------------------------------------------------------------------ controller */

interface Item {
  rest: number
  prod: number
  seed: number
  x: number; vx: number; y: number; vy: number; z: number; vz: number
  yaw: number; vyaw: number; sx: number; vsx: number; sz: number; vsz: number
  amp: number
  flat: number
}

interface Shirt { cloth: Cloth | null; url: string; aspect: number; loadedAt: number; fade: number }

interface Callbacks {
  touch: boolean
  onOpen: (p: number | null) => void
  onSelect: (p: number, origin?: Rect) => void
  onSlow: () => void
}

type Slot = 'item' | 'swivel' | 'arms' | 'shirt' | 'front' | 'back'

const hash = (i: number) => {
  const s = Math.sin(i * 12.9898) * 43758.5453
  return s - Math.floor(s)
}

/**
 * Toàn bộ mô phỏng + tương tác của giá treo, tách khỏi React: React chỉ dựng scene graph
 * The rack motion runs in frame() with springs.
 */
export class RackController {
  readonly hangers: number
  readonly items: Item[]
  readonly first: number
  private readonly prodItems: number[]
  private readonly shirts: Shirt[]
  private readonly nodes: Record<Slot, (THREE.Object3D | null)[]> = { item: [], swivel: [], arms: [], shirt: [], front: [], back: [] }
  private cb: Callbacks = { touch: false, onOpen: () => {}, onSelect: () => {}, onSlow: () => {} }
  private surface: HTMLElement | null = null
  private label: HTMLElement | null = null

  private open = -1
  private keyOpen = -1
  private cand = -1
  private candSince = 0
  private reported = -2
  private readonly ptr = { inside: false, ndc: new THREE.Vector2(), smooth: new THREE.Vector2(), wx: 0, vx: 0, has: false }
  private down: null | { x: number; y: number; scroll: number } = null
  private dragging = false
  private dragVel = 0
  private lastMoveX = 0
  private lastMoveT = 0
  private scroll = 0
  private scrollV = 0
  private scrollTarget = 0
  private readonly fps: { t0: number; frames: number; done: boolean }
  /** đồng hồ riêng: clock của r3f bị reset về 0 mỗi lần frameloop chạy lại sau khi tạm dừng */
  private now = 0
  private camera: THREE.PerspectiveCamera | null = null
  private size = { width: 1, height: 1 }

  private readonly ray = new THREE.Raycaster()
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
  private readonly hit = new THREE.Vector3()
  private readonly cam = new THREE.Vector3()
  private readonly look = new THREE.Vector3()
  private readonly qi = new THREE.Quaternion()
  private readonly qy = new THREE.Quaternion()
  private readonly euler = new THREE.Euler()
  private readonly v = new THREE.Vector3()
  private readonly proj = new THREE.Vector3()
  private readonly zero = new THREE.Vector2()
  private readonly Y = new THREE.Vector3(0, 1, 0)

  constructor(count: number, checkFps: boolean) {
    this.hangers = count
    this.first = 0
    this.items = Array.from({ length: this.hangers }, (_, i) => {
      const rest = (i - (this.hangers - 1) / 2) * SPACING
      return { rest, prod: i, seed: hash(i + 1), x: rest, vx: 0, y: 0, vy: 0, z: 0, vz: 0, yaw: REST_YAW, vyaw: 0, sx: 0, vsx: 0, sz: 0, vsz: 0, amp: 0, flat: FLAT_REST }
    })
    this.prodItems = this.items.flatMap((it, i) => (it.prod >= 0 ? [i] : []))
    this.shirts = Array.from({ length: count }, () => ({ cloth: null, url: '', aspect: 0.8, loadedAt: -1, fade: 0 }))
    this.fps = { t0: -1, frames: 0, done: !checkFps }
    this.scrollTarget = this.scroll = 0
  }

  bind(slot: Slot, i: number, node: THREE.Object3D | null) {
    this.nodes[slot][i] = node
    if (node && (slot === 'front' || slot === 'back')) this.mountCloth(i)
  }

  configure(cb: Callbacks) {
    const wasTouch = this.cb.touch
    this.cb = cb
    if (cb.touch && !wasTouch && this.open < 0) this.scrollTarget = this.snap(0)
  }

  private selectProduct(product: number) {
    const shirt = this.nodes.shirt[product]
    const camera = this.camera
    const surface = this.surface?.getBoundingClientRect()
    if (!shirt || !camera || !surface) {
      this.cb.onSelect(product)
      return
    }
    shirt.updateMatrixWorld()
    const corners = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].map((y) =>
      new THREE.Vector3(x, y, 0).applyMatrix4(shirt.matrixWorld).project(camera)))
    const left = Math.min(...corners.map(({ x }) => x))
    const right = Math.max(...corners.map(({ x }) => x))
    const bottom = Math.min(...corners.map(({ y }) => y))
    const top = Math.max(...corners.map(({ y }) => y))
    this.cb.onSelect(product, {
      x: surface.x + (left + 1) * surface.width / 2,
      y: surface.y + (1 - top) * surface.height / 2,
      w: (right - left) * surface.width / 2,
      h: (top - bottom) * surface.height / 2,
    })
  }

  /* ---------- màu / texture ---------- */

  applyColors(products: RackProduct[], colors: Record<string, string>, gl: THREE.WebGLRenderer) {
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy())
    products.forEach((p, i) => {
      const c = colorOf(p, colors[p.slug])
      const s = this.shirts[i]
      if (s.url === c.front) return
      s.url = c.front
      const apply = (tex: THREE.Texture) => {
        if (s.url !== c.front) return
        const img = tex.image as { width: number; height: number }
        s.aspect = img.width / img.height
        if (s.cloth) {
          for (const m of [s.cloth.front, s.cloth.back, s.cloth.depth]) m.map = tex
          s.cloth.back.color.setScalar(c.back ? 1 : 0.7)
        } else {
          s.cloth = makeCloth(tex, c.back != null, this.items[this.first + i].seed * 6.28)
          s.loadedAt = this.now
          this.mountCloth(i)
        }
      }
      loadTexture(c.front, aniso).then(apply, () => apply(placeholderTexture()))
    })
  }

  private mountCloth(i: number) {
    const s = this.shirts[i]
    const f = this.nodes.front[i] as THREE.Mesh | null
    const b = this.nodes.back[i] as THREE.Mesh | null
    if (!s?.cloth || !f || !b) return
    f.material = s.cloth.front
    f.customDepthMaterial = s.cloth.depth
    b.material = s.cloth.back
    f.visible = b.visible = true
  }

  /* ---------- con trỏ / chạm / bàn phím ---------- */

  attach(surface: HTMLElement | null, label: HTMLElement | null) {
    this.surface = surface
    this.label = label
    if (!surface) return
    const el = surface
    const setNdc = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      this.ptr.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    }
    const move = (e: PointerEvent) => {
      setNdc(e)
      if (e.pointerType === 'mouse') this.ptr.inside = true
      if (!this.down || !this.cb.touch) return
      const dx = e.clientX - this.down.x
      if (Math.abs(dx) > 6) this.dragging = true
      this.scrollTarget = this.clampScroll(this.down.scroll - dx * this.swipePerPx())
      const t = performance.now()
      this.dragVel = THREE.MathUtils.lerp(this.dragVel, ((e.clientX - this.lastMoveX) / Math.max(1, t - this.lastMoveT)) * 1000, 0.4)
      this.lastMoveX = e.clientX
      this.lastMoveT = t
    }
    const down = (e: PointerEvent) => {
      setNdc(e)
      this.down = { x: e.clientX, y: e.clientY, scroll: this.scrollTarget }
      this.dragging = false
      this.dragVel = 0
      this.lastMoveX = e.clientX
      this.lastMoveT = performance.now()
      if (this.cb.touch) el.setPointerCapture?.(e.pointerId)
    }
    const up = (e: PointerEvent) => {
      const d = this.down
      this.down = null
      if (!d) return
      const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y)
      setNdc(e)
      if (this.cb.touch) {
        if (this.dragging || moved > 10) {
          // quán tính rồi bắt dính vào áo gần nhất
          const fling = THREE.MathUtils.clamp(-this.dragVel * this.swipePerPx() * 0.18, -2.2 * SPACING, 2.2 * SPACING)
          this.scrollTarget = this.snap(this.clampScroll(this.scrollTarget + fling))
          this.dragging = false
          return
        }
        const hit = this.hitTest()
        if (hit < 0) return
        if (hit === this.open) this.selectProduct(this.items[hit].prod)
        else this.scrollTarget = this.items[hit].rest
        return
      }
      if (moved > 6 || e.button !== 0) return
      const hit = this.hitTest()
      if (hit >= 0) this.selectProduct(this.items[hit].prod)
    }
    const cancel = () => {
      this.down = null
      this.dragging = false
      this.scrollTarget = this.snap(this.scrollTarget)
    }
    const leave = (e: PointerEvent) => { if (e.pointerType === 'mouse') this.ptr.inside = false }
    const key = (e: KeyboardEvent) => {
      const cur = this.open >= 0 ? this.items[this.open].prod : -1
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        const next = Math.max(0, Math.min(this.prodItems.length - 1, cur < 0 ? 0 : cur + (e.key === 'ArrowRight' ? 1 : -1)))
        this.keyOpen = this.first + next
        this.scrollTarget = this.items[this.keyOpen].rest
      } else if ((e.key === 'Enter' || e.key === ' ') && cur >= 0) {
        e.preventDefault()
        this.selectProduct(cur)
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('keydown', key)
    }
  }

  /* ---------- hình học màn hình ---------- */

  private fovRad() { return THREE.MathUtils.degToRad(this.camera?.fov ?? 30) }
  private aspectView() { return this.size.width / this.size.height }
  private restDistance() {
    const t = Math.tan(this.fovRad() / 2)
    if (this.cb.touch) return Math.min(4.2, Math.max(1.9, 0.98 / (2 * t * this.aspectView())))
    // khung: giữ độ zoom vừa ~9 áo để dãy áo lặp tràn kín 2 mép màn hình
    const visibleCount = Math.min(this.prodItems.length, 9)
    const span = (visibleCount - 1) * SPACING + 0.5
    return Math.min(5, Math.max((span + 0.15) / (2 * t * this.aspectView()), 1.35 / (2 * t)))
  }
  /** vuốt ngang ~45% bề ngang màn hình = trượt một áo */
  private swipePerPx() { return SPACING / (0.45 * this.size.width) }
  private clampScroll(x: number) {
    const lo = this.items[this.prodItems[0]].rest
    const hi = this.items[this.prodItems[this.prodItems.length - 1]].rest
    return Math.max(lo, Math.min(hi, x))
  }
  private snap(x: number) {
    let best = this.prodItems[0]
    for (const i of this.prodItems) if (Math.abs(this.items[i].rest - x) < Math.abs(this.items[best].rest - x)) best = i
    return this.items[best].rest
  }
  private halfW(item: number) { return (SHIRT_H * (this.shirts[this.items[item].prod]?.aspect ?? 0.8)) / 2 }
  private hitTest() {
    if (!this.camera) return -1
    this.ray.setFromCamera(this.ptr.ndc, this.camera)
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return -1
    const { x, y } = this.hit
    if (y > BAR_Y + 0.06 || y < BAR_Y + TOP - SHIRT_H - 0.06) return -1
    // như Dock của macOS: dò theo vị trí GỐC trên giá (ô cố định mỗi móc), không theo vị trí đang dạt
    // → áo mở không "đẩy" mục tiêu chạy khỏi con trỏ; áo mở luôn căn giữa ngay dưới ô của nó
    let best = -1
    let bd = SPACING * 0.5 + 0.02
    for (const i of this.prodItems) {
      const d = Math.abs(x - this.items[i].rest)
      if (d < bd) { bd = d; best = i }
    }
    return best
  }

  /* ---------- vòng lặp ---------- */

  frame(state: RootState, rawDt: number) {
    const camera = state.camera as THREE.PerspectiveCamera
    this.camera = camera
    this.size = state.size
    const dt = Math.min(rawDt, 1 / 20)
    this.now += dt
    const t = this.now
    sharedTime.value = t
    const nowMs = performance.now()
    const touch = this.cb.touch
    const fov = touch ? 36 : 30
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix() }

    this.checkFps(t)

    const d = this.restDistance()
    this.ptr.smooth.lerp(this.ptr.inside ? this.ptr.ndc : this.zero, 1 - Math.exp(-3 * dt))
    if (touch) {
      const k = this.dragging ? 30 : 9
      this.scrollV += (k * k * (this.scrollTarget - this.scroll) - 2 * k * this.scrollV) * dt
      this.scroll += this.scrollV * dt
    } else this.scroll = 0
    this.cam.set(this.scroll + this.ptr.smooth.x * 0.05, LOOK_Y + d * 0.04 + this.ptr.smooth.y * 0.02, d)
    this.look.set(this.scroll, LOOK_Y, 0)
    camera.position.copy(this.cam)
    camera.lookAt(this.look)

    this.pickOpen(nowMs)
    if (this.open !== this.reported) {
      this.reported = this.open
      this.cb.onOpen(this.open >= 0 ? this.items[this.open].prod : null)
    }

    // Tự động trôi liên tục sang trái, dừng ngay khi di chuột vào áo
    if (!touch && this.open < 0 && !this.ptr.inside && this.items.length > 0) {
      const shift = 0.16 * dt
      const totalSpan = this.items.length * SPACING
      const leftEdge = -totalSpan / 2
      for (const it of this.items) {
        it.rest -= shift
        it.x -= shift
        if (it.rest < leftEdge) {
          it.rest += totalSpan
          it.x += totalSpan
        }
      }
    }

    const wind = this.windSource(dt, camera)
    this.simulate(t, dt, d, wind)
    this.pose(t)
    this.placeLabel(camera)
  }

  private checkFps(t: number) {
    const f = this.fps
    if (f.done || t < 0.6) return
    if (f.t0 < 0) f.t0 = t
    f.frames++
    if (t - f.t0 >= 2) {
      f.done = true
      if (f.frames / (t - f.t0) < 40) this.cb.onSlow()
    }
  }

  /** áo nào đang được trỏ (desktop, chờ 120ms) / nằm giữa màn hình (touch) */
  private pickOpen(nowMs: number) {
    if (this.cb.touch) {
      let best = this.prodItems[0]
      for (const i of this.prodItems) if (Math.abs(this.items[i].rest - this.scroll) < Math.abs(this.items[best].rest - this.scroll)) best = i
      // trễ: giữ áo đang mở tới khi đã trượt quá nửa khoảng sang áo kế
      this.open = this.open >= 0 && Math.abs(this.items[this.open].rest - this.scroll) < SPACING * 0.6 ? this.open : best
      return
    }
    let cand: number
    if (this.keyOpen >= 0) {
      cand = this.keyOpen
      const h = this.ptr.inside ? this.hitTest() : -1
      if (h >= 0 && h !== this.keyOpen) { this.keyOpen = -1; cand = h }
    } else cand = this.ptr.inside ? this.hitTest() : -1
    if (cand !== this.cand) { this.cand = cand; this.candSince = nowMs }
    const wait = cand < 0 ? LEAVE_MS : this.keyOpen >= 0 ? 0 : INTENT_MS
    if (cand !== this.open && nowMs - this.candSince >= wait) this.open = cand
    this.surface?.style.setProperty('cursor', cand >= 0 ? 'pointer' : '')
  }

  /** con trỏ chiếu lên mặt phẳng giá → vận tốc ngang làm "gió" */
  private windSource(dt: number, camera: THREE.Camera) {
    const P = this.ptr
    if (this.cb.touch || !P.inside) { P.has = false; P.vx *= 0.9; return null }
    this.ray.setFromCamera(P.ndc, camera)
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return null
    if (P.has) P.vx = THREE.MathUtils.lerp(P.vx, (this.hit.x - P.wx) / dt, 0.25)
    P.wx = this.hit.x
    P.has = true
    const y = this.hit.y
    return y < BAR_Y + 0.05 && y > BAR_Y + TOP - SHIRT_H - 0.1 ? { x: P.wx, vx: P.vx } : null
  }

  private simulate(t: number, dt: number, d: number, wind: { x: number; vx: number } | null) {
    const open = this.open
    const openHalf = open >= 0 ? this.halfW(open) : 0
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)))
    const h = dt / steps
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]
      let tx = it.rest, ty = 0, tz = 0
      let tyaw = REST_YAW + 0.006 * Math.sin(t * 0.31 + it.seed * 9) + 0.003 * Math.sin(t * 0.71 + it.seed * 4)
      if (open >= 0) {
        if (i === open) {
          ty = LIFT
          tz = PULL
          // quay mặt trước về phía camera
          tyaw = Math.atan2((this.cb.touch ? it.rest : 0) - it.rest, d - PULL)
        } else {
          // dạt sang hai bên như đẩy móc trên giá thật: áo sát bên dạt nhiều, áo xa dồn lại
          const diff = it.rest - this.items[open].rest
          const sign = diff >= 0 ? 1 : -1
          const off = Math.abs(diff)
          const n = Math.max(1, Math.round(off / SPACING))
          const neighborHalf = it.prod >= 0 ? this.halfW(i) * Math.cos(REST_YAW) : 0.12
          const want = openHalf + neighborHalf + PART_GAP + (n - 1) * BUNCH
          tx = this.items[open].rest + sign * Math.max(off, want)
        }
      }
      const tsx = 0.004 * Math.sin(t * 0.53 + it.seed * 7)
      const tsz = 0.003 * Math.sin(t * 0.41 + it.seed * 11)
      const w = wind ? Math.exp(-(((it.x - wind.x) / 0.14) ** 2)) * THREE.MathUtils.clamp(wind.vx, -1.5, 1.5) : 0

      const pvx = it.vx, pvz = it.vz
      for (let k = 0; k < steps; k++) {
        it.vx += (160 * (tx - it.x) - 25 * it.vx) * h; it.x += it.vx * h
        it.vy += (160 * (ty - it.y) - 25 * it.vy) * h; it.y += it.vy * h
        it.vz += (160 * (tz - it.z) - 25 * it.vz) * h; it.z += it.vz * h
        // xoay dưới mức tới hạn → một nhịp đung đưa nhỏ khi trả áo về
        it.vyaw += (120 * (tyaw - it.yaw) - 18 * it.vyaw + w * 0.25) * h; it.yaw += it.vyaw * h
        it.vsx += (14 * (tsx - it.sx) - 3.4 * it.vsx) * h; it.sx += it.vsx * h
        it.vsz += (14 * (tsz - it.sz) - 3.4 * it.vsz + w * 0.16) * h; it.sz += it.vsz * h
      }
      // con lắc: gia tốc của móc kéo gấu áo đi sau
      it.vsx += THREE.MathUtils.clamp((it.vz - pvz) / dt, -20, 20) * 0.004
      it.vsz -= THREE.MathUtils.clamp((it.vx - pvx) / dt, -20, 20) * 0.004
      // biên độ gợn vải tỉ lệ vận tốc; đứng yên → gần như phẳng
      const ampTarget = Math.min(0.008, Math.abs(it.vyaw) * 0.0025 + (Math.abs(it.vx) + Math.abs(it.vz)) * 0.01 + Math.abs(it.vsz) * 0.015 + Math.abs(w) * 0.0015)
      it.amp = THREE.MathUtils.damp(it.amp, ampTarget, 6, dt)
      it.flat = THREE.MathUtils.damp(it.flat, i === open ? FLAT_OPEN : FLAT_REST, 7, dt)
    }
  }

  private pose(t: number) {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]
      const g = this.nodes.item[i]
      if (g) {
        g.position.set(it.x, BAR_Y + it.y, it.z)
        g.rotation.set(it.sx, 0, it.sz)
      }
      const sw = this.nodes.swivel[i]
      if (sw) sw.rotation.y = it.yaw
      // thanh gỗ rộng hơn vai áo → giấu khi đang treo áo (chỉ còn móc kim loại ở cổ)
      const arms = this.nodes.arms[i]
      if (arms) arms.visible = it.prod < 0
      if (it.prod < 0) continue
      const sh = this.shirts[it.prod]
      const sg = this.nodes.shirt[it.prod]
      if (!sg) continue
      // áo theo móc: tâm áo nằm dưới trục móc, xoay theo con lắc + trục móc
      this.qi.setFromEuler(this.euler.set(it.sx, 0, it.sz, 'XYZ'))
      this.qy.setFromAxisAngle(this.Y, it.yaw)
      this.v.set(0, TOP - SHIRT_H / 2, 0).applyQuaternion(this.qi)
      sg.position.set(it.x, BAR_Y + it.y, it.z).add(this.v)
      sg.quaternion.copy(this.qi).multiply(this.qy)
      sg.scale.set(SHIRT_H * sh.aspect, SHIRT_H, 1)
      if (sh.cloth) {
        sh.fade = sh.loadedAt < 0 ? 0 : THREE.MathUtils.clamp((t - sh.loadedAt) / 0.6, 0, 1)
        sh.cloth.amp.value = it.amp
        sh.cloth.bend.value = LENS
        sh.cloth.flat.value = it.flat
        sh.cloth.front.opacity = sh.cloth.back.opacity = sh.fade
      }
      // áo gối lên nhau theo một chiều (áo phải đè phần phải của áo trái) → vẽ trái sang phải;
      // áo đang mở / đang bay vẽ sau cùng. Không dựa vào sắp xếp theo khoảng cách của three
      // (tâm áo cùng độ sâu nên sai thứ tự → mép áo trước "ăn" mất áo sau thành viền sáng).
      const order = i === this.open ? 1000 : 10 + it.prod * 2
      const f = this.nodes.front[it.prod], bk = this.nodes.back[it.prod]
      if (f && bk) {
        f.renderOrder = order + 1
        bk.renderOrder = order
      }
    }
  }

  /** nhãn tên + giá ngay dưới gấu áo đang mở (DOM overlay, cập nhật trực tiếp style) */
  private placeLabel(camera: THREE.Camera) {
    const lab = this.label
    if (!lab || this.open < 0) return
    const it = this.items[this.open]
    this.proj.set(it.x, BAR_Y + it.y + TOP - SHIRT_H - 0.035, it.z).project(camera)
    const x = (this.proj.x * 0.5 + 0.5) * this.size.width
    const y = (-this.proj.y * 0.5 + 0.5) * this.size.height
    lab.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translateX(-50%)`
  }

  /* ---------- debug cho script kiểm chứng (chỉ dev) ---------- */

  isReady() {
    return this.shirts.filter((shirt) => shirt.cloth != null).length >= Math.min(3, this.shirts.length)
  }

  exposeDebug() {
    if (!import.meta.env.DEV) return
    const w = window as unknown as { __rack?: unknown }
    const screen = (v: THREE.Vector3) => {
      if (!this.camera) return { x: 0, y: 0 }
      v.project(this.camera)
      return { x: (v.x * 0.5 + 0.5) * this.size.width, y: (-v.y * 0.5 + 0.5) * this.size.height }
    }
    w.__rack = {
      count: () => this.shirts.length,
      loaded: () => this.shirts.filter((s) => s.fade >= 1).length,
      open: () => (this.open >= 0 ? this.items[this.open].prod : -1),
      /** số áo đang quay mặt ra (> nửa đường từ góc nghỉ về 0°) */
      facing: () => this.items.filter((it) => it.prod >= 0 && it.yaw < REST_YAW * 0.5).length,
      openProduct: () => (this.open >= 0 ? this.items[this.open].prod : 0),
      screenOf: (p: number) => {
        // ô gốc trên giá (dò áo theo kiểu Dock) — không theo vị trí đang dạt
        const it = this.items[this.first + p]
        return screen(new THREE.Vector3(it.rest, BAR_Y + TOP - SHIRT_H * 0.45, 0))
      },
      shirt: (p: number) => {
        const sg = this.nodes.shirt[p]
        const f = this.nodes.front[p] as THREE.Mesh | null
        return sg && { pos: sg.position.toArray().map((n) => +n.toFixed(3)), scale: sg.scale.toArray().map((n) => +n.toFixed(3)), visible: f?.visible, fade: this.shirts[p].fade, cam: this.camera?.position.toArray().map((n) => +n.toFixed(3)), size: this.size }
      },
    }
    return () => { delete w.__rack }
  }
}
