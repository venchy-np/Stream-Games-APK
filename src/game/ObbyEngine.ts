import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ActiveUserTracker } from './activeUsers';
import { SoundEngine } from './audio';
import { AvatarRig, createAvatarRig, updateAvatarAnimation } from './character';
import { buildCourse, streamCourseWindow } from './course';
import {
  PlatformPose,
  activateIronManFlight,
  applyBlastKnockback,
  computeCameraAim,
  createInitialPlayerState,
  evaluatePlatformPoseInto,
  shortestAngleDelta,
  shouldAutoJump,
  stepPlayerPhysics,
} from './physics';
import {
  FLY_DURATION_SECONDS,
  REDEEM_META,
  canTriggerRedeem,
  computeDropTargetAhead,
  computeTntDropTarget,
  hasActiveExclusiveEvent,
  parseLiveChatCommand,
} from './redeems';
import { RibbonTrail } from './ribbon';
import {
  createBouncePadTexture,
  createCloudTexture,
  createConcreteBumpTexture,
  createContactShadowTexture,
  createCrackleDecalTexture,
  createMeteorTexture,
  createPlasticBumpTexture,
  createPortalGlowTexture,
  createSkyTexture,
  createTntSideTexture,
  createTntTopTexture,
} from './textures';
import {
  CourseDef,
  GamePhase,
  HudSnapshot,
  PHYSICS,
  PlatformDef,
  PlayerState,
  PropDef,
  RedeemKind,
  RedeemToast,
} from './types';

const BEST_JUMPS_KEY = 'sky_obby_best_jumps_v1';

interface PlatformRuntime {
  def: PlatformDef;
  group: THREE.Group;
  mainMesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  railMesh?: THREE.Mesh;
  portalMat?: THREE.MeshStandardMaterial;
  glowSprite?: THREE.Sprite;
  activated?: boolean;
  activateFlash: number;
  sinkOffset: number;
  sinkVel: number;
  cushionScale: number;
  cushionVel: number;
  ownedDisposables: Array<{ dispose: () => void }>;
}

interface PropRuntime {
  id: string;
  group: THREE.Group;
}

interface CloudInstance {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  driftSpeed: number;
  driftRange: number;
  phase: number;
  isUpper: boolean;
}

interface RippleSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
}

interface CrackleSlot {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  platformId: string | null;
  offsetX: number;
  offsetZ: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  life: number;
  maxLife: number;
  targetScale: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  vRotX: number;
  vRotY: number;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

interface FallingRedeemRuntime {
  kind: 'tnt' | 'meteor';
  group: THREE.Group;
  mainMesh: THREE.Mesh;
  flashMesh?: THREE.Mesh;
  tailMesh?: THREE.Mesh;
  warningRing?: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  flightElapsed: number;
  flightDuration: number;
  fuseTimer: number;
  fuseMax: number;
  bounced: boolean;
  phase: 'falling' | 'fusing';
  trailAccum: number;
  ownedDisposables: Array<{ dispose: () => void }>;
}

interface DroneRuntime {
  group: THREE.Group;
  fuselage: THREE.Mesh;
  rotors: THREE.Mesh[];
  laserBeam: THREE.Mesh;
  laserMat: THREE.MeshBasicMaterial;
  targetRing: THREE.Mesh;
  targetRingMat: THREE.MeshBasicMaterial;
  phase: 'swoop' | 'aim' | 'fire' | 'escape';
  timer: number;
  recoil: number;
  startX: number;
  startY: number;
  startZ: number;
  hoverX: number;
  hoverY: number;
  hoverZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  ownedDisposables: Array<{ dispose: () => void }>;
  missile?: {
    mesh: THREE.Mesh;
    x: number;
    y: number;
    z: number;
    vy: number;
  };
}

const PARTICLE_POOL_SIZE = 128;
const RIPPLE_POOL_SIZE = 8;
const CRACKLE_POOL_SIZE = 10;
const CLOUD_POOL_SIZE = 28;

// Pre-allocated scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _vDown = new THREE.Vector3(0, -1, 0);
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _colTmp = new THREE.Color();
const _pose: PlatformPose = {
  x: 0,
  y: 0,
  z: 0,
  dx: 0,
  dy: 0,
  dz: 0,
  solid: true,
  warning: false,
  opacity: 1,
};
const SHADOW_TEXEL_WORLD = 56 / 1024;

export function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class ObbyEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private course: CourseDef;
  private player: PlayerState;
  private avatar: AvatarRig;
  private sound = new SoundEngine();

  // Shared GPU resources & caches (eliminates geometry/material allocation churn during infinite play)
  private unitBoxGeo: THREE.BoxGeometry;
  private sharedPlasticBump: THREE.CanvasTexture;
  private sharedConcreteBump: THREE.CanvasTexture;
  private sharedBounceTex: THREE.CanvasTexture;
  private sharedPortalGlowTex: THREE.CanvasTexture;
  private sharedGrayDeckMat: THREE.MeshStandardMaterial;
  private sharedBackTierMat: THREE.MeshStandardMaterial;
  private sharedTowerMat: THREE.MeshStandardMaterial;
  private sharedBounceMat: THREE.MeshStandardMaterial;
  private sharedRailMat: THREE.MeshStandardMaterial;
  private sharedTntGeo: THREE.BoxGeometry;
  private sharedTntMaterials: THREE.MeshStandardMaterial[];
  private sharedTntFlashMat: THREE.MeshBasicMaterial;
  private sharedMeteorGeo: THREE.IcosahedronGeometry;
  private sharedMeteorMat: THREE.MeshStandardMaterial;
  private sharedLadderRailMat: THREE.MeshStandardMaterial;
  private sharedLadderRungMat: THREE.MeshStandardMaterial;
  private sharedLadderCapGeo: THREE.BoxGeometry;
  private sharedTntWickGeo: THREE.CylinderGeometry;
  private sharedTntWickMat: THREE.MeshBasicMaterial;
  private sharedTntRingGeo: THREE.RingGeometry;
  private sharedMeteorTailGeo: THREE.ConeGeometry;
  private sharedMeteorTailMat: THREE.MeshBasicMaterial;
  private sharedMeteorRingGeo: THREE.RingGeometry;
  private sharedDroneBodyGeo: THREE.BoxGeometry;
  private sharedDroneBodyMat: THREE.MeshStandardMaterial;
  private sharedDroneEyeGeo: THREE.BoxGeometry;
  private sharedDroneEyeMat: THREE.MeshBasicMaterial;
  private sharedDroneCannonGeo: THREE.CylinderGeometry;
  private sharedDroneCannonMat: THREE.MeshStandardMaterial;
  private sharedDroneArmGeo: THREE.CylinderGeometry;
  private sharedDroneArmMat: THREE.MeshStandardMaterial;
  private sharedDroneRotorGeo: THREE.BoxGeometry;
  private sharedDroneRotorMat: THREE.MeshStandardMaterial;
  private sharedDroneDiscGeo: THREE.CircleGeometry;
  private sharedDroneDiscMat: THREE.MeshBasicMaterial;
  private sharedDroneBeamGeo: THREE.CylinderGeometry;
  private sharedDroneRingGeo: THREE.RingGeometry;
  private sharedDroneMissileGeo: THREE.CapsuleGeometry;
  private sharedDroneMissileMat: THREE.MeshBasicMaterial;
  private staticMatCache = new Map<number, THREE.MeshStandardMaterial>();
  private trimMatCache = new Map<number, THREE.MeshStandardMaterial>();

  private platformRuntimes: PlatformRuntime[] = [];
  private platformMap = new Map<string, PlatformRuntime>();
  private propRuntimes: PropRuntime[] = [];
  private propIdSet = new Set<string>();
  private clouds: CloudInstance[] = [];
  private ripples: RippleSlot[] = [];
  private rippleCursor = 0;
  private crackles: CrackleSlot[] = [];
  private crackleCursor = 0;
  private sharedCrackleTex!: THREE.CanvasTexture;
  private contactShadowMesh: THREE.Mesh;
  private ribbonTrail: RibbonTrail;
  private activeHazards: FallingRedeemRuntime[] = [];

  // Pooled zero-GC particle system
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private activeParticleCount = 0;
  private particleColorDirty = false;

  // Game loop state
  private phase: GamePhase = 'title';
  private simTime = 0;
  private wallTime = 0;
  private lastFrameMs = 0;
  private frameId = 0;
  private disposed = false;
  private pausedByHidden = false;
  private keepRunningInBackground = false;
  private resizeObserver: ResizeObserver;

  // Camera rig state (dynamically locked to the next parkour jump)
  private camYaw = 0;
  private camPitch = 0.24;
  private camPos = new THREE.Vector3(2.55, 4.35, 6.8);
  private camLook = new THREE.Vector3(-2.5, 1.35, -14.5);
  private camShake = 0;
  private camFov = 56;
  private squashScaleY = 1;
  private squashVel = 0;

  // Autonomous play state (only live-chat events are interactive during play)
  private autoJumpCooldown = 0.28;

  // HUD throttling & state
  private bestJumps = 0;
  private lastHudEmitMs = 0;
  private lastHudKey = '';
  private toastCounter = 0;
  private checkpointToast: { id: number; stage: number; name: string } | null = null;
  private toastClearTimer = 0;
  private redeemCounter = 0;
  private activeRedeemToast: RedeemToast | null = null;
  private redeemToastTimer = 0;
  private activeUsers = new ActiveUserTracker();
  private activeDrones: DroneRuntime[] = [];
  private hoverboardMesh: THREE.Group | null = null;
  private hoverFlames: THREE.Mesh[] = [];
  private shieldMesh: THREE.Group | null = null;
  private shieldRings: THREE.Mesh[] = [];
  private flyAttachments: THREE.Object3D[] = [];
  private flyFlames: THREE.Mesh[] = [];
  private eventCooldownTimer = 0;
  private eventCooldownDuration = 3.0;

  // Static resource tracking for clean disposal
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.bestJumps = this.loadBestJumps();

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.setAttribute('data-testid', 'obby-canvas');
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Scene, sunlit cerulean sky & smooth horizon fog that hides far map generation seamlessly
    this.scene = new THREE.Scene();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const skyTex = this.track(createSkyTexture(maxAniso));
    this.scene.background = skyTex;
    this.scene.fog = new THREE.Fog(0x88c9ff, 48, 108);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = envTarget.texture;
    this.scene.environmentIntensity = 0.30;
    this.disposables.push(envTarget);
    pmrem.dispose();

