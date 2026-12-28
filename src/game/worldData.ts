import { BusStopDef, ColliderBox, ShopDefinition, TrafficLightDef } from './types';

export const WORLD_HALF_SIZE = 500;
export const RING_COORD = 180;
export const RIVER_CENTER_X = 108;
export const RIVER_HALF_WIDTH = 17; // river spans x = 91 .. 125

// ---------- CHURAM (SABARIMALA WINDING MOUNTAIN GHAT ROAD) ----------
export interface ChuramPoint {
  x: number;
  z: number;
  y: number;
}

/**
 * Hand-crafted wide hairpin ghat road (Churam) climbing smoothly from
 * Pamba Foothill Junction (-180, 180, y=0) up to Sabarimala Hill Terminal (-385, 345, y=24m).
 */
export const CHURAM_CONTROL_POINTS: ChuramPoint[] = [
  { x: -180, z: 180, y: 0.0 },
  { x: -215, z: 192, y: 1.6 },
  { x: -255, z: 205, y: 3.8 },
  { x: -285, z: 224, y: 6.2 },
  { x: -252, z: 256, y: 9.0 },  // Hairpin 1
  { x: -216, z: 274, y: 11.4 },
  { x: -252, z: 298, y: 14.0 }, // Hairpin 2
  { x: -308, z: 300, y: 16.8 },
  { x: -348, z: 312, y: 19.6 },
  { x: -372, z: 336, y: 22.4 }, // Hairpin 3 approach
  { x: -385, z: 355, y: 24.0 }, // Sabarimala Hill Terminal arrival
];

export const CHURAM_HALF_WIDTH = 6.2;

/**
 * Pre-sampled smooth polyline along the Churam ghat road for super-fast height & road queries.
 */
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

/**
 * Returns closest distance and road elevation along the Sabarimala Churam ghat road.
 */
export function queryChuramRoad(x: number, z: number): { dist: number; height: number } {
  // Fast reject bounding box around Churam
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
 * Returns true if point lies on a river bridge corridor.
 */
export function isOnBridgeCorridor(x: number, z: number): boolean {
  const inRiverBand = Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 12;
  if (!inRiverBand) return false;
  return Math.abs(z) < 9 || Math.abs(z - RING_COORD) < 9 || Math.abs(z + RING_COORD) < 9;
}

/**
 * Returns true if (x, z) sits inside the high-altitude Munnar mountain snow zone.
 * Snow ONLY appears here — never across regular Kerala towns.
 */
export function isInHighAltitudeSnowZone(x: number, z: number): boolean {
  const dx = x - (-220);
  const dz = z - (-220);
  return Math.hypot(dx, dz) < 120;
}

/**
 * Checks if point is inside Sabarimala Hill Terminal apron at the top of the Churam.
 */
export function isInSabarimalaApron(x: number, z: number): boolean {
  return x >= -418 && x <= -355 && z >= 342 && z <= 402;
}

/**
 * Checks if point is inside Cochin International Airport apron/runway complex.
 */
export function isInAirportZone(x: number, z: number): boolean {
  return x >= 278 && x <= 470 && z >= -272 && z <= -118;
}

/**
 * Computes distance to the nearest paved road centerline (for flat roadbed grading & wrong-side checks).
 */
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
    | 'none';
  wrongSideForYaw: (yaw: number) => boolean;
} {
  // Check bus terminal apron (x: -66..-10, z: 34..66)
  if (x >= -64 && x <= -10 && z >= 34 && z <= 66) {
    return { onRoad: true, halfWidth: 30, roadId: 'terminal', wrongSideForYaw: () => false };
  }

  // Sabarimala hilltop terminal apron
  if (isInSabarimalaApron(x, z)) {
    return { onRoad: true, halfWidth: 30, roadId: 'churam', wrongSideForYaw: () => false };
  }

  // Airport complex & apron
  if (isInAirportZone(x, z)) {
    return { onRoad: true, halfWidth: 60, roadId: 'airport_exp', wrongSideForYaw: () => false };
  }

  // Main 4-lane NH highway along x = 0 (extended south to Pala Village z = 365)
  if (Math.abs(x) <= 8.5 && z >= -235 && z <= 365) {
    return {
      onRoad: true,
      halfWidth: 8.0,
      roadId: 'nh',
      wrongSideForYaw: (yaw: number) => {
        const fwdZ = -Math.cos(yaw);
        // Going North (fwdZ < -0.5): Indian LEFT lane is x < 0.
        if (fwdZ < -0.5 && x > 1.9 && Math.abs(z) > 12 && z < 340) return true;
        // Going South (fwdZ > 0.5): Indian LEFT lane is x > 0.
        if (fwdZ > 0.5 && x < -1.9 && Math.abs(z) > 12 && z < 340) return true;
        return false;
      },
    };
  }

  // Town Avenue along z = 0 (extended east to Kumarakom village link x = 320)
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

  // Outer Ring Roads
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

  // East Village Link (Kumarakom Backwater Village Road at x = 310, z: 0..180)
  if (Math.abs(x - 310) <= 6.5 && z >= -4 && z <= 184) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'village_spur', wrongSideForYaw: () => false };
  }

  // West Idukki Village Spur (z = 115, x: -290..-180)
  if (Math.abs(z - 115) <= 6.5 && x >= -295 && x <= -178) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'village_spur', wrongSideForYaw: () => false };
  }

  // Sabarimala Churam Mountain Slope Road
  const ch = queryChuramRoad(x, z);
  if (ch.dist <= CHURAM_HALF_WIDTH + 0.8) {
    return { onRoad: true, halfWidth: CHURAM_HALF_WIDTH, roadId: 'churam', wrongSideForYaw: () => false };
  }

  return { onRoad: false, halfWidth: 0, roadId: 'none', wrongSideForYaw: () => false };
}

