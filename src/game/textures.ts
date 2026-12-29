import * as THREE from 'three';
import { BusCustomization } from './types';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function heightToNormalCanvas(
  heightData: Float32Array,
  size: number,
  strength: number
): HTMLCanvasElement {
  const [nCanvas, nCtx] = makeCanvas(size, size);
  const img = nCtx.createImageData(size, size);
  const d = img.data;
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const tl = heightData[ym * size + xm];
      const t = heightData[ym * size + x];
      const tr = heightData[ym * size + xp];
      const l = heightData[y * size + xm];
      const r = heightData[y * size + xp];
      const bl = heightData[yp * size + xm];
      const b = heightData[yp * size + x];
      const br = heightData[yp * size + xp];
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  nCtx.putImageData(img, 0, 0);
  return nCanvas;
}

function makeHashNoise(size: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  for (let i = 0; i < out.length; i++) {
    const s = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453;
    out[i] = s - Math.floor(s);
  }
  return out;
}

function makeTileableFbm(size: number, seed: number, octaves = 3): Float32Array {
  const out = new Float32Array(size * size);
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) {
    const s = Math.sin((i + 17) * 91.345 + seed * 41.721) * 29483.219;
    grid[i] = s - Math.floor(s);
  }
  const mask = size - 1;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const step = Math.max(1, size >> (o + 3));
    for (let y = 0; y < size; y++) {
      const y0 = Math.floor(y / step) * step;
      const y1 = (y0 + step) & mask;
      const fy = (y - y0) / step;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const x0 = Math.floor(x / step) * step;
        const x1 = (x0 + step) & mask;
        const fx = (x - x0) / step;
        const sx = fx * fx * (3 - 2 * fx);
        const v00 = grid[y0 * size + x0];
        const v10 = grid[y0 * size + x1];
        const v01 = grid[y1 * size + x0];
        const v11 = grid[y1 * size + x1];
        const top = v00 + (v10 - v00) * sx;
        const bot = v01 + (v11 - v01) * sx;
        out[y * size + x] += (top + (bot - top) * sy) * amp;
      }
    }
    norm += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

