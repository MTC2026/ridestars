import { BusStopDef, ColliderBox, ShopDefinition, TrafficLightDef } from './types';

export const WORLD_HALF_SIZE = 540;
export const RING_COORD = 180;
export const RIVER_CENTER_X = 108;
export const RIVER_HALF_WIDTH = 17; // river spans x = 91 .. 125

// Key landmark coordinates shared by worldBuilder, trafficAI, engine & HUD minimap
export const TOLL_GATE_POS = { x: -168, z: 180, name: 'Sabarimala Pamba Toll Plaza', fee: 50 };
export const CHURAM_ACCIDENT_POS = { x: -271, z: 244 };
export const FUEL_BAYS = [
  { id: 'kochi_fuel', name: 'Bharat Fuels Drive-In', x: 22, z: 34, radius: 13 },
  { id: 'pamba_fuel', name: 'Pamba Highway Fuels', x: -124, z: 194, radius: 13 },
] as const;

// ---------- CHURAM (SABARIMALA WINDING MOUNTAIN GHAT ROAD) ----------
export interface ChuramPoint {
  x: number;
  z: number;
  y: number;
}

export const CHURAM_CONTROL_POINTS: ChuramPoint[] = [
  { x: -180, z: 180, y: 0.0 },
  { x: -215, z: 192, y: 1.6 },
  { x: -255, z: 205, y: 3.8 },
  { x: -285, z: 224, y: 6.2 },
  { x: -252, z: 256, y: 9.0 },  // Hairpin 1 (accident safely on outer shoulder)
  { x: -216, z: 274, y: 11.4 },
  { x: -252, z: 298, y: 14.0 }, // Hairpin 2
  { x: -308, z: 300, y: 16.8 },
  { x: -348, z: 312, y: 19.6 },
  { x: -372, z: 336, y: 22.4 }, // Hairpin 3 approach
  { x: -385, z: 355, y: 24.0 }, // Sabarimala Hill Terminal arrival
];

export const CHURAM_HALF_WIDTH = 6.2;

function sampleChuramCurve(): ChuramPoint[] {
  const pts: ChuramPoint[] = [];
  const cp = CHURAM_CONTROL_POINTS;
  const subSegs = 12;
  for (let i = 0; i < cp.length - 1; i++) {
    const p0 = cp[Math.max(0, i - 1)];
    const p1 = cp[i];
    const p2 = cp[i + 1];
    const p3 = cp[Math.min(cp.length - 1, i + 2)];
    for (let s = 0; s < subSegs; s++) {
      const t = s / subSegs;
      const t2 = t * t;
      const t3 = t2 * t;
      const cat = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3);
      pts.push({
        x: cat(p0.x, p1.x, p2.x, p3.x),
        z: cat(p0.z, p1.z, p2.z, p3.z),
        y: Math.max(0, cat(p0.y, p1.y, p2.y, p3.y)),
      });
    }
  }
  pts.push({ ...cp[cp.length - 1] });
  return pts;
}

export const CHURAM_SAMPLES: ChuramPoint[] = sampleChuramCurve();

export function queryChuramRoad(x: number, z: number): { dist: number; height: number } {
  if (x > -150 || x < -420 || z < 150 || z > 390) {
    return { dist: 999, height: 0 };
  }
  let bestDistSq = Infinity;
  let bestY = 0;
  for (let i = 0; i < CHURAM_SAMPLES.length - 1; i++) {
    const a = CHURAM_SAMPLES[i];
    const b = CHURAM_SAMPLES[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lenSq = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / lenSq));
    const px = a.x + vx * t;
    const pz = a.z + vz * t;
    const dx = x - px;
    const dz = z - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestY = a.y + (b.y - a.y) * t;
    }
  }
  return { dist: Math.sqrt(bestDistSq), height: bestY };
}

/**
 * Returns true if point is on one of the non-tarred mud / laterite Kerala adventure roads.
 */
export function isOnDirtRoad(x: number, z: number): boolean {
  // 1. Idukki Forest Dirt Trail (x = -292, z: -180..118) & link to (-180, -180)
  if (Math.abs(x + 292) <= 6.2 && z >= -184 && z <= 120) return true;
  if (Math.abs(z + 180) <= 6.2 && x >= -296 && x <= -178) return true;
  // 2. Backwater Stadium / Pala Mud Loop (z = 310, x: 0..314) & East link (x = 310, z: 180..314)
  if (Math.abs(z - 310) <= 6.2 && x >= -4 && x <= 316) return true;
  if (Math.abs(x - 310) <= 6.2 && z >= 176 && z <= 316) return true;
  return false;
}

export function isOnBridgeCorridor(x: number, z: number): boolean {
  const inRiverBand = Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 12;
  if (!inRiverBand) return false;
  return (
    Math.abs(z) < 9 ||
    Math.abs(z - RING_COORD) < 9 ||
    Math.abs(z + RING_COORD) < 9 ||
    Math.abs(z - 310) < 9
  );
}