/**
 * Deterministic height function for Kerala terrain, river channel, bridge arches,
 * Sabarimala Churam winding ghat slope road, and Munnar mountain peak.
 */
export function groundHeightAt(x: number, z: number): number {
  // Smooth arch bridge deck over river on road corridors
  const dRiver = Math.abs(x - RIVER_CENTER_X);
  const onBridgeZ =
    Math.abs(z) < 7.2 || Math.abs(z - RING_COORD) < 7.2 || Math.abs(z + RING_COORD) < 7.2;
  if (onBridgeZ && dRiver < RIVER_HALF_WIDTH + 10) {
    const t = Math.max(0, 1 - dRiver / (RIVER_HALF_WIDTH + 10));
    return Math.sin(t * Math.PI * 0.5) * 3.0;
  }

  // Flat paved zones: Cochin Airport, Sabarimala hilltop apron, Kochi town & terminal
  if (isInAirportZone(x, z)) return 0;
  if (isInSabarimalaApron(x, z)) return 24.0;
  const inTerminal = x > -72 && x < -4 && z > 24 && z < 72;
  const inTownCore = Math.abs(x) < 75 && Math.abs(z) < 75;
  if (inTownCore || inTerminal) return 0;

  // River bed depression
  if (dRiver < RIVER_HALF_WIDTH + 6 && !onBridgeZ) {
    const norm = Math.min(1, dRiver / (RIVER_HALF_WIDTH + 6));
    return -3.2 * (1 - norm * norm);
  }

  // Sabarimala Churam mountain roadbed carving & plateau blending
  const ch = queryChuramRoad(x, z);

  // Sabarimala Western Ghats massif in the SW corner around (-385, 355)
  const sabDist = Math.hypot(x + 390, z - 365);
  let sabHill = 0;
  if (sabDist < 240) {
    const t = 1 - sabDist / 240;
    sabHill = t * t * 32;
  }

  // Munnar high-altitude mountain hills in the NW sector
  const mDist = Math.hypot(x + 255, z + 255);
  let mountain = 0;
  if (mDist < 155) {
    const t = 1 - mDist / 155;
    mountain = t * t * 36;
  }

  // Background scenic hill ridge along far north & far south-east perimeter
  const hillNE = Math.max(0, 1 - Math.hypot(x - 420, z + 430) / 170);
  const hillSE = Math.max(0, 1 - Math.hypot(x - 460, z - 390) / 190);
  const outerHills =
    Math.sin(x * 0.015) * Math.cos(z * 0.015) * 3.8 +
    Math.sin(x * 0.036 + z * 0.028) * 1.4 +
    hillNE * hillNE * 24 +
    hillSE * hillSE * 24;

  // Keep primary flat road corridors level at y = 0
  const roadDistNH = Math.abs(x) < 14 && z >= -240 && z <= 380 ? Math.abs(x) : 999;
  const roadDistEW = Math.abs(z) < 12 && x >= -230 && x <= 330 ? Math.abs(z) : 999;
  const ringN = Math.abs(z + RING_COORD) < 12 && x >= -RING_COORD - 12 && x <= 310 ? Math.abs(z + RING_COORD) : 999;
  const ringS = Math.abs(z - RING_COORD) < 12 && x >= -RING_COORD - 12 && x <= 325 ? Math.abs(z - RING_COORD) : 999;
  const ringE = Math.abs(x - RING_COORD) < 12 && Math.abs(z) < RING_COORD + 12 ? Math.abs(x - RING_COORD) : 999;
  const ringW = Math.abs(x + RING_COORD) < 12 && Math.abs(z) < RING_COORD + 12 ? Math.abs(x + RING_COORD) : 999;
  const kumarakomLink = Math.abs(x - 310) < 12 && z >= -10 && z <= 190 ? Math.abs(x - 310) : 999;
  const idukkiLink = Math.abs(z - 115) < 12 && x >= -300 && x <= -175 ? Math.abs(z - 115) : 999;
  const airportEdge =
    x >= 265 && x <= 485 && z >= -285 && z <= -105
      ? Math.max(0, Math.min(x - 265, 485 - x, z + 285, -105 - z) < 14 ? 8 : 999)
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
    airportEdge
  );
  const blendFlat =
    distToNearestFlat < 12 ? Math.max(0, (distToNearestFlat - 8) / 4) : 1;

  // Base hills around world
  let h = Math.max(sabHill, mountain + outerHills * 0.5) * blendFlat;

  // Smoothly blend terrain right up to the Churam ghat roadbed so it hugs the mountainside!
  if (ch.dist < 30) {
    if (ch.dist <= CHURAM_HALF_WIDTH + 1.5) {
      return ch.height;
    }
    const blend = (ch.dist - (CHURAM_HALF_WIDTH + 1.5)) / (30 - (CHURAM_HALF_WIDTH + 1.5));
    const smooth = blend * blend * (3 - 2 * blend);
    h = ch.height * (1 - smooth) + h * smooth;
  }

  // Smooth transition apron around Sabarimala hilltop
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

