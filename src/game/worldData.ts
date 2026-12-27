import { BusStopDef, ColliderBox, ShopDefinition, TrafficLightDef } from './types';

export const WORLD_HALF_SIZE = 320;
export const RING_COORD = 180;
export const RIVER_CENTER_X = 108;
export const RIVER_HALF_WIDTH = 17; // river spans x = 91 .. 125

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
  const dx = x - (-200);
  const dz = z - (-200);
  return Math.hypot(dx, dz) < 115;
}

/**
 * Computes distance to the nearest paved road centerline (for flat roadbed grading & wrong-side checks).
 */
export function getRoadInfo(x: number, z: number): {
  onRoad: boolean;
  halfWidth: number;
  roadId: 'nh' | 'town_ew' | 'ring_n' | 'ring_s' | 'ring_e' | 'ring_w' | 'terminal' | 'none';
  wrongSideForYaw: (yaw: number) => boolean;
} {
  // Check bus terminal apron (x: -66..-18, z: 32..68)
  if (x >= -64 && x <= -10 && z >= 34 && z <= 66) {
    return { onRoad: true, halfWidth: 30, roadId: 'terminal', wrongSideForYaw: () => false };
  }

  // Main 4-lane NH highway along x = 0
  if (Math.abs(x) <= 8.5 && Math.abs(z) <= 235) {
    return {
      onRoad: true,
      halfWidth: 8.0,
      roadId: 'nh',
      wrongSideForYaw: (yaw: number) => {
        // Forward direction for Three.js bus where local -Z is front:
        const fwdZ = -Math.cos(yaw);
        // Going North (fwdZ < -0.5): Indian LEFT lane is x < 0. Right side (wrong) is x > 1.8.
        if (fwdZ < -0.5 && x > 1.9 && Math.abs(z) > 12) return true;
        // Going South (fwdZ > 0.5): Indian LEFT lane is x > 0. Right side (wrong) is x < -1.8.
        if (fwdZ > 0.5 && x < -1.9 && Math.abs(z) > 12) return true;
        return false;
      },
    };
  }

  // Town Avenue along z = 0
  if (Math.abs(z) <= 6.5 && Math.abs(x) <= 220) {
    return {
      onRoad: true,
      halfWidth: 6.0,
      roadId: 'town_ew',
      wrongSideForYaw: (yaw: number) => {
        const fwdX = -Math.sin(yaw);
        // Going East (fwdX > 0.5): Indian LEFT lane is z < 0. Wrong is z > 1.8.
        if (fwdX > 0.5 && z > 1.8 && Math.abs(x) > 12) return true;
        // Going West (fwdX < -0.5): Indian LEFT lane is z > 0. Wrong is z < -1.8.
        if (fwdX < -0.5 && z < -1.8 && Math.abs(x) > 12) return true;
        return false;
      },
    };
  }

  // Outer Ring Roads
  if (Math.abs(z + RING_COORD) <= 6.5 && Math.abs(x) <= RING_COORD + 7) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_n', wrongSideForYaw: () => false };
  }
  if (Math.abs(z - RING_COORD) <= 6.5 && Math.abs(x) <= RING_COORD + 7) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_s', wrongSideForYaw: () => false };
  }
  if (Math.abs(x - RING_COORD) <= 6.5 && Math.abs(z) <= RING_COORD + 7) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_e', wrongSideForYaw: () => false };
  }
  if (Math.abs(x + RING_COORD) <= 6.5 && Math.abs(z) <= RING_COORD + 7) {
    return { onRoad: true, halfWidth: 6.0, roadId: 'ring_w', wrongSideForYaw: () => false };
  }

  return { onRoad: false, halfWidth: 0, roadId: 'none', wrongSideForYaw: () => false };
}

/**
 * Deterministic height function for Kerala terrain, river channel, bridge arches, and Munnar mountain peak.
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

  // Keep roads, junction, town, bus terminal, and petrol station flat at y = 0
  const roadDistNH = Math.abs(x);
  const roadDistEW = Math.abs(z);
  const ringDist = Math.min(
    Math.abs(x - RING_COORD),
    Math.abs(x + RING_COORD),
    Math.abs(z - RING_COORD),
    Math.abs(z + RING_COORD)
  );
  const inTerminal = x > -72 && x < -4 && z > 24 && z < 72;
  const inTownCore = Math.abs(x) < 75 && Math.abs(z) < 75;

  // River bed depression
  if (dRiver < RIVER_HALF_WIDTH + 6 && !onBridgeZ) {
    const norm = Math.min(1, dRiver / (RIVER_HALF_WIDTH + 6));
    return -3.2 * (1 - norm * norm);
  }

  // High-altitude Western Ghats / Munnar mountain hills in the NW sector
  const mDist = Math.hypot(x + 235, z + 235);
  let mountain = 0;
  if (mDist < 145) {
    const t = 1 - mDist / 145;
    mountain = t * t * 34;
  }
  // Secondary scenic hill behind NE and SW perimeter
  const hillNE = Math.max(0, 1 - Math.hypot(x - 260, z + 250) / 130);
  const hillSW = Math.max(0, 1 - Math.hypot(x + 270, z - 250) / 140);
  const outerHills =
    (Math.sin(x * 0.018) * Math.cos(z * 0.018) * 3.5 +
      Math.sin(x * 0.042 + z * 0.03) * 1.4) +
    hillNE * hillNE * 22 +
    hillSW * hillSW * 20;

  // Flatten smoothly around roads and town core
  const distToNearestFlat = Math.min(
    roadDistNH < 14 ? roadDistNH : 999,
    roadDistEW < 12 ? roadDistEW : 999,
    ringDist < 12 && Math.abs(x) < RING_COORD + 12 && Math.abs(z) < RING_COORD + 12 ? ringDist : 999
  );
  if (inTownCore || inTerminal) return 0;

  // Gentle elevation boost on road up near Munnar peak (but keep playable)
  const blendFlat =
    distToNearestFlat < 12
      ? Math.max(0, (distToNearestFlat - 8) / 4)
      : 1;

  const h = (mountain + outerHills * 0.55) * blendFlat;
  // Don't dip terrain below 0 except river
  return Math.max(0, h);
}

/**
 * Returns the surface height including bridge deck for driving/walking physics.
 */