export function isInHighAltitudeSnowZone(x: number, z: number): boolean {
  return Math.hypot(x + 220, z + 220) < 120;
}

export function isInSabarimalaApron(x: number, z: number): boolean {
  return x >= -418 && x <= -355 && z >= 342 && z <= 402;
}

// Huge Cochin International Airport complex (COK)
export function isInAirportZone(x: number, z: number): boolean {
  return x >= 278 && x <= 515 && z >= -322 && z <= -118;
}

export function getRoadInfo(x: number, z: number): {
  onRoad: boolean;
  halfWidth: number;
  roadId:
    | 'nh'
    | 'town_ew'
    | 'ring_n'
    | 'ring_s'
    | 'ring_e'
    | 'ring_w'
    | 'terminal'
    | 'churam'
    | 'airport_exp'
    | 'village_spur'
    | 'dirt'
    | 'none';
  wrongSideForYaw: (yaw: number) => boolean;
} {
  if (x >= -64 && x <= -10 && z >= 34 && z <= 66) {
    return { onRoad: true, halfWidth: 30, roadId: 'terminal', wrongSideForYaw: () => false };
  }
  if (isInSabarimalaApron(x, z)) {
    return { onRoad: true, halfWidth: 30, roadId: 'churam', wrongSideForYaw: () => false };
  }
  if (isInAirportZone(x, z)) {
    return { onRoad: true, halfWidth: 80, roadId: 'airport_exp', wrongSideForYaw: () => false };
  }
  if (isOnDirtRoad(x, z)) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'dirt', wrongSideForYaw: () => false };
  }

  // Main 4-lane NH highway along x = 0 (extended south to Pala Village z = 365)
  if (Math.abs(x) <= 8.5 && z >= -235 && z <= 365) {
    return {
      onRoad: true,
      halfWidth: 8.0,
      roadId: 'nh',
      wrongSideForYaw: (yaw: number) => {
        const fwdZ = -Math.cos(yaw);
        if (fwdZ < -0.5 && x > 1.9 && Math.abs(z) > 12 && z < 340) return true;
        if (fwdZ > 0.5 && x < -1.9 && Math.abs(z) > 12 && z < 340) return true;
        return false;
      },
    };
  }

  if (Math.abs(z) <= 6.5 && x >= -220 && x <= 320) {
    return {
      onRoad: true,
      halfWidth: 6.0,
      roadId: 'town_ew',
      wrongSideForYaw: (yaw: number) => {
        const fwdX = -Math.sin(yaw);
        if (fwdX > 0.5 && z > 1.8 && Math.abs(x) > 12 && x < 290) return true;
        if (fwdX < -0.5 && z < -1.8 && Math.abs(x) > 12 && x < 290) return true;
        return false;
      },
    };
  }

  if (Math.abs(z + RING_COORD) <= 6.5 && x >= -RING_COORD - 7 && x <= 300) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_n', wrongSideForYaw: () => false };
  }
  if (Math.abs(z - RING_COORD) <= 6.5 && x >= -RING_COORD - 7 && x <= 320) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_s', wrongSideForYaw: () => false };
  }
  if (Math.abs(x - RING_COORD) <= 6.5 && Math.abs(z) <= RING_COORD + 7) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_e', wrongSideForYaw: () => false };
  }
  if (Math.abs(x + RING_COORD) <= 6.5 && Math.abs(z) <= RING_COORD + 7) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_w', wrongSideForYaw: () => false };
  }
  if (Math.abs(x - 310) <= 6.5 && z >= -4 && z <= 184) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'village_spur', wrongSideForYaw: () => false };
  }
  if (Math.abs(z - 115) <= 6.5 && x >= -295 && x <= -178) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'village_spur', wrongSideForYaw: () => false };
  }

  const ch = queryChuramRoad(x, z);
  if (ch.dist <= CHURAM_HALF_WIDTH + 0.8) {
    return { onRoad: true, halfWidth: CHURAM_HALF_WIDTH, roadId: 'churam', wrongSideForYaw: () => false };
  }

  return { onRoad: false, halfWidth: 0, roadId: 'none', wrongSideForYaw: () => false };
}