/**
 * Returns the surface height including bridge decks & Churam mountain road for driving/walking physics.
 */
export function roadSurfaceHeightAt(x: number, z: number): number {
  const dRiver = Math.abs(x - RIVER_CENTER_X);
  const onBridgeZ =
    Math.abs(z) < 7.2 || Math.abs(z - RING_COORD) < 7.2 || Math.abs(z + RING_COORD) < 7.2;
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
  if (isInAirportZone(x, z)) return 'Cochin Intl Airport (COK)';
  if (x > 200 && z < -120) return 'Airport Expressway';
  if (x > 260 && z > 20) return 'Kumarakom Village';
  if (x < -195 && z > 75 && z < 160) return 'Idukki Spice Village';
  if (z > 280) return 'Pala Local Village';
  if (z > 220 && z <= 280 && Math.abs(x) < 75) return 'Medical College Hospital';
  if (isInHighAltitudeSnowZone(x, z)) return 'Munnar High Range';
  if (Math.abs(x - RIVER_CENTER_X) < 30 && Math.abs(z) < 200) return 'Alappuzha Backwaters';
  if (x >= -64 && x <= -12 && z >= 34 && z <= 66) return 'Kochi Bus Terminal';
  if (Math.abs(x - RING_COORD) < 30 && Math.abs(z) < 35) return 'Thrissur Roundabout';
  if (Math.abs(x) < 70 && Math.abs(z) < 70) return 'Kochi Town Centre';
  if (z > 130) return 'Kottayam Village Rd';
  if (z < -130) return 'Wayanad Forest Hwy';
  return 'NH 66 Kerala Corridor';
}

