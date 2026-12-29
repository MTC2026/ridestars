import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BusCustomization,
  BusModConfig,
  CameraMode,
  GameSettings,
  GraphicsQuality,
  HudSnapshot,
  NotificationToast,
  RideState,
  SaveData,
  ShopDefinition,
  ShopItem,
  ViolationRecord,
} from './types';
import {
  clearSaveData,
  deleteModBinary,
  loadModBinary,
  loadModConfigs,
  loadSaveData,
  persistModConfigs,
  persistSaveData,
  saveModBinary,
} from './storage';
import { RidestarAudio } from './audio';
import { createProceduralTextures, ProceduralTexturePack } from './textures';
import { buildKeralaWorld, WorldRefs } from './worldBuilder';
import {
  BusRig,
  computeAutoFitModConfig,
  createKeralaBusRig,
  parseModArrayBuffer,
} from './busModel';
import { TrafficSystem } from './trafficAI';
import { createHumanFigure, PlayerCharacter } from './character';
import { PassengerSystem } from './passengers';
import { WeatherState, WeatherSystem } from './weather';
import {
  buildRoadRoute,
  CHURAM_ACCIDENT_POS,
  FUEL_BAYS,
  getRoadInfo,
  getSignalState,
  getZoneNameAt,
  groundHeightAt,
  isInHighAltitudeSnowZone,
  isOnDirtRoad,
  roadSurfaceHeightAt,
  SHOPS,
  testCircleVsColliders,
  TOLL_GATE_POS,
} from './worldData';
import { createRideVehicleRig, RideVehicleRig } from './rideVehicle';
import { createPostPipeline, PostPipeline } from './postProcessing';

const GEAR_RATIOS: Record<string, { maxKmh: number; accelForce: number; dir: number }> = {
  R: { maxKmh: 18, accelForce: 3.1, dir: -1 },
  N: { maxKmh: 0, accelForce: 0, dir: 0 },
  '1': { maxKmh: 18, accelForce: 3.9, dir: 1 },
  '2': { maxKmh: 34, accelForce: 3.1, dir: 1 },
  '3': { maxKmh: 52, accelForce: 2.35, dir: 1 },
  '4': { maxKmh: 72, accelForce: 1.75, dir: 1 },
  '5': { maxKmh: 94, accelForce: 1.28, dir: 1 },
};

const GEAR_ORDER = ['R', 'N', '1', '2', '3', '4', '5'];

export interface ControlInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steerLeft: number; // 0..1
  steerRight: number; // 0..1
  wheelSteer: number; // -1..1 (direct steering wheel or tilt)
  useDirectSteer: boolean;
  handbrake: boolean;
  horn: boolean;
  run: boolean;
}

// Pre-allocated math helpers (zero GC in render loop)
const _camTarget = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _localOffset = new THREE.Vector3();
const _doorWorld = new THREE.Vector3();
const _animDummy = new THREE.Object3D();