export function groundHeightAt(x: number, z: number): number {
  // Smooth arch bridge deck over river on road corridors (including south mud loop!)
  const dRiver = Math.abs(x - RIVER_CENTER_X);
  const onBridgeZ =
    Math.abs(z) < 7.2 ||
    Math.abs(z - RING_COORD) < 7.2 ||
    Math.abs(z + RING_COORD) < 7.2 ||
    Math.abs(z - 310) < 7.2;
  if (onBridgeZ && dRiver < RIVER_HALF_WIDTH + 10) {
    const t = Math.max(0, 1 - dRiver / (RIVER_HALF_WIDTH + 10));
    return Math.sin(t * Math.PI * 0.5) * 3.0;
  }

  // Flat zones
  if (isInAirportZone(x, z)) return 0;
  if (isInSabarimalaApron(x, z)) return 24.0;
  if (Math.abs(x) < 75 && Math.abs(z) < 75) return 0; // town core
  if (x > -72 && x < -4 && z > 24 && z < 72) return 0; // terminal
  if (Math.hypot(x - 196, z - 262) < 62) return 0; // Kaloor Stadium flat ground
  if (x > -145 && x < -102 && z > 176 && z < 212) return 0; // Pamba Drive-In Petrol Pump

  // River bed depression
  if (dRiver < RIVER_HALF_WIDTH + 6 && !onBridgeZ) {
    const norm = Math.min(1, dRiver / (RIVER_HALF_WIDTH + 6));
    return -3.2 * (1 - norm * norm);
  }

  const ch = queryChuramRoad(x, z);

  // Sabarimala massif
  const sabDist = Math.hypot(x + 390, z - 365);
  let sabHill = 0;
  if (sabDist < 240) {
    const t = 1 - sabDist / 240;
    sabHill = t * t * 32;
  }

  // Munnar high-altitude mountain hills
  const mDist = Math.hypot(x + 255, z + 255);
  let mountain = 0;
  if (mDist < 155) {
    const t = 1 - mDist / 155;
    mountain = t * t * 36;
  }

  const hillNE = Math.max(0, 1 - Math.hypot(x - 440, z + 450) / 170);
  const hillSE = Math.max(0, 1 - Math.hypot(x - 470, z - 400) / 190);
  const outerHills =
    Math.sin(x * 0.015) * Math.cos(z * 0.015) * 3.8 +
    Math.sin(x * 0.036 + z * 0.028) * 1.4 +
    hillNE * hillNE * 24 +
    hillSE * hillSE * 24;

  // Keep flat roads, tunnels, and mud trails level (tunnel hills sit over road mesh!)
  const roadDistNH = Math.abs(x) < 14 && z >= -240 && z <= 380 ? Math.abs(x) : 999;
  const roadDistEW = Math.abs(z) < 12 && x >= -230 && x <= 330 ? Math.abs(z) : 999;
  const ringN = Math.abs(z + RING_COORD) < 12 && x >= -RING_COORD - 12 && x <= 310 ? Math.abs(z + RING_COORD) : 999;
  const ringS = Math.abs(z - RING_COORD) < 12 && x >= -RING_COORD - 12 && x <= 325 ? Math.abs(z - RING_COORD) : 999;
  const ringE = Math.abs(x - RING_COORD) < 12 && Math.abs(z) < RING_COORD + 12 ? Math.abs(x - RING_COORD) : 999;
  const ringW = Math.abs(x + RING_COORD) < 12 && Math.abs(z) < RING_COORD + 12 ? Math.abs(x + RING_COORD) : 999;
  const kumarakomLink = Math.abs(x - 310) < 12 && z >= -10 && z <= 320 ? Math.abs(x - 310) : 999;
  const idukkiLink = Math.abs(z - 115) < 12 && x >= -300 && x <= -175 ? Math.abs(z - 115) : 999;
  const dirtW = Math.abs(x + 292) < 12 && z >= -190 && z <= 125 ? Math.abs(x + 292) : 999;
  const dirtN = Math.abs(z + 180) < 12 && x >= -300 && x <= -175 ? Math.abs(z + 180) : 999;
  const dirtS = Math.abs(z - 310) < 12 && x >= -8 && x <= 320 ? Math.abs(z - 310) : 999;
  const airportEdge =
    x >= 265 && x <= 528 && z >= -335 && z <= -105
      ? Math.max(0, Math.min(x - 265, 528 - x, z + 335, -105 - z) < 14 ? 8 : 999)
      : 999;

  const distToNearestFlat = Math.min(
    roadDistNH,
    roadDistEW,
    ringN,
    ringS,
    ringE,
    ringW,
    kumarakomLink,
    idukkiLink,
    dirtW,
    dirtN,
    dirtS,
    airportEdge
  );
  const blendFlat = distToNearestFlat < 12 ? Math.max(0, (distToNearestFlat - 8) / 4) : 1;

  let h = Math.max(sabHill, mountain + outerHills * 0.5) * blendFlat;

  if (ch.dist < 30) {
    if (ch.dist <= CHURAM_HALF_WIDTH + 1.5) return ch.height;
    const blend = (ch.dist - (CHURAM_HALF_WIDTH + 1.5)) / (30 - (CHURAM_HALF_WIDTH + 1.5));
    const smooth = blend * blend * (3 - 2 * blend);
    h = ch.height * (1 - smooth) + h * smooth;
  }

  const dApronX = Math.max(0, Math.max(-418 - x, x + 355));
  const dApronZ = Math.max(0, Math.max(342 - z, z - 402));
  const dApron = Math.hypot(dApronX, dApronZ);
  if (dApron < 28) {
    const t = dApron / 28;
    const smooth = t * t * (3 - 2 * t);
    h = 24.0 * (1 - smooth) + h * smooth;
  }

  return Math.max(0, h);
}

