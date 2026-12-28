export type CameraMode =
  | 'chase'
  | 'driver'
  | 'passenger'
  | 'side'
  | 'front'
  | 'rear';

export type ControlMode = 'buttons' | 'wheel' | 'tilt';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type WeatherMode =
  | 'auto'
  | 'morning'
  | 'afternoon'
  | 'summer'
  | 'rain'
  | 'heavy_rain'
  | 'snow'
  | 'sunset'
  | 'night'
  | 'fog';

export type ActiveWeatherPhase =
  | 'summer'
  | 'rain'
  | 'snow'
  | 'sunset'
  | 'night'
  | 'morning'
  | 'fog'
  | 'heavy_rain';

export type BusLiveryId = 'ksrtc' | 'private_blue' | 'forest_green' | 'royal_white' | 'custom';

export type WheelStyle = 'standard' | 'alloy' | 'heavy_chrome' | 'dark_sport';

export type InteriorTheme = 'classic_teak' | 'modern_slate' | 'royal_maroon';

export interface BusCustomization {
  selectedBusId: string; // 'default_kerala' or mod id
  liveryId: BusLiveryId;
  primaryColor: string;
  secondaryColor: string;
  stripeColor: string;
  numberPlate: string;
  routeLabel: string;
  wheelStyle: WheelStyle;
  interiorTheme: InteriorTheme;
  roofRack: boolean;
  frontBullBar: boolean;
  bannerGarland: boolean;
  acUnit: boolean;
}

export interface Vec3Config {
  x: number;
  y: number;
  z: number;
}

export interface BusModConfig {
  id: string;
  name: string;
  fileName: string;
  fileFormat: 'glb' | 'gltf';
  scale: number;
  rotationYDeg: number;
  positionOffset: Vec3Config;
  wheelPositions: {
    frontLeft: Vec3Config;
    frontRight: Vec3Config;
    rearLeft: Vec3Config;
    rearRight: Vec3Config;
    wheelRadius: number;
  };
  driverPosition: Vec3Config;
  chaseCameraOffset: Vec3Config;
  doorPosition: Vec3Config;
  colliderHalfSize: Vec3Config;
  showChassisWheels?: boolean;
  autoFitted?: boolean;
  autoFitVersion?: number;
  createdAt: number;
  sizeBytes: number;
}

export interface ViolationRecord {
  id: string;
  reason: string;
  fine: number;
  timeLabel: string;
  playerResponsible: boolean;
}

export interface NotificationToast {
  id: number;
  title: string;
  message: string;
  kind: 'info' | 'warning' | 'fine' | 'reward' | 'safe';
}

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: number;
  effect: 'stamina' | 'fuel' | 'repair' | 'wash' | 'snack' | 'grocery';
}

export interface ShopDefinition {
  id: string;
  name: string;
  malayalamSubtitle: string;
  category: 'tea_shop' | 'bakery' | 'restaurant' | 'grocery' | 'supermarket' | 'petrol' | 'workshop';
  x: number;
  z: number;
  rotY: number;
  width: number;
  depth: number;
  height: number;
  wallColor: string;
  accentColor: string;
  doorOffsetX: number; // local X of open doorway
  counterPos: { x: number; z: number }; // world pos of interaction counter
  items: ShopItem[];
}

export interface BusStopDef {
  id: string;
  name: string;
  code: string;
  x: number;
  z: number;
  rotY: number;
  zone: 'town' | 'village' | 'backwater' | 'highway' | 'mountain';
  fareBase: number;
}

export interface ColliderBox {
  id: string;
  kind: 'building' | 'tree' | 'shelter' | 'rock' | 'pump' | 'rail' | 'pole';
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  radius?: number;
  height: number;
  rotY?: number;
  label?: string;
}

export interface TrafficLightDef {
  id: string;
  junctionX: number;
  junctionZ: number;
  axis: 'ns' | 'ew'; // which road stops at this light
  posX: number;
  posZ: number;
  stopLineZ?: number;
  stopLineX?: number;
  dirSign: 1 | -1; // travel direction along axis (+1 or -1)
  facingAngle: number;
}

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  trafficDensity: number; // 0.3 to 1.5
  controlMode: ControlMode;
  weatherMode: WeatherMode;
  volume: number; // 0 to 1
  tiltSensitivity: number; // 0.5 to 2.0
  tiltOffsetDeg: number;
  showMinimap: boolean;
  showFps: boolean;
}