export class RidestarEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snap: HudSnapshot) => void;
  private readonly onError: (msg: string) => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: ProceduralTexturePack;
  private world!: WorldRefs;
  private bus!: BusRig;
  private traffic!: TrafficSystem;
  private playerChar!: PlayerCharacter;
  private passengers!: PassengerSystem;
  private rideVehicle!: RideVehicleRig;
  private weather!: WeatherSystem;
  private postPipeline: PostPipeline | null = null;
  private envMaps: Partial<Record<'day' | 'sunset' | 'rain' | 'night', THREE.Texture>> = {};
  private currentEnvMood: 'day' | 'sunset' | 'rain' | 'night' = 'day';
  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private audio = new RidestarAudio();

  private isSoftwareGl = false;
  private frameId = 0;
  private disposed = false;
  private lastFrameMs = 0;
  private simTimeSec = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private hudEmitAccum = 0;
  private saveAccum = 0;

  // Persistent Game Data
  private saveData: SaveData;
  private modConfigs: BusModConfig[] = [];
  private activeModConfig: BusModConfig | null = null;

  // Live Runtime State
  private started = false;
  private paused = false;
  private inGarage = false;
  private garageOrbitAngle = 0.65;
  private chaseOrbitYaw = 0;
  private chaseOrbitDist = 13.5;

  private playerMode: 'driving' | 'walking' = 'driving';
  private engineOn = false;
  private gear = '1';
  private gearCooldownSec = 0;
  private brakeHoldAtStopSec = 0;
  private handbrake = false;
  private doorsOpen = false;
  private doorProgress = 0;
  private headlights: 'off' | 'low' | 'high' = 'low';
  private indicator: 'off' | 'left' | 'right' | 'hazard' = 'off';
  private wipersOn = false;
  private wiperPhase = 0;

  // Bus Kinematics (front faces -Z at yaw = 0)
  // Spawn right on Indian LEFT lane heading north toward Kochi Junction!
  private busX = -3.8;
  private busZ = 56;
  private busY = 0;
  private busYaw = 0;
  private busSpeedMs = 0;
  private steerAngle = 0; // -1..1
  private wheelSpinRad = 0;
  private rpm = 0;
  private suspPitch = 0;
  private suspRoll = 0;
  private lastWeatherState: WeatherState = {
    phase: 'summer',
    timeOfDayLabel: 'Summer Day',
    rainIntensity: 0,
    snowActiveInZone: false,
    isNight: false,
    isDaytime: true,
  };
  private engineTemp = 76;
  private stamina = 100;
  private lastBraking = false;

  // Walking Character Kinematics
  private charX = -6.2;
  private charZ = 56;
  private charYaw = 0;
  private nearShopCounter: ShopDefinition | null = null;
  private insideShopName: string | null = null;

  // Camera
  private cameraMode: CameraMode = 'chase';
  private currentCamPos = new THREE.Vector3(-3.8, 6.2, 70);
  private currentCamLook = new THREE.Vector3(-3.8, 2.2, 52);

  // Rules & Warnings
  private wrongSideTimer = 0;
  private overspeedCooldown = 0;
  private redLightCooldown = 0;
  private solidHitCooldown = 0;
  private wrongSideWarning = false;
  private overspeedWarning = false;
  private redLightWarning = false;
  private accidentWarning = false;
  private onDirtRoad = false;
  private nearFuelBay: { id: string; name: string } | null = null;
  private nearTollName: string | null = null;
  private tollChargedThisPass = false;
  private lastFov = 58;
  private prevBusZ = 56;
  private prevBusX = -3.8;

  // Entering Bus Animation state
  private enteringBusAnim: {
    active: boolean;
    elapsed: number;
    duration: number;
    startX: number;
    startY: number;
    startZ: number;
    startYaw: number;
    doorX: number;
    doorY: number;
    doorZ: number;
    cabinX: number;
    cabinY: number;
    cabinZ: number;
  } | null = null;

  // Live Taxi (₹5) / Auto Map Ride (₹3) state
  private activeRide: {
    mode: 'taxi' | 'auto';
    cost: number;
    destinationName: string;
    points: Array<{ x: number; z: number; y: number }>;
    segLengths: number[];
    totalLength: number;
    traveled: number;
    speedMs: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
  } | null = null;

  // Notifications
  private toastIdSeq = 1;
  private toasts: Array<NotificationToast & { expiresAt: number }> = [];

  // Input state (keyboard + touch merged)
  private keys = new Set<string>();
  public readonly touchInput: ControlInputState = {
    throttle: 0,
    brake: 0,
    steerLeft: 0,
    steerRight: 0,
    wheelSteer: 0,
    useDirectSteer: false,
    handbrake: false,
    horn: false,
    run: false,
  };
  private dragging = false;
  private lastDragX = 0;
  private tiltGammaDeg = 0;
  private tiltListenerActive = false;
  public isTiltSupported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;

  // Bound event listeners
  private readonly boundResize: () => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: () => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundOrientation: (e: DeviceOrientationEvent) => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snap: HudSnapshot) => void,
    onError: (msg: string) => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onError = onError;

    this.saveData = loadSaveData();
    this.modConfigs = loadModConfigs();
    this.audio.setVolume(this.saveData.settings.volume);

    this.boundResize = () => this.handleResize();
    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundPointerDown = (e) => {
      if ((e.target as HTMLElement)?.tagName !== 'CANVAS') return;
      this.dragging = true;
      this.lastDragX = e.clientX;
    };
    this.boundPointerMove = (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastDragX;
      this.lastDragX = e.clientX;
      if (this.inGarage) {
        this.garageOrbitAngle -= dx * 0.008;
      } else {
        this.chaseOrbitYaw -= dx * 0.0055;
      }
    };
    this.boundPointerUp = () => {
      this.dragging = false;
    };
    this.boundWheel = (e) => {
      if (this.inGarage || this.cameraMode === 'chase') {
        this.chaseOrbitDist = THREE.MathUtils.clamp(this.chaseOrbitDist + e.deltaY * 0.012, 8.5, 24);
      }
    };
    this.boundOrientation = (e) => {
      if (typeof e.gamma === 'number') {
        this.tiltGammaDeg = e.gamma;
      }
    };

    try {
      this.initThree();
      this.attachEvents();
      this.applyGraphicsQuality(this.saveData.settings.graphicsQuality);
      this.weather.setMode(this.saveData.settings.weatherMode);
      this.traffic.rebuild(this.saveData.settings.trafficDensity);
      this.bus.setHeadlights(this.headlights);

      // Restore selected custom mod if stored in IndexedDB
      if (this.saveData.customization.selectedBusId !== 'default_kerala') {
        void this.activateBusSelection(this.saveData.customization.selectedBusId);
      }

      this.lastFrameMs = performance.now();
      this.emitHud();
      this.tick();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to initialize 3D WebGL engine.';
      this.onError(message);
    }
  }

  private initThree(): void {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const isTouch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x86c5eb);
    this.scene.fog = new THREE.FogExp2(0xb4daf0, 0.0019);

    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.15, 1080);
    this.camera.position.copy(this.currentCamPos);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !isTouch,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      });
    } catch {
      this.renderer = new THREE.WebGLRenderer({
        antialias: false,
        failIfMajorPerformanceCaveat: false,
      });
    }

    // Detect software WebGL directly from the active renderer context (avoids extra context limits)
    this.isSoftwareGl = (() => {
      try {
        const gl = this.renderer.getContext();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const dprCap = isTouch ? 1.15 : 1.5;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && !isTouch;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.pushToast('Graphics Context Lost', 'Attempting automatic display recovery.', 'warning');
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.pushToast('Display Restored', '3D rendering resumed.', 'safe');
    });

    // Cached procedural sky PMREM environment maps for realistic day / sunset / rain / night reflections
    this.buildDynamicEnvMaps();
    if (this.envMaps.day) {
      this.scene.environment = this.envMaps.day;
    }

    // Warm sun key light + cool sky/ground HemisphereLight
    this.hemiLight = new THREE.HemisphereLight(0xaad8ff, 0x456330, 0.82);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 2.0);
    this.sunLight.position.set(60, 96, 48);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 75;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight, this.sunLight.target);

    // Procedural PBR textures
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());

    // Build Kerala Open World
    this.world = buildKeralaWorld(this.textures, this.isSoftwareGl);
    this.scene.add(this.world.group);

    // Build Detailed Player Kerala Bus
    this.bus = createKeralaBusRig(this.textures, this.saveData.customization, this.isSoftwareGl);
    this.bus.root.position.set(this.busX, 0, this.busZ);
    this.scene.add(this.bus.root);

    // Build Articulated Player Walking Character
    this.playerChar = createHumanFigure(0x1d4ed8, 0x1e293b);
    this.playerChar.root.visible = false;
    this.scene.add(this.playerChar.root);

    // Build Kerala Taxi Sedan & Auto-Rickshaw for live map rides
    this.rideVehicle = createRideVehicleRig();
    this.scene.add(this.rideVehicle.root);

    // Build Passenger System (waiting at stops + onboard cabin riders)
    this.passengers = new PassengerSystem(this.bus.seatAnchors);
    this.scene.add(this.passengers.worldGroup);
    this.bus.bodyTilt.add(this.passengers.onboardGroup);

    // Build Authentic Indian Left-Hand Traffic AI
    this.traffic = new TrafficSystem();
    this.scene.add(this.traffic.group);

    // Build Dynamic Weather & Day/Night System
    this.weather = new WeatherSystem(
      this.scene,
      this.sunLight,
      this.hemiLight,
      this.world.streetLampBulbs,
      this.world.roadMaterials,
      this.world.snowZoneCapMat,
      this.world.volumetricLampMats,
      this.world.nightWindowMats,
      this.world.catEyeMats,
      this.world.concertBeamMats
    );
    this.scene.add(this.weather.group);

    // HDR Post-Processing: Emissive Bloom + Dynamic Color Grading (skipped on software GL for smooth speed)
    if (!this.isSoftwareGl) {
      try {
        this.postPipeline = createPostPipeline(this.renderer, this.scene, this.camera, width, height);
        this.postPipeline.setSize(width, height, this.renderer.getPixelRatio());
      } catch {
        this.postPipeline = null;
      }
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private buildDynamicEnvMaps(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const makeSkyEnv = (top: number, horizon: number, ground: number, sunCol: number, sunPos: [number, number, number], sunStr: number) => {
      const envScene = new THREE.Scene();
      const skyGeo = new THREE.SphereGeometry(20, 16, 12);
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          uTop: { value: new THREE.Color(top) },
          uHorizon: { value: new THREE.Color(horizon) },
          uGround: { value: new THREE.Color(ground) },
        },
        vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround;
          varying vec3 vDir;
          void main() {
            float y = vDir.y;
            vec3 col = y >= 0.0
              ? mix(uHorizon, uTop, pow(clamp(y, 0.0, 1.0), 0.65))
              : mix(uHorizon, uGround, pow(clamp(-y, 0.0, 1.0), 0.55));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      envScene.add(new THREE.Mesh(skyGeo, skyMat));
      const discGeo = new THREE.SphereGeometry(2.2, 10, 10);
      const discMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(sunCol).multiplyScalar(sunStr) });
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.set(sunPos[0], sunPos[1], sunPos[2]);
      envScene.add(disc);
      // Warm streetlamp-horizon bounce glow in night env
      const tex = pmrem.fromScene(envScene, 0.04).texture;
      skyGeo.dispose();
      skyMat.dispose();
      discGeo.dispose();
      discMat.dispose();
      return tex;
    };

    try {
      this.envMaps.day = makeSkyEnv(0x3a82c4, 0xc2e2f7, 0x3b592c, 0xfff3d4, [8, 12, 6], 2.4);
      this.envMaps.sunset = makeSkyEnv(0x4b356e, 0xf58b4e, 0x33241c, 0xffaa64, [-12, 4, -5], 3.2);
      this.envMaps.rain = makeSkyEnv(0x3e4d5c, 0x7b8c9a, 0x262e33, 0xd8e5f2, [6, 10, 6], 1.3);
      this.envMaps.night = makeSkyEnv(0x060b18, 0x162642, 0x141016, 0xffb85c, [-8, 3, 10], 2.1);
    } catch {
      this.envMaps.day = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    }
    pmrem.dispose();
  }

  private attachEvents(): void {
    window.addEventListener('resize', this.boundResize);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('wheel', this.boundWheel, { passive: true });
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.postPipeline?.setSize(width, height, this.renderer.getPixelRatio());
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      e.preventDefault();
    }
    this.keys.add(k);

    if (!this.started || this.inGarage) return;

    if (k === 'e') this.toggleEngine();
    else if (k === 'c') this.cycleCamera();
    else if (k === 'f') this.toggleEnterExitBus();
    else if (k === 'o') this.toggleDoors();
    else if (k === 'l') this.cycleHeadlights();
    else if (k === 'q') this.setIndicator(this.indicator === 'left' ? 'off' : 'left');
    else if (k === 'r') this.setIndicator(this.indicator === 'right' ? 'off' : 'right');
    else if (k === 'p') this.toggleHandbrake();
    else if (k === ']') this.shiftGear(1);
    else if (k === '[') this.shiftGear(-1);
    else if (k === 'v') this.toggleWipers();
    else if (k === 'escape') this.togglePause();
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.key.toLowerCase());
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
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
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastFrameMs) / 1000;
    this.lastFrameMs = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (!this.paused) {
      this.simTimeSec += dt;
      this.updateSimulation(dt);
    }

    const usePost =
      Boolean(this.postPipeline) &&
      !this.isSoftwareGl &&
      this.saveData.settings.graphicsQuality !== 'low';
    if (this.postPipeline) {
      this.postPipeline.render(usePost);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.14) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.saveAccum += dt;
    if (this.saveAccum >= 4.0) {
      this.saveAccum = 0;
      persistSaveData(this.saveData);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateSimulation(dt: number): void {
    // 1. Update animated backwater ripples, shimmering water normal map & shop beacons
    this.world.waterUniforms.uTime.value = this.simTimeSec;
    this.world.waterNormalMap.offset.x = (this.simTimeSec * 0.025) % 1;
    this.world.waterNormalMap.offset.y = (this.simTimeSec * 0.045) % 1;
    this.world.shopBeaconMeshes.forEach((b, idx) => {
      b.rotation.y += dt * 1.8;
      b.position.y = 1.55 + Math.sin(this.simTimeSec * 3.0 + idx) * 0.14;
    });

    // 1B. Live World Animations: Flying Plane, Toll Gate, Concert, School Kids, Accident Beacon
    const planeAng = this.simTimeSec * 0.14;
    const pX = 396 + Math.cos(planeAng) * 145;
    const pZ = -245 + Math.sin(planeAng) * 95;
    this.world.flyingPlane.position.set(pX, 62 + Math.sin(this.simTimeSec * 0.5) * 4, pZ);
    this.world.flyingPlane.rotation.y = Math.atan2(
      -Math.cos(planeAng) * 95,
      -Math.sin(planeAng) * 145
    );
    this.world.flyingPlane.rotation.z = -0.14;

    // Accident scene flashing ambulance beacon
    const accFlash = Math.floor(this.simTimeSec * 6) % 2 === 0;
    this.world.accidentBeaconRed.emissiveIntensity = accFlash ? 3.2 : 0.15;
    this.world.accidentBeaconBlue.emissiveIntensity = accFlash ? 0.15 : 3.2;

    // Sweeping Kaloor Stadium concert spotlight beams
    this.world.concertSpotlights.forEach((beam, idx) => {
      beam.rotation.x = Math.sin(this.simTimeSec * 1.1 + idx * 1.7) * 0.35 + 0.25;
      beam.rotation.z = Math.cos(this.simTimeSec * 0.9 + idx * 2.1) * 0.42;
    });

    // Distance-gated instanced crowd & school kids updates (ultra-smooth mobile FPS!)
    const activeX = this.playerMode === 'driving' ? this.busX : this.charX;
    const activeZ = this.playerMode === 'driving' ? this.busZ : this.charZ;
    if (Math.hypot(activeX - 196, activeZ - 262) < 175) {
      const cData = this.world.concertCrowdData;
      for (let i = 0; i < cData.length; i++) {
        const ag = cData[i];
        const hop = Math.abs(Math.sin(this.simTimeSec * ag.speed + ag.phase)) * 0.28;
        _animDummy.position.set(ag.baseX, ag.baseY + hop, ag.baseZ);
        _animDummy.rotation.set(0, 0, Math.sin(this.simTimeSec * 3.2 + ag.phase) * 0.08);
        _animDummy.scale.set(1, 1, 1);
        _animDummy.updateMatrix();
        this.world.concertCrowdInst.setMatrixAt(i, _animDummy.matrix);
      }
      this.world.concertCrowdInst.instanceMatrix.needsUpdate = true;
    }

    if (Math.hypot(activeX + 48, activeZ + 52) < 110) {
      const kData = this.world.schoolKidsData;
      for (let i = 0; i < kData.length; i++) {
        const ag = kData[i];
        const ang = this.simTimeSec * ag.speed * 0.65 + ag.phase;
        const hop = Math.abs(Math.sin(this.simTimeSec * 4.5 + ag.phase)) * 0.14;
        _animDummy.position.set(
          ag.baseX + Math.cos(ang) * ag.radius,
          ag.baseY + hop,
          ag.baseZ + Math.sin(ang) * ag.radius
        );
        _animDummy.rotation.set(0, -ang, 0);
        _animDummy.scale.set(1, 1, 1);
        _animDummy.updateMatrix();
        this.world.schoolKidsInst.setMatrixAt(i, _animDummy.matrix);
      }
      this.world.schoolKidsInst.instanceMatrix.needsUpdate = true;
    }

    // Sabarimala Pamba Toll Plaza auto-lift boom barrier + ₹50 FASTag fee once per pass
    const tollDist = Math.hypot(this.busX - TOLL_GATE_POS.x, this.busZ - TOLL_GATE_POS.z);
    const targetBarrierRot = tollDist < 22 ? -Math.PI * 0.45 : 0;
    this.world.tollBarrierPivot.rotation.x = THREE.MathUtils.damp(
      this.world.tollBarrierPivot.rotation.x,
      targetBarrierRot,
      4.5,
      dt
    );
    this.nearTollName = tollDist < 26 ? TOLL_GATE_POS.name : null;
    if (this.started && this.playerMode === 'driving') {
      if (tollDist < 10 && !this.tollChargedThisPass) {
        this.tollChargedThisPass = true;
        if (this.saveData.money >= TOLL_GATE_POS.fee) {
          this.saveData.money -= TOLL_GATE_POS.fee;
          this.audio.playFareChime();
          this.pushToast(
            'Toll Paid — FASTag',
            `₹${TOLL_GATE_POS.fee} paid at ${TOLL_GATE_POS.name}. Safe climb!`,
            'info'
          );
          persistSaveData(this.saveData);
        } else {
          this.pushToast('Toll Gate Open', 'Low balance — safe journey up Sabarimala!', 'warning');
        }
      } else if (tollDist > 24) {
        this.tollChargedThisPass = false;
      }
    }

    // Check drive-in petrol station bays & Churam accident warning
    this.nearFuelBay = null;
    for (const bay of FUEL_BAYS) {
      if (Math.hypot(this.busX - bay.x, this.busZ - bay.z) < bay.radius) {
        this.nearFuelBay = { id: bay.id, name: bay.name };
        break;
      }
    }
    this.accidentWarning =
      Math.hypot(this.busX - CHURAM_ACCIDENT_POS.x, this.busZ - CHURAM_ACCIDENT_POS.z) < 38;

    // 2. Update Kochi Junction Traffic Light Lenses (boosted HDR emissive for bloom at night)
    const sigNS = getSignalState(this.simTimeSec, 'ns');
    const sigEW = getSignalState(this.simTimeSec, 'ew');
    const sigGlow = this.lastWeatherState?.isNight ? 4.4 : 3.2;
    for (const tlv of this.world.trafficLightVisuals) {
      const s = tlv.axis === 'ns' ? sigNS : sigEW;
      tlv.redMat.emissiveIntensity = s === 'red' ? sigGlow : 0.08;
      tlv.amberMat.emissiveIntensity = s === 'amber' ? sigGlow : 0.08;
      tlv.greenMat.emissiveIntensity = s === 'green' ? sigGlow : 0.08;
    }

    // 3. Weather, Dynamic Reflection Environment & Post-Processing Grading/Bloom
    const anchorX = this.playerMode === 'driving' ? this.busX : this.charX;
    const anchorZ = this.playerMode === 'driving' ? this.busZ : this.charZ;
    const wState = this.weather.update(dt, anchorX, anchorZ);
    this.lastWeatherState = wState;

    const targetEnvMood: 'day' | 'sunset' | 'rain' | 'night' =
      wState.phase === 'night'
        ? 'night'
        : wState.phase === 'sunset'
        ? 'sunset'
        : wState.phase === 'rain' || wState.phase === 'heavy_rain' || wState.phase === 'fog'
        ? 'rain'
        : 'day';
    if (targetEnvMood !== this.currentEnvMood && this.envMaps[targetEnvMood]) {
      this.currentEnvMood = targetEnvMood;
      this.scene.environment = this.envMaps[targetEnvMood] ?? this.scene.environment;
    }

    if (this.postPipeline) {
      const bloomBoost =
        this.saveData.settings.graphicsQuality === 'ultra'
          ? 1.15
          : this.saveData.settings.graphicsQuality === 'medium'
          ? 0.85
          : 1.0;
      this.postPipeline.updateAtmosphere(wState.phase, dt, bloomBoost);
    }

    // Auto-run wipers during rain if user hasn't forced them off
    const effectiveWipers = this.wipersOn || wState.rainIntensity > 0.35;
    if (effectiveWipers) {
      this.wiperPhase += dt * (wState.rainIntensity > 0.8 ? 5.2 : 3.6);
    }

    // 4. Garage showcase orbit preview
    if (this.inGarage) {
      this.garageOrbitAngle += dt * 0.18;
      const gRadius = 11.4;
      _camTarget.set(this.busX, this.busY + 1.9, this.busZ);
      _camPos.set(
        this.busX + Math.sin(this.garageOrbitAngle) * gRadius,
        this.busY + 3.6,
        this.busZ + Math.cos(this.garageOrbitAngle) * gRadius
      );
      this.currentCamPos.lerp(_camPos, Math.min(1, dt * 6));
      this.currentCamLook.lerp(_camTarget, Math.min(1, dt * 6));
      this.camera.position.copy(this.currentCamPos);
      this.camera.lookAt(this.currentCamLook);
      return;
    }

    // 5. Gather merged controls
    const throttle = Math.max(
      this.touchInput.throttle,
      this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0
    );
    const brake = Math.max(
      this.touchInput.brake,
      this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0
    );
    const steerL = Math.max(
      this.touchInput.steerLeft,
      this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0
    );
    const steerR = Math.max(
      this.touchInput.steerRight,
      this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0
    );
    const hornActive = this.touchInput.horn || this.keys.has('h');
    const isRunning = this.touchInput.run || this.keys.has('shift');

    // Cooldown timers
    if (this.overspeedCooldown > 0) this.overspeedCooldown -= dt;
    if (this.redLightCooldown > 0) this.redLightCooldown -= dt;
    if (this.solidHitCooldown > 0) this.solidHitCooldown -= dt;

    // 6. Update Player Driving OR Entering-Bus Anim OR Live Ride OR Walking
    if (this.enteringBusAnim?.active) {
      this.busSpeedMs = 0;
      this.updateEnteringBusAnimation(dt);
    } else if (this.activeRide) {
      this.busSpeedMs *= Math.max(0, 1 - dt * 3.5);
      this.updateActiveRide(dt);
    } else if (this.started && this.playerMode === 'driving') {
      this.updateBusPhysics(dt, throttle, brake, steerL, steerR, wState.rainIntensity);
    } else if (this.started && this.playerMode === 'walking') {
      // Gently decelerate bus when parked
      this.busSpeedMs *= Math.max(0, 1 - dt * 3.5);
      this.updateWalking(dt, throttle, brake, steerL, steerR, isRunning);
    } else {
      // Live scenic attract view on title screen
      this.busSpeedMs = 0;
    }

    // 7. Animate bus doors
    const targetDoor = this.doorsOpen ? 1 : 0;
    this.doorProgress = THREE.MathUtils.damp(this.doorProgress, targetDoor, 5.5, dt);

    // 8. Update Bus 3D Rig Visuals
    const speedKmh = this.busSpeedMs * 3.6;
    const blinkOn = Math.floor(this.simTimeSec * 2.2) % 2 === 0;
    this.bus.root.position.set(this.busX, this.busY, this.busZ);
    this.bus.root.rotation.y = this.busYaw;
    this.bus.updateVisuals({
      wheelSpinRad: this.wheelSpinRad,
      steerAngleRad: this.steerAngle * 0.44,
      speedKmh,
      rpm: this.rpm,
      braking: this.lastBraking || this.handbrake,
      doorProgress: this.doorProgress,
      wiperPhase: this.wiperPhase,
      indicator: this.indicator,
      blinkOn,
      pitchRad: this.suspPitch,
      rollRad: this.suspRoll,
      interiorLit: wState.isNight || wState.rainIntensity > 0.3,
    });

    // 9. Update Traffic AI (Indian LHT) & Check Fair Collision Responsibility
    const trafficRes = this.traffic.update(
      dt,
      this.simTimeSec,
      {
        x: this.busX,
        z: this.busZ,
        yaw: this.busYaw,
        speedMs: this.busSpeedMs,
        halfX: this.bus.colliderHalfX,
        halfZ: this.bus.colliderHalfZ,
      },
      wState.isNight
    );
    if (trafficRes.collision && this.started) {
      const col = trafficRes.collision;
      this.audio.playCollision(Math.min(1, col.impactSpeed / 14));
      if (col.playerResponsible) {
        const fine = 350;
        this.applyFine(fine, col.reason);
        this.saveData.busHealth = Math.max(15, this.saveData.busHealth - 6);
        this.busSpeedMs *= -0.18;
      } else {
        // FAIRNESS RULE: Player NOT fined when another vehicle hits the bus!
        this.pushToast('No Fault Collision', col.reason, 'safe');
      }
    }

    // 10. Update Passenger Boarding & Fare Payouts
    _localOffset.copy(this.bus.doorWorldOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
    _doorWorld.set(this.busX + _localOffset.x, this.busY, this.busZ + _localOffset.z);
    const paxRes = this.passengers.update(dt, {
      x: this.busX,
      z: this.busZ,
      yaw: this.busYaw,
      speedKmh,
      doorsOpen: this.doorsOpen,
      doorWorldPos: _doorWorld,
    });
    if (paxRes.fareEarned > 0) {
      this.saveData.money += paxRes.fareEarned;
      this.saveData.totalFaresEarned += paxRes.fareEarned;
      this.saveData.passengersServed += paxRes.boarded;
      this.audio.playFareChime();
      const parts: string[] = [];
      if (paxRes.boarded > 0) parts.push(`${paxRes.boarded} boarded`);
      if (paxRes.alighted > 0) parts.push(`${paxRes.alighted} arrived`);
      this.pushToast(
        paxRes.stopName || 'Bus Stop',
        `${parts.join(', ')} · +₹${paxRes.fareEarned}`,
        'reward'
      );
      persistSaveData(this.saveData);
    }

    // 11. Traffic Rules Checking (Red Light, Wrong Side, Overspeeding)
    if (this.started && this.playerMode === 'driving') {
      this.checkTrafficRules(dt, sigNS, sigEW, speedKmh);
    }

    // 12. Update Camera smoothly
    this.updateCamera(dt, speedKmh);

    // 13. Update Audio Engine
    this.audio.update(dt, {
      engineOn: this.engineOn,
      rpm: this.rpm,
      throttle,
      hornActive: this.started && hornActive && this.playerMode === 'driving',
      rainIntensity: wState.rainIntensity,
      isDaytime: wState.isDaytime,
      inGarage: this.inGarage,
      indicatorActive: this.indicator !== 'off',
      timeSec: this.simTimeSec,
    });

    // Expire old notification toasts
    const tNow = performance.now();
    if (this.toasts.length > 0) {
      this.toasts = this.toasts.filter((t) => t.expiresAt > tNow);
    }
  }

  private updateBusPhysics(
    dt: number,
    throttle: number,
    brake: number,
    steerL: number,
    steerR: number,
    rainIntensity: number
  ): void {
    // Steering input (Buttons OR Virtual Wheel OR Tilt Sensor)
    let targetSteer = 0;
    if (this.saveData.settings.controlMode === 'tilt' && this.tiltListenerActive) {
      const adjusted = this.tiltGammaDeg - this.saveData.settings.tiltOffsetDeg;
      targetSteer = THREE.MathUtils.clamp(
        (-adjusted / 28) * this.saveData.settings.tiltSensitivity,
        -1,
        1
      );
    } else if (this.touchInput.useDirectSteer && Math.abs(this.touchInput.wheelSteer) > 0.01) {
      targetSteer = -this.touchInput.wheelSteer;
    } else {
      targetSteer = steerL - steerR;
    }
    // Positive steerAngle turns LEFT (+yaw)
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 6.2, dt);

    // Heavy Kerala bus drivetrain: engine MUST be ON and have fuel!
    const gearSpec = GEAR_RATIOS[this.gear] || GEAR_RATIOS['1'];
    const canDrive = this.engineOn && this.saveData.busFuel > 0.1;
    const gripFactor = rainIntensity > 0.35 ? 0.78 : 1.0;

    let accel = 0;
    this.lastBraking = false;

    if (brake > 0) {
      this.lastBraking = true;
      if (this.busSpeedMs > 0.25) {
        // Braking while moving forward
        this.brakeHoldAtStopSec = 0;
        const brakeStrength = 8.4 * gripFactor * brake;
        accel = -brakeStrength;
        if (this.busSpeedMs > 3 && Math.random() < dt * 1.2) {
          this.audio.playAirBrake();
        }
      } else if (canDrive && !this.handbrake) {
        // Full automatic: holding Brake while stopped automatically shifts to Reverse
        this.brakeHoldAtStopSec += dt;
        if (this.brakeHoldAtStopSec >= 0.25) {
          if (this.gear !== 'R') {
            this.gear = 'R';
            this.audio.playGearShift();
          }
          const revMaxMs = GEAR_RATIOS['R'].maxKmh / 3.6;
          if (this.busSpeedMs > -revMaxMs) {
            accel = -GEAR_RATIOS['R'].accelForce * brake * 0.85;
          }
        } else {
          this.busSpeedMs = 0;
        }
      } else {
        this.busSpeedMs = 0;
      }
    } else if (this.handbrake) {
      this.lastBraking = true;
      this.brakeHoldAtStopSec = 0;
      if (Math.abs(this.busSpeedMs) < 0.25) {
        this.busSpeedMs = 0;
      } else {
        accel = -Math.sign(this.busSpeedMs) * 10.5;
      }
    } else if (canDrive && throttle > 0) {
      this.brakeHoldAtStopSec = 0;
      // Full automatic: pressing Gas seamlessly shifts out of Reverse/Neutral into Drive
      if (this.busSpeedMs < -0.25) {
        this.lastBraking = true;
        accel = 8.4 * gripFactor * throttle;
      } else {
        if (this.gear === 'R' || this.gear === 'N') {
          this.gear = '1';
          this.gearCooldownSec = 0.25;
          this.audio.playGearShift();
        }
        const activeSpec = GEAR_RATIOS[this.gear] || GEAR_RATIOS['1'];
        const targetMaxMs = activeSpec.maxKmh / 3.6;
        const curForward = this.busSpeedMs;
        if (curForward < targetMaxMs) {
          // Heavier, realistic diesel bus curve
          const speedDropoff = 1 - Math.pow(Math.max(0, curForward) / (targetMaxMs + 4), 1.4);
          accel = activeSpec.accelForce * throttle * (0.45 + 0.55 * speedDropoff);
        }
      }
      // Consume fuel realistically
      this.saveData.busFuel = Math.max(0, this.saveData.busFuel - dt * (0.14 + throttle * 0.22));
      if (this.saveData.busFuel <= 0.05) {
        this.engineOn = false;
        this.pushToast('Out of Diesel', 'Drive into Bharat Fuels or Pamba Highway Fuels to refuel.', 'warning');
      }
    } else {
      this.brakeHoldAtStopSec = 0;
      // Natural aerodynamic & heavy rolling resistance
      accel = -this.busSpeedMs * 0.42;
      if (Math.abs(this.busSpeedMs) < 0.08) {
        this.busSpeedMs = 0;
        if (this.gear === 'R') this.gear = '1';
      }
    }

    const prevSpeed = this.busSpeedMs;
    this.busSpeedMs = THREE.MathUtils.clamp(this.busSpeedMs + accel * dt, -6.5, 27);

    // Automatic transmission: smoothly shift forward gears 1..5 in Drive mode
    this.gearCooldownSec = Math.max(0, this.gearCooldownSec - dt);
    if (canDrive && this.gear !== 'R' && this.gear !== 'N' && this.gearCooldownSec <= 0) {
      const fwdKmh = Math.max(0, this.busSpeedMs * 3.6);
      let nextGear = this.gear;
      if (this.gear === '1' && fwdKmh > 16) nextGear = '2';
      else if (this.gear === '2' && fwdKmh > 31) nextGear = '3';
      else if (this.gear === '2' && fwdKmh < 11) nextGear = '1';
      else if (this.gear === '3' && fwdKmh > 48) nextGear = '4';
      else if (this.gear === '3' && fwdKmh < 25) nextGear = '2';
      else if (this.gear === '4' && fwdKmh > 67) nextGear = '5';
      else if (this.gear === '4' && fwdKmh < 41) nextGear = '3';
      else if (this.gear === '5' && fwdKmh < 59) nextGear = '4';

      if (nextGear !== this.gear) {
        this.gear = nextGear;
        this.gearCooldownSec = 0.55;
        this.audio.playGearShift();
      }
    }

    // RPM & Engine Temp simulation
    if (this.engineOn) {
      const absKmh = Math.abs(this.busSpeedMs * 3.6);
      const maxG = Math.max(18, gearSpec.maxKmh);
      const targetRpm = THREE.MathUtils.clamp(0.18 + (absKmh / maxG) * 0.72 + throttle * 0.14, 0.16, 1.0);
      this.rpm = THREE.MathUtils.damp(this.rpm, targetRpm, 7.0, dt);
      const targetTemp = 82 + throttle * 11 + (absKmh > 65 ? 5 : 0);
      this.engineTemp = THREE.MathUtils.damp(this.engineTemp, targetTemp, 0.12, dt);
    } else {
      this.rpm = THREE.MathUtils.damp(this.rpm, 0, 5.0, dt);
      this.engineTemp = THREE.MathUtils.damp(this.engineTemp, 68, 0.06, dt);
    }

    // Authentic long-wheelbase bus turning radius
    if (Math.abs(this.busSpeedMs) > 0.08) {
      const turnRate = 0.68 * Math.min(1, Math.abs(this.busSpeedMs) / 4.2) * (1 - Math.abs(this.busSpeedMs) / 48);
      this.busYaw += this.steerAngle * turnRate * Math.sign(this.busSpeedMs) * dt;
    }

    // Move along bus forward direction (-Z in local space!)
    this.prevBusX = this.busX;
    this.prevBusZ = this.busZ;
    const fwdX = -Math.sin(this.busYaw);
    const fwdZ = -Math.cos(this.busYaw);
    const nextX = this.busX + fwdX * this.busSpeedMs * dt;
    const nextZ = this.busZ + fwdZ * this.busSpeedMs * dt;

    // World boundary guard (expanded for huge Airport, Pala Village, Mud Trails & Sabarimala Churam)
    const maxBound = 515;
    this.busX = THREE.MathUtils.clamp(nextX, -maxBound, maxBound);
    this.busZ = THREE.MathUtils.clamp(nextZ, -maxBound, maxBound);

    // Solid environment collisions (houses, trees, bus shelters, rocks, bridge rails, pumps)
    // Sample front & rear circle probes so long bus never clips corners into buildings!
    for (const probeOff of [-this.bus.colliderHalfZ * 0.58, 0, this.bus.colliderHalfZ * 0.58]) {
      const px = this.busX + fwdX * probeOff;
      const pz = this.busZ + fwdZ * probeOff;
      const hit = testCircleVsColliders(px, pz, this.bus.colliderHalfX * 0.96, this.world.colliders);
      if (hit) {
        this.busX += hit.pushX;
        this.busZ += hit.pushZ;
        if (Math.abs(this.busSpeedMs) > 1.8 && this.solidHitCooldown <= 0) {
          this.solidHitCooldown = 0.9;
          this.audio.playCollision(Math.min(1, Math.abs(this.busSpeedMs) / 14));
          this.saveData.busHealth = Math.max(15, this.saveData.busHealth - 2);
          this.pushToast('Obstacle Impact', `Hit ${hit.hit.kind}. Steer clear.`, 'warning');
        }
        this.busSpeedMs *= 0.28;
      }
    }

    // Smooth elevation following roads, arched bridges & Sabarimala Churam slopes
    const surfY = roadSurfaceHeightAt(this.busX, this.busZ);
    const frontY = roadSurfaceHeightAt(this.busX + fwdX * 3.8, this.busZ + fwdZ * 3.8);
    const rearY = roadSurfaceHeightAt(this.busX - fwdX * 3.8, this.busZ - fwdZ * 3.8);
    const slopeAngle = Math.atan2(frontY - rearY, 7.6);
    this.busY = THREE.MathUtils.damp(this.busY, surfY, 12, dt);

    // Subtle realistic gravity effect on steep Churam mountain slopes
    if (Math.abs(slopeAngle) > 0.015 && Math.abs(this.busSpeedMs) > 0.1 && !this.handbrake) {
      this.busSpeedMs = THREE.MathUtils.clamp(
        this.busSpeedMs - Math.sin(slopeAngle) * 2.1 * dt,
        -6.5,
        27
      );
    }

    // Odometer tracking
    this.saveData.distanceKm += Math.abs(this.busSpeedMs * dt) / 1000;

    // Wheel spin & suspension + terrain slope pitch/roll + subtle dirt-road rumble
    this.onDirtRoad = isOnDirtRoad(this.busX, this.busZ);
    const dirtBounce =
      this.onDirtRoad && Math.abs(this.busSpeedMs) > 1.0
        ? Math.sin(this.simTimeSec * 16) * Math.min(0.022, Math.abs(this.busSpeedMs) * 0.0022)
        : 0;
    const dirtRoll =
      this.onDirtRoad && Math.abs(this.busSpeedMs) > 1.0
        ? Math.cos(this.simTimeSec * 12) * Math.min(0.018, Math.abs(this.busSpeedMs) * 0.0018)
        : 0;
    this.wheelSpinRad += (this.busSpeedMs * dt) / 0.52;
    const longAccel = (this.busSpeedMs - prevSpeed) / dt;
    const accelPitch = THREE.MathUtils.clamp(longAccel * 0.012, -0.055, 0.055);
    const targetPitch = THREE.MathUtils.clamp(slopeAngle + accelPitch + dirtBounce, -0.26, 0.26);
    this.suspPitch = THREE.MathUtils.damp(this.suspPitch, targetPitch, 6.5, dt);
    const latRoll = this.steerAngle * Math.min(1, Math.abs(this.busSpeedMs) / 14) * 0.045;
    this.suspRoll = THREE.MathUtils.damp(this.suspRoll, -latRoll + dirtRoll, 6.0, dt);
  }

  private updateWalking(
    dt: number,
    forward: number,
    backward: number,
    turnL: number,
    turnR: number,
    running: boolean
  ): void {
    const moveFwd = forward - backward;
    const turn = turnL - turnR;
    this.charYaw += turn * 2.5 * dt;

    const canSprint = running && this.stamina > 2;
    const speed = canSprint ? 7.8 : 3.5;
    let movedDist = 0;
    if (Math.abs(moveFwd) > 0.05) {
      const dx = -Math.sin(this.charYaw) * moveFwd * speed * dt;
      const dz = -Math.cos(this.charYaw) * moveFwd * speed * dt;
      let nx = THREE.MathUtils.clamp(this.charX + dx, -505, 505);
      let nz = THREE.MathUtils.clamp(this.charZ + dz, -505, 505);

      // Collide against solid building walls (open shop doorways remain walkable!)
      const wallHit = testCircleVsColliders(nx, nz, 0.42, this.world.colliders);
      if (wallHit) {
        nx += wallHit.pushX;
        nz += wallHit.pushZ;
      }

      // Prevent walking through bus chassis
      const bdx = nx - this.busX;
      const bdz = nz - this.busZ;
      const cos = Math.cos(-this.busYaw);
      const sin = Math.sin(-this.busYaw);
      const blx = bdx * cos - bdz * sin;
      const blz = bdx * sin + bdz * cos;
      if (Math.abs(blx) < 1.55 && Math.abs(blz) < 5.55) {
        nx = this.charX;
        nz = this.charZ;
      }

      movedDist = Math.hypot(nx - this.charX, nz - this.charZ);
      this.charX = nx;
      this.charZ = nz;

      if (canSprint) {
        this.stamina = Math.max(0, this.stamina - dt * 5.5);
      } else {
        this.stamina = Math.min(100, this.stamina + dt * 5.0);
      }
      this.audio.playFootstep(canSprint);
    } else {
      this.stamina = Math.min(100, this.stamina + dt * 10);
    }

    const gy = groundHeightAt(this.charX, this.charZ);
    this.playerChar.root.position.set(this.charX, gy, this.charZ);
    this.playerChar.root.rotation.y = this.charYaw;
    this.playerChar.animate(movedDist / Math.max(0.01, dt), running, dt);

    // Check if inside an enterable shop or near its counter
    this.nearShopCounter = null;
    this.insideShopName = null;
    for (const shop of SHOPS) {
      const distToShop = Math.hypot(this.charX - shop.x, this.charZ - shop.z);
      if (distToShop < Math.max(shop.width, shop.depth) * 0.6) {
        this.insideShopName = shop.name;
      }
      const distCounter = Math.hypot(this.charX - shop.counterPos.x, this.charZ - shop.counterPos.z);
      if (distCounter < 3.4) {
        this.nearShopCounter = shop;
      }
    }
  }

  private checkTrafficRules(
    dt: number,
    sigNS: 'green' | 'amber' | 'red',
    sigEW: 'green' | 'amber' | 'red',
    speedKmh: number
  ): void {
    // 1. Overspeeding in town core (> 60 km/h)
    const inTown = Math.abs(this.busX) < 62 && Math.abs(this.busZ) < 62;
    this.overspeedWarning = inTown && speedKmh > 58;
    if (inTown && speedKmh > 66 && this.overspeedCooldown <= 0) {
      this.overspeedCooldown = 14;
      this.applyFine(500, 'Overspeeding in town zone (> 60 km/h)');
    }

    // 2. Wrong-side driving check (Indian LEFT-HAND TRAFFIC)
    const road = getRoadInfo(this.busX, this.busZ);
    const isWrong = Math.abs(speedKmh) > 9 && road.onRoad && road.wrongSideForYaw(this.busYaw);
    this.wrongSideWarning = isWrong;
    if (isWrong) {
      this.wrongSideTimer += dt;
      if (this.wrongSideTimer > 4.0) {
        this.wrongSideTimer = 0;
        this.applyFine(400, 'Wrong-side driving (keep LEFT in India)');
      }
    } else {
      this.wrongSideTimer = Math.max(0, this.wrongSideTimer - dt * 1.5);
    }

    // 3. Red-light violation at Kochi Junction stop lines
    const fwdZ = -Math.cos(this.busYaw);
    const fwdX = -Math.sin(this.busYaw);
    this.redLightWarning = false;
    if (Math.abs(this.busX) < 8 && Math.abs(this.busZ) < 18) {
      if (sigNS === 'red' && fwdZ < -0.5 && this.prevBusZ > 10.6 && this.busZ <= 10.6) {
        this.redLightWarning = true;
        if (this.redLightCooldown <= 0) {
          this.redLightCooldown = 10;
          this.applyFine(1000, 'Red-light signal violation (Kochi Junction)');
        }
      }
      if (sigNS === 'red' && fwdZ > 0.5 && this.prevBusZ < -10.6 && this.busZ >= -10.6) {
        this.redLightWarning = true;
        if (this.redLightCooldown <= 0) {
          this.redLightCooldown = 10;
          this.applyFine(1000, 'Red-light signal violation (Kochi Junction)');
        }
      }
    }
    if (Math.abs(this.busZ) < 6.5 && Math.abs(this.busX) < 18) {
      if (sigEW === 'red' && fwdX > 0.5 && this.prevBusX < -11.4 && this.busX >= -11.4) {
        this.redLightWarning = true;
        if (this.redLightCooldown <= 0) {
          this.redLightCooldown = 10;
          this.applyFine(1000, 'Red-light signal violation (Kochi Junction)');
        }
      }
      if (sigEW === 'red' && fwdX < -0.5 && this.prevBusX > 11.4 && this.busX <= 11.4) {
        this.redLightWarning = true;
        if (this.redLightCooldown <= 0) {
          this.redLightCooldown = 10;
          this.applyFine(1000, 'Red-light signal violation (Kochi Junction)');
        }
      }
    }
  }

  private applyFine(amount: number, reason: string): void {
    this.saveData.money = Math.max(0, this.saveData.money - amount);
    this.saveData.totalFinesPaid += amount;
    const record: ViolationRecord = {
      id: `v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      reason,
      fine: amount,
      timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      playerResponsible: true,
    };
    this.saveData.violations.unshift(record);
    if (this.saveData.violations.length > 50) this.saveData.violations.pop();
    this.audio.playFineBuzzer();
    this.pushToast(`Traffic Fine −₹${amount}`, reason, 'fine');
    persistSaveData(this.saveData);
  }

  private updateCamera(dt: number, speedKmh: number): void {
    // Dynamic subtle FOV speed cue (update projection matrix ONLY when delta is meaningful!)
    const targetFov = this.playerMode === 'driving' ? 56 + Math.min(9, Math.abs(speedKmh) * 0.1) : 60;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4, dt);
    if (Math.abs(this.camera.fov - this.lastFov) > 0.08) {
      this.lastFov = this.camera.fov;
      this.camera.updateProjectionMatrix();
    }

    if (!this.started) {
      // Hero scenic cinematic shot on title screen showing Kerala bus, road & palms!
      const orbit = Math.sin(this.simTimeSec * 0.22) * 0.35;
      _camPos.set(
        this.busX - 9.5 + orbit * 4,
        this.busY + 4.4,
        this.busZ - 11.5
      );
      _camTarget.set(this.busX, this.busY + 2.0, this.busZ + 1.2);
      this.currentCamPos.lerp(_camPos, Math.min(1, dt * 3));
      this.currentCamLook.lerp(_camTarget, Math.min(1, dt * 3));
      this.camera.position.copy(this.currentCamPos);
      this.camera.lookAt(this.currentCamLook);
      return;
    }

    if (this.enteringBusAnim?.active) {
      const anim = this.enteringBusAnim;
      const t = Math.min(1, anim.elapsed / anim.duration);
      const ease = t * t * (3 - 2 * t);
      _localOffset.copy(this.bus.driverEyeOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      const eyeX = this.busX + _localOffset.x;
      const eyeY = this.busY + _localOffset.y;
      const eyeZ = this.busZ + _localOffset.z;

      const sideOutX = Math.cos(this.busYaw);
      const sideOutZ = -Math.sin(this.busYaw);
      const startCamX = anim.doorX - sideOutX * 4.8;
      const startCamY = anim.doorY + 2.55;
      const startCamZ = anim.doorZ - sideOutZ * 4.8;

      _camPos.set(
        THREE.MathUtils.lerp(startCamX, eyeX, ease),
        THREE.MathUtils.lerp(startCamY, eyeY, ease),
        THREE.MathUtils.lerp(startCamZ, eyeZ, ease)
      );
      _camTarget.set(
        THREE.MathUtils.lerp(anim.doorX, eyeX - Math.sin(this.busYaw) * 14, ease),
        THREE.MathUtils.lerp(anim.doorY + 1.5, eyeY - 0.45, ease),
        THREE.MathUtils.lerp(anim.doorZ, eyeZ - Math.cos(this.busYaw) * 14, ease)
      );
      this.currentCamPos.lerp(_camPos, Math.min(1, dt * 10));
      this.currentCamLook.lerp(_camTarget, Math.min(1, dt * 12));
      this.camera.position.copy(this.currentCamPos);
      this.camera.lookAt(this.currentCamLook);
      return;
    }

    if (this.activeRide) {
      const r = this.activeRide;
      const dist = r.mode === 'taxi' ? 8.8 : 7.4;
      const height = r.mode === 'taxi' ? 3.8 : 3.4;
      _camPos.set(
        r.x + Math.sin(r.yaw) * dist,
        r.y + height,
        r.z + Math.cos(r.yaw) * dist
      );
      _camTarget.set(
        r.x - Math.sin(r.yaw) * 6.0,
        r.y + 1.35,
        r.z - Math.cos(r.yaw) * 6.0
      );
      this.currentCamPos.lerp(_camPos, Math.min(1, dt * 6.5));
      this.currentCamLook.lerp(_camTarget, Math.min(1, dt * 8.0));
      this.camera.position.copy(this.currentCamPos);
      this.camera.lookAt(this.currentCamLook);
      return;
    }

    if (this.playerMode === 'walking') {
      const dist = 5.4;
      _camPos.set(
        this.charX + Math.sin(this.charYaw) * dist,
        groundHeightAt(this.charX, this.charZ) + 2.8,
        this.charZ + Math.cos(this.charYaw) * dist
      );
      _camTarget.set(
        this.charX - Math.sin(this.charYaw) * 2,
        groundHeightAt(this.charX, this.charZ) + 1.5,
        this.charZ - Math.cos(this.charYaw) * 2
      );
      this.currentCamPos.lerp(_camPos, Math.min(1, dt * 7.5));
      this.currentCamLook.lerp(_camTarget, Math.min(1, dt * 9));
      this.camera.position.copy(this.currentCamPos);
      this.camera.lookAt(this.currentCamLook);
      return;
    }

    const totalYaw = this.busYaw + (this.cameraMode === 'chase' ? this.chaseOrbitYaw : 0);
    const sinY = Math.sin(totalYaw);
    const cosY = Math.cos(totalYaw);

    if (this.cameraMode === 'chase') {
      const d = this.chaseOrbitDist;
      _camPos.set(
        this.busX + sinY * d,
        this.busY + this.bus.chaseOffset.y + 0.35,
        this.busZ + cosY * d
      );
      _camTarget.set(
        this.busX - Math.sin(this.busYaw) * 3.8,
        this.busY + 2.1,
        this.busZ - Math.cos(this.busYaw) * 3.8
      );
    } else if (this.cameraMode === 'driver') {
      _localOffset.copy(this.bus.driverEyeOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      _camPos.set(this.busX + _localOffset.x, this.busY + _localOffset.y, this.busZ + _localOffset.z);
      _camTarget.set(
        _camPos.x - Math.sin(this.busYaw) * 18,
        _camPos.y - 0.55,
        _camPos.z - Math.cos(this.busYaw) * 18
      );
    } else if (this.cameraMode === 'passenger') {
      _localOffset.set(-0.62, 2.15, 0.8).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      _camPos.set(this.busX + _localOffset.x, this.busY + _localOffset.y, this.busZ + _localOffset.z);
      _camTarget.set(
        _camPos.x - Math.sin(this.busYaw) * 14,
        _camPos.y - 0.2,
        _camPos.z - Math.cos(this.busYaw) * 14
      );
    } else if (this.cameraMode === 'side') {
      _localOffset.set(-8.6, 2.8, 0.6).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      _camPos.set(this.busX + _localOffset.x, this.busY + _localOffset.y, this.busZ + _localOffset.z);
      _camTarget.set(this.busX, this.busY + 1.8, this.busZ);
    } else if (this.cameraMode === 'front') {
      _localOffset.set(0, 2.4, -10.5).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      _camPos.set(this.busX + _localOffset.x, this.busY + _localOffset.y, this.busZ + _localOffset.z);
      _camTarget.set(this.busX, this.busY + 1.9, this.busZ);
    } else {
      // Rear camera
      _localOffset.set(0, 2.6, -5.2).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      _camPos.set(this.busX + _localOffset.x, this.busY + _localOffset.y, this.busZ + _localOffset.z);
      _camTarget.set(
        this.busX + Math.sin(this.busYaw) * 14,
        this.busY + 1.6,
        this.busZ + Math.cos(this.busYaw) * 14
      );
    }

    const dampK = this.cameraMode === 'driver' || this.cameraMode === 'passenger' ? 28 : 7.2;
    this.currentCamPos.lerp(_camPos, Math.min(1, dt * dampK));
    this.currentCamLook.lerp(_camTarget, Math.min(1, dt * (dampK + 2)));
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentCamLook);
  }

  // ---------- PUBLIC ACTIONS ----------
  public startGame(): void {
    this.audio.unlock();
    this.started = true;
    this.paused = false;
    this.inGarage = false;
    this.engineOn = true;
    this.audio.playEngineStart();
    this.pushToast('Engine Started', 'Stay in the LEFT lane. Press C to switch camera.', 'info');
    this.emitHud();
  }

  public toggleEngine(): void {
    this.audio.unlock();
    if (!this.engineOn && this.saveData.busFuel <= 0.1) {
      this.pushToast('No Diesel', 'Drive into Bharat Fuels or Pamba Highway Fuels to refuel.', 'warning');
      return;
    }
    this.engineOn = !this.engineOn;
    if (this.engineOn) {
      this.audio.playEngineStart();
      this.pushToast('Engine On', 'Ready to drive.', 'safe');
    } else {
      this.pushToast('Engine Off', 'Ignition switched off.', 'info');
    }
    this.emitHud();
  }

  public shiftGear(delta: 1 | -1): void {
    // Cycle cleanly between R <-> N <-> D (auto forward gears 1..5)
    const currentMode = this.gear === 'R' ? 'R' : this.gear === 'N' ? 'N' : 'D';
    const modes: Array<'R' | 'N' | 'D'> = ['R', 'N', 'D'];
    const idx = modes.indexOf(currentMode);
    const nextIdx = THREE.MathUtils.clamp(idx + delta, 0, modes.length - 1);
    if (nextIdx !== idx) {
      this.setGear(modes[nextIdx]);
    }
  }

  public setGear(g: string): void {
    const next = g === 'D' ? '1' : g;
    if (GEAR_ORDER.includes(next)) {
      this.gear = next;
      this.gearCooldownSec = 0.25;
      this.audio.playGearShift();
      this.emitHud();
    }
  }

  public toggleRun(): void {
    this.touchInput.run = !this.touchInput.run;
    this.emitHud();
  }

  public toggleHandbrake(): void {
    this.handbrake = !this.handbrake;
    this.audio.playAirBrake();
    this.emitHud();
  }

  public toggleDoors(): void {
    if (Math.abs(this.busSpeedMs * 3.6) > 8) {
      this.pushToast('Slow Down', 'Stop the bus before opening doors.', 'warning');
      return;
    }
    this.doorsOpen = !this.doorsOpen;
    this.audio.playDoorSound(this.doorsOpen);
    this.emitHud();
  }

  public cycleHeadlights(): void {
    this.headlights = this.headlights === 'off' ? 'low' : this.headlights === 'low' ? 'high' : 'off';
    this.bus.setHeadlights(this.headlights);
    this.emitHud();
  }

  public setIndicator(mode: 'off' | 'left' | 'right' | 'hazard'): void {
    this.indicator = mode;
    this.emitHud();
  }

  public toggleWipers(): void {
    this.wipersOn = !this.wipersOn;
    this.emitHud();
  }

  public cycleCamera(): void {
    const modes: CameraMode[] = ['chase', 'driver', 'passenger', 'side', 'front', 'rear'];
    const next = modes[(modes.indexOf(this.cameraMode) + 1) % modes.length];
    this.cameraMode = next;
    if (next === 'chase') this.chaseOrbitYaw = 0;
    this.emitHud();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    if (mode === 'chase') this.chaseOrbitYaw = 0;
    this.emitHud();
  }

  public toggleEnterExitBus(): void {
    if (this.enteringBusAnim?.active || this.activeRide) return;
    if (this.playerMode === 'driving') {
      if (Math.abs(this.busSpeedMs * 3.6) > 5) {
        this.pushToast('Stop First', 'Bring the bus to a halt before exiting.', 'warning');
        return;
      }
      this.doorsOpen = true;
      this.handbrake = true;
      this.playerMode = 'walking';
      _localOffset.copy(this.bus.doorWorldOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      this.charX = this.busX + _localOffset.x;
      this.charZ = this.busZ + _localOffset.z;
      this.charYaw = this.busYaw - Math.PI / 2;
      this.playerChar.root.position.set(this.charX, groundHeightAt(this.charX, this.charZ), this.charZ);
      this.playerChar.root.rotation.y = this.charYaw;
      this.playerChar.root.visible = true;
      this.pushToast('Walking Mode', 'Use Map/Taxi (₹5 Taxi or ₹3 Auto) to go anywhere, or press F to enter.', 'info');
    } else {
      const dist = Math.hypot(this.charX - this.busX, this.charZ - this.busZ);
      if (dist > 9.5) {
        this.pushToast('Too Far', 'Walk closer to the bus door — or call a ₹5 Taxi from the Map!', 'warning');
        return;
      }
      // Smooth entering-bus animation: open door -> walk to door -> step up into cabin!
      if (!this.doorsOpen) {
        this.doorsOpen = true;
        this.audio.playDoorSound(true);
      }
      this.touchInput.run = false;
      _localOffset.copy(this.bus.doorWorldOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
      const doorX = this.busX + _localOffset.x;
      const doorZ = this.busZ + _localOffset.z;
      const doorY = groundHeightAt(doorX, doorZ);
      const cabinX = this.busX + _localOffset.x * 0.25;
      const cabinZ = this.busZ + _localOffset.z * 0.25;
      const cabinY = this.busY + 1.05;
      this.enteringBusAnim = {
        active: true,
        elapsed: 0,
        duration: 1.25,
        startX: this.charX,
        startY: groundHeightAt(this.charX, this.charZ),
        startZ: this.charZ,
        startYaw: this.charYaw,
        doorX,
        doorY,
        doorZ,
        cabinX,
        cabinY,
        cabinZ,
      };
      this.playerChar.root.visible = true;
    }
    this.emitHud();
  }

  private updateEnteringBusAnimation(dt: number): void {
    const anim = this.enteringBusAnim;
    if (!anim) return;
    anim.elapsed += dt;
    const t = Math.min(1, anim.elapsed / anim.duration);

    if (t < 0.62) {
      // Phase 1: walk briskly straight up to the open bus doorway
      const p = t / 0.62;
      const cx = THREE.MathUtils.lerp(anim.startX, anim.doorX, p);
      const cz = THREE.MathUtils.lerp(anim.startZ, anim.doorZ, p);
      const cy = THREE.MathUtils.lerp(anim.startY, anim.doorY, p);
      this.playerChar.root.position.set(cx, cy, cz);
      const dx = anim.doorX - anim.startX;
      const dz = anim.doorZ - anim.startZ;
      if (Math.hypot(dx, dz) > 0.15) {
        this.playerChar.root.rotation.y = Math.atan2(-dx, -dz);
      }
      this.playerChar.animate(4.2, false, dt);
      this.audio.playFootstep(false);
    } else if (t < 0.96) {
      // Phase 2: step up onto the bus stairs and into the cabin!
      const p = (t - 0.62) / 0.34;
      const cx = THREE.MathUtils.lerp(anim.doorX, anim.cabinX, p);
      const cz = THREE.MathUtils.lerp(anim.doorZ, anim.cabinZ, p);
      const cy = THREE.MathUtils.lerp(anim.doorY, anim.cabinY, p) + Math.sin(p * Math.PI) * 0.12;
      this.playerChar.root.position.set(cx, cy, cz);
      this.playerChar.root.rotation.y = Math.atan2(
        -(anim.cabinX - anim.doorX),
        -(anim.cabinZ - anim.doorZ)
      );
      this.playerChar.animate(2.6, false, dt);
    }

    if (t >= 1) {
      this.enteringBusAnim = null;
      this.playerMode = 'driving';
      this.playerChar.root.visible = false;
      this.doorsOpen = false;
      this.audio.playDoorSound(false);
      this.cameraMode = 'driver';
      this.pushToast('Driver Seat', 'Boarded bus. Ready to drive!', 'safe');
      this.emitHud();
    }
  }

  public startMapRide(
    destX: number,
    destZ: number,
    destinationName: string,
    mode: 'taxi' | 'auto'
  ): boolean {
    if (this.enteringBusAnim?.active) return false;
    const cost = mode === 'taxi' ? 5 : 3;
    if (this.saveData.money < cost) {
      this.pushToast('Insufficient Funds', `Need ₹${cost} for ${mode === 'taxi' ? 'Taxi' : 'Map Ride'}.`, 'warning');
      return false;
    }

    const clampedX = THREE.MathUtils.clamp(destX, -490, 490);
    const clampedZ = THREE.MathUtils.clamp(destZ, -490, 490);
    const startX = this.playerMode === 'driving' ? this.busX : this.charX;
    const startZ = this.playerMode === 'driving' ? this.busZ : this.charZ;
    if (Math.hypot(clampedX - startX, clampedZ - startZ) < 12) {
      this.pushToast('Already Here', 'Pick a farther destination on the map.', 'info');
      return false;
    }

    // If driving, neatly step out of the bus first so it stays parked safely
    if (this.playerMode === 'driving') {
      this.handbrake = true;
      this.doorsOpen = false;
      this.busSpeedMs = 0;
      this.playerMode = 'walking';
    }

    this.saveData.money -= cost;
    this.audio.playFareChime();
    persistSaveData(this.saveData);

    const points = buildRoadRoute(startX, startZ, clampedX, clampedZ);
    const segLengths: number[] = [];
    let totalLength = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const len = Math.hypot(
        points[i + 1].x - points[i].x,
        points[i + 1].z - points[i].z
      );
      segLengths.push(len);
      totalLength += len;
    }
    const p0 = points[0];
    const p1 = points[Math.min(1, points.length - 1)];
    const initYaw = Math.atan2(-(p1.x - p0.x), -(p1.z - p0.z));

    this.activeRide = {
      mode,
      cost,
      destinationName,
      points,
      segLengths,
      totalLength: Math.max(1, totalLength),
      traveled: 0,
      speedMs: mode === 'taxi' ? 28 : 20, // fast & fun scenic ride!
      x: p0.x,
      y: p0.y,
      z: p0.z,
      yaw: initYaw,
      pitch: 0,
    };
    this.playerChar.root.visible = false;
    this.rideVehicle.setMode(mode);
    this.rideVehicle.root.position.set(p0.x, p0.y, p0.z);
    this.rideVehicle.root.rotation.order = 'YXZ';
    this.rideVehicle.root.rotation.set(0, initYaw, 0);
    this.rideVehicle.root.visible = true;
    this.pushToast(
      mode === 'taxi' ? 'Taxi Departed (−₹5)' : 'Auto Ride Departed (−₹3)',
      `Heading to ${destinationName}. Enjoy the Kerala view!`,
      'reward'
    );
    this.emitHud();
    return true;
  }

  private updateActiveRide(dt: number): void {
    const r = this.activeRide;
    if (!r) return;

    r.traveled = Math.min(r.totalLength, r.traveled + r.speedMs * dt);

    // Find current segment along polyline
    let acc = 0;
    let segIdx = 0;
    while (segIdx < r.segLengths.length - 1 && acc + r.segLengths[segIdx] < r.traveled) {
      acc += r.segLengths[segIdx];
      segIdx++;
    }
    const segLen = Math.max(0.01, r.segLengths[segIdx] || 1);
    const localT = THREE.MathUtils.clamp((r.traveled - acc) / segLen, 0, 1);
    const a = r.points[segIdx];
    const b = r.points[Math.min(r.points.length - 1, segIdx + 1)];

    r.x = a.x + (b.x - a.x) * localT;
    r.z = a.z + (b.z - a.z) * localT;
    r.y = roadSurfaceHeightAt(r.x, r.z);

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    if (Math.hypot(dx, dz) > 0.2) {
      const targetYaw = Math.atan2(-dx, -dz);
      let diff = targetYaw - r.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      r.yaw += diff * Math.min(1, dt * 8);
      r.pitch = THREE.MathUtils.damp(r.pitch, Math.atan2(b.y - a.y, segLen), 8, dt);
    }

    this.rideVehicle.root.position.set(r.x, r.y, r.z);
    this.rideVehicle.root.rotation.set(r.pitch, r.yaw, 0);
    this.rideVehicle.spinWheels((r.speedMs * dt) / (r.mode === 'taxi' ? 0.36 : 0.27));
    this.charX = r.x;
    this.charZ = r.z;

    if (r.traveled >= r.totalLength) {
      this.finishActiveRide();
    }
  }

  public skipRide(): void {
    if (!this.activeRide) return;
    this.finishActiveRide();
  }

  private finishActiveRide(): void {
    const r = this.activeRide;
    if (!r) return;
    const dest = r.points[r.points.length - 1];
    this.activeRide = null;
    this.rideVehicle.root.visible = false;
    this.charX = dest.x;
    this.charZ = dest.z;
    this.charYaw = r.yaw;
    this.playerMode = 'walking';
    this.playerChar.root.position.set(dest.x, groundHeightAt(dest.x, dest.z), dest.z);
    this.playerChar.root.rotation.y = this.charYaw;
    this.playerChar.root.visible = true;
    this.audio.playFareChime();
    this.pushToast('Arrived!', `Welcome to ${r.destinationName}. Use Map/Taxi anytime to return to your bus.`, 'safe');
    this.emitHud();
  }

  public returnToBus(): void {
    if (this.activeRide) {
      this.activeRide = null;
      this.rideVehicle.root.visible = false;
    }
    this.enteringBusAnim = null;
    _localOffset.copy(this.bus.doorWorldOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.busYaw);
    this.charX = this.busX + _localOffset.x;
    this.charZ = this.busZ + _localOffset.z;
    this.charYaw = this.busYaw - Math.PI / 2;
    this.playerMode = 'walking';
    this.playerChar.root.position.set(this.charX, groundHeightAt(this.charX, this.charZ), this.charZ);
    this.playerChar.root.rotation.y = this.charYaw;
    this.playerChar.root.visible = true;
    this.pushToast('Returned to Bus', 'Tap Enter Bus (F) to board!', 'info');
    this.emitHud();
  }

  public togglePause(): void {
    this.paused = !this.paused;
    this.emitHud();
  }

  public setGarageOpen(open: boolean): void {
    this.inGarage = open;
    if (open) {
      this.busSpeedMs = 0;
      this.handbrake = true;
    }
    this.emitHud();
  }

  public purchaseShopItem(item: ShopItem): boolean {
    if (this.saveData.money < item.price) {
      this.pushToast('Insufficient Funds', `Need ₹${item.price} to buy ${item.name}.`, 'warning');
      return false;
    }
    this.saveData.money -= item.price;
    if (item.effect === 'fuel') {
      this.saveData.busFuel = item.id === 'diesel_full' ? 100 : Math.min(100, this.saveData.busFuel + 25);
      this.pushToast('Refueled', `Diesel tank now at ${Math.round(this.saveData.busFuel)}%.`, 'reward');
    } else if (item.effect === 'repair') {
      this.saveData.busHealth = 100;
      this.engineTemp = 76;
      this.pushToast('Bus Serviced', 'Body repaired & engine cooled.', 'reward');
    } else if (item.effect === 'wash') {
      this.pushToast('Sparkling Clean', 'Foam wash complete!', 'reward');
    } else {
      this.stamina = 100;
      this.pushToast('Purchased', `Enjoy your ${item.name}! Energy restored.`, 'reward');
    }
    this.audio.playFareChime();
    persistSaveData(this.saveData);
    this.emitHud();
    return true;
  }

  public quickRefuel(full: boolean): boolean {
    const cost = full ? 580 : 220;
    if (this.saveData.money < cost) {
      this.pushToast('Insufficient Funds', `Need ₹${cost} to refuel.`, 'warning');
      return false;
    }
    this.saveData.money -= cost;
    this.saveData.busFuel = full ? 100 : Math.min(100, this.saveData.busFuel + 25);
    this.audio.playFareChime();
    this.pushToast(
      'Diesel Refilled',
      `Tank now at ${Math.round(this.saveData.busFuel)}% (-₹${cost}).`,
      'reward'
    );
    persistSaveData(this.saveData);
    this.emitHud();
    return true;
  }

  public applyCustomization(custom: BusCustomization): void {
    this.saveData.customization = { ...custom };
    this.bus.applyLivery(this.saveData.customization);
    persistSaveData(this.saveData);
    this.emitHud();
  }

  public updateSettings(patch: Partial<GameSettings>): void {
    this.saveData.settings = { ...this.saveData.settings, ...patch };
    if (patch.volume !== undefined) this.audio.setVolume(patch.volume);
    if (patch.weatherMode !== undefined) this.weather.setMode(patch.weatherMode);
    if (patch.trafficDensity !== undefined) this.traffic.rebuild(patch.trafficDensity);
    if (patch.graphicsQuality !== undefined) this.applyGraphicsQuality(patch.graphicsQuality);
    persistSaveData(this.saveData);
    this.emitHud();
  }

  private applyGraphicsQuality(q: GraphicsQuality): void {
    const isTouch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    const baseRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.75);
    if (q === 'low') {
      this.renderer.setPixelRatio(Math.min(0.85, baseRatio));
      this.sunLight.castShadow = false;
      this.renderer.shadowMap.enabled = false;
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(1.15, baseRatio));
      this.sunLight.castShadow = !this.isSoftwareGl && !isTouch;
      this.renderer.shadowMap.enabled = this.sunLight.castShadow;
    } else if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(isTouch ? 1.25 : 1.45, baseRatio));
      this.sunLight.castShadow = !this.isSoftwareGl && !isTouch;
      this.renderer.shadowMap.enabled = this.sunLight.castShadow;
    } else {
      this.renderer.setPixelRatio(baseRatio);
      this.sunLight.castShadow = !this.isSoftwareGl;
      this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    }
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.postPipeline?.setSize(w, h, this.renderer.getPixelRatio());
  }

  public async enableTiltControls(): Promise<boolean> {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      this.pushToast('Tilt Unavailable', 'Device orientation sensor not detected.', 'warning');
      return false;
    }
    const DevOrient = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DevOrient.requestPermission === 'function') {
      try {
        const res = await DevOrient.requestPermission();
        if (res !== 'granted') {
          this.pushToast('Permission Denied', 'Allow motion access to use tilt steering.', 'warning');
          return false;
        }
      } catch {
        return false;
      }
    }
    window.addEventListener('deviceorientation', this.boundOrientation);
    this.tiltListenerActive = true;
    this.updateSettings({ controlMode: 'tilt' });
    this.pushToast('Tilt Steering Enabled', 'Tilt phone left/right to steer.', 'safe');
    return true;
  }

  public calibrateTilt(): void {
    this.updateSettings({ tiltOffsetDeg: this.tiltGammaDeg });
    this.pushToast('Tilt Calibrated', 'Current angle saved as center.', 'info');
  }

  // ---------- BUS MOD MANAGER ----------
  public getModConfigs(): BusModConfig[] {
    return [...this.modConfigs];
  }

  public async importBusMod(
    config: BusModConfig,
    buffer: ArrayBuffer
  ): Promise<{ ok: boolean; error?: string; fittedConfig?: BusModConfig }> {
    try {
      const modGroup = await parseModArrayBuffer(buffer, config.fileFormat);
      const fittedConfig = computeAutoFitModConfig(config, modGroup);
      await saveModBinary(fittedConfig.id, buffer);
      const existingIdx = this.modConfigs.findIndex((m) => m.id === fittedConfig.id);
      if (existingIdx >= 0) this.modConfigs[existingIdx] = fittedConfig;
      else this.modConfigs.unshift(fittedConfig);
      persistModConfigs(this.modConfigs);

      // Immediately apply to bus & replace default body cleanly
      this.activeModConfig = fittedConfig;
      this.bus.setModModel(modGroup, fittedConfig);
      this.saveData.customization.selectedBusId = fittedConfig.id;
      persistSaveData(this.saveData);
      this.pushToast('Bus Mod Auto-Fitted', `${fittedConfig.name} scaled to realistic bus size.`, 'reward');
      this.emitHud();
      return { ok: true, fittedConfig };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : 'Failed to parse 3D model file.',
      };
    }
  }

  public async autoFitBusMod(modId: string): Promise<BusModConfig | null> {
    const cfg = this.modConfigs.find((m) => m.id === modId);
    if (!cfg) return null;
    const buffer = await loadModBinary(modId);
    if (!buffer) return null;
    try {
      const modGroup = await parseModArrayBuffer(buffer, cfg.fileFormat);
      const fitted = computeAutoFitModConfig(cfg, modGroup);
      const idx = this.modConfigs.findIndex((m) => m.id === modId);
      if (idx >= 0) this.modConfigs[idx] = fitted;
      persistModConfigs(this.modConfigs);
      if (this.activeModConfig?.id === modId) {
        this.activeModConfig = fitted;
        this.bus.setModModel(modGroup, fitted);
        this.emitHud();
      }
      return fitted;
    } catch {
      return null;
    }
  }

  public updateModConfig(config: BusModConfig): void {
    const idx = this.modConfigs.findIndex((m) => m.id === config.id);
    if (idx >= 0) {
      this.modConfigs[idx] = config;
      persistModConfigs(this.modConfigs);
    }
    if (this.activeModConfig?.id === config.id) {
      void this.activateBusSelection(config.id);
    }
  }

  public async deleteBusMod(modId: string): Promise<void> {
    this.modConfigs = this.modConfigs.filter((m) => m.id !== modId);
    persistModConfigs(this.modConfigs);
    await deleteModBinary(modId);
    if (this.saveData.customization.selectedBusId === modId) {
      await this.activateBusSelection('default_kerala');
    }
  }

  public async activateBusSelection(busId: string): Promise<void> {
    if (busId === 'default_kerala') {
      this.activeModConfig = null;
      this.bus.setModModel(null, null);
      this.saveData.customization.selectedBusId = 'default_kerala';
      persistSaveData(this.saveData);
      this.emitHud();
      return;
    }
    const cfg = this.modConfigs.find((m) => m.id === busId);
    if (!cfg) return;
    const buffer = await loadModBinary(busId);
    if (!buffer) {
      this.pushToast('Mod Missing', 'Re-import the model file from your device.', 'warning');
      return;
    }
    try {
      const modGroup = await parseModArrayBuffer(buffer, cfg.fileFormat);
      // Upgrade previously saved mods to v3 (180° front-forward orientation for standard glTF/GLB!)
      const effectiveCfg =
        cfg.autoFitted && cfg.autoFitVersion === 3
          ? cfg
          : computeAutoFitModConfig(cfg, modGroup);
      if (!cfg.autoFitted || cfg.autoFitVersion !== 3) {
        const idx = this.modConfigs.findIndex((m) => m.id === cfg.id);
        if (idx >= 0) this.modConfigs[idx] = effectiveCfg;
        persistModConfigs(this.modConfigs);
      }
      this.activeModConfig = effectiveCfg;
      this.bus.setModModel(modGroup, effectiveCfg);
      this.saveData.customization.selectedBusId = effectiveCfg.id;
      persistSaveData(this.saveData);
      this.emitHud();
    } catch {
      this.pushToast('Load Error', 'Could not instantiate saved bus mod.', 'warning');
    }
  }

  public teleportToBus(): void {
    this.busX = -3.8;
    this.busZ = 56;
    this.busY = 0;
    this.busYaw = 0;
    this.busSpeedMs = 0;
    this.gear = '1';
    this.playerMode = 'driving';
    this.playerChar.root.visible = false;
    this.pushToast('Bus Reset', 'Returned to Kochi Bus Terminal left lane.', 'info');
    this.emitHud();
  }

  public resetProgress(): void {
    this.saveData = clearSaveData();
    this.bus.applyLivery(this.saveData.customization);
    this.traffic.rebuild(this.saveData.settings.trafficDensity);
    this.weather.setMode(this.saveData.settings.weatherMode);
    this.teleportToBus();
    this.pushToast('Progress Reset', 'Save data cleared to defaults.', 'info');
  }

  public getSaveData(): SaveData {
    return this.saveData;
  }

  public pushToast(
    title: string,
    message: string,
    kind: NotificationToast['kind']
  ): void {
    const id = this.toastIdSeq++;
    this.toasts.unshift({ id, title, message, kind, expiresAt: performance.now() + 4200 });
    if (this.toasts.length > 4) this.toasts.pop();
  }

  private emitHud(): void {
    const nearest = this.passengers.getNearestStop(this.busX, this.busZ);
    const nearDoor =
      this.playerMode === 'walking' &&
      !this.activeRide &&
      !this.enteringBusAnim?.active &&
      Math.hypot(this.charX - this.busX, this.charZ - this.busZ) < 9.5;
    const rideSnapshot: RideState | null = this.activeRide
      ? {
          active: true,
          mode: this.activeRide.mode,
          cost: this.activeRide.cost,
          destinationName: this.activeRide.destinationName,
          progress: this.activeRide.traveled / this.activeRide.totalLength,
          etaSec: Math.max(
            0,
            Math.ceil((this.activeRide.totalLength - this.activeRide.traveled) / this.activeRide.speedMs)
          ),
        }
      : null;
    const sigNS = getSignalState(this.simTimeSec, 'ns');
    const sigEW = getSignalState(this.simTimeSec, 'ew');
    const facingNS = Math.abs(Math.cos(this.busYaw)) >= Math.abs(Math.sin(this.busYaw));
    const nearJunction = Math.hypot(this.busX, this.busZ) < 28;
    const activePhase = this.lastWeatherState;

    this.onHudUpdate({
      started: this.started,
      paused: this.paused,
      inGarage: this.inGarage,
      playerMode: this.playerMode,
      enteringBus: Boolean(this.enteringBusAnim?.active),
      rideState: rideSnapshot,
      engineOn: this.engineOn,
      speedKmh: Math.abs(this.busSpeedMs * 3.6),
      rpm: this.rpm,
      gear: this.gear,
      handbrake: this.handbrake,
      doorsOpen: this.doorsOpen,
      headlights: this.headlights,
      indicator: this.indicator,
      wipersOn: this.wipersOn || activePhase.rainIntensity > 0.35,
      fuel: this.saveData.busFuel,
      engineTemp: this.engineTemp,
      busHealth: this.saveData.busHealth,
      stamina: this.stamina,
      isRunning: this.touchInput.run || this.keys.has('shift'),
      money: this.saveData.money,
      passengersOnBoard: this.passengers.onBoardCount,
      maxPassengers: this.passengers.maxPassengers,
      currentDestination: this.passengers.getCurrentDestinationName(),
      nearestStopName: nearest.name,
      nearestStopDist: Math.round(nearest.dist),
      nearBusDoor: nearDoor,
      nearShopCounter: this.nearShopCounter,
      insideShopName: this.insideShopName,
      cameraMode: this.cameraMode,
      weatherPhase: activePhase.phase,
      timeOfDayLabel: activePhase.timeOfDayLabel,
      zoneLabel: getZoneNameAt(
        this.playerMode === 'driving' ? this.busX : this.charX,
        this.playerMode === 'driving' ? this.busZ : this.charZ
      ),
      wrongSideWarning: this.wrongSideWarning,
      overspeedWarning: this.overspeedWarning,
      redLightWarning: this.redLightWarning,
      accidentWarning: this.accidentWarning,
      onDirtRoad: this.onDirtRoad,
      nearFuelBay: this.nearFuelBay,
      nearTollName: this.nearTollName,
      trafficLightState: nearJunction ? (facingNS ? sigNS : sigEW) : null,
      steeringAngle: this.steerAngle,
      fps: this.currentFps,
      toasts: this.toasts.map(({ id, title, message, kind }) => ({ id, title, message, kind })),
      minimap: {
        busX: this.busX,
        busZ: this.busZ,
        busYaw: this.busYaw,
        playerX: this.charX,
        playerZ: this.charZ,
        playerMode: this.playerMode,
        nextStopId: nearest.id,
        traffic: this.traffic.vehicles.map((v) => ({
          x: v.x,
          z: v.z,
          yaw: v.yaw,
          type: v.type,
        })),
      },
      isTiltSupported: this.isTiltSupported,
      busInSnowZone: isInHighAltitudeSnowZone(this.busX, this.busZ),
      activeModName: this.activeModConfig?.name ?? null,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('wheel', this.boundWheel);
    window.removeEventListener('deviceorientation', this.boundOrientation);
    persistSaveData(this.saveData);
    this.audio.dispose();
    this.bus?.dispose();
    this.rideVehicle?.dispose();
    this.traffic?.dispose();
    this.world?.dispose();
    this.textures?.dispose();
    this.postPipeline?.dispose();
    Object.values(this.envMaps).forEach((tex) => tex?.dispose());
    this.renderer?.dispose();
  }
}