export function roadSurfaceHeightAt(x: number, z: number): number {
  const dRiver = Math.abs(x - RIVER_CENTER_X);
  const onBridgeZ =
    Math.abs(z) < 7.2 ||
    Math.abs(z - RING_COORD) < 7.2 ||
    Math.abs(z + RING_COORD) < 7.2 ||
    Math.abs(z - 310) < 7.2;
  if (onBridgeZ && dRiver < RIVER_HALF_WIDTH + 10) {
    const t = Math.max(0, 1 - dRiver / (RIVER_HALF_WIDTH + 10));
    return Math.sin(t * Math.PI * 0.5) * 3.0;
  }
  if (isInSabarimalaApron(x, z)) return 24.0;
  const ch = queryChuramRoad(x, z);
  if (ch.dist <= CHURAM_HALF_WIDTH + 1.5) return ch.height;
  return Math.max(0, groundHeightAt(x, z));
}

export function getZoneNameAt(x: number, z: number): string {
  if (isInSabarimalaApron(x, z)) return 'Sabarimala Hill Temple';
  if (queryChuramRoad(x, z).dist < 18) return 'Sabarimala Churam (Ghat)';
  if (Math.hypot(x - TOLL_GATE_POS.x, z - TOLL_GATE_POS.z) < 26) return 'Sabarimala Toll Plaza';
  if (Math.hypot(x - 196, z - 262) < 58) return 'Kaloor Stadium Concert';
  if (isInAirportZone(x, z)) return 'Cochin Intl Airport (COK)';
  if (x > 212 && x < 252 && Math.abs(z + 180) < 16) return 'Kuthiran Highway Tunnel';
  if (Math.abs(x + 292) < 16 && z > -52 && z < -8) return 'Periyar Forest Tunnel';
  if (isOnDirtRoad(x, z)) return 'Unpaved Forest Mud Trail';
  if (x > 200 && z < -120) return 'Airport Expressway';
  if (x > 260 && z > 20) return 'Kumarakom Village';
  if (x < -195 && z > 75 && z < 160) return 'Idukki Spice Village';
  if (z > 280) return 'Pala Local Village';
  if (z > 220 && z <= 280 && Math.abs(x) < 75) return 'Medical College Hospital';
  if (Math.hypot(x - 62, z + 96) < 26) return 'Jama Masjid (Mosque)';
  if (Math.hypot(x + 62, z - 118) < 26) return 'St. Thomas Church';
  if (isInHighAltitudeSnowZone(x, z)) return 'Munnar High Range';
  if (Math.abs(x - RIVER_CENTER_X) < 30 && Math.abs(z) < 200) return 'Alappuzha Backwaters';
  if (x >= -64 && x <= -12 && z >= 34 && z <= 66) return 'Kochi Bus Terminal';
  if (Math.abs(x - RING_COORD) < 30 && Math.abs(z) < 35) return 'Thrissur Roundabout';
  if (Math.abs(x) < 70 && Math.abs(z) < 70) return 'Kochi Town Centre';
  if (z > 130) return 'Kottayam Village Rd';
  if (z < -130) return 'Wayanad Forest Hwy';
  return 'NH 66 Kerala Corridor';
}