export function roadSurfaceHeightAt(x: number, z: number): number {
  const dRiver = Math.abs(x - RIVER_CENTER_X);
  const onBridgeZ =
    Math.abs(z) < 7.2 || Math.abs(z - RING_COORD) < 7.2 || Math.abs(z + RING_COORD) < 7.2;
  if (onBridgeZ && dRiver < RIVER_HALF_WIDTH + 10) {
    const t = Math.max(0, 1 - dRiver / (RIVER_HALF_WIDTH + 10));
    return Math.sin(t * Math.PI * 0.5) * 3.0;
  }
  return Math.max(0, groundHeightAt(x, z));
}

export function getZoneNameAt(x: number, z: number): string {
  if (isInHighAltitudeSnowZone(x, z)) return 'Munnar High Range';
  if (Math.abs(x - RIVER_CENTER_X) < 30) return 'Alappuzha Backwaters';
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
  { id: 'kochi_north', name: 'Edappally Junction', code: 'EDP', x: -10.8, z: -58, rotY: Math.PI / 2, zone: 'highway', fareBase: 35 },
  { id: 'alappuzha', name: 'Alappuzha Backwaters', code: 'ALP', x: 76, z: -9.5, rotY: 0, zone: 'backwater', fareBase: 40 },
  { id: 'thrissur', name: 'Thrissur Roundabout', code: 'TSR', x: 170, z: -55, rotY: Math.PI / 2, zone: 'town', fareBase: 55 },
  { id: 'kottayam', name: 'Kottayam Tea Stop', code: 'KTM', x: 10.8, z: 122, rotY: -Math.PI / 2, zone: 'village', fareBase: 45 },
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
    rotY: Math.PI / 2, // doorway faces +X toward main road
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
    rotY: 0, // doorway faces +Z toward Town Ave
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
    rotY: Math.PI, // faces -Z toward Town Ave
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
    rotY: -Math.PI / 2, // faces -X toward NH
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
    rotY: 0, // faces +Z toward Town Ave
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
  // Northbound (-Z) traffic on left side (-X) stops at z = +10.5
  { id: 'tl_n', junctionX: 0, junctionZ: 0, axis: 'ns', posX: -9.8, posZ: 10.5, stopLineZ: 10.8, dirSign: -1, facingAngle: Math.PI },
  // Southbound (+Z) traffic on left side (+X) stops at z = -10.5
  { id: 'tl_s', junctionX: 0, junctionZ: 0, axis: 'ns', posX: 9.8, posZ: -10.5, stopLineZ: -10.8, dirSign: 1, facingAngle: 0 },
  // Eastbound (+X) traffic on left side (-Z) stops at x = -11.5
  { id: 'tl_e', junctionX: 0, junctionZ: 0, axis: 'ew', posX: -11.5, posZ: -8.6, stopLineX: -11.5, dirSign: 1, facingAngle: -Math.PI / 2 },
  // Westbound (-X) traffic on left side (+Z) stops at x = +11.5
  { id: 'tl_w', junctionX: 0, junctionZ: 0, axis: 'ew', posX: 11.5, posZ: 8.6, stopLineX: 11.5, dirSign: -1, facingAngle: Math.PI / 2 },
];

/**
 * Computes current Kochi Junction signal state cleanly.
 * Cycle = 28s: 0-11 NS Green, 11-14 NS Amber, 14-25 EW Green, 25-28 EW Amber.
 */
export function getSignalState(timeSec: number, axis: 'ns' | 'ew'): 'green' | 'amber' | 'red' {
  const c = ((timeSec % 28) + 28) % 28;
  if (axis === 'ns') {
    if (c < 11) return 'green';
    if (c < 14) return 'amber';
    return 'red';
  }
  // ew
  if (c < 14) return 'red';
  if (c < 25) return 'green';
  return 'amber';
}

export function createStaticColliders(): ColliderBox[] {
  return [];
}

/**
 * Checks whether a point (with radius r) collides with any box/circle collider.
 * Returns pushout vector (dx, dz) if colliding, or null.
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

    // Oriented box vs circle (transform circle into collider local space)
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
      // Transform push normal back to world space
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