export interface ProceduralTexturePack {
  roadMain: THREE.CanvasTexture;
  roadHighway: THREE.CanvasTexture;
  roadRoughness: THREE.CanvasTexture;
  roadNormal: THREE.CanvasTexture;
  dirtAlbedo: THREE.CanvasTexture;
  dirtNormal: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  grassNormal: THREE.CanvasTexture;
  roofTile: THREE.CanvasTexture;
  roofTileNormal: THREE.CanvasTexture;
  wallCream: THREE.CanvasTexture;
  wallOchre: THREE.CanvasTexture;
  wallTeal: THREE.CanvasTexture;
  wallBrick: THREE.CanvasTexture;
  wallNormal: THREE.CanvasTexture;
  concrete: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  woodNormal: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  volumetricCone: THREE.CanvasTexture;
  lightPool: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  zebra: THREE.CanvasTexture;
  shopFloor: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Two-lane Kerala road (yellow center divider, white shoulder edge lines, asphalt grain)
  const [rCanvas, rCtx] = makeCanvas(512, 512);
  rCtx.fillStyle = '#383d42';
  rCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 42 + Math.floor(Math.random() * 34);
    rCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    rCtx.fillRect(x, y, 2, 2);
  }
  // Subtle tire wear tracks on left & right lanes
  rCtx.fillStyle = 'rgba(20,22,25,0.22)';
  rCtx.fillRect(85, 0, 48, 512);
  rCtx.fillRect(150, 0, 48, 512);
  rCtx.fillRect(314, 0, 48, 512);
  rCtx.fillRect(379, 0, 48, 512);
  // White shoulder edges
  rCtx.fillStyle = '#e8e4da';
  rCtx.fillRect(16, 0, 10, 512);
  rCtx.fillRect(486, 0, 10, 512);
  // Indian center dashed yellow line
  rCtx.fillStyle = '#f2b705';
  for (let y = 0; y < 512; y += 64) {
    rCtx.fillRect(250, y + 6, 12, 42);
  }
  const roadMain = finalizeTexture(rCanvas, aniso, 1, 1);

  // 2. Four-lane NH Highway texture
  const [hCanvas, hCtx] = makeCanvas(512, 512);
  hCtx.fillStyle = '#32373c';
  hCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 7000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 38 + Math.floor(Math.random() * 32);
    hCtx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    hCtx.fillRect(x, y, 2, 2);
  }
  // Edge lines
  hCtx.fillStyle = '#e5e7eb';
  hCtx.fillRect(10, 0, 8, 512);
  hCtx.fillRect(494, 0, 8, 512);
  // Lane dashes (white)
  for (let y = 0; y < 512; y += 64) {
    hCtx.fillRect(126, y + 8, 6, 36);
    hCtx.fillRect(380, y + 8, 6, 36);
  }
  // Double yellow median lines
  hCtx.fillStyle = '#f5b700';
  hCtx.fillRect(245, 0, 7, 512);
  hCtx.fillRect(260, 0, 7, 512);
  const roadHighway = finalizeTexture(hCanvas, aniso, 1, 1);

  // 3. Asphalt roughness map (linear)
  const [rrCanvas, rrCtx] = makeCanvas(256, 256);
  rrCtx.fillStyle = '#b8b8b8';
  rrCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const g = 140 + Math.floor(Math.random() * 90);
    rrCtx.fillStyle = `rgb(${g},${g},${g})`;
    rrCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  const roadRoughness = finalizeTexture(rrCanvas, aniso, 1, 1, false);

  // 4. Sidewalk interlocking tiles (Indian footpath)
  const [swCanvas, swCtx] = makeCanvas(256, 256);
  swCtx.fillStyle = '#9e9b93';
  swCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      const shade = 148 + ((x + y) % 64 === 0 ? 12 : -8) + Math.floor(Math.random() * 8);
      swCtx.fillStyle = `rgb(${shade},${shade - 3},${shade - 8})`;
      swCtx.fillRect(x + 2, y + 2, 28, 28);
    }
  }
  const sidewalk = finalizeTexture(swCanvas, aniso, 2, 2);

  // 5. Tropical Kerala grass
  const [gCanvas, gCtx] = makeCanvas(512, 512);
  gCtx.fillStyle = '#3f6c2e';
  gCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 46 + Math.floor(Math.random() * 38);
    const g = 88 + Math.floor(Math.random() * 48);
    const b = 32 + Math.floor(Math.random() * 26);
    gCtx.fillStyle = `rgb(${r},${g},${b})`;
    gCtx.fillRect(x, y, 3, 4);
  }
  const grass = finalizeTexture(gCanvas, aniso, 28, 28);

  // 6. Mangalore terracotta roof tiles
  const [rtCanvas, rtCtx] = makeCanvas(256, 256);
  rtCtx.fillStyle = '#8d3622';
  rtCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 24) {
    for (let x = 0; x < 256; x += 20) {
      const off = (Math.floor(y / 24) % 2) * 10;
      const shade = Math.floor(Math.random() * 24) - 12;
      rtCtx.fillStyle = `rgb(${164 + shade},${68 + Math.floor(shade * 0.6)},${42 + Math.floor(shade * 0.4)})`;
      rtCtx.fillRect((x + off) % 256, y + 1, 18, 21);
      rtCtx.fillStyle = 'rgba(0,0,0,0.22)';
      rtCtx.fillRect((x + off) % 256, y + 21, 18, 3);
    }
  }
  const roofTile = finalizeTexture(rtCanvas, aniso, 2, 2);

  // Helper for plaster wall textures with subtle weathering
  const makeWall = (base: string, variance: number) => {
    const [wc, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3200; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const a = Math.random() * variance;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(30,25,20,${a})`;
      ctx.fillRect(x, y, 4, 4);
    }
    // Lower damp band typical of monsoon Kerala walls
    const grad = ctx.createLinearGradient(0, 210, 0, 256);
    grad.addColorStop(0, 'rgba(30,36,28,0)');
    grad.addColorStop(1, 'rgba(30,36,28,0.24)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 210, 256, 46);
    return finalizeTexture(wc, aniso, 1, 1);
  };

  const wallCream = makeWall('#ede5d2', 0.04);
  const wallOchre = makeWall('#d8a85c', 0.05);
  const wallTeal = makeWall('#4a8383', 0.05);
  const wallBrick = makeWall('#a15540', 0.06);

  // 7. Concrete
  const concrete = makeWall('#9a9d9e', 0.06);

  // 8. Teak wood
  const [wdCanvas, wdCtx] = makeCanvas(256, 256);
  wdCtx.fillStyle = '#6c4226';
  wdCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 3) {
    const shade = Math.floor(Math.sin(y * 0.25) * 10 + Math.random() * 8);
    wdCtx.fillStyle = `rgb(${108 + shade},${66 + Math.floor(shade * 0.6)},${38 + Math.floor(shade * 0.4)})`;
    wdCtx.fillRect(0, y, 256, 3);
  }
  const wood = finalizeTexture(wdCanvas, aniso, 1, 1);

  // 9. Soft radial contact shadow
  const [csCanvas, csCtx] = makeCanvas(256, 256);
  const csGrad = csCtx.createRadialGradient(128, 128, 16, 128, 128, 124);
  csGrad.addColorStop(0, 'rgba(0,0,0,0.68)');
  csGrad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  csGrad.addColorStop(1, 'rgba(0,0,0,0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(csCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;

  // 10. Zebra crossing
  const [zCanvas, zCtx] = makeCanvas(256, 128);
  zCtx.clearRect(0, 0, 256, 128);
  zCtx.fillStyle = 'rgba(242,240,234,0.92)';
  for (let x = 8; x < 248; x += 36) {
    zCtx.fillRect(x, 10, 20, 108);
  }
  const zebra = new THREE.CanvasTexture(zCanvas);
  zebra.colorSpace = THREE.SRGBColorSpace;
  zebra.anisotropy = aniso;
  zebra.needsUpdate = true;

  // 11. Shop tiled interior floor
  const [sfCanvas, sfCtx] = makeCanvas(256, 256);
  sfCtx.fillStyle = '#d8d2c5';
  sfCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      sfCtx.fillStyle = ((x + y) / 64) % 2 === 0 ? '#dfd9cc' : '#c7c0b0';
      sfCtx.fillRect(x + 1, y + 1, 62, 62);
    }
  }
  const shopFloor = finalizeTexture(sfCanvas, aniso, 2, 2);

  // 12. Procedural PBR Normal Maps (linear NoColorSpace, max anisotropy)
  const nSize = 128;

  // Asphalt micro-aggregate + subtle longitudinal tire track relief
  const roadNoise = makeHashNoise(nSize, 1.3);
  const roadH = new Float32Array(nSize * nSize);
  for (let y = 0; y < nSize; y++) {
    for (let x = 0; x < nSize; x++) {
      const u = x / nSize;
      const trackDip =
        Math.exp(-Math.pow((u - 0.23) * 14, 2)) +
        Math.exp(-Math.pow((u - 0.37) * 14, 2)) +
        Math.exp(-Math.pow((u - 0.63) * 14, 2)) +
        Math.exp(-Math.pow((u - 0.77) * 14, 2));
      roadH[y * nSize + x] = roadNoise[y * nSize + x] * 0.72 - trackDip * 0.18;
    }
  }
  const roadNormal = finalizeTexture(heightToNormalCanvas(roadH, nSize, 1.7), aniso, 1, 1, false);

  // Red laterite Kerala dirt/mud road albedo + normal
  const [dCanvas, dCtx] = makeCanvas(256, 256);
  dCtx.fillStyle = '#8b4e2d';
  dCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const shade = Math.floor((Math.random() - 0.5) * 44);
    dCtx.fillStyle = `rgb(${139 + shade},${78 + Math.floor(shade * 0.65)},${45 + Math.floor(shade * 0.5)})`;
    dCtx.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  // Subtle wheel ruts
  dCtx.fillStyle = 'rgba(48,24,12,0.28)';
  dCtx.fillRect(46, 0, 34, 256);
  dCtx.fillRect(176, 0, 34, 256);
  const dirtAlbedo = finalizeTexture(dCanvas, aniso, 1, 8);
  const dirtFbm = makeTileableFbm(nSize, 3.7, 3);
  const dirtNoise = makeHashNoise(nSize, 4.9);
  const dirtH = new Float32Array(nSize * nSize);
  for (let i = 0; i < dirtH.length; i++) dirtH[i] = dirtFbm[i] * 0.68 + dirtNoise[i] * 0.32;
  const dirtNormal = finalizeTexture(heightToNormalCanvas(dirtH, nSize, 2.4), aniso, 1, 8, false);

  // Grass micro-relief normal
  const grassFbm = makeTileableFbm(nSize, 8.1, 3);
  const grassNoise = makeHashNoise(nSize, 9.4);
  const grassH = new Float32Array(nSize * nSize);
  for (let i = 0; i < grassH.length; i++) grassH[i] = grassFbm[i] * 0.5 + grassNoise[i] * 0.5;
  const grassNormal = finalizeTexture(heightToNormalCanvas(grassH, nSize, 1.85), aniso, 28, 28, false);

  // Sidewalk interlocking paver joints normal
  const swH = new Float32Array(nSize * nSize);
  for (let y = 0; y < nSize; y++) {
    for (let x = 0; x < nSize; x++) {
      const gx = x % 16;
      const gy = y % 16;
      const bevel = gx === 0 || gy === 0 || gx === 15 || gy === 15 ? 0.15 : 0.85;
      swH[y * nSize + x] = bevel + (Math.sin(x * 1.7 + y * 2.3) * 0.04);
    }
  }
  const sidewalkNormal = finalizeTexture(heightToNormalCanvas(swH, nSize, 2.2), aniso, 2, 2, false);

  // Mangalore terracotta tile ridges normal
  const rtH = new Float32Array(nSize * nSize);
  for (let y = 0; y < nSize; y++) {
    const row = Math.floor(y / 12);
    const ry = (y % 12) / 12;
    const off = (row % 2) * 5;
    for (let x = 0; x < nSize; x++) {
      const rx = ((x + off) % 10) / 10;
      const arch = Math.sin(rx * Math.PI) * 0.65;
      const overlap = ry > 0.88 ? 0.12 : 0.3 + ry * 0.55;
      rtH[y * nSize + x] = arch * 0.65 + overlap * 0.35;
    }
  }
  const roofTileNormal = finalizeTexture(heightToNormalCanvas(rtH, nSize, 2.6), aniso, 2, 2, false);

  // Weathered plaster wall normal
  const wallFbm = makeTileableFbm(nSize, 12.2, 3);
  const wallNormal = finalizeTexture(heightToNormalCanvas(wallFbm, nSize, 1.35), aniso, 1, 1, false);

  // Teak wood grain normal
  const woodH = new Float32Array(nSize * nSize);
  const woodNoise = makeHashNoise(nSize, 15.6);
  for (let y = 0; y < nSize; y++) {
    for (let x = 0; x < nSize; x++) {
      const plank = y % 16 === 0 ? -0.35 : 0;
      woodH[y * nSize + x] =
        0.5 + Math.sin(y * 0.45 + Math.sin(x * 0.12) * 1.4) * 0.25 + woodNoise[y * nSize + x] * 0.12 + plank;
    }
  }
  const woodNormal = finalizeTexture(heightToNormalCanvas(woodH, nSize, 1.9), aniso, 1, 1, false);

  // Rock normal map
  const rockFbm = makeTileableFbm(nSize, 21.8, 4);
  const rockNormal = finalizeTexture(heightToNormalCanvas(rockFbm, nSize, 2.8), aniso, 1, 1, false);

  // Tileable animated water ripple normal map
  const waterH = new Float32Array(nSize * nSize);
  for (let y = 0; y < nSize; y++) {
    const v = (y / nSize) * Math.PI * 2;
    for (let x = 0; x < nSize; x++) {
      const u = (x / nSize) * Math.PI * 2;
      waterH[y * nSize + x] =
        Math.sin(u * 2 + Math.cos(v * 3) * 0.8) * 0.28 +
        Math.cos(v * 4 - Math.sin(u * 2) * 0.7) * 0.24 +
        Math.sin((u + v) * 5) * 0.14 +
        Math.cos((u * 3 - v * 2) * 2) * 0.12;
    }
  }
  const waterNormal = finalizeTexture(heightToNormalCanvas(waterH, nSize, 1.9), aniso, 2, 16, false);

  // Soft vertical gradient texture for volumetric light cones
  const [vcCanvas, vcCtx] = makeCanvas(64, 256);
  const vcGrad = vcCtx.createLinearGradient(0, 0, 0, 256);
  vcGrad.addColorStop(0.0, 'rgba(255,244,210,0.85)');
  vcGrad.addColorStop(0.18, 'rgba(255,232,182,0.45)');
  vcGrad.addColorStop(0.65, 'rgba(255,214,150,0.12)');
  vcGrad.addColorStop(1.0, 'rgba(255,214,150,0.0)');
  vcCtx.fillStyle = vcGrad;
  vcCtx.fillRect(0, 0, 64, 256);
  const volumetricCone = new THREE.CanvasTexture(vcCanvas);
  volumetricCone.colorSpace = THREE.SRGBColorSpace;
  volumetricCone.needsUpdate = true;

  // Soft radial light pool disc for nighttime road illumination beneath streetlamps
  const [lpCanvas, lpCtx] = makeCanvas(128, 128);
  const lpGrad = lpCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  lpGrad.addColorStop(0.0, 'rgba(255,220,145,0.75)');
  lpGrad.addColorStop(0.45, 'rgba(255,196,105,0.32)');
  lpGrad.addColorStop(1.0, 'rgba(255,180,85,0.0)');
  lpCtx.fillStyle = lpGrad;
  lpCtx.fillRect(0, 0, 128, 128);
  const lightPool = new THREE.CanvasTexture(lpCanvas);
  lightPool.colorSpace = THREE.SRGBColorSpace;
  lightPool.needsUpdate = true;

  return {
    roadMain,
    roadHighway,
    roadRoughness,
    roadNormal,
    dirtAlbedo,
    dirtNormal,
    sidewalk,
    sidewalkNormal,
    grass,
    grassNormal,
    roofTile,
    roofTileNormal,
    wallCream,
    wallOchre,
    wallTeal,
    wallBrick,
    wallNormal,
    concrete,
    wood,
    woodNormal,
    rockNormal,
    waterNormal,
    volumetricCone,
    lightPool,
    contactShadow,
    zebra,
    shopFloor,
    dispose: () => {
      [
        roadMain,
        roadHighway,
        roadRoughness,
        roadNormal,
        dirtAlbedo,
        dirtNormal,
        sidewalk,
        sidewalkNormal,
        grass,
        grassNormal,
        roofTile,
        roofTileNormal,
        wallCream,
        wallOchre,
        wallTeal,
        wallBrick,
        wallNormal,
        concrete,
        wood,
        woodNormal,
        rockNormal,
        waterNormal,
        volumetricCone,
        lightPool,
        contactShadow,
        zebra,
        shopFloor,
      ].forEach((t) => t.dispose());
    },
  };
}

export function createBusSideLiveryTexture(custom: BusCustomization): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 320);

  // Base body paint
  ctx.fillStyle = custom.primaryColor;
  ctx.fillRect(0, 0, 1024, 320);

  // Lower skirt band
  ctx.fillStyle = custom.secondaryColor;
  ctx.fillRect(0, 0, 1024, 118);

  // Classic Kerala sweeping stripe wave
  ctx.fillStyle = custom.stripeColor;
  ctx.beginPath();
  ctx.moveTo(0, 178);
  ctx.bezierCurveTo(280, 130, 560, 224, 1024, 152);
  ctx.lineTo(1024, 186);
  ctx.bezierCurveTo(560, 258, 280, 166, 0, 212);
  ctx.closePath();
  ctx.fill();

  // Accent thin pinstripe
  ctx.fillStyle = custom.secondaryColor;
  ctx.fillRect(0, 222, 1024, 8);

  // Lower dark bumper trim shadow
  ctx.fillStyle = '#181c22';
  ctx.fillRect(0, 294, 1024, 26);

  // Brand emblem & route typography
  ctx.fillStyle = custom.liveryId === 'ksrtc' ? '#1f1f1f' : '#ffffff';
  ctx.font = 'bold 34px "Chakra Petch", sans-serif';
  ctx.fillText(
    custom.liveryId === 'ksrtc'
      ? 'KSRTC SWIFT'
      : custom.liveryId === 'private_blue'
      ? 'RIDESTAR EXPRESS'
      : custom.liveryId === 'forest_green'
      ? 'MALABAR LINK'
      : custom.liveryId === 'royal_white'
      ? 'TRAVANCORE ROYAL'
      : 'RIDESTAR CUSTOM',
    52,
    68
  );

  ctx.fillStyle = custom.liveryId === 'ksrtc' ? '#8d161b' : '#f5b700';
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(custom.routeLabel || 'KOCHI — MUNNAR', 54, 98);

  // Side decorative gold/silver panel line
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 128, 988, 152);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createNumberPlateTexture(plateText: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#f5be18'; // Indian commercial yellow plate
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(14, 14, 46, 100);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('IND', 20, 92);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 54px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((plateText || 'KL 01 AN 4721').toUpperCase().slice(0, 14), 282, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSignTexture(
  title: string,
  subtitle: string,
  bgColor: string,
  textColor: string,
  accentColor?: string
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 160);
  if (accentColor) {
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, 512, 16);
    ctx.fillRect(0, 144, 512, 16);
  }
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 46px "Chakra Petch", sans-serif';
  ctx.fillText(title, 256, 68);
  if (subtitle) {
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.globalAlpha = 0.88;
    ctx.fillText(subtitle, 256, 114);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createDashboardTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 160);
  ctx.fillStyle = '#14191e';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 152);

  // Left: Speedometer dial
  ctx.beginPath();
  ctx.arc(140, 86, 56, Math.PI * 0.75, Math.PI * 2.25);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4;
  ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(140 + Math.cos(a) * 44, 86 + Math.sin(a) * 44);
    ctx.lineTo(140 + Math.cos(a) * 54, 86 + Math.sin(a) * 54);
    ctx.strokeStyle = i >= 8 ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('KM/H', 140, 128);

  // Center LCD cluster
  ctx.fillStyle = '#07241e';
  ctx.fillRect(216, 40, 80, 78);
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 2;
  ctx.strokeRect(216, 40, 80, 78);
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('RIDESTAR', 256, 70);
  ctx.font = '12px monospace';
  ctx.fillText('KL-BUS', 256, 98);

  // Right: RPM & Fuel dial
  ctx.beginPath();
  ctx.arc(372, 86, 56, Math.PI * 0.75, Math.PI * 2.25);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('RPM', 372, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createDestinationBoardTexture(text: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = '#090b0f';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#2a2f3a';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 88);
  ctx.fillStyle = '#ff9f1c';
  ctx.font = 'bold 38px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((text || 'KOCHI — MUNNAR').toUpperCase().slice(0, 22), 256, 49);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