export const BUS_STOPS: BusStopDef[] = [
  { id: 'kochi_terminal', name: 'Kochi Bus Terminal', code: 'KCH', x: -10.8, z: 48, rotY: Math.PI / 2, zone: 'town', fareBase: 25 },
  { id: 'malabar_hospital', name: 'Malabar Hospital', code: 'MBH', x: 10.8, z: -62, rotY: -Math.PI / 2, zone: 'town', fareBase: 30 },
  { id: 'kochi_north', name: 'Edappally Junction', code: 'EDP', x: -10.8, z: -58, rotY: Math.PI / 2, zone: 'highway', fareBase: 35 },
  { id: 'jama_masjid', name: 'Jama Masjid Mosque', code: 'MSJ', x: 46, z: -96, rotY: 0, zone: 'town', fareBase: 40 },
  { id: 'st_thomas_church', name: 'St. Thomas Church', code: 'CHR', x: -46, z: 118, rotY: Math.PI, zone: 'town', fareBase: 40 },
  { id: 'alappuzha', name: 'Alappuzha Backwaters', code: 'ALP', x: 76, z: -9.5, rotY: 0, zone: 'backwater', fareBase: 40 },
  { id: 'thrissur', name: 'Thrissur Roundabout', code: 'TSR', x: 170, z: -55, rotY: Math.PI / 2, zone: 'town', fareBase: 55 },
  { id: 'kottayam', name: 'Kottayam Tea Stop', code: 'KTM', x: 10.8, z: 122, rotY: -Math.PI / 2, zone: 'village', fareBase: 45 },
  { id: 'medical_college', name: 'Medical College Hospital', code: 'MCH', x: 10.8, z: 252, rotY: -Math.PI / 2, zone: 'town', fareBase: 55 },
  { id: 'pala_village', name: 'Pala Village Square', code: 'PLA', x: -10.8, z: 326, rotY: Math.PI / 2, zone: 'village', fareBase: 65 },
  { id: 'kaloor_stadium', name: 'Kaloor Concert Stadium', code: 'STD', x: 146, z: 302, rotY: 0, zone: 'town', fareBase: 85 },
  { id: 'idukki_village', name: 'Idukki Spice Village', code: 'IDK', x: -262, z: 124, rotY: Math.PI, zone: 'village', fareBase: 70 },
  { id: 'sabarimala', name: 'Sabarimala Hill Terminal', code: 'SBR', x: -372, z: 368, rotY: Math.PI / 2, zone: 'mountain', fareBase: 120 },
  { id: 'airport_hospital', name: 'Airport Care Hospital', code: 'ACH', x: 254, z: -170, rotY: 0, zone: 'town', fareBase: 75 },
  { id: 'cochin_airport', name: 'Cochin Intl Airport', code: 'COK', x: 320, z: -170, rotY: 0, zone: 'highway', fareBase: 110 },
  { id: 'kumarakom', name: 'Kumarakom Village', code: 'KMK', x: 300, z: 118, rotY: Math.PI / 2, zone: 'backwater', fareBase: 70 },
  { id: 'munnar', name: 'Munnar Hill Station', code: 'MNR', x: -170, z: -120, rotY: Math.PI / 2, zone: 'mountain', fareBase: 85 },
  { id: 'wayanad', name: 'Wayanad Forest Gate', code: 'WYD', x: -60, z: -170, rotY: 0, zone: 'village', fareBase: 65 },
];

export interface MapLandmark {
  id: string;
  name: string;
  category: 'landmark' | 'terminal' | 'hospital' | 'worship' | 'fuel' | 'adventure';
  x: number;
  z: number;
}

export const MAP_LANDMARKS: MapLandmark[] = [
  { id: 'kochi_term', name: 'Kochi Bus Terminal', category: 'terminal', x: -24, z: 48 },
  { id: 'sabarimala_top', name: 'Sabarimala Hill Temple', category: 'worship', x: -380, z: 368 },
  { id: 'toll_plaza', name: 'Sabarimala Toll Plaza', category: 'landmark', x: -162, z: 180 },
  { id: 'churam_acc', name: 'Churam Hairpin 1', category: 'adventure', x: -252, z: 256 },
  { id: 'cochin_air', name: 'Cochin Intl Airport', category: 'terminal', x: 332, z: -170 },
  { id: 'kaloor_stad', name: 'Kaloor Concert Stadium', category: 'landmark', x: 146, z: 306 },
  { id: 'mosque', name: 'Jama Masjid Mosque', category: 'worship', x: 46, z: -96 },
  { id: 'church', name: 'St. Thomas Church', category: 'worship', x: -46, z: 118 },
  { id: 'school', name: "St. Mary's School", category: 'landmark', x: -36, z: -48 },
  { id: 'kuthiran', name: 'Kuthiran Tunnel', category: 'adventure', x: 210, z: -180 },
  { id: 'periyar', name: 'Periyar Forest Tunnel', category: 'adventure', x: -292, z: -6 },
  { id: 'idukki_mud', name: 'Idukki Forest Trail', category: 'adventure', x: -292, z: 80 },
  { id: 'pamba_fuel_lm', name: 'Pamba Highway Fuels', category: 'fuel', x: -124, z: 194 },
  { id: 'kochi_fuel_lm', name: 'Bharat Fuels Kochi', category: 'fuel', x: 22, z: 34 },
  { id: 'med_hosp', name: 'Medical College Hospital', category: 'hospital', x: 14, z: 252 },
  { id: 'air_hosp', name: 'Airport Care Hospital', category: 'hospital', x: 254, z: -170 },
  { id: 'pala_v', name: 'Pala Village', category: 'landmark', x: -6, z: 326 },
  { id: 'kumarakom_v', name: 'Kumarakom Village', category: 'landmark', x: 306, z: 118 },
  { id: 'munnar_h', name: 'Munnar Hill Station', category: 'adventure', x: -172, z: -120 },
];

/**
 * Generates a scenic road-following polyline route between any two world coordinates.
 * Respects river bridges and climbs/descends the winding Sabarimala Churam mountain switchbacks!
 */