export interface SaveData {
  money: number;
  totalFaresEarned: number;
  totalFinesPaid: number;
  passengersServed: number;
  distanceKm: number;
  completedStops: string[];
  busFuel: number;
  busHealth: number;
  customization: BusCustomization;
  settings: GameSettings;
  violations: ViolationRecord[];
}

export interface MinimapSnapshot {
  busX: number;
  busZ: number;
  busYaw: number;
  playerX: number;
  playerZ: number;
  playerMode: 'driving' | 'walking';
  nextStopId: string;
  traffic: Array<{ x: number; z: number; yaw: number; type: string }>;
}

export interface RideState {
  active: boolean;
  mode: 'taxi' | 'auto';
  cost: number;
  destinationName: string;
  progress: number; // 0..1
  etaSec: number;
}

export interface HudSnapshot {
  started: boolean;
  paused: boolean;
  inGarage: boolean;
  playerMode: 'driving' | 'walking';
  enteringBus: boolean;
  rideState: RideState | null;
  engineOn: boolean;
  speedKmh: number;
  rpm: number; // 0..1
  gear: string; // 'R', 'N', '1', '2', '3', '4', '5'
  handbrake: boolean;
  doorsOpen: boolean;
  headlights: 'off' | 'low' | 'high';
  indicator: 'off' | 'left' | 'right' | 'hazard';
  wipersOn: boolean;
  fuel: number; // 0..100
  engineTemp: number; // 65..115 C
  busHealth: number; // 0..100
  stamina: number; // 0..100
  isRunning: boolean;
  money: number;
  passengersOnBoard: number;
  maxPassengers: number;
  currentDestination: string;
  nearestStopName: string;
  nearestStopDist: number;
  nearBusDoor: boolean;
  nearShopCounter: ShopDefinition | null;
  insideShopName: string | null;
  cameraMode: CameraMode;
  weatherPhase: ActiveWeatherPhase;
  timeOfDayLabel: string;
  zoneLabel: string;
  wrongSideWarning: boolean;
  overspeedWarning: boolean;
  redLightWarning: boolean;
  accidentWarning: boolean;
  onDirtRoad: boolean;
  nearFuelBay: { id: string; name: string } | null;
  nearTollName: string | null;
  trafficLightState: 'green' | 'amber' | 'red' | null;
  steeringAngle: number; // -1..1
  fps: number;
  toasts: NotificationToast[];
  minimap: MinimapSnapshot;
  isTiltSupported: boolean;
  busInSnowZone: boolean;
  activeModName: string | null;
}

export const DEFAULT_CUSTOMIZATION: BusCustomization = {
  selectedBusId: 'default_kerala',
  liveryId: 'ksrtc',
  primaryColor: '#c82026',
  secondaryColor: '#f4efe6',
  stripeColor: '#f5b700',
  numberPlate: 'KL 01 AN 4721',
  routeLabel: 'KOCHI — MUNNAR',
  wheelStyle: 'alloy',
  interiorTheme: 'classic_teak',
  roofRack: true,
  frontBullBar: true,
  bannerGarland: true,
  acUnit: true,
};

export const DEFAULT_SETTINGS: GameSettings = {
  graphicsQuality: 'high',
  trafficDensity: 1.0,
  controlMode: 'buttons',
  weatherMode: 'auto',
  volume: 0.7,
  tiltSensitivity: 1.0,
  tiltOffsetDeg: 0,
  showMinimap: true,
  showFps: false,
};

export const DEFAULT_SAVE_DATA: SaveData = {
  money: 2500,
  totalFaresEarned: 0,
  totalFinesPaid: 0,
  passengersServed: 0,
  distanceKm: 0,
  completedStops: [],
  busFuel: 88,
  busHealth: 100,
  customization: DEFAULT_CUSTOMIZATION,
  settings: DEFAULT_SETTINGS,
  violations: [],
};