// ---------- BUS STOPS ----------
export const BUS_STOPS: BusStopDef[] = [
  { id: 'kochi_terminal', name: 'Kochi Bus Terminal', code: 'KCH', x: -10.8, z: 48, rotY: Math.PI / 2, zone: 'town', fareBase: 25 },
  { id: 'malabar_hospital', name: 'Malabar Hospital', code: 'MBH', x: 10.8, z: -62, rotY: -Math.PI / 2, zone: 'town', fareBase: 30 },
  { id: 'kochi_north', name: 'Edappally Junction', code: 'EDP', x: -10.8, z: -58, rotY: Math.PI / 2, zone: 'highway', fareBase: 35 },
  { id: 'alappuzha', name: 'Alappuzha Backwaters', code: 'ALP', x: 76, z: -9.5, rotY: 0, zone: 'backwater', fareBase: 40 },
  { id: 'thrissur', name: 'Thrissur Roundabout', code: 'TSR', x: 170, z: -55, rotY: Math.PI / 2, zone: 'town', fareBase: 55 },
  { id: 'kottayam', name: 'Kottayam Tea Stop', code: 'KTM', x: 10.8, z: 122, rotY: -Math.PI / 2, zone: 'village', fareBase: 45 },
  { id: 'medical_college', name: 'Medical College Hospital', code: 'MCH', x: 10.8, z: 252, rotY: -Math.PI / 2, zone: 'town', fareBase: 55 },
  { id: 'pala_village', name: 'Pala Village Square', code: 'PLA', x: -10.8, z: 326, rotY: Math.PI / 2, zone: 'village', fareBase: 65 },
  { id: 'idukki_village', name: 'Idukki Spice Village', code: 'IDK', x: -262, z: 124, rotY: Math.PI, zone: 'village', fareBase: 70 },
  { id: 'sabarimala', name: 'Sabarimala Hill Terminal', code: 'SBR', x: -372, z: 368, rotY: Math.PI / 2, zone: 'mountain', fareBase: 120 },
  { id: 'airport_hospital', name: 'Airport Care Hospital', code: 'ACH', x: 254, z: -170, rotY: 0, zone: 'town', fareBase: 75 },
  { id: 'cochin_airport', name: 'Cochin Intl Airport', code: 'COK', x: 320, z: -170, rotY: 0, zone: 'highway', fareBase: 110 },
  { id: 'kumarakom', name: 'Kumarakom Village', code: 'KMK', x: 300, z: 118, rotY: Math.PI / 2, zone: 'backwater', fareBase: 70 },
  { id: 'munnar', name: 'Munnar Hill Station', code: 'MNR', x: -170, z: -120, rotY: Math.PI / 2, zone: 'mountain', fareBase: 85 },
  { id: 'wayanad', name: 'Wayanad Forest Gate', code: 'WYD', x: -60, z: -170, rotY: 0, zone: 'village', fareBase: 65 },
];

// ---------- ENTERABLE SHOPS & BUILDINGS ----------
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
    malayalamSubtitle: 'Diesel, Air & Lubricants',
    category: 'petrol',
    x: 26,
    z: 34,
    rotY: -Math.PI / 2,
    width: 9,
    depth: 7.5,
    height: 4.2,
    wallColor: '#f1f5f9',
    accentColor: '#d97706',
    doorOffsetX: 0,
    counterPos: { x: 28, z: 34 },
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

// ---------- TRAFFIC LIGHTS (Kochi Junction x=0, z=0) ----------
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
 * Checks whether a point (with radius r) collides with any box/circle collider.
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
      const dx = x - c.x;
      const dz = z - c.z;
      const minD = r + c.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD) {
        const d = Math.sqrt(dSq) || 0.001;
        const pen = minD - d;
        return { hit: c, pushX: (dx / d) * pen, pushZ: (dz / d) * pen };
      }
      continue;
    }

    const dx = x - c.x;
    const dz = z - c.z;
    const ang = -(c.rotY ?? 0);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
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
      const cosW = Math.cos(-ang);
      const sinW = Math.sin(-ang);
      return {
        hit: c,
        pushX: (nxL * cosW - nzL * sinW) * pen,
        pushZ: (nxL * sinW + nzL * cosW) * pen,
      };
    }
  }
  return null;
}