export function buildRoadRoute(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number
): Array<{ x: number; z: number; y: number }> {
  const pts: Array<{ x: number; z: number }> = [];
  const pushUnique = (x: number, z: number) => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(x - last.x, z - last.z) > 4) {
      pts.push({ x, z });
    }
  };

  pushUnique(startX, startZ);

  const isOnChuramSide = (x: number, z: number) => x < -195 && z > 186;
  const startChuram = isOnChuramSide(startX, startZ);
  const endChuram = isOnChuramSide(endX, endZ);

  const nearestBridgeZ = (avgZ: number): number => {
    const bridges = [-180, 0, 180, 310];
    let best = bridges[0];
    let bestD = Infinity;
    for (const bz of bridges) {
      const d = Math.abs(avgZ - bz);
      if (d < bestD) {
        bestD = d;
        best = bz;
      }
    }
    return best;
  };

  const addFlatGridLeg = (ax: number, az: number, bx: number, bz: number) => {
    const crossesRiver =
      (ax < RIVER_CENTER_X - 8 && bx > RIVER_CENTER_X + 8) ||
      (ax > RIVER_CENTER_X + 8 && bx < RIVER_CENTER_X - 8);

    if (crossesRiver) {
      const bzBridge = nearestBridgeZ((az + bz) * 0.5);
      // Route cleanly to west/east bridge approach on road axis
      if (Math.abs(ax) > 12 && Math.abs(az - bzBridge) > 12) {
        pushUnique(0, az);
        pushUnique(0, bzBridge);
      } else {
        pushUnique(ax, bzBridge);
      }
      pushUnique(RIVER_CENTER_X - 24, bzBridge);
      pushUnique(RIVER_CENTER_X + 24, bzBridge);
      if (Math.abs(bz - bzBridge) > 12) {
        pushUnique(bx > 260 ? 310 : Math.min(bx, 180), bzBridge);
        pushUnique(bx > 260 ? 310 : Math.min(bx, 180), bz);
      }
    } else if (Math.hypot(bx - ax, bz - az) > 75) {
      // Gently bend along major road axes so we don't cut across blocks
      if (Math.abs(ax) < 40 && Math.abs(bz) > 40) {
        pushUnique(0, az);
        pushUnique(0, bz);
      } else if (Math.abs(az - 180) < 30 || Math.abs(bz - 180) < 30) {
        pushUnique(ax, 180);
        pushUnique(bx, 180);
      } else if (Math.abs(az + 180) < 30 || Math.abs(bz + 180) < 30) {
        pushUnique(ax, -180);
        pushUnique(bx, -180);
      }
    }
    pushUnique(bx, bz);
  };

  if (startChuram && !endChuram) {
    // Descend Churam down to Pamba (-180, 180)
    const startIdx = findClosestChuramIndex(startX, startZ);
    for (let i = startIdx; i >= 0; i -= 4) {
      pushUnique(CHURAM_SAMPLES[i].x, CHURAM_SAMPLES[i].z);
    }
    pushUnique(-180, 180);
    addFlatGridLeg(-180, 180, endX, endZ);
  } else if (!startChuram && endChuram) {
    // Drive to Pamba (-180, 180), then climb winding Churam!
    addFlatGridLeg(startX, startZ, -180, 180);
    const endIdx = findClosestChuramIndex(endX, endZ);
    for (let i = 0; i <= endIdx; i += 4) {
      pushUnique(CHURAM_SAMPLES[i].x, CHURAM_SAMPLES[i].z);
    }
    pushUnique(endX, endZ);
  } else if (startChuram && endChuram) {
    const i0 = findClosestChuramIndex(startX, startZ);
    const i1 = findClosestChuramIndex(endX, endZ);
    const step = i1 >= i0 ? 3 : -3;
    for (let i = i0; step > 0 ? i <= i1 : i >= i1; i += step) {
      pushUnique(CHURAM_SAMPLES[i].x, CHURAM_SAMPLES[i].z);
    }
    pushUnique(endX, endZ);
  } else {
    addFlatGridLeg(startX, startZ, endX, endZ);
  }

  // Subdivide long straight legs so elevation over bridges & hills stays buttery smooth
  const refined: Array<{ x: number; z: number; y: number }> = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    if (i === 0) {
      refined.push({ x: a.x, z: a.z, y: roadSurfaceHeightAt(a.x, a.z) });
      continue;
    }
    const prev = pts[i - 1];
    const dist = Math.hypot(a.x - prev.x, a.z - prev.z);
    const steps = Math.max(1, Math.ceil(dist / 14));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const rx = prev.x + (a.x - prev.x) * t;
      const rz = prev.z + (a.z - prev.z) * t;
      refined.push({ x: rx, z: rz, y: roadSurfaceHeightAt(rx, rz) });
    }
  }
  return refined;
}

function findClosestChuramIndex(x: number, z: number): number {
  let best = 0;
  let bestDSq = Infinity;
  for (let i = 0; i < CHURAM_SAMPLES.length; i++) {
    const dx = CHURAM_SAMPLES[i].x - x;
    const dz = CHURAM_SAMPLES[i].z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDSq) {
      bestDSq = dSq;
      best = i;
    }
  }
  return best;
}