    // Camera setup
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.25, 290);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // Balanced daylight rig for glossy ASMR candy blocks
    const hemi = new THREE.HemisphereLight(0x8cc9ff, 0xcbe2fa, 0.68);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.52);
    this.sunLight.position.set(28, 46, 22);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 120;
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimLight = new THREE.DirectionalLight(0x9ed1ff, 0.38);
    rimLight.position.set(-28, 18, -36);
    this.scene.add(rimLight);

    // Shared geometries & materials for zero-allocation streaming
    this.unitBoxGeo = this.track(new THREE.BoxGeometry(1, 1, 1));
    this.sharedPlasticBump = this.track(createPlasticBumpTexture(maxAniso));
    this.sharedConcreteBump = this.track(createConcreteBumpTexture(maxAniso));
    this.sharedBounceTex = this.track(createBouncePadTexture(maxAniso));
    this.sharedPortalGlowTex = this.track(createPortalGlowTexture());
    this.sharedCrackleTex = this.track(createCrackleDecalTexture(maxAniso));

    this.sharedGrayDeckMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x737f92,
        roughness: 0.76,
        metalness: 0.05,
        bumpMap: this.sharedConcreteBump,
        bumpScale: 0.018,
      }),
    );
    this.sharedBackTierMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x626e82,
        roughness: 0.80,
        metalness: 0.04,
        bumpMap: this.sharedConcreteBump,
        bumpScale: 0.018,
      }),
    );
    this.sharedTowerMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x7d899d,
        roughness: 0.78,
        metalness: 0.04,
        bumpMap: this.sharedConcreteBump,
        bumpScale: 0.02,
      }),
    );
    this.sharedBounceMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.sharedBounceTex,
        roughness: 0.34,
        metalness: 0.04,
        bumpMap: this.sharedPlasticBump,
        bumpScale: 0.01,
      }),
    );
    this.sharedRailMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.48,
        roughness: 0.25,
      }),
    );

    // Reusable GPU meshes/materials for live-chat TNT & Meteor redeems
    const tntSideTex = this.track(createTntSideTexture());
    const tntTopTex = this.track(createTntTopTexture());
    const tntSideMat = this.track(
      new THREE.MeshStandardMaterial({
        map: tntSideTex,
        roughness: 0.52,
        metalness: 0.04,
      }),
    );
    const tntTopMat = this.track(
      new THREE.MeshStandardMaterial({
        map: tntTopTex,
        roughness: 0.58,
        metalness: 0.04,
      }),
    );
    this.sharedTntGeo = this.track(new THREE.BoxGeometry(1.18, 1.18, 1.18));
    this.sharedTntMaterials = [
      tntSideMat,
      tntSideMat,
      tntTopMat,
      tntTopMat,
      tntSideMat,
      tntSideMat,
    ];
    this.sharedTntFlashMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
      }),
    );

    const meteorTex = this.track(createMeteorTexture());
    this.sharedMeteorGeo = this.track(new THREE.IcosahedronGeometry(0.95, 1));
    this.sharedMeteorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: meteorTex,
        emissive: 0xff5500,
        emissiveIntensity: 0.85,
        roughness: 0.62,
        metalness: 0.08,
        flatShading: true,
      }),
    );

    // Shared ladder, hazard & drone GPU resources (eliminates shader recompiles & VRAM churn on redeems)
    this.sharedLadderRailMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.28,
        metalness: 0.35,
        emissive: 0x92400e,
        emissiveIntensity: 0.22,
      }),
    );
    this.sharedLadderRungMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        roughness: 0.32,
        metalness: 0.2,
      }),
    );
    this.sharedLadderCapGeo = this.track(new THREE.BoxGeometry(0.22, 0.16, 0.22));

    this.sharedTntWickGeo = this.track(new THREE.CylinderGeometry(0.055, 0.065, 0.34, 6));
    this.sharedTntWickMat = this.track(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    this.sharedTntRingGeo = this.track(new THREE.RingGeometry(0.95, 1.28, 28));
    this.sharedMeteorTailGeo = this.track(new THREE.ConeGeometry(0.95, 3.6, 12, 1, true));
    this.sharedMeteorTailMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xff7b00,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.sharedMeteorRingGeo = this.track(new THREE.RingGeometry(1.15, 1.52, 32));

    this.sharedDroneBodyGeo = this.track(new THREE.BoxGeometry(1.02, 0.3, 0.96));
    this.sharedDroneBodyMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.82,
        roughness: 0.26,
      }),
    );
    this.sharedDroneEyeGeo = this.track(new THREE.BoxGeometry(0.5, 0.12, 0.12));
    this.sharedDroneEyeMat = this.track(new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
    this.sharedDroneCannonGeo = this.track(new THREE.CylinderGeometry(0.08, 0.11, 0.36, 8));
    this.sharedDroneCannonMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.85, roughness: 0.25 }),
    );
    this.sharedDroneArmGeo = this.track(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6));
    this.sharedDroneArmMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6 }),
    );
    this.sharedDroneRotorGeo = this.track(new THREE.BoxGeometry(0.72, 0.025, 0.09));
    this.sharedDroneRotorMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.3 }),
    );
    this.sharedDroneDiscGeo = this.track(new THREE.CircleGeometry(0.38, 12));
    this.sharedDroneDiscMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.sharedDroneBeamGeo = this.track(
      new THREE.CylinderGeometry(0.05, 0.14, 4.9, 10, 1, true),
    );
    this.sharedDroneRingGeo = this.track(new THREE.RingGeometry(0.95, 1.32, 28));
    this.sharedDroneMissileGeo = this.track(new THREE.CapsuleGeometry(0.18, 0.65, 6, 10));
    this.sharedDroneMissileMat = this.track(new THREE.MeshBasicMaterial({ color: 0xfef08a }));

    // Course data & initial player state
    this.course = buildCourse();
    this.player = createInitialPlayerState(this.course);

    // Build pooled cloud ring, initial streamed platforms/props, ripple rings & glaze crackle decals
    this.buildClouds();
    this.buildRipples();
    this.buildCrackles();
    for (const def of this.course.platforms) {
      this.spawnPlatformMesh(def);
    }
    for (const prop of this.course.props) {
      this.spawnPropMesh(prop);
    }

    // Build blocky Roblox-style avatar
    this.avatar = createAvatarRig(maxAniso);
    this.avatar.root.position.set(this.player.x, this.player.y, this.player.z);
    this.avatar.root.rotation.y = this.player.yaw;
    this.hoverboardMesh = this.createHoverboardMesh();
    this.avatar.root.add(this.hoverboardMesh);
    this.shieldMesh = this.createShieldMesh();
    this.avatar.root.add(this.shieldMesh);
    this.attachIronManFlightRig();
    this.scene.add(this.avatar.root);

    // Soft radial contact shadow directly beneath character
    const shadowTex = this.track(createContactShadowTexture());
    const shadowGeo = this.track(new THREE.PlaneGeometry(1.55, 1.55));
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    this.contactShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadowMesh.rotation.x = -Math.PI * 0.5;
    this.scene.add(this.contactShadowMesh);

    // Pooled zero-GC pastel ASMR particle cubes
    const pGeo = this.track(new THREE.BoxGeometry(0.22, 0.22, 0.22));
    const pMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.32,
        metalness: 0.04,
      }),
    );
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_POOL_SIZE);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        vRotX: 0,
        vRotY: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _colTmp.setHex(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // Smooth fading white ribbon player trail
    this.ribbonTrail = this.track(new RibbonTrail());
    this.scene.add(this.ribbonTrail.mesh);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events & resize observer
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      this.setPhase('playing');
    } else {
      this.setPhase('title');
    }

    this.lastFrameMs = performance.now();
    this.emitHud(true);
    this.tick();
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  private loadBestJumps(): number {
    try {
      const raw = localStorage.getItem(BEST_JUMPS_KEY);
      if (!raw) return 0;
      const val = Number(raw);
      return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    } catch {
      return 0;
    }
  }

  private saveBestJumps(jumps: number): void {
    try {
      localStorage.setItem(BEST_JUMPS_KEY, String(Math.floor(jumps)));
    } catch {
      // ignore storage errors
    }
  }

  private getStaticMaterial(color: number): THREE.MeshStandardMaterial {
    let mat = this.staticMatCache.get(color);
    if (!mat) {
      mat = this.track(
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.34, // Satin ASMR candy-matte finish
          metalness: 0.05,
          bumpMap: this.sharedPlasticBump,
          bumpScale: 0.01,
        }),
      );
      this.staticMatCache.set(color, mat);
    }
    return mat;
  }

  private getTrimMaterial(color: number): THREE.MeshStandardMaterial {
    let mat = this.trimMatCache.get(color);
    if (!mat) {
      const trimColor = new THREE.Color(color).multiplyScalar(0.78);
      mat = this.track(
        new THREE.MeshStandardMaterial({
          color: trimColor,
          roughness: 0.54,
          metalness: 0.04,
        }),
      );
      this.trimMatCache.set(color, mat);
    }
    return mat;
  }

  private buildClouds(): void {
    const cloudTex = this.track(createCloudTexture());
    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < CLOUD_POOL_SIZE; i++) {
      const isUpper = i >= 16;
      const mat = this.track(
        new THREE.SpriteMaterial({
          map: cloudTex,
          transparent: true,
          opacity: isUpper ? 0.86 : 0.78 + rand() * 0.18,
          depthWrite: false,
          fog: true,
        }),
      );
      const sprite = new THREE.Sprite(mat);
      const x = -95 + rand() * 190;
      const y = isUpper ? 14 + rand() * 24 : -24 + rand() * 12;
      const z = 18 - rand() * 155;
      const sx = isUpper ? 28 + rand() * 18 : 30 + rand() * 36;
      const sy = sx * (0.44 + rand() * 0.12);
      sprite.position.set(x, y, z);
      sprite.scale.set(sx, sy, 1);
      this.scene.add(sprite);
      this.clouds.push({
        sprite,
        material: mat,
        baseX: x,
        baseY: y,
        baseZ: z,
        driftSpeed: 0.05 + rand() * 0.08,
        driftRange: 2.5 + rand() * 3.5,
        phase: rand() * Math.PI * 2,
        isUpper,
      });
    }
  }

  private buildRipples(): void {
    const ringGeo = this.track(new THREE.RingGeometry(0.42, 0.78, 28));
    for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
      const material = this.track(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(ringGeo, material);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.visible = false;
      this.scene.add(mesh);
      this.ripples.push({
        active: false,
        mesh,
        material,
        life: 0,
        maxLife: 0.45,
        startScale: 0.9,
      });
    }
  }

  private spawnRipple(x: number, y: number, z: number, color = 0xffffff, scale = 1): void {
    const slot = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % RIPPLE_POOL_SIZE;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.44;
    slot.startScale = scale;
    slot.material.color.setHex(color);
    slot.material.opacity = 0.72;
    slot.mesh.position.set(x, y + 0.04, z);
    slot.mesh.scale.set(scale, scale, 1);
    slot.mesh.visible = true;
  }

  private buildCrackles(): void {
    const crackleGeo = this.track(new THREE.PlaneGeometry(2.25, 2.25));
    for (let i = 0; i < CRACKLE_POOL_SIZE; i++) {
      const material = this.track(
        new THREE.MeshBasicMaterial({
          map: this.sharedCrackleTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      );
      const mesh = new THREE.Mesh(crackleGeo, material);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.visible = false;
      this.scene.add(mesh);
      this.crackles.push({
        active: false,
        mesh,
        material,
        platformId: null,
        offsetX: 0,
        offsetZ: 0,
        baseX: 0,
        baseY: 0,
        baseZ: 0,
        life: 0,
        maxLife: 0.65,
        targetScale: 1,
      });
    }
  }

  private spawnCrackle(
    platformId: string | undefined,
    x: number,
    y: number,
    z: number,
    scale = 1,
    tintHex = 0xffffff,
  ): void {
    const slot = this.crackles[this.crackleCursor];
    this.crackleCursor = (this.crackleCursor + 1) % CRACKLE_POOL_SIZE;
    const rt = platformId ? this.platformMap.get(platformId) : undefined;
    let clampedScale = scale;
    let cx = x;
    let cz = z;
    let cy = y + 0.032;

    if (rt) {
      const pose = evaluatePlatformPoseInto(rt.def, this.simTime, _pose);
      const maxSpan = Math.min(rt.def.size.x, rt.def.size.z);
      clampedScale = Math.min(scale, Math.max(0.55, maxSpan / 2.25));
      const padHalf = clampedScale * 0.85;
      const maxOffX = Math.max(0, rt.def.size.x * 0.5 - padHalf * 0.45);
      const maxOffZ = Math.max(0, rt.def.size.z * 0.5 - padHalf * 0.45);
      slot.platformId = rt.def.id;
      slot.offsetX = THREE.MathUtils.clamp(x - pose.x, -maxOffX, maxOffX);
      slot.offsetZ = THREE.MathUtils.clamp(z - pose.z, -maxOffZ, maxOffZ);
      cx = pose.x + slot.offsetX;
      cz = pose.z + slot.offsetZ;
      cy = pose.y + rt.sinkOffset + rt.def.size.y * 0.5 + 0.032;
    } else {
      slot.platformId = null;
      slot.offsetX = 0;
      slot.offsetZ = 0;
    }

    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.66;
    slot.targetScale = clampedScale;
    slot.baseX = cx;
    slot.baseY = cy;
    slot.baseZ = cz;
    // Blend 75% crisp white + 25% platform tint so cracks gleam softly over every candy hue
    _colTmp.setHex(tintHex).lerp(new THREE.Color(0xffffff), 0.72);
    slot.material.color.copy(_colTmp);
    slot.material.opacity = 0.94;
    slot.mesh.position.set(cx, cy, cz);
    slot.mesh.rotation.z = Math.random() * Math.PI * 2;
    slot.mesh.scale.set(clampedScale * 0.35, clampedScale * 0.35, 1);
    slot.mesh.visible = true;
  }

  private buildPortalArch(
    parent: THREE.Group,
    width: number,
    height: number,
    barThickness: number,
    ownedDisposables: Array<{ dispose: () => void }>,
  ): { mat: THREE.MeshStandardMaterial; glow: THREE.Sprite } {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.95,
      roughness: 0.12,
      metalness: 0.05,
    });
    ownedDisposables.push(mat);

    const bottom = new THREE.Mesh(this.unitBoxGeo, mat);
    bottom.scale.set(width, barThickness, barThickness);
    bottom.position.set(0, barThickness * 0.5, 0);

    const top = new THREE.Mesh(this.unitBoxGeo, mat);
    top.scale.set(width, barThickness, barThickness);
    top.position.set(0, height - barThickness * 0.5, 0);

    const left = new THREE.Mesh(this.unitBoxGeo, mat);
    left.scale.set(barThickness, height, barThickness);
    left.position.set(-width * 0.5 + barThickness * 0.5, height * 0.5, 0);

    const right = new THREE.Mesh(this.unitBoxGeo, mat);
    right.scale.set(barThickness, height, barThickness);
    right.position.set(width * 0.5 - barThickness * 0.5, height * 0.5, 0);

    parent.add(bottom, top, left, right);

    const glowMat = new THREE.SpriteMaterial({
      map: this.sharedPortalGlowTex,
      color: 0xeef8ff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    ownedDisposables.push(glowMat);

    const glow = new THREE.Sprite(glowMat);
    glow.position.set(0, height * 0.5, -0.05);
    glow.scale.set(width * 2.15, height * 2.15, 1);
    parent.add(glow);

    return { mat, glow };
  }

  private spawnPlatformMesh(def: PlatformDef): void {
    if (this.platformMap.has(def.id)) return;

    const group = new THREE.Group();
    group.position.set(def.position.x, def.position.y, def.position.z);

    const isGray =
      (def.kind === 'checkpoint' && (def.checkpointIndex ?? 0) > 0) ||
      def.kind === 'finish';
    const isBounce = def.kind === 'bounce';
    const isBlink = def.kind === 'blink';
    const ownedDisposables: Array<{ dispose: () => void }> = [];

    let mat: THREE.MeshStandardMaterial;
    if (isBlink) {
      mat = new THREE.MeshStandardMaterial({
        color: def.color,
        roughness: 0.34,
        metalness: 0.05,
        bumpMap: this.sharedPlasticBump,
        bumpScale: 0.01,
        transparent: true,
        opacity: 1,
      });
      ownedDisposables.push(mat);
    } else if (isGray) {
      mat = this.sharedGrayDeckMat;
    } else if (isBounce) {
      mat = this.sharedBounceMat;
    } else {
      mat = this.getStaticMaterial(def.color);
    }

    const mainMesh = new THREE.Mesh(this.unitBoxGeo, mat);
    mainMesh.scale.set(def.size.x, def.size.y, def.size.z);
    mainMesh.castShadow = !isBlink;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);

    if (!isGray && !isBlink) {
      const trimMat = this.getTrimMaterial(def.color);
      const trimMesh = new THREE.Mesh(this.unitBoxGeo, trimMat);
      trimMesh.scale.set(
        Math.max(0.4, def.size.x - 0.18),
        0.16,
        Math.max(0.4, def.size.z - 0.18),
      );
      trimMesh.position.set(0, -def.size.y * 0.5 - 0.06, 0);
      group.add(trimMesh);
    }

    if (def.hasBackTier) {
      const tierMesh = new THREE.Mesh(this.unitBoxGeo, this.sharedBackTierMat);
      tierMesh.scale.set(def.size.x * 0.9, 1.15, 2.2);
      tierMesh.position.set(0, def.size.y * 0.5 + 0.575, -def.size.z * 0.5 + 1.1);
      tierMesh.castShadow = true;
      tierMesh.receiveShadow = true;
      group.add(tierMesh);
    }

    let railMesh: THREE.Mesh | undefined;
    if (def.moving) {
      const { axis, amplitude } = def.moving;
      const railLen = amplitude * 2 + 0.6;
      railMesh = new THREE.Mesh(this.unitBoxGeo, this.sharedRailMat);
      if (axis === 'x') railMesh.scale.set(railLen, 0.08, 0.18);
      else if (axis === 'y') railMesh.scale.set(0.18, railLen, 0.18);
      else railMesh.scale.set(0.18, 0.08, railLen);
      railMesh.position.set(
        def.position.x,
        def.position.y - def.size.y * 0.5 - 0.25,
        def.position.z,
      );
      this.scene.add(railMesh);
    }

    const rt: PlatformRuntime = {
      def,
      group,
      mainMesh,
      material: mat,
      railMesh,
      activated: def.checkpointIndex === 0,
      activateFlash: 0,
      sinkOffset: 0,
      sinkVel: 0,
      cushionScale: 0,
      cushionVel: 0,
      ownedDisposables,
    };

    if (def.kind === 'ladder' && def.ladder) {
      const lad = def.ladder;
      const ladderGroup = new THREE.Group();
      const ladderH = Math.max(2.0, lad.topY - lad.bottomY + 0.35);
      const railOffsetX = lad.width * 0.5;
      // Mount flush against the platform's approaching front face
      const localZ = def.size.z * 0.5 + 0.14;
      const railGeo = new THREE.BoxGeometry(0.14, ladderH, 0.14);
      const rungGeo = new THREE.CylinderGeometry(0.058, 0.058, lad.width + 0.08, 10);
      rungGeo.rotateZ(Math.PI * 0.5);
      ownedDisposables.push(railGeo, rungGeo);

      const bottomLocalY = lad.bottomY - def.position.y;
      const centerLocalY = bottomLocalY + ladderH * 0.5;

      const leftRail = new THREE.Mesh(railGeo, this.sharedLadderRailMat);
      leftRail.position.set(-railOffsetX, centerLocalY, localZ);
      leftRail.castShadow = !this.isSoftwareGl;
      const rightRail = new THREE.Mesh(railGeo, this.sharedLadderRailMat);
      rightRail.position.set(railOffsetX, centerLocalY, localZ);
      rightRail.castShadow = !this.isSoftwareGl;
      ladderGroup.add(leftRail, rightRail);

      // Decorative end caps on top of the ladder rails
      const leftCap = new THREE.Mesh(this.sharedLadderCapGeo, this.sharedLadderRungMat);
      leftCap.position.set(-railOffsetX, bottomLocalY + ladderH + 0.04, localZ);
      const rightCap = new THREE.Mesh(this.sharedLadderCapGeo, this.sharedLadderRungMat);
      rightCap.position.set(railOffsetX, bottomLocalY + ladderH + 0.04, localZ);
      ladderGroup.add(leftCap, rightCap);

      for (let r = 0; r < lad.rungCount; r++) {
        const t = (r + 0.6) / (lad.rungCount + 0.2);
        const rung = new THREE.Mesh(rungGeo, this.sharedLadderRungMat);
        rung.position.set(0, bottomLocalY + t * (ladderH - 0.3), localZ);
        rung.castShadow = !this.isSoftwareGl;
        ladderGroup.add(rung);
      }

      ladderGroup.rotation.y = lad.facingYaw;
      mainMesh.rotation.y = lad.facingYaw;
      group.add(ladderGroup);
    }

    if (def.kind === 'checkpoint' && (def.checkpointIndex ?? 0) > 0) {
      const portalGroup = new THREE.Group();
      portalGroup.position.set(0, def.size.y * 0.5, 0);
      portalGroup.rotation.y = def.portalYaw ?? 0;
      const arch = this.buildPortalArch(portalGroup, 3.6, 3.6, 0.44, ownedDisposables);
      rt.portalMat = arch.mat;
      rt.glowSprite = arch.glow;
      group.add(portalGroup);
    }

    this.scene.add(group);
    this.platformRuntimes.push(rt);
    this.platformMap.set(def.id, rt);
  }

  private spawnPropMesh(prop: PropDef): void {
    if (prop.kind !== 'window-tower') return;
    if (this.propIdSet.has(prop.id)) return;

    const tower = new THREE.Group();
    tower.position.set(prop.position.x, prop.position.y, prop.position.z);
    tower.rotation.y = prop.yaw ?? 0;

    const totalW = prop.size.z;
    const totalH = prop.size.y;
    const depth = 3.2;
    const winBottomY = 19.6;
    const winTopY = 24.4;
    const winW = 3.8;
    const pillarW = (totalW - winW) * 0.5;

    const base = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    base.scale.set(totalW, winBottomY, depth);
    base.position.set(0, winBottomY * 0.5, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    tower.add(base);

    const jambH = winTopY - winBottomY;
    const leftJamb = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    leftJamb.scale.set(pillarW, jambH, depth);
    leftJamb.position.set(-winW * 0.5 - pillarW * 0.5, winBottomY + jambH * 0.5, 0);
    leftJamb.castShadow = true;
    leftJamb.receiveShadow = true;

    const rightJamb = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    rightJamb.scale.set(pillarW, jambH, depth);
    rightJamb.position.set(winW * 0.5 + pillarW * 0.5, winBottomY + jambH * 0.5, 0);
    rightJamb.castShadow = true;
    rightJamb.receiveShadow = true;
    tower.add(leftJamb, rightJamb);

    const capH = totalH - winTopY;
    const cap = new THREE.Mesh(this.unitBoxGeo, this.sharedTowerMat);
    cap.scale.set(totalW, capH, depth);
    cap.position.set(0, winTopY + capH * 0.5, 0);
    cap.castShadow = true;
    cap.receiveShadow = true;
    tower.add(cap);

    this.scene.add(tower);
    this.propIdSet.add(prop.id);
    this.propRuntimes.push({ id: prop.id, group: tower });
  }

  private removePlatformMesh(id: string): void {
    const rt = this.platformMap.get(id);
    if (!rt) return;

    this.scene.remove(rt.group);
    if (rt.railMesh) {
      this.scene.remove(rt.railMesh);
    }
    for (const d of rt.ownedDisposables) {
      d.dispose();
    }
    this.platformMap.delete(id);
    const idx = this.platformRuntimes.indexOf(rt);
    if (idx !== -1) {
      this.platformRuntimes.splice(idx, 1);
    }
  }

  private removePropMesh(id: string): void {
    if (!this.propIdSet.delete(id)) return;
    const idx = this.propRuntimes.findIndex((p) => p.id === id);
    if (idx === -1) return;
    this.scene.remove(this.propRuntimes[idx].group);
    this.propRuntimes.splice(idx, 1);
  }

  private syncCourseStream(): void {
    const res = streamCourseWindow(
      this.course,
      this.player.currentPlatformIndex,
      this.player.checkpointPlatformIndex,
      18,
      4,
    );

    for (const id of res.removedPlatformIds) {
      this.removePlatformMesh(id);
    }
    for (const id of res.removedPropIds) {
      this.removePropMesh(id);
    }
    for (const def of res.addedPlatforms) {
      this.spawnPlatformMesh(def);
    }
    for (const prop of res.addedProps) {
      this.spawnPropMesh(prop);
    }
  }

  private updateCloudBubble(): void {
    const px = this.player.x;
    const py = this.player.y;
    const pz = this.player.z;
    const fx = -Math.sin(this.camYaw);
    const fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw);
    const rz = -Math.sin(this.camYaw);
    const maxDistSq = 132 * 132;

    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      const dx = c.baseX - px;
      const dz = c.baseZ - pz;
      const distSq = dx * dx + dz * dz;

      // Recycle clouds that fell behind or outside active sky radius directly ahead in view!
      if (distSq > maxDistSq || dx * fx + dz * fz < -48) {
        const forward = 76 + Math.random() * 48;
        const side = (Math.random() - 0.5) * 140;
        c.baseX = px + fx * forward + rx * side;
        c.baseZ = pz + fz * forward + rz * side;
        c.baseY = c.isUpper
          ? py + 12 + Math.random() * 24
          : py - 24 + Math.random() * 12;
      }

      c.sprite.position.set(
        c.baseX + Math.sin(this.wallTime * c.driftSpeed + c.phase) * c.driftRange,
        c.baseY,
        c.baseZ,
      );
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    colors: number[],
    speed = 5.5,
    upBias = 4.2,
  ): void {
    for (let i = 0; i < count; i++) {
      const slotIdx = this.particleCursor;
      const slot = this.particles[slotIdx];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;

      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      if (!slot.active) {
        slot.active = true;
        this.activeParticleCount += 1;
      }
      slot.x = x + (Math.random() - 0.5) * 0.45;
      slot.y = y + (Math.random() - 0.5) * 0.22;
      slot.z = z + (Math.random() - 0.5) * 0.45;
      slot.vx = Math.cos(angle) * spd;
      slot.vy = upBias * (0.55 + Math.random() * 0.85);
      slot.vz = Math.sin(angle) * spd;
      slot.rotX = Math.random() * Math.PI;
      slot.rotY = Math.random() * Math.PI;
      slot.vRotX = (Math.random() - 0.5) * 8;
      slot.vRotY = (Math.random() - 0.5) * 8;
      slot.life = 0;
      slot.maxLife = 0.42 + Math.random() * 0.42;
      slot.scale = 0.55 + Math.random() * 0.65;
      slot.color.setHex(colors[i % colors.length]);
      this.particleMesh.setColorAt(slotIdx, slot.color);
      this.particleColorDirty = true;
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextRestored = (): void => {
    this.handleResize();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    const code = e.code;

    if (code === 'Space') {
      e.preventDefault();
    }

    this.sound.unlock();

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startGame();
      }
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.phase === 'playing') this.setPhase('paused');
      else if (this.phase === 'paused') this.setPhase('playing');
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyR' && (this.phase === 'playing' || this.phase === 'paused')) {
      this.restartGame();
      return;
    }
  };

  public setKeepRunningInBackground(enabled: boolean): void {
    this.keepRunningInBackground = enabled;
    if (enabled && this.pausedByHidden && !this.disposed) {
      this.pausedByHidden = false;
      this.lastFrameMs = performance.now();
      this.tick();
    }
  }

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      if (!this.keepRunningInBackground) {
        this.pausedByHidden = true;
      }
      return;
    }
    this.handleResize();
    if (this.pausedByHidden && !this.disposed) {
      this.pausedByHidden = false;
      this.lastFrameMs = performance.now();
      this.tick();
    }
  };

  private handlePointerDown = (): void => {
    this.sound.unlock();
  };

  private handleResize = (): void => {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || this.container.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || this.container.clientHeight || window.innerHeight));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
  };

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    document.body.dataset.state = phase;
    this.sound.setMusicMode(phase);
    if (phase === 'playing' && this.player.grounded && this.autoJumpCooldown > 0.28) {
      this.autoJumpCooldown = 0.28;
    }
    this.emitHud(true);
  }

  public startGame(): void {
    if (!this.sound.isMuted()) {
      this.sound.unlock();
      this.sound.playClick();
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.setPhase('playing');
  }

  public resumeGame(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.setPhase('playing');
  }

  public pauseGame(): void {
    this.sound.playClick();
    this.setPhase('paused');
  }

  public returnToTitle(): void {
    this.sound.playClick();
    this.resetCourseState();
    this.setPhase('title');
  }

  public restartGame(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.resetCourseState();
    this.setPhase('playing');
  }

  public toggleMute(): boolean {
    const m = this.sound.toggleMute();
    this.emitHud(true);
    return m;
  }

  public triggerTouchJump(_pressed: boolean): void {
    // Manual jump disabled: game plays itself autonomously; only live events are interactive.
    this.sound.unlock();
  }

  public getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public renderNow(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
  }

  public setMuted(muted: boolean): void {
    this.sound.setMuted(muted);
    this.emitHud(true);
  }

  public setVolume(percent: number): void {
    this.sound.setVolume(percent);
  }

  public setCustomBgmUrl(url: string | null): void {
    this.sound.setCustomBgmUrl(url);
  }

  public setSilentCaptureMode(enabled: boolean): void {
    this.sound.setSilentCaptureMode(enabled);
  }

  public setEventCooldownDuration(seconds: number): void {
    this.eventCooldownDuration = Math.max(0.5, Math.min(30, seconds));
  }

  private isExclusiveEventBusy(): boolean {
    return hasActiveExclusiveEvent({
      speedBoostTimer: this.player.speedBoostTimer,
      hoverBoardTimer: this.player.hoverBoardTimer,
      jumpBoostTimer: this.player.jumpBoostTimer,
      flyTimer: this.player.flyTimer,
      activeHazardCount: this.activeHazards.length,
      activeDroneCount: this.activeDrones.length,
    });
  }

  public triggerRedeem(kind: RedeemKind, username = 'Viewer', avatarUrl?: string): boolean {
    if (this.disposed) return false;
    // Always credit the user for typing a valid command
    const prevLeader = this.activeUsers.getMostActive();
    const newLeader = this.activeUsers.recordCommand(username, avatarUrl);
    const leaderChanged =
      !prevLeader ||
      prevLeader.username !== newLeader.username ||
      prevLeader.count !== newLeader.count;

    const busy = this.isExclusiveEventBusy();
    if (!canTriggerRedeem(kind, { cooldownRemaining: this.eventCooldownTimer, hasActiveExclusiveEvent: busy })) {
      if (leaderChanged) this.emitHud(true);
      return false;
    }

    // Only non-shield exclusive events consume the global event lock / cooldown;
    // shield can be activated anytime independently!
    if (kind !== 'shield') {
      this.eventCooldownTimer = this.eventCooldownDuration;
    }

    if (!this.sound.isMuted()) {
      this.sound.unlock();
      this.sound.playRedeemPing();
    }

    this.redeemCounter += 1;
    const meta = REDEEM_META[kind];
    this.activeRedeemToast = {
      id: this.redeemCounter,
      kind,
      username: username.trim() || 'Viewer',
      label: meta.label,
    };
    this.redeemToastTimer = 4.2;

    if (kind === 'tnt') {
      this.spawnFallingTnt();
    } else if (kind === 'meteor') {
      this.spawnFallingMeteor();
    } else if (kind === 'speedboost') {
      this.player.speedBoostTimer = 8.0;
      if (!this.sound.isMuted()) this.sound.playSpeedBoost();
      this.camFov = Math.max(this.camFov, 63.5);
      this.spawnRipple(this.player.x, this.player.y, this.player.z, 0xffffff, 1.35);
    } else if (kind === 'hoverboard') {
      this.player.hoverBoardTimer = 10.0;
      if (!this.sound.isMuted()) this.sound.playHoverboard();
      this.camFov = Math.max(this.camFov, 62.0);
      this.spawnRipple(this.player.x, this.player.y, this.player.z, 0x06b6d4, 1.4);
    } else if (kind === 'drone') {
      this.spawnDroneAttack();
    } else if (kind === 'jumpboost') {
      this.player.jumpBoostTimer = 9.0;
      if (!this.sound.isMuted()) this.sound.playJumpBoost();
      this.spawnRipple(this.player.x, this.player.y, this.player.z, 0x4ade80, 1.45);
      this.spawnBurst(this.player.x, this.player.y + 0.4, this.player.z, 18, [0x4ade80, 0xbbf7d0, 0xfacc15], 4.8, 5.2);
    } else if (kind === 'shield') {
      this.player.shieldTimer = 10.0;
      if (!this.sound.isMuted()) this.sound.playShieldActivate();
      this.spawnRipple(this.player.x, this.player.y + 0.8, this.player.z, 0xa78bfa, 1.35);
      this.spawnBurst(this.player.x, this.player.y + 1.0, this.player.z, 16, [0xa78bfa, 0xc4b5fd, 0x38bdf8], 4.2, 3.8);
    } else if (kind === 'fly') {
      activateIronManFlight(this.player, FLY_DURATION_SECONDS);
      if (!this.sound.isMuted()) this.sound.playFly();
      this.camFov = Math.max(this.camFov, 64.5);
      this.spawnRipple(this.player.x, this.player.y + 0.2, this.player.z, 0xf59e0b, 1.55);
      this.spawnBurst(this.player.x, this.player.y + 0.4, this.player.z, 20, [0xf59e0b, 0x38bdf8, 0xfef08a], 5.2, 5.8);
    }

    this.emitHud(true);
    return true;
  }

  /**
   * YouTube Live Chat hook: parses chat commands (!tnt, !meteor, !speed, !hoverboard, !drone)
   * and triggers the matching live redeem effect with the author's real display name.
   */
  public dispatchChatCommand(message: string, username = 'viewer', avatarUrl?: string): RedeemKind | null {
    const kind = parseLiveChatCommand(message);
    if (!kind) return null;
    this.triggerRedeem(kind, username, avatarUrl);
    return kind;
  }

  private getTargetLandingY(x: number, z: number, fallbackY: number): number {
    let bestTop = -Infinity;
    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const pose = evaluatePlatformPoseInto(rt.def, this.simTime, _pose);
      if (!pose.solid) continue;
      const halfX = rt.def.size.x * 0.5 + 0.5;
      const halfZ = rt.def.size.z * 0.5 + 0.5;
      if (Math.abs(x - pose.x) <= halfX && Math.abs(z - pose.z) <= halfZ) {
        const top = pose.y + rt.def.size.y * 0.5;
        if (top <= fallbackY + 2.5 && top > bestTop) {
          bestTop = top;
        }
      }
    }
    return bestTop > -Infinity ? bestTop : fallbackY;
  }

  private spawnFallingTnt(): void {
    const drop = computeTntDropTarget(this.player, this.course);
    const tx = drop.x + (Math.random() - 0.5) * 0.22;
    const tz = drop.z + (Math.random() - 0.5) * 0.22;
    const targetY = this.getTargetLandingY(tx, tz, drop.y);
    const ownedDisposables: Array<{ dispose: () => void }> = [];

    const group = new THREE.Group();
    const startY = targetY + 6.6;
    group.position.set(tx, startY, tz);

    const mainMesh = new THREE.Mesh(this.sharedTntGeo, this.sharedTntMaterials);
    mainMesh.castShadow = !this.isSoftwareGl;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);

    // Sparkling fuse wick on top of TNT block
    const wick = new THREE.Mesh(this.sharedTntWickGeo, this.sharedTntWickMat);
    wick.position.set(0, 0.72, 0);
    wick.rotation.z = 0.24;
    group.add(wick);

    const flashMesh = new THREE.Mesh(this.sharedTntGeo, this.sharedTntFlashMat);
    flashMesh.scale.set(1.03, 1.03, 1.03);
    flashMesh.visible = false;
    group.add(flashMesh);

    // Crisp pulsing ground warning ring beneath the falling TNT
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const warningRing = new THREE.Mesh(this.sharedTntRingGeo, ringMat);
    warningRing.rotation.x = -Math.PI * 0.5;
    warningRing.position.set(tx, targetY + 0.05, tz);
    this.scene.add(warningRing);
    ownedDisposables.push(ringMat);

    this.scene.add(group);
    this.activeHazards.push({
      kind: 'tnt',
      group,
      mainMesh,
      flashMesh,
      warningRing,
      x: tx,
      y: startY,
      z: tz,
      vx: 0,
      vy: -7.8,
      vz: 0,
      targetX: tx,
      targetY,
      targetZ: tz,
      flightElapsed: 0,
      flightDuration: 0.85,
      fuseTimer: 0.58,
      fuseMax: 0.58,
      bounced: false,
      phase: 'falling',
      trailAccum: 0,
      ownedDisposables,
    });
  }

  private spawnFallingMeteor(): void {
    // Anchor meteor impact slightly IN FRONT of the character so it streaks right into view!
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const drop = computeDropTargetAhead(this.player, this.course, 4.4);
    const distFromPlayer = Math.hypot(drop.x - this.player.x, drop.z - this.player.z);
    const clampedDist = Math.max(3.2, Math.min(5.2, distFromPlayer * 0.85));
    const tx =
      distFromPlayer > 0.4
        ? this.player.x + ((drop.x - this.player.x) / distFromPlayer) * clampedDist
        : this.player.x + fx * 4.2;
    const tz =
      distFromPlayer > 0.4
        ? this.player.z + ((drop.z - this.player.z) / distFromPlayer) * clampedDist
        : this.player.z + fz * 4.2;
    const targetY = this.getTargetLandingY(tx, tz, this.player.y);

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    // Enter dramatically from upper-right sky right inside the camera frustum!
    const startX = tx + cosY * 4.4 - sinY * 2.4;
    const startZ = tz - sinY * 4.4 - cosY * 2.4;
    const startY = targetY + 8.4;
    const flightDuration = 0.66;
    const ownedDisposables: Array<{ dispose: () => void }> = [];

    const group = new THREE.Group();
    group.position.set(startX, startY, startZ);

    const mainMesh = new THREE.Mesh(this.sharedMeteorGeo, this.sharedMeteorMat);
    mainMesh.castShadow = !this.isSoftwareGl;
    group.add(mainMesh);

    // Glowing fiery plasma tail cone trailing behind the meteor velocity vector
    const tailMesh = new THREE.Mesh(this.sharedMeteorTailGeo, this.sharedMeteorTailMat);
    _v1.set(tx - startX, targetY + 0.6 - startY, tz - startZ).normalize();
    tailMesh.quaternion.setFromUnitVectors(_vDown, _v1);
    tailMesh.position.copy(_v1).multiplyScalar(-1.85);
    group.add(tailMesh);

    // Pulsing ground target warning reticle right in front of the player
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff6a00,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const warningRing = new THREE.Mesh(this.sharedMeteorRingGeo, ringMat);
    warningRing.rotation.x = -Math.PI * 0.5;
    warningRing.position.set(tx, targetY + 0.06, tz);
    this.scene.add(warningRing);
    ownedDisposables.push(ringMat);

    this.scene.add(group);
    if (!this.sound.isMuted()) this.sound.playMeteorIncoming();

    this.activeHazards.push({
      kind: 'meteor',
      group,
      mainMesh,
      tailMesh,
      warningRing,
      x: startX,
      y: startY,
      z: startZ,
      vx: (tx - startX) / flightDuration,
      vy: (targetY + 0.65 - startY) / flightDuration,
      vz: (tz - startZ) / flightDuration,
      targetX: tx,
      targetY,
      targetZ: tz,
      flightElapsed: 0,
      flightDuration,
      fuseTimer: 0,
      fuseMax: 0,
      bounced: false,
      phase: 'falling',
      trailAccum: 0,
      ownedDisposables,
    });
  }

  private createHoverboardMesh(): THREE.Group {
    const group = new THREE.Group();
    this.hoverFlames = [];

    // Sleek sculpted futuristic hoverboard deck (wider & clearly readable under white sneakers)
    const deckGeo = new THREE.BoxGeometry(0.92, 0.09, 1.92);
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.24,
      metalness: 0.82,
    });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.castShadow = !this.isSoftwareGl;
    group.add(deck);

    // Tapered nose & tail bumper tips
    const tipGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.09, 14);
    const nose = new THREE.Mesh(tipGeo, deckMat);
    nose.position.set(0, 0, -0.92);
    nose.scale.set(1, 1, 0.62);
    group.add(nose);
    const tail = new THREE.Mesh(tipGeo, deckMat);
    tail.position.set(0, 0, 0.92);
    tail.scale.set(1, 1, 0.62);
    group.add(tail);

    // Vibrant neon cyan deck rim + center racing stripe
    const edgeGeo = new THREE.BoxGeometry(0.98, 0.048, 1.98);
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const edge = new THREE.Mesh(edgeGeo, edgeMat);
    edge.position.y = -0.01;
    group.add(edge);

    const stripeGeo = new THREE.BoxGeometry(0.18, 0.016, 1.72);
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.y = 0.052;
    group.add(stripe);

    // Dual glowing hover repulsor pads beneath the board
    const padGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.05, 14);
    const padMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.78,
    });
    const frontPad = new THREE.Mesh(padGeo, padMat);
    frontPad.position.set(0, -0.075, -0.52);
    const rearPad = new THREE.Mesh(padGeo, padMat);
    rearPad.position.set(0, -0.075, 0.52);
    group.add(frontPad, rearPad);

    // Dual rear plasma thrusters + animated flame cones
    const thrusterGeo = new THREE.CylinderGeometry(0.09, 0.12, 0.28, 10);
    const thrusterMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.4,
      metalness: 0.78,
    });
    const flameGeo = new THREE.ConeGeometry(0.095, 0.52, 10);
    flameGeo.rotateX(Math.PI * 0.5);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (const sx of [-0.26, 0.26]) {
      const thruster = new THREE.Mesh(thrusterGeo, thrusterMat);
      thruster.rotation.x = Math.PI * 0.5;
      thruster.position.set(sx, -0.05, 0.96);
      group.add(thruster);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(sx, -0.05, 1.32);
      group.add(flame);
      this.hoverFlames.push(flame);
    }

    this.disposables.push(
      deckGeo,
      deckMat,
      tipGeo,
      edgeGeo,
      edgeMat,
      stripeGeo,
      stripeMat,
      padGeo,
      padMat,
      thrusterGeo,
      thrusterMat,
      flameGeo,
      flameMat,
    );

    group.position.set(0, 0.1, 0);
    group.visible = false;
    return group;
  }

  private createShieldMesh(): THREE.Group {
    const group = new THREE.Group();
    this.shieldRings = [];

    const sphereGeo = new THREE.SphereGeometry(1.42, 22, 16);
    const sphereMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    group.add(sphere);

    const ringGeo1 = new THREE.TorusGeometry(1.45, 0.045, 8, 32);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.5;
    group.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(1.48, 0.036, 8, 32);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 0.58,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.y = Math.PI * 0.4;
    ring2.rotation.x = 0.45;
    group.add(ring2);

    this.shieldRings.push(ring1, ring2);
    this.disposables.push(sphereGeo, sphereMat, ringGeo1, ringMat1, ringGeo2, ringMat2);

    group.position.set(0, 1.05, 0);
    group.visible = false;
    return group;
  }

  private attachIronManFlightRig(): void {
    this.flyAttachments = [];
    this.flyFlames = [];

    const armorRed = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.25,
      metalness: 0.78,
    });
    const armorGold = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.22,
      metalness: 0.86,
    });
    const reactorMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
    const outerFlameMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerFlameMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Chest Arc Reactor + twin back shoulder jet pack
    const chestGroup = new THREE.Group();
    const reactorRingGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.05, 16);
    reactorRingGeo.rotateX(Math.PI * 0.5);
    const reactorRing = new THREE.Mesh(reactorRingGeo, armorGold);
    reactorRing.position.set(0, 1.18, -0.225);
    chestGroup.add(reactorRing);

    const reactorCoreGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.06, 14);
    reactorCoreGeo.rotateX(Math.PI * 0.5);
    const reactorCore = new THREE.Mesh(reactorCoreGeo, reactorMat);
    reactorCore.position.set(0, 1.18, -0.235);
    chestGroup.add(reactorCore);

    const backPlateGeo = new THREE.BoxGeometry(0.76, 0.54, 0.12);
    const backPlate = new THREE.Mesh(backPlateGeo, armorRed);
    backPlate.position.set(0, 1.2, 0.25);
    chestGroup.add(backPlate);

    const finGeo = new THREE.BoxGeometry(0.18, 0.42, 0.14);
    for (const sx of [-0.28, 0.28]) {
      const pod = new THREE.Mesh(finGeo, armorGold);
      pod.position.set(sx, 1.22, 0.3);
      pod.rotation.x = 0.22;
      chestGroup.add(pod);
    }

    chestGroup.visible = false;
    this.avatar.bodyPivot.add(chestGroup);
    this.flyAttachments.push(chestGroup);

    // Hand palm repulsors + swept-back flame cones
    const palmOrbGeo = new THREE.SphereGeometry(0.13, 10, 8);
    const handFlameGeo = new THREE.ConeGeometry(0.11, 0.72, 10);
    // Point cone tip along -Y (down away from the wrist along arm vector)
    handFlameGeo.rotateX(Math.PI);
    handFlameGeo.translate(0, -0.36, 0);

    for (const armPivot of [this.avatar.leftArmPivot, this.avatar.rightArmPivot]) {
      const palmGroup = new THREE.Group();
      palmGroup.position.set(0, -0.69, 0);
      const orb = new THREE.Mesh(palmOrbGeo, reactorMat);
      const outer = new THREE.Mesh(handFlameGeo, outerFlameMat);
      const inner = new THREE.Mesh(handFlameGeo, innerFlameMat);
      inner.scale.set(0.56, 0.75, 0.56);
      palmGroup.add(orb, outer, inner);
      palmGroup.visible = false;
      armPivot.add(palmGroup);
      this.flyAttachments.push(palmGroup);
      this.flyFlames.push(outer, inner);
    }

    // Boot armor cuffs + powerful boot jet thruster cones
    const bootCuffGeo = new THREE.BoxGeometry(0.45, 0.2, 0.5);
    const bootFlameGeo = new THREE.ConeGeometry(0.16, 1.15, 10);
    bootFlameGeo.rotateX(Math.PI);
    bootFlameGeo.translate(0, -0.57, 0);

    for (const legPivot of [this.avatar.leftLegPivot, this.avatar.rightLegPivot]) {
      const bootGroup = new THREE.Group();
      const cuff = new THREE.Mesh(bootCuffGeo, armorRed);
      cuff.position.set(0, -0.65, -0.02);
      const flameMount = new THREE.Group();
      flameMount.position.set(0, -0.77, 0.02);
      const outer = new THREE.Mesh(bootFlameGeo, outerFlameMat);
      const inner = new THREE.Mesh(bootFlameGeo, innerFlameMat);
      inner.scale.set(0.55, 0.82, 0.55);
      flameMount.add(outer, inner);
      bootGroup.add(cuff, flameMount);
      bootGroup.visible = false;
      legPivot.add(bootGroup);
      this.flyAttachments.push(bootGroup);
      this.flyFlames.push(outer, inner);
    }

    this.disposables.push(
      armorRed,
      armorGold,
      reactorMat,
      outerFlameMat,
      innerFlameMat,
      reactorRingGeo,
      reactorCoreGeo,
      backPlateGeo,
      finGeo,
      palmOrbGeo,
      handFlameGeo,
      bootCuffGeo,
      bootFlameGeo,
    );
  }

  private spawnDroneAttack(): void {
    const drop = computeDropTargetAhead(this.player, this.course, 4.2);
    const targetY = this.getTargetLandingY(drop.x, drop.z, drop.y);
    const ownedDisposables: Array<{ dispose: () => void }> = [];

    const group = new THREE.Group();
    const startX = drop.x + Math.cos(this.camYaw) * 6.5 - Math.sin(this.camYaw) * 6.0;
    const startY = targetY + 9.8;
    const startZ = drop.z - Math.sin(this.camYaw) * 6.5 - Math.cos(this.camYaw) * 6.0;
    group.position.set(startX, startY, startZ);

    const fuselage = new THREE.Mesh(this.sharedDroneBodyGeo, this.sharedDroneBodyMat);
    fuselage.castShadow = !this.isSoftwareGl;
    group.add(fuselage);

    const eye = new THREE.Mesh(this.sharedDroneEyeGeo, this.sharedDroneEyeMat);
    eye.position.set(0, 0, -0.49);
    group.add(eye);

    const cannon = new THREE.Mesh(this.sharedDroneCannonGeo, this.sharedDroneCannonMat);
    cannon.position.set(0, -0.26, 0);
    group.add(cannon);

    const rotors: THREE.Mesh[] = [];
    const armOffsets = [
      { x: -0.62, z: -0.62, rotY: Math.PI / 4 },
      { x: 0.62, z: -0.62, rotY: -Math.PI / 4 },
      { x: -0.62, z: 0.62, rotY: -Math.PI / 4 },
      { x: 0.62, z: 0.62, rotY: Math.PI / 4 },
    ];

    for (const off of armOffsets) {
      const arm = new THREE.Mesh(this.sharedDroneArmGeo, this.sharedDroneArmMat);
      arm.position.set(off.x * 0.5, 0.06, off.z * 0.5);
      arm.rotation.z = Math.PI * 0.5;
      arm.rotation.y = off.rotY;
      group.add(arm);

      const disc = new THREE.Mesh(this.sharedDroneDiscGeo, this.sharedDroneDiscMat);
      disc.rotation.x = -Math.PI * 0.5;
      disc.position.set(off.x, 0.2, off.z);
      group.add(disc);

      const rotor = new THREE.Mesh(this.sharedDroneRotorGeo, this.sharedDroneRotorMat);
      rotor.position.set(off.x, 0.21, off.z);
      group.add(rotor);
      rotors.push(rotor);
    }

    // Volumetric glowing cylinder laser beam (visible across ALL WebGL drivers!)
    const beamHeight = 4.9;
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const laserBeam = new THREE.Mesh(this.sharedDroneBeamGeo, laserMat);
    laserBeam.position.set(0, -beamHeight * 0.5 - 0.3, 0);
    group.add(laserBeam);
    ownedDisposables.push(laserMat);

    // Pulsing red target reticle on the platform below
    const targetRingMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const targetRing = new THREE.Mesh(this.sharedDroneRingGeo, targetRingMat);
    targetRing.rotation.x = -Math.PI * 0.5;
    targetRing.position.set(drop.x, targetY + 0.06, drop.z);
    this.scene.add(targetRing);
    ownedDisposables.push(targetRingMat);

    this.scene.add(group);
    if (!this.sound.isMuted()) this.sound.playDroneAttack();

    this.activeDrones.push({
      group,
      fuselage,
      rotors,
      laserBeam,
      laserMat,
      targetRing,
      targetRingMat,
      phase: 'swoop',
      timer: 0.5,
      recoil: 0,
      startX,
      startY,
      startZ,
      hoverX: drop.x,
      hoverY: targetY + 5.1,
      hoverZ: drop.z,
      targetX: drop.x,
      targetY,
      targetZ: drop.z,
      ownedDisposables,
    });
  }

  private clearActiveDrones(): void {
    for (const d of this.activeDrones) {
      this.scene.remove(d.group);
      this.scene.remove(d.targetRing);
      if (d.missile) {
        this.scene.remove(d.missile.mesh);
      }
      d.ownedDisposables.forEach((res) => res.dispose());
    }
    this.activeDrones.length = 0;
  }

  private updateDrones(dt: number): void {
    for (let i = this.activeDrones.length - 1; i >= 0; i--) {
      const d = this.activeDrones[i];
      for (const r of d.rotors) {
        r.rotation.y += dt * 46;
      }

      d.timer -= dt;
      d.recoil *= Math.exp(-10 * dt);

      if (d.phase === 'swoop') {
        const p = 1 - Math.max(0, d.timer) / 0.5;
        const smoothP = p * p * (3 - 2 * p);
        d.group.position.x = d.startX + (d.hoverX - d.startX) * smoothP;
        d.group.position.y = d.startY + (d.hoverY - d.startY) * smoothP;
        d.group.position.z = d.startZ + (d.hoverZ - d.startZ) * smoothP;
        d.group.rotation.z = (1 - smoothP) * 0.35;
        d.group.rotation.x = (1 - smoothP) * 0.2;

        if (d.timer <= 0) {
          d.phase = 'aim';
          d.timer = 0.44;
          d.group.rotation.set(0, this.camYaw, 0);
          d.laserMat.opacity = 0.72;
          d.targetRingMat.opacity = 0.85;
          this.spawnRipple(d.targetX, d.targetY + 0.05, d.targetZ, 0xf43f5e, 0.9);
        }
      } else if (d.phase === 'aim') {
        const aimP = 1 - Math.max(0, d.timer) / 0.44;
        d.group.position.y = d.hoverY + Math.sin(this.wallTime * 16) * 0.08;
        d.group.rotation.y = this.camYaw + Math.sin(this.wallTime * 8) * 0.08;
        // Rapid lock-on laser flicker + shrinking target reticle
        d.laserMat.opacity = 0.48 + Math.sin(aimP * Math.PI * 10) * 0.34;
        const beamScale = 1 - aimP * 0.45;
        d.laserBeam.scale.set(beamScale, 1, beamScale);
        const ringScale = 1.45 - aimP * 0.65;
        d.targetRing.scale.set(ringScale, ringScale, 1);

        if (d.timer <= 0) {
          d.phase = 'fire';
          d.timer = 0.28;
          d.recoil = 0.62;
          d.laserMat.opacity = 0;
          d.targetRingMat.opacity = 0.95;

          // Muzzle flash right beneath the cannon
          this.spawnBurst(d.hoverX, d.hoverY - 0.35, d.hoverZ, 12, [0xf43f5e, 0xfef08a, 0xffffff], 3.8, -1.2);

          // Bright elongated plasma bolt
          const missileMesh = new THREE.Mesh(
            this.sharedDroneMissileGeo,
            this.sharedDroneMissileMat,
          );
          missileMesh.position.set(d.hoverX, d.hoverY - 0.45, d.hoverZ);
          this.scene.add(missileMesh);
          d.missile = {
            mesh: missileMesh,
            x: d.hoverX,
            y: d.hoverY - 0.45,
            z: d.hoverZ,
            vy: -24,
          };
        }
      } else if (d.phase === 'fire') {
        d.group.position.y = d.hoverY + d.recoil;
        if (d.missile) {
          d.missile.y += d.missile.vy * dt;
          d.missile.mesh.position.y = d.missile.y;
          this.spawnBurst(d.missile.x, d.missile.y + 0.35, d.missile.z, 2, [0xf43f5e, 0xfef08a], 1.8, 1.5);

          if (d.missile.y <= d.targetY + 0.25) {
            this.scene.remove(d.missile.mesh);
            d.missile = undefined;
            d.targetRingMat.opacity = 0;

            if (!this.sound.isMuted()) this.sound.playMeteorImpact();
            this.camShake = Math.max(this.camShake, 0.72);
            this.spawnRipple(d.targetX, d.targetY, d.targetZ, 0xf43f5e, 1.45);
            this.spawnRipple(d.targetX, d.targetY + 0.04, d.targetZ, 0xfde047, 0.95);
            this.spawnBurst(
              d.targetX,
              d.targetY + 0.45,
              d.targetZ,
              38,
              [0xf43f5e, 0xfb7185, 0xfef08a, 0x1e293b],
              9.0,
              7.8,
            );

            for (let j = 0; j < this.platformRuntimes.length; j++) {
              const rt = this.platformRuntimes[j];
              const pose = evaluatePlatformPoseInto(rt.def, this.simTime, _pose);
              if (
                Math.abs(d.targetX - pose.x) <= rt.def.size.x * 0.5 + 1.2 &&
                Math.abs(d.targetZ - pose.z) <= rt.def.size.z * 0.5 + 1.2
              ) {
                rt.sinkVel = -4.9;
              }
            }

            const distXZ = Math.hypot(this.player.x - d.targetX, this.player.z - d.targetZ);
            const distY = Math.abs(this.player.y - d.targetY);
            if (distXZ <= 8.5 && distY <= 6.5) {
              const hit = applyBlastKnockback(this.player, d.targetX - 0.2, d.targetZ + 0.18, 1.12);
              if (!hit) {
                if (!this.sound.isMuted()) this.sound.playShieldDeflect();
                this.spawnRipple(this.player.x, this.player.y + 0.9, this.player.z, 0xa78bfa, 1.9);
                this.spawnBurst(this.player.x, this.player.y + 1.0, this.player.z, 26, [0xa78bfa, 0xc4b5fd, 0x38bdf8, 0xffffff], 7.4, 6.2);
              }
            }

            d.phase = 'escape';
            d.timer = 0.7;
          }
        }
      } else if (d.phase === 'escape') {
        d.group.position.y += dt * 16;
        d.group.position.x += Math.cos(this.camYaw) * dt * 13;
        d.group.position.z -= Math.sin(this.camYaw) * dt * 13;
        d.group.rotation.z = THREE.MathUtils.lerp(d.group.rotation.z, -0.42, dt * 8);
        d.group.rotation.x = THREE.MathUtils.lerp(d.group.rotation.x, -0.22, dt * 8);

        if (d.timer <= 0) {
          this.scene.remove(d.group);
          this.scene.remove(d.targetRing);
          d.ownedDisposables.forEach((res) => res.dispose());
          this.activeDrones.splice(i, 1);
        }
      }
    }
  }

  private clearActiveHazards(): void {
    for (const h of this.activeHazards) {
      this.scene.remove(h.group);
      if (h.warningRing) this.scene.remove(h.warningRing);
      h.ownedDisposables.forEach((res) => res.dispose());
    }
    this.activeHazards.length = 0;
  }

  private detonateHazard(h: FallingRedeemRuntime): void {
    const isMeteor = h.kind === 'meteor';
    if (h.warningRing) {
      this.scene.remove(h.warningRing);
      h.warningRing = undefined;
    }
    if (isMeteor) {
      if (!this.sound.isMuted()) this.sound.playMeteorImpact();
      this.camShake = Math.max(this.camShake, 0.76);
      this.spawnRipple(h.x, h.targetY, h.z, 0xff6a00, 1.5);
      this.spawnRipple(h.x, h.targetY + 0.04, h.z, 0xfef08a, 0.95);
      this.spawnBurst(
        h.x,
        h.targetY + 0.45,
        h.z,
        44,
        [0xff5500, 0xff9a00, 0xfef08a, 0x292524],
        9.8,
        8.6,
      );
    } else {
      if (!this.sound.isMuted()) this.sound.playTntExplode();
      this.camShake = Math.max(this.camShake, 0.62);
      this.spawnRipple(h.x, h.targetY, h.z, 0xffffff, 1.35);
      this.spawnRipple(h.x, h.targetY + 0.04, h.z, 0xff3b30, 0.9);
      this.spawnBurst(
        h.x,
        h.targetY + 0.55,
        h.z,
        38,
        [0xf8fafc, 0xd1d5db, 0xfef08a, 0xf97316, 0xef4444],
        8.9,
        7.8,
      );
    }

    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const pose = evaluatePlatformPoseInto(rt.def, this.simTime, _pose);
      if (
        Math.abs(h.x - pose.x) <= rt.def.size.x * 0.5 + 1.2 &&
        Math.abs(h.z - pose.z) <= rt.def.size.z * 0.5 + 1.2
      ) {
        rt.sinkVel = isMeteor ? -5.4 : -4.4;
      }
    }

    const blastRadius = isMeteor ? 9.5 : 8.5;
    const distXZ = Math.hypot(this.player.x - h.x, this.player.z - h.z);
    const distY = Math.abs(this.player.y - h.targetY);
    if (distXZ <= blastRadius && distY <= 6.5) {
      const hit = applyBlastKnockback(
        this.player,
        h.x - 0.2,
        h.z + 0.18,
        isMeteor ? 1.18 : 1.0,
      );
      if (!hit) {
        if (!this.sound.isMuted()) this.sound.playShieldDeflect();
        this.spawnRipple(this.player.x, this.player.y + 0.9, this.player.z, 0xa78bfa, 1.9);
        this.spawnBurst(this.player.x, this.player.y + 1.0, this.player.z, 26, [0xa78bfa, 0xc4b5fd, 0x38bdf8, 0xffffff], 7.2, 6.2);
      }
    }
  }

  private updateFallingHazards(dt: number): void {
    for (let i = this.activeHazards.length - 1; i >= 0; i--) {
      const h = this.activeHazards[i];
      if (h.kind === 'tnt') {
        const halfSize = 0.59;
        if (h.phase === 'falling') {
          h.vy -= 29 * dt;
          h.x += h.vx * dt;
          h.y += h.vy * dt;
          h.z += h.vz * dt;
          h.group.rotation.y += dt * 1.4;

          if (h.y <= h.targetY + halfSize) {
            h.y = h.targetY + halfSize;
            if (!h.bounced) {
              h.bounced = true;
              h.vy = 4.6;
              if (!this.sound.isMuted()) this.sound.playTntFuse();
              this.spawnBurst(h.x, h.targetY + 0.12, h.z, 6, [0xffffff, 0xfef08a], 2.4, 2.0);
            } else {
              h.vy = 0;
              h.phase = 'fusing';
            }
          }
          if (h.bounced) {
            h.fuseTimer -= dt;
          }
        } else {
          h.fuseTimer -= dt;
        }

        const fuseProgress = 1 - Math.max(0, h.fuseTimer) / h.fuseMax;
        if (h.warningRing) {
          const pulse = 1 + Math.sin(this.wallTime * 20) * 0.12;
          const shrink = Math.max(0.55, 1.25 - fuseProgress * 0.55);
          h.warningRing.scale.set(shrink * pulse, shrink * pulse, 1);
          (h.warningRing.material as THREE.MeshBasicMaterial).opacity = 0.45 + fuseProgress * 0.45;
        }

        if (h.bounced) {
          const pulseOn = Math.sin(fuseProgress * Math.PI * 11) > 0;
          if (h.flashMesh) h.flashMesh.visible = pulseOn;
          const swell = 1 + fuseProgress * 0.2 + (pulseOn ? 0.05 : 0);
          h.mainMesh.scale.set(swell, swell, swell);
          if (h.flashMesh) {
            h.flashMesh.scale.set(swell * 1.03, swell * 1.03, swell * 1.03);
          }

          h.trailAccum += dt;
          if (h.trailAccum >= 0.06) {
            h.trailAccum = 0;
            this.spawnBurst(h.x, h.y + 0.72, h.z, 2, [0xe5e7eb, 0xfef08a, 0xff7b00], 1.6, 2.8);
          }
        }

        h.group.position.set(h.x, h.y, h.z);

        if (h.fuseTimer <= 0) {
          this.detonateHazard(h);
          this.scene.remove(h.group);
          h.ownedDisposables.forEach((res) => res.dispose());
          this.activeHazards.splice(i, 1);
        }
      } else {
        // Meteor diagonal streak slightly ahead of the player
        h.flightElapsed += dt;
        const p = Math.min(1, h.flightElapsed / Math.max(0.1, h.flightDuration));
        h.x += h.vx * dt;
        h.y += h.vy * dt;
        h.z += h.vz * dt;
        h.group.position.set(h.x, h.y, h.z);
        h.mainMesh.rotation.x += dt * 5.8;
        h.mainMesh.rotation.y += dt * 7.2;

        if (h.warningRing) {
          const rs = Math.max(0.42, 1.5 - p * 0.95);
          h.warningRing.scale.set(rs, rs, 1);
          (h.warningRing.material as THREE.MeshBasicMaterial).opacity = 0.35 + p * 0.6;
        }

        h.trailAccum += dt;
        if (h.trailAccum >= 0.022) {
          h.trailAccum = 0;
          this.spawnBurst(
            h.x,
            h.y,
            h.z,
            3,
            [0xff5500, 0xffaa00, 0xfef08a, 0x3f3f46],
            2.4,
            1.4,
          );
        }

        if (h.y <= h.targetY + 0.72 || p >= 1) {
          this.detonateHazard(h);
          this.scene.remove(h.group);
          h.ownedDisposables.forEach((res) => res.dispose());
          this.activeHazards.splice(i, 1);
        }
      }
    }
  }

  private resetCourseState(): void {
    // Clear existing streamed meshes & live hazards cleanly before generating fresh random course
    this.clearActiveHazards();
    this.clearActiveDrones();
    for (const rt of [...this.platformRuntimes]) {
      this.removePlatformMesh(rt.def.id);
    }
    for (const pr of [...this.propRuntimes]) {
      this.removePropMesh(pr.id);
    }

    this.course = buildCourse();
    this.player = createInitialPlayerState(this.course);
    for (const def of this.course.platforms) {
      this.spawnPlatformMesh(def);
    }
    for (const prop of this.course.props) {
      this.spawnPropMesh(prop);
    }

    this.simTime = 0;
    this.camYaw = this.player.yaw;
    this.camPitch = 0.24;
    this.camFov = 56;
    this.camShake = 0;
    this.squashScaleY = 1;
    this.squashVel = 0;
    this.ribbonTrail.reset();
    this.checkpointToast = null;
    this.toastClearTimer = 0;
    this.activeRedeemToast = null;
    this.redeemToastTimer = 0;
    this.activeUsers.reset();
    this.autoJumpCooldown = 0.28;
    this.eventCooldownTimer = 0;

    this.avatar.root.position.set(this.player.x, this.player.y, this.player.z);
    this.avatar.root.rotation.y = this.player.yaw;
    this.emitHud(true);
  }

  private emitHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmitMs < 110) return;

    const busy = this.isExclusiveEventBusy();
    const maxBuff = Math.max(
      this.player.speedBoostTimer,
      this.player.hoverBoardTimer,
      this.player.jumpBoostTimer,
      this.player.flyTimer,
    );
    const activeEventRemaining =
      maxBuff > 0 ? maxBuff : busy ? Math.max(0.8, this.eventCooldownTimer) : 0;
    const mostActive = this.activeUsers.getMostActive();
    const stageProgress = Math.round(this.player.maxProgress);
    const spd = Math.round(Math.max(0, this.player.speedBoostTimer) * 10);
    const hov = Math.round(Math.max(0, this.player.hoverBoardTimer) * 10);
    const jmp = Math.round(Math.max(0, this.player.jumpBoostTimer) * 10);
    const shd = Math.round(Math.max(0, this.player.shieldTimer) * 10);
    const fly = Math.round(Math.max(0, this.player.flyTimer) * 10);
    const cd = Math.round(Math.max(0, this.eventCooldownTimer) * 10);
    const evr = Math.round(Math.max(0, activeEventRemaining) * 10);
    const locked = busy || this.eventCooldownTimer > 0.001;
    const muted = this.sound.isMuted();

    const key = `${this.phase}|${this.player.stage}|${stageProgress}|${this.player.falls}|${muted ? 1 : 0}|${this.checkpointToast?.id ?? 0}|${this.activeRedeemToast?.id ?? 0}|${mostActive?.username ?? ''}:${mostActive?.count ?? 0}|${spd}|${hov}|${jmp}|${shd}|${fly}|${cd}|${evr}|${locked ? 1 : 0}`;
    if (!force && key === this.lastHudKey) return;
    this.lastHudKey = key;
    this.lastHudEmitMs = now;

    this.onHudUpdate({
      phase: this.phase,
      stage: this.player.stage,
      stageName: this.player.stageName,
      stageProgress,
      jumps: this.player.maxSeqReached,
      bestJumps: this.bestJumps,
      elapsedSeconds: this.player.elapsedTime,
      falls: this.player.falls,
      muted,
      checkpointToast: this.checkpointToast,
      activeRedeemToast: this.activeRedeemToast,
      mostActiveUser: mostActive,
      speedBoostRemaining: Math.max(0, this.player.speedBoostTimer),
      hoverBoardRemaining: Math.max(0, this.player.hoverBoardTimer),
      jumpBoostRemaining: Math.max(0, this.player.jumpBoostTimer),
      shieldRemaining: Math.max(0, this.player.shieldTimer),
      flyRemaining: Math.max(0, this.player.flyTimer),
      eventCooldownRemaining: Math.max(0, this.eventCooldownTimer),
      activeEventRemaining: Math.max(0, activeEventRemaining),
      exclusiveEventLocked: locked,
    });
  }

  private updateParticles(dt: number): void {
    if (this.activeParticleCount === 0) {
      if (this.particleColorDirty && this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
        this.particleColorDirty = false;
      }
      return;
    }

    let anyChanged = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.activeParticleCount = Math.max(0, this.activeParticleCount - 1);
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }

      p.vy -= 17 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rotX += p.vRotX * dt;
      p.rotY += p.vRotY * dt;

      const fade = 1 - p.life / p.maxLife;
      const s = p.scale * fade;
      _v1.set(p.x, p.y, p.z);
      _euler.set(p.rotX, p.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(s, s, s);
      _mat4.compose(_v1, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
    }

    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.particleColorDirty && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
      this.particleColorDirty = false;
    }
  }

  private updateRipples(dt: number): void {
    for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
      const r = this.ripples[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.life / r.maxLife;
      const easeOut = 1 - Math.pow(1 - t, 3);
      const s = r.startScale + easeOut * 1.9;
      r.mesh.scale.set(s, s, 1);
      r.material.opacity = (1 - t) * 0.65;
    }
  }

  private updateCrackles(dt: number): void {
    for (let i = 0; i < CRACKLE_POOL_SIZE; i++) {
      const c = this.crackles[i];
      if (!c.active) continue;
      c.life += dt;
      if (c.life >= c.maxLife) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }

      if (c.platformId) {
        const rt = this.platformMap.get(c.platformId);
        if (rt) {
          const pose = evaluatePlatformPoseInto(rt.def, this.simTime, _pose);
          c.mesh.position.set(
            pose.x + c.offsetX,
            pose.y + rt.sinkOffset + rt.def.size.y * 0.5 + 0.032,
            pose.z + c.offsetZ,
          );
          if (rt.def.blink && !rt.mainMesh.visible) {
            c.material.opacity = 0;
            continue;
          }
        }
      }

      // Smooth snap-open expansion (0 -> 0.085s) followed by silky translucent fade
      const openT = Math.min(1, c.life / 0.085);
      const easeOpen = 1 - Math.pow(1 - openT, 3);
      const s = c.targetScale * (0.42 + easeOpen * 0.62);
      c.mesh.scale.set(s, s, 1);

      const fadeT = c.life / c.maxLife;
      const smoothFade = 1 - fadeT * fadeT;
      c.material.opacity = 0.92 * smoothFade;
    }
  }

  private updateContactShadow(): void {
    let bestTopY = -Infinity;
    const px = this.player.x;
    const py = this.player.y;
    const pz = this.player.z;

    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const pose = evaluatePlatformPoseInto(rt.def, this.simTime, _pose);
      if (!pose.solid) continue;

      const topY = pose.y + rt.sinkOffset + rt.def.size.y * 0.5;
      if (topY > py + 0.35) continue;

      const halfX = rt.def.size.x * 0.5 + 0.25;
      const halfZ = rt.def.size.z * 0.5 + 0.25;
      if (Math.abs(px - pose.x) <= halfX && Math.abs(pz - pose.z) <= halfZ) {
        if (topY > bestTopY) bestTopY = topY;
      }
    }

    if (bestTopY > -Infinity) {
      const heightAbove = Math.max(0, py - bestTopY);
      const scale = THREE.MathUtils.clamp(1 + heightAbove * 0.14, 0.85, 2.2);
      const opacity = THREE.MathUtils.clamp(0.58 - heightAbove * 0.085, 0.12, 0.58);
      this.contactShadowMesh.visible = true;
      this.contactShadowMesh.position.set(px, bestTopY + 0.025, pz);
      this.contactShadowMesh.scale.set(scale, scale, 1);
      (this.contactShadowMesh.material as THREE.MeshBasicMaterial).opacity = opacity;
    } else {
      this.contactShadowMesh.visible = false;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed || this.pausedByHidden) return;

    const nowMs = performance.now();
    const rawDt = Math.min((nowMs - this.lastFrameMs) / 1000, PHYSICS.MAX_DT);
    this.lastFrameMs = nowMs;
    if (this.phase !== 'paused') {
      this.wallTime += rawDt;
      this.updateCloudBubble();
    }

    if (this.phase === 'playing') {
      this.simTime += rawDt;

      if (this.player.grounded && this.autoJumpCooldown > 0) {
        this.autoJumpCooldown = Math.max(0, this.autoJumpCooldown - rawDt);
      }

      const jumpJustPressed = shouldAutoJump(
        this.player,
        this.course,
        this.simTime,
        this.autoJumpCooldown,
      );

      const events = stepPlayerPhysics(
        this.player,
        this.course,
        { jumpJustPressed },
        this.simTime,
        rawDt,
      );

      let landedOrAdvanced = false;
      for (const ev of events) {
        if (ev.type === 'jump') {
          if (!this.sound.isMuted()) {
            this.sound.playJumpClick();
            this.sound.playJump(ev.trick);
          }
          const isSuper = (ev.platformsSkipped ?? 0) > 0;
          this.squashScaleY = isSuper ? 1.36 : 1.24;
          this.squashVel = 0;
          this.camFov = Math.max(this.camFov, isSuper ? 65.5 : 61.2);
          if (isSuper) {
            this.spawnRipple(ev.x, ev.y, ev.z, 0x4ade80, 1.5);
            this.spawnBurst(ev.x, ev.y + 0.2, ev.z, 20, [0x4ade80, 0xbbf7d0, 0xfacc15], 5.4, 5.2);
          } else {
            this.spawnBurst(ev.x, ev.y + 0.15, ev.z, 9, [0xffffff, 0xbae6fd, 0xfef08a], 3.5, 2.3);
          }
        } else if (ev.type === 'ladder-start') {
          if (!this.sound.isMuted()) this.sound.playClick();
          this.spawnBurst(ev.x, ev.y + 0.5, ev.z, 8, [0xfacc15, 0xfef08a, 0xffffff], 2.8, 2.5);
        } else if (ev.type === 'ladder-top') {
          landedOrAdvanced = true;
          this.autoJumpCooldown = this.player.speedBoostTimer > 0 ? 0.05 : 0.16;
          if (!this.sound.isMuted()) this.sound.playLand(0.55, this.player.jumpCount);
          this.squashScaleY = 0.82;
          this.squashVel = 0;
          this.spawnCrackle(ev.platformId, ev.x, ev.y, ev.z, 0.85, 0xfacc15);
          this.spawnRipple(ev.x, ev.y, ev.z, 0xfacc15, 1.0);
          this.spawnBurst(ev.x, ev.y + 0.1, ev.z, 12, [0xfacc15, 0xffffff, 0xe0f2fe], 3.4, 2.2);
        } else if (ev.type === 'land') {
          landedOrAdvanced = true;
          this.autoJumpCooldown =
            this.player.speedBoostTimer > 0 || this.player.hoverBoardTimer > 0 ? 0.04 : 0.14;
          const k = ev.intensity ?? 0.5;
          if (!this.sound.isMuted()) this.sound.playLand(k, this.player.jumpCount);
          this.squashScaleY = 0.74 + (1 - k) * 0.12;
          this.squashVel = 0;
          const skipped = ev.platformsSkipped ?? 0;
          const rt = ev.platformId ? this.platformMap.get(ev.platformId) : undefined;
          const platColor = rt?.def.color ?? 0xbae6fd;

          if (rt) {
            rt.sinkVel = skipped > 0 ? -3.8 : -(2.35 + k * 1.45);
            rt.cushionVel = skipped > 0 ? 3.2 : 2.15 + k * 1.15;
          }

          // Smooth ASMR glaze fracture decal + concentric crystalline shockwave & sugar-shell shards
          this.spawnCrackle(ev.platformId, ev.x, ev.y, ev.z, skipped > 0 ? 1.32 : 0.92 + k * 0.25, platColor);
          this.spawnRipple(ev.x, ev.y, ev.z, skipped > 0 ? 0x4ade80 : 0xffffff, skipped > 0 ? 1.45 : 0.95);
          this.spawnRipple(ev.x, ev.y + 0.015, ev.z, skipped > 0 ? 0xbbf7d0 : 0xbae6fd, skipped > 0 ? 0.95 : 0.65);
          this.spawnBurst(
            ev.x,
            ev.y + 0.06,
            ev.z,
            skipped > 0 ? 22 : 14,
            skipped > 0
              ? [0x4ade80, 0xbbf7d0, 0xfacc15, 0xffffff]
              : [0xffffff, 0xe0f2fe, platColor, 0xbae6fd],
            skipped > 0 ? 5.4 : 4.1,
            skipped > 0 ? 3.4 : 2.1,
          );
          if (k > 0.72) this.camShake = Math.max(this.camShake, 0.22);
        } else if (ev.type === 'bounce') {
          landedOrAdvanced = true;
          if (!this.sound.isMuted()) this.sound.playBounce();
          this.squashScaleY = 1.32;
          this.squashVel = 0;
          this.camFov = 64.5;
          this.camShake = Math.max(this.camShake, 0.24);
          this.spawnRipple(ev.x, ev.y, ev.z, 0x6ee7b7, 1.15);
          this.spawnBurst(ev.x, ev.y + 0.1, ev.z, 16, [0x27e86b, 0xffffff, 0xfef08a], 5.6, 4.8);
          if (ev.platformId) {
            const rt = this.platformMap.get(ev.platformId);
            if (rt) rt.sinkVel = -3.4;
          }
        } else if (ev.type === 'checkpoint') {
          landedOrAdvanced = true;
          if (!this.sound.isMuted()) this.sound.playCheckpoint();
          this.toastCounter += 1;
          this.checkpointToast = {
            id: this.toastCounter,
            stage: ev.stage ?? this.player.stage,
            name: ev.label ?? this.player.stageName,
          };
          this.toastClearTimer = 2.2;
          this.spawnRipple(ev.x, ev.y - 1.9, ev.z, 0x67e8f9, 1.4);
          this.spawnBurst(
            ev.x,
            ev.y,
            ev.z,
            22,
            [0xffffff, 0x38bdf8, 0xfacc15, 0x25c95d, 0xf472b6],
            6.2,
            5.5,
          );
          if (ev.platformId) {
            const rt = this.platformMap.get(ev.platformId);
            if (rt) {
              rt.activated = true;
              rt.activateFlash = 1.0;
            }
          }
          this.emitHud(true);
        } else if (ev.type === 'death') {
          this.camShake = Math.max(this.camShake, 0.58);
          this.spawnBurst(
            ev.x,
            ev.y + 0.9,
            ev.z,
            26,
            ev.cause === 'blast'
              ? [0xff5500, 0xfef08a, 0xffffff, 0x1e293b]
              : [0xffffff, 0x93c5fd, 0x38bdf8],
            6.8,
            4.5,
          );
        } else if (ev.type === 'respawn') {
          if (!this.sound.isMuted()) this.sound.playRespawn();
          this.autoJumpCooldown = 0.28;
          this.camShake = Math.max(this.camShake, 0.24);
          this.ribbonTrail.reset();
          this.spawnRipple(ev.x, ev.y, ev.z, 0x38bdf8, 1.65);
          this.spawnBurst(ev.x, ev.y + 0.7, ev.z, 18, [0xffffff, 0x93c5fd, 0xfacc15], 4.5, 3.2);
          this.syncCourseStream();
          this.emitHud(true);
        }
      }

      if (landedOrAdvanced) {
        if (this.player.maxSeqReached > this.bestJumps) {
          this.bestJumps = this.player.maxSeqReached;
          this.saveBestJumps(this.bestJumps);
        }
        // Generate fresh random platforms ahead and prune crossed world behind!
        this.syncCourseStream();
      }

      if (this.toastClearTimer > 0) {
        this.toastClearTimer -= rawDt;
        if (this.toastClearTimer <= 0) {
          this.checkpointToast = null;
          this.emitHud(true);
        }
      }

      if (this.redeemToastTimer > 0) {
        this.redeemToastTimer -= rawDt;
        if (this.redeemToastTimer <= 0) {
          this.activeRedeemToast = null;
          this.emitHud(true);
        }
      }

      if (this.eventCooldownTimer > 0) {
        this.eventCooldownTimer = Math.max(0, this.eventCooldownTimer - rawDt);
      }

      this.updateFallingHazards(rawDt);
      this.updateDrones(rawDt);

      this.emitHud(false);
    }

    // Update active streamed platforms, ASMR cushion spring, and portal glow
    let groundedSink = 0;
    for (let i = 0; i < this.platformRuntimes.length; i++) {
      const rt = this.platformRuntimes[i];
      const isDynamic = Boolean(rt.def.moving || rt.def.blink);
      const isSettled =
        rt.sinkOffset === 0 &&
        rt.sinkVel === 0 &&
        rt.cushionScale === 0 &&
        rt.cushionVel === 0;

      if (isDynamic || !isSettled) {
        const pose = evaluatePlatformPoseInto(rt.def, this.simTime, _pose);

        if (!isSettled) {
          // Soft memory-foam ASMR cushion spring back to rest
          const springSink = -rt.sinkOffset * 175;
          rt.sinkVel = (rt.sinkVel + springSink * rawDt) * Math.exp(-12.5 * rawDt);
          rt.sinkOffset += rt.sinkVel * rawDt;

          // Matching jelly volume-preserving squash & lateral puff rebound
          const springSquash = -rt.cushionScale * 195;
          rt.cushionVel = (rt.cushionVel + springSquash * rawDt) * Math.exp(-11.5 * rawDt);
          rt.cushionScale = THREE.MathUtils.clamp(rt.cushionScale + rt.cushionVel * rawDt, -0.35, 0.7);

          if (
            Math.abs(rt.sinkOffset) < 0.0005 &&
            Math.abs(rt.sinkVel) < 0.005 &&
            Math.abs(rt.cushionScale) < 0.0008 &&
            Math.abs(rt.cushionVel) < 0.005
          ) {
            rt.sinkOffset = 0;
            rt.sinkVel = 0;
            rt.cushionScale = 0;
            rt.cushionVel = 0;
          }

          const xzStretch = 1 + rt.cushionScale * 0.055;
          const yCompress = 1 - rt.cushionScale * 0.11;
          rt.mainMesh.scale.set(
            rt.def.size.x * xzStretch,
            rt.def.size.y * yCompress,
            rt.def.size.z * xzStretch,
          );
        }

        rt.group.position.set(pose.x, pose.y + rt.sinkOffset, pose.z);
        if (this.player.grounded && this.player.groundPlatformId === rt.def.id) {
          groundedSink = rt.sinkOffset;
        }

        if (rt.def.blink) {
          rt.material.opacity = pose.opacity;
          rt.mainMesh.visible = pose.opacity > 0.05;
          if (pose.warning) {
            rt.material.emissive.setHex(0xffffff);
            rt.material.emissiveIntensity = 0.25 + Math.sin(this.wallTime * 28) * 0.2;
          } else {
            rt.material.emissiveIntensity = 0;
          }
        }
      }

      if (rt.portalMat && rt.glowSprite) {
        const distToPlayer = Math.hypot(
          rt.def.position.x - this.player.x,
          rt.def.position.z - this.player.z,
        );
        const fogFade = THREE.MathUtils.clamp((104 - distToPlayer) / 48, 0, 1);

        if (rt.activateFlash > 0) {
          rt.activateFlash = Math.max(0, rt.activateFlash - rawDt * 1.4);
          rt.portalMat.emissive.setHex(0x60f7a8);
          rt.portalMat.emissiveIntensity = 2.0 + rt.activateFlash * 1.8;
          rt.glowSprite.material.color.setHex(0x7effbd);
          rt.glowSprite.material.opacity = 0.78 * fogFade;
        } else if (rt.activated) {
          rt.portalMat.emissive.setHex(0x88f5ff);
          rt.portalMat.emissiveIntensity = 1.9 + Math.sin(this.wallTime * 2.5) * 0.22;
          rt.glowSprite.material.color.setHex(0x9eefff);
          rt.glowSprite.material.opacity = 0.72 * fogFade;
        } else {
          rt.portalMat.emissiveIntensity = 1.95 + Math.sin(this.wallTime * 2.4 + i) * 0.16;
          rt.glowSprite.material.opacity = 0.72 * fogFade;
        }
      }
    }

    // Spring-damp squash & stretch back to 1.0
    const springF = (1 - this.squashScaleY) * 145;
    this.squashVel = (this.squashVel + springF * rawDt) * Math.exp(-12 * rawDt);
    this.squashScaleY += this.squashVel * rawDt;

    // Update avatar transform (including soft platform cushion dip when grounded!)
    this.avatar.root.position.set(
      this.player.x,
      this.player.y + groundedSink,
      this.player.z,
    );
    this.avatar.root.rotation.y = this.player.yaw;
    updateAvatarAnimation(this.avatar, {
      speedXZ: Math.hypot(this.player.vx, this.player.vz),
      vy: this.player.vy,
      grounded: this.player.grounded,
      jumpArc: this.player.jumpArc,
      ladderClimb: this.player.ladderClimb,
      flyState: this.player.flyState,
      time: this.wallTime,
      dt: Math.max(0.008, rawDt),
      squashScaleY: this.squashScaleY,
      tumbleTimer: this.player.tumbleTimer,
      deathTimer: this.player.deathTimer,
      deathDuration: this.player.deathDuration,
      respawnFlashTimer: this.player.respawnFlashTimer,
      speedBoostActive: this.player.speedBoostTimer > 0,
      hoverBoardActive: this.player.hoverBoardTimer > 0,
    });

    const isFlying = this.player.flyState !== null && this.player.deathTimer <= 0;
    for (const part of this.flyAttachments) {
      part.visible = isFlying;
    }
    if (isFlying) {
      const pulse = 0.88 + Math.sin(this.wallTime * 42) * 0.24;
      for (const flame of this.flyFlames) {
        flame.scale.set(1, pulse, 1);
      }
      if (Math.random() < 0.72) {
        const backX = Math.sin(this.player.yaw) * 0.95;
        const backZ = Math.cos(this.player.yaw) * 0.95;
        this.spawnBurst(
          this.player.x + backX + (Math.random() - 0.5) * 0.45,
          this.player.y + 0.65 + (Math.random() - 0.5) * 0.25,
          this.player.z + backZ + (Math.random() - 0.5) * 0.45,
          2,
          [0xf59e0b, 0x38bdf8, 0xfef08a, 0xffffff],
          2.2,
          0.9,
        );
      }
    }

    if (this.hoverboardMesh) {
      const onBoard =
        this.player.hoverBoardTimer > 0 &&
        this.player.deathTimer <= 0 &&
        !this.player.ladderClimb &&
        !this.player.flyState &&
        this.player.tumbleTimer <= 0;
      this.hoverboardMesh.visible = onBoard;
      if (onBoard) {
        const bob = Math.sin(this.wallTime * 7.5) * 0.025;
        this.hoverboardMesh.position.y = 0.08 + bob;
        // Smoothly bank & pitch the hoverboard in sync with the rider's glide arc!
        const targetPitch = this.player.jumpArc
          ? -0.2 * (1 - Math.min(1, this.player.jumpArc.elapsed / this.player.jumpArc.duration) * 1.65)
          : -0.06;
        const targetRoll = Math.sin(this.wallTime * 3.8) * 0.08;
        this.hoverboardMesh.rotation.x = THREE.MathUtils.lerp(
          this.hoverboardMesh.rotation.x,
          targetPitch,
          Math.min(1, rawDt * 12),
        );
        this.hoverboardMesh.rotation.z = THREE.MathUtils.lerp(
          this.hoverboardMesh.rotation.z,
          targetRoll,
          Math.min(1, rawDt * 12),
        );

        const flamePulse = 0.85 + Math.sin(this.wallTime * 38) * 0.25;
        for (const f of this.hoverFlames) {
          f.scale.set(1, 1, flamePulse);
        }

        if (Math.random() < 0.45) {
          this.spawnBurst(
            this.player.x + Math.sin(this.player.yaw) * 0.95,
            this.player.y + 0.08,
            this.player.z + Math.cos(this.player.yaw) * 0.95,
            2,
            [0x06b6d4, 0x38bdf8, 0xe0f2fe],
            1.6,
            0.9,
          );
        }
      }
    }

    if (this.shieldMesh) {
      const shielded = this.player.shieldTimer > 0 && this.player.deathTimer <= 0;
      this.shieldMesh.visible = shielded;
      if (shielded) {
        const pulse = 1 + Math.sin(this.wallTime * 7) * 0.045;
        this.shieldMesh.scale.set(pulse, pulse, pulse);
        if (this.shieldRings[0]) this.shieldRings[0].rotation.z += rawDt * 2.2;
        if (this.shieldRings[1]) {
          this.shieldRings[1].rotation.x += rawDt * 1.9;
          this.shieldRings[1].rotation.y -= rawDt * 2.6;
        }
      }
    }

    if (this.player.speedBoostTimer > 0 && Math.random() < 0.35) {
      this.spawnBurst(
        this.player.x + (Math.random() - 0.5) * 0.8,
        this.player.y + 0.5 + Math.random() * 1.1,
        this.player.z + (Math.random() - 0.5) * 0.8,
        1,
        [0x22d3ee, 0xe0f2fe, 0xffffff],
        1.5,
        0.6,
      );
    }

    if (this.player.jumpBoostTimer > 0 && Math.random() < 0.32) {
      this.spawnBurst(
        this.player.x + (Math.random() - 0.5) * 0.5,
        this.player.y + 0.12,
        this.player.z + (Math.random() - 0.5) * 0.5,
        1,
        [0x4ade80, 0xbbf7d0, 0xfacc15],
        1.2,
        2.6,
      );
    }

    this.updateContactShadow();
    this.updateParticles(rawDt);
    this.updateRipples(rawDt);
    this.updateCrackles(rawDt);
    this.updateCamera(rawDt);

    if (this.phase === 'playing') {
      const emitting =
        !this.player.grounded ||
        this.player.jumpArc !== null ||
        this.player.flyState !== null ||
        this.player.tumbleTimer > 0 ||
        this.player.speedBoostTimer > 0;
      this.avatar.bodyPivot.updateWorldMatrix(true, false);
      _v1.set(0, 1.05, 0.24);
      this.avatar.bodyPivot.localToWorld(_v1);
      this.ribbonTrail.update({
        x: _v1.x,
        y: _v1.y,
        z: _v1.z,
        emitting,
        maxAge: this.player.flyState || this.player.speedBoostTimer > 0 ? 0.58 : 0.42,
        dt: rawDt,
        cameraPos: this.camera.position,
      });
    }

    // Snap directional shadow camera target to texel grid to prevent shadow swimming/shimmer
    const snapX = Math.round(this.player.x / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
    const snapY = Math.round(this.player.y / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
    const snapZ = Math.round((this.player.z - 8) / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
    this.sunLight.target.position.set(snapX, snapY, snapZ);
    this.sunLight.position.set(snapX + 28, snapY + 46, snapZ + 30);

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else if (this.keepRunningInBackground && typeof document !== 'undefined' && document.hidden) {
      this.frameId = window.setTimeout(this.tick, 33);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateCamera(dt: number): void {
    const k = 1 - Math.exp(-8.5 * Math.max(0.008, dt));

    const aspect = this.camera.aspect || 1;
    const portraitFactor = THREE.MathUtils.clamp((1.0 - aspect) / 0.55, 0, 1);

    const boostFov = this.player.flyState ? 7.0 : this.player.speedBoostTimer > 0 ? 4.5 : 0;
    const targetFov =
      (this.player.jumpArc ? (this.player.jumpArc.isBounce ? 62.5 : 59.5) : 56) +
      boostFov +
      portraitFactor * 10;
    this.camFov += (targetFov - this.camFov) * (1 - Math.exp(-7 * Math.max(0.008, dt)));
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.phase === 'title') {
      const swayX = Math.sin(this.wallTime * 0.42) * 0.42;
      const swayY = Math.cos(this.wallTime * 0.35) * 0.16;
      _v1.set(2.55 + swayX, 4.35 + swayY, 6.8);
      _v2.set(-2.5, 1.35, -14.5);
      this.camPos.lerp(_v1, k);
      this.camLook.lerp(_v2, k);
    } else {
      // Camera is dynamically locked onto the next parkour jump (no mouse override)
      const aim = computeCameraAim(this.player, this.course, this.camYaw);
      const yawBlend = 1 - Math.exp(-7.2 * Math.max(0.008, dt));
      const pitchBlend = 1 - Math.exp(-5.5 * Math.max(0.008, dt));
      this.camYaw += shortestAngleDelta(this.camYaw, aim.yaw) * yawBlend;
      this.camPitch += (aim.pitch - this.camPitch) * pitchBlend;

      const baseDist =
        this.player.deathTimer > 0
          ? 8.8
          : this.player.flyState
            ? 8.4
            : this.player.ladderClimb
              ? 8.2
              : 7.4;
      const dist = baseDist + portraitFactor * 2.2;
      const baseSide = this.player.ladderClimb ? 1.85 : 1.25;
      const sideOffset = baseSide * (1 - portraitFactor * 0.85);
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      const horizDist = Math.cos(this.camPitch) * dist;
      const vertHeight =
        Math.sin(this.camPitch) * dist +
        (this.player.ladderClimb ? 1.4 : 2.0) +
        portraitFactor * 0.55;

      const targetX = this.player.x + sinY * horizDist + cosY * sideOffset;
      const targetY = this.player.y + vertHeight;
      const targetZ = this.player.z + cosY * horizDist - sinY * sideOffset;

      const lookAhead = (this.player.ladderClimb ? 2.4 : 4.4) - portraitFactor * 0.6;
      const lookY = this.player.ladderClimb
        ? this.player.y + 2.0
        : this.player.y * 0.65 + aim.aimY * 0.35 + 1.25;
      _v1.set(targetX, targetY, targetZ);
      _v2.set(
        this.player.x - sinY * lookAhead + cosY * (sideOffset * 0.12),
        lookY,
        this.player.z - cosY * lookAhead - sinY * (sideOffset * 0.12),
      );

      this.camPos.lerp(_v1, k);
      this.camLook.lerp(_v2, k);
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.camShake > 0.002) {
      const mag = this.camShake * this.camShake * 1.1;
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
      this.camShake = Math.max(0, this.camShake - dt * 1.9);
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.clearActiveHazards();
    this.clearActiveDrones();
    for (const rt of [...this.platformRuntimes]) {
      this.removePlatformMesh(rt.def.id);
    }
    for (const pr of [...this.propRuntimes]) {
      this.removePropMesh(pr.id);
    }

    this.sound.dispose();
    this.avatar.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