export const SHOPS: ShopDefinition[] = [
  {
    id: 'chayakada',
    name: 'Chayakada Tea Shop',
    malayalamSubtitle: 'Hot Sulaimani & Pazhampori',
    category: 'tea_shop',
    x: -21,
    z: 22,
    rotY: Math.PI / 2,
    width: 10,
    depth: 8,
    height: 4.4,
    wallColor: '#e8dec6',
    accentColor: '#1f6f54',
    doorOffsetX: 0,
    counterPos: { x: -23.4, z: 22 },
    items: [
      { id: 'meter_tea', name: 'Kerala Meter Tea', description: 'Fresh spiced chai to restore driver energy', price: 15, effect: 'stamina' },
      { id: 'pazhampori', name: 'Pazhampori & Snacks', description: 'Crispy banana fritters with tea', price: 40, effect: 'snack' },
      { id: 'sulaimani', name: 'Malabar Sulaimani', description: 'Refreshing black lemon tea', price: 25, effect: 'stamina' },
    ],
  },
  {
    id: 'malabar_bakery',
    name: 'Malabar Bakery',
    malayalamSubtitle: 'Puffs, Cakes & Cool Drinks',
    category: 'bakery',
    x: -21,
    z: -26,
    rotY: Math.PI / 2,
    width: 10,
    depth: 8.5,
    height: 4.6,
    wallColor: '#f0dfd1',
    accentColor: '#c04028',
    doorOffsetX: 0,
    counterPos: { x: -23.4, z: -26 },
    items: [
      { id: 'egg_puff', name: 'Bakery Egg Puff', description: 'Warm flaky Kerala puff pastry', price: 30, effect: 'snack' },
      { id: 'plum_cake', name: 'Spiced Plum Cake', description: 'Slice of classic Kerala bakery cake', price: 80, effect: 'stamina' },
      { id: 'lime_soda', name: 'Kuluki Sarbath', description: 'Chilled spiced lime cooler', price: 35, effect: 'stamina' },
    ],
  },
  {
    id: 'restaurant',
    name: 'Spice Route Restaurant',
    malayalamSubtitle: 'Kerala Meals & Porotta',
    category: 'restaurant',
    x: -44,
    z: -18,
    rotY: 0,
    width: 13,
    depth: 9.5,
    height: 4.8,
    wallColor: '#e4d5be',
    accentColor: '#92400e',
    doorOffsetX: 0,
    counterPos: { x: -44, z: -20.5 },
    items: [
      { id: 'sadya_meals', name: 'Banana Leaf Meals', description: 'Full Kerala rice meal with curries', price: 120, effect: 'stamina' },
      { id: 'porotta_beef', name: 'Porotta & Roast Combo', description: 'Fresh flaky Malabar porotta', price: 160, effect: 'snack' },
    ],
  },
  {
    id: 'grocery',
    name: 'Kerala Fresh Grocery',
    malayalamSubtitle: 'Daily Provisions & Spices',
    category: 'grocery',
    x: -44,
    z: 18,
    rotY: Math.PI,
    width: 11,
    depth: 8.5,
    height: 4.5,
    wallColor: '#dde6d5',
    accentColor: '#2f6d31',
    doorOffsetX: 0,
    counterPos: { x: -44, z: 20.5 },
    items: [
      { id: 'water_pack', name: 'Water Bottle Pack', description: 'Passenger cabin hydration pack', price: 60, effect: 'grocery' },
      { id: 'spice_bundle', name: 'Wayanad Pepper Box', description: 'Local souvenir spice pack', price: 180, effect: 'grocery' },
    ],
  },
  {
    id: 'supermarket',
    name: 'Nilgiri Supermarket',
    malayalamSubtitle: 'Fresh Produce & Travel Goods',
    category: 'supermarket',
    x: 22,
    z: -34,
    rotY: -Math.PI / 2,
    width: 14,
    depth: 10,
    height: 5.2,
    wallColor: '#d9e3ea',
    accentColor: '#1d4ed8',
    doorOffsetX: 0,
    counterPos: { x: 24.5, z: -34 },
    items: [
      { id: 'travel_kit', name: 'Driver Travel Kit', description: 'Snacks, towels, and refreshments', price: 140, effect: 'stamina' },
      { id: 'first_aid', name: 'Cabin First Aid Kit', description: 'Safety supply pack for passengers', price: 220, effect: 'grocery' },
    ],
  },
  {
    id: 'petrol_station',
    name: 'Bharat Fuels Station',
    malayalamSubtitle: 'Drive-In Diesel & Air',
    category: 'petrol',
    x: 32,
    z: 34,
    rotY: -Math.PI / 2,
    width: 9,
    depth: 7.5,
    height: 4.2,
    wallColor: '#f1f5f9',
    accentColor: '#d97706',
    doorOffsetX: 0,
    counterPos: { x: 30, z: 34 },
    items: [
      { id: 'diesel_25', name: 'Diesel Top-Up (+25%)', description: 'Quick bus tank refill', price: 220, effect: 'fuel' },
      { id: 'diesel_full', name: 'Full Diesel Tank', description: 'Fill tank to 100% capacity', price: 580, effect: 'fuel' },
    ],
  },
  {
    id: 'workshop',
    name: 'Star Auto Workshop',
    malayalamSubtitle: 'Bus Body Repair & Wash',
    category: 'workshop',
    x: 46,
    z: -19,
    rotY: 0,
    width: 13,
    depth: 9.5,
    height: 5.4,
    wallColor: '#cfd5dc',
    accentColor: '#b91c1c',
    doorOffsetX: 0,
    counterPos: { x: 46, z: -21.5 },
    items: [
      { id: 'body_repair', name: 'Full Bus Service', description: 'Repair body damage & cool engine', price: 320, effect: 'repair' },
      { id: 'bus_wash', name: 'Foam Pressure Wash', description: 'Clean monsoon mud & polish livery', price: 110, effect: 'wash' },
    ],
  },
];

export const TRAFFIC_LIGHTS: TrafficLightDef[] = [
  { id: 'tl_n', junctionX: 0, junctionZ: 0, axis: 'ns', posX: -9.8, posZ: 10.5, stopLineZ: 10.8, dirSign: -1, facingAngle: Math.PI },
  { id: 'tl_s', junctionX: 0, junctionZ: 0, axis: 'ns', posX: 9.8, posZ: -10.5, stopLineZ: -10.8, dirSign: 1, facingAngle: 0 },
  { id: 'tl_e', junctionX: 0, junctionZ: 0, axis: 'ew', posX: -11.5, posZ: -8.6, stopLineX: -11.5, dirSign: 1, facingAngle: -Math.PI / 2 },
  { id: 'tl_w', junctionX: 0, junctionZ: 0, axis: 'ew', posX: 11.5, posZ: 8.6, stopLineX: 11.5, dirSign: -1, facingAngle: Math.PI / 2 },
];

export function getSignalState(timeSec: number, axis: 'ns' | 'ew'): 'green' | 'amber' | 'red' {
  const c = ((timeSec % 28) + 28) % 28;
  if (axis === 'ns') {
    if (c < 11) return 'green';
    if (c < 14) return 'amber';
    return 'red';
  }
  if (c < 14) return 'red';
  if (c < 25) return 'green';
  return 'amber';
}

export function createStaticColliders(): ColliderBox[] {
  return [];
}

/**
 * Ultra-fast circle vs collider test with broad-phase early-reject bounding check.
 */
export function testCircleVsColliders(
  x: number,
  z: number,
  r: number,
  colliders: ColliderBox[]
): { hit: ColliderBox; pushX: number; pushZ: number } | null {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.radius !== undefined) {
      const minD = r + c.radius;
      const dx = x - c.x;
      if (dx > minD || dx < -minD) continue;
      const dz = z - c.z;
      if (dz > minD || dz < -minD) continue;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD) {
        const d = Math.sqrt(dSq) || 0.001;
        const pen = minD - d;
        return { hit: c, pushX: (dx / d) * pen, pushZ: (dz / d) * pen };
      }
      continue;
    }

    // Fast broad-phase reject before trig
    const maxR = c.halfX + c.halfZ + r;
    const dx = x - c.x;
    if (dx > maxR || dx < -maxR) continue;
    const dz = z - c.z;
    if (dz > maxR || dz < -maxR) continue;

    const ang = -(c.rotY ?? 0);
    const cos = ang === 0 ? 1 : Math.cos(ang);
    const sin = ang === 0 ? 0 : Math.sin(ang);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const closestX = Math.max(-c.halfX, Math.min(c.halfX, lx));
    const closestZ = Math.max(-c.halfZ, Math.min(c.halfZ, lz));
    const diffX = lx - closestX;
    const diffZ = lz - closestZ;
    const dSq = diffX * diffX + diffZ * diffZ;
    if (dSq < r * r) {
      const d = Math.sqrt(dSq) || 0.001;
      const pen = r - d;
      const nxL = dSq > 0.00001 ? diffX / d : Math.abs(lx / c.halfX) > Math.abs(lz / c.halfZ) ? Math.sign(lx || 1) : 0;
      const nzL = dSq > 0.00001 ? diffZ / d : Math.abs(lx / c.halfX) > Math.abs(lz / c.halfZ) ? 0 : Math.sign(lz || 1);
      const cosW = ang === 0 ? 1 : Math.cos(-ang);
      const sinW = ang === 0 ? 0 : Math.sin(-ang);
      return {
        hit: c,
        pushX: (nxL * cosW - nzL * sinW) * pen,
        pushZ: (nxL * sinW + nzL * cosW) * pen,
      };
    }
  }
  return null;
}
