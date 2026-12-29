import * as THREE from 'three';
import { ActiveWeatherPhase, WeatherMode } from './types';
import { isInHighAltitudeSnowZone } from './worldData';

export interface WeatherState {
  phase: ActiveWeatherPhase;
  timeOfDayLabel: string;
  rainIntensity: number;
  snowActiveInZone: boolean;
  isNight: boolean;
  isDaytime: boolean;
}

export class WeatherSystem {
  public readonly group = new THREE.Group();
  private readonly rainPoints: THREE.Points;
  private readonly snowPoints: THREE.Points;
  private readonly rainCount = 900;
  private readonly snowCount = 550;
  private readonly rainPositions: Float32Array;
  private readonly snowPositions: Float32Array;
  private readonly skyColor = new THREE.Color(0x88c0e8);
  private readonly fogColor = new THREE.Color(0xbad7eb);
  private cycleClock = 0; // loops through Summer -> Rain -> Snow -> Sunset -> Night (150s full cycle)
  private currentMode: WeatherMode = 'auto';

  constructor(
    private readonly scene: THREE.Scene,
    private readonly sunLight: THREE.DirectionalLight,
    private readonly hemiLight: THREE.HemisphereLight,
    private readonly streetLampBulbs: THREE.MeshStandardMaterial[],
    private readonly roadMaterials: THREE.MeshStandardMaterial[],
    private readonly snowZoneCapMat: THREE.MeshStandardMaterial,
    private readonly volumetricLampMats: THREE.MeshBasicMaterial[] = [],
    private readonly nightWindowMats: THREE.MeshStandardMaterial[] = [],
    private readonly catEyeMats: THREE.MeshStandardMaterial[] = [],
    private readonly concertBeamMats: THREE.MeshBasicMaterial[] = []
  ) {
    // Rain particle streaks
    this.rainPositions = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 68;
      this.rainPositions[i * 3 + 1] = Math.random() * 28;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 68;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xcbd5e1,
      size: 0.24,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.group.add(this.rainPoints);

    // High-altitude snow particles (visible ONLY inside the Munnar mountain peak region!)
    this.snowPositions = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      this.snowPositions[i * 3] = -200 + (Math.random() - 0.5) * 140;
      this.snowPositions[i * 3 + 1] = 10 + Math.random() * 32;
      this.snowPositions[i * 3 + 2] = -200 + (Math.random() - 0.5) * 140;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 0.48,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.group.add(this.snowPoints);
  }

  public setMode(mode: WeatherMode): void {
    this.currentMode = mode;
  }

  public update(dt: number, anchorX: number, anchorZ: number): WeatherState {
    this.cycleClock = (this.cycleClock + dt) % 150;

    // Determine active phase: Automatic cycle = Summer -> Rain -> Snow (mountain) -> Sunset -> Night
    let phase: ActiveWeatherPhase = 'summer';
    if (this.currentMode === 'auto') {
      if (this.cycleClock < 38) phase = 'summer';
      else if (this.cycleClock < 68) phase = 'rain';
      else if (this.cycleClock < 92) phase = 'snow';
      else if (this.cycleClock < 118) phase = 'sunset';
      else phase = 'night';
    } else if (this.currentMode === 'afternoon') {
      phase = 'summer';
    } else {
      phase = this.currentMode as ActiveWeatherPhase;
    }

    const inMountainSnow = isInHighAltitudeSnowZone(anchorX, anchorZ);

    // Target atmosphere values
    let targetSky = 0x86c5eb;
    let targetFog = 0xb8dcf0;
    let fogDensity = 0.0032;
    let sunIntensity = 2.0;
    let sunColor = 0xfff3d4;
    let sunPos: [number, number, number] = [68, 92, 54];
    let hemiIntensity = 0.82;
    let hemiSky = 0xaad8ff;
    let hemiGround = 0x456330;
    let rainIntensity = 0;
    let lampGlow = 0.08;
    let lampConeOpacity = 0.0;
    let windowGlow = 0.0;
    let catEyeGlow = 0.16;
    let concertOpacity = 0.14;
    let envIntensity = 0.9;
    let roadWetRoughness = 0.88;
    let timeOfDayLabel = 'Afternoon';
    let isNight = false;

    switch (phase) {
      case 'morning':
        targetSky = 0xbad9ef;
        targetFog = 0xdcebf5;
        fogDensity = 0.0044;
        sunIntensity = 1.65;
        sunColor = 0xffe4bc;
        sunPos = [95, 36, 40];
        envIntensity = 0.95;
        timeOfDayLabel = 'Morning';
        break;
      case 'summer':
        targetSky = 0x7bc2ec;
        targetFog = 0xb4daf0;
        fogDensity = 0.0028;
        sunIntensity = 2.15;
        sunColor = 0xfff4d6;
        sunPos = [60, 96, 48];
        envIntensity = 1.05;
        timeOfDayLabel = 'Summer Day';
        break;
      case 'rain':
        targetSky = 0x5c6f7e;
        targetFog = 0x728492;
        fogDensity = 0.0068;
        sunIntensity = 0.85;
        sunColor = 0xcad8e6;
        hemiIntensity = 0.65;
        rainIntensity = 0.72;
        roadWetRoughness = 0.18;
        lampGlow = 1.9;
        lampConeOpacity = 0.09;
        windowGlow = 0.65;
        catEyeGlow = 1.25;
        concertOpacity = 0.28;
        envIntensity = 0.9;
        timeOfDayLabel = 'Monsoon Rain';
        break;
      case 'heavy_rain':
        targetSky = 0x3b4a57;
        targetFog = 0x4e5f6e;
        fogDensity = 0.0098;
        sunIntensity = 0.55;
        sunColor = 0xa0b4c8;
        hemiIntensity = 0.5;
        rainIntensity = 1.0;
        roadWetRoughness = 0.12;
        lampGlow = 2.7;
        lampConeOpacity = 0.15;
        windowGlow = 1.1;
        catEyeGlow = 1.85;
        concertOpacity = 0.34;
        envIntensity = 0.82;
        timeOfDayLabel = 'Heavy Rain';
        break;
      case 'fog':
        targetSky = 0xbac7ce;
        targetFog = 0xcbd5db;
        fogDensity = 0.0125;
        sunIntensity = 0.9;
        hemiIntensity = 0.75;
        lampGlow = 1.2;
        lampConeOpacity = 0.1;
        envIntensity = 0.78;
        timeOfDayLabel = 'Misty Fog';
        break;
      case 'snow':
        // Regular Kerala towns remain crisp cool misty daylight; snow falls strictly in high-altitude Munnar region!
        targetSky = inMountainSnow ? 0xcad6e2 : 0x87b8d8;
        targetFog = inMountainSnow ? 0xd9e4ee : 0xb2d1e4;
        fogDensity = inMountainSnow ? 0.0062 : 0.0036;
        sunIntensity = inMountainSnow ? 1.35 : 1.75;
        sunColor = 0xeaf4ff;
        hemiIntensity = 0.88;
        envIntensity = 1.0;
        timeOfDayLabel = inMountainSnow ? 'High-Range Snow' : 'Cool Breeze';
        break;
      case 'sunset':
        targetSky = 0xd97748;
        targetFog = 0xd48c60;
        fogDensity = 0.0048;
        sunIntensity = 1.55;
        sunColor = 0xff9e5e;
        sunPos = [-95, 22, -40];
        hemiIntensity = 0.58;
        hemiSky = 0xffb38a;
        hemiGround = 0x3a2e25;
        lampGlow = 2.2;
        lampConeOpacity = 0.13;
        windowGlow = 0.95;
        catEyeGlow = 1.4;
        concertOpacity = 0.32;
        envIntensity = 0.95;
        timeOfDayLabel = 'Sunset';
        break;
      case 'night':
        targetSky = 0x09101f;
        targetFog = 0x0c1526;
        fogDensity = 0.005;
        sunIntensity = 0.38;
        sunColor = 0x8faeff;
        sunPos = [-45, 70, -50];
        hemiIntensity = 0.34;
        hemiSky = 0x2c446e;
        hemiGround = 0x151a22;
        lampGlow = 3.8;
        lampConeOpacity = 0.22;
        windowGlow = 1.85;
        catEyeGlow = 2.8;
        concertOpacity = 0.44;
        roadWetRoughness = 0.42;
        envIntensity = 0.55;
        isNight = true;
        timeOfDayLabel = 'Night';
        break;
    }

    // Smooth atmospheric transitions
    const lerpSpeed = Math.min(1, dt * 1.4);
    this.skyColor.lerp(new THREE.Color(targetSky), lerpSpeed);
    this.fogColor.lerp(new THREE.Color(targetFog), lerpSpeed);
    this.scene.background = this.skyColor;
    this.scene.environmentIntensity = THREE.MathUtils.lerp(
      this.scene.environmentIntensity,
      envIntensity,
      lerpSpeed
    );
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.fogColor);
      this.scene.fog.density = THREE.MathUtils.lerp(this.scene.fog.density, fogDensity, lerpSpeed);
    }

    this.sunLight.intensity = THREE.MathUtils.lerp(this.sunLight.intensity, sunIntensity, lerpSpeed);
    this.sunLight.color.lerp(new THREE.Color(sunColor), lerpSpeed);
    this.sunLight.position.lerp(new THREE.Vector3(...sunPos), lerpSpeed * 0.5);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.hemiLight.intensity, hemiIntensity, lerpSpeed);
    this.hemiLight.color.lerp(new THREE.Color(hemiSky), lerpSpeed);
    this.hemiLight.groundColor.lerp(new THREE.Color(hemiGround), lerpSpeed);

    for (const mat of this.streetLampBulbs) {
      mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, lampGlow, lerpSpeed);
    }
    for (const vm of this.volumetricLampMats) {
      vm.opacity = THREE.MathUtils.lerp(vm.opacity, lampConeOpacity, lerpSpeed);
    }
    for (const wm of this.nightWindowMats) {
      wm.emissiveIntensity = THREE.MathUtils.lerp(wm.emissiveIntensity, windowGlow, lerpSpeed);
    }
    for (const cm of this.catEyeMats) {
      cm.emissiveIntensity = THREE.MathUtils.lerp(cm.emissiveIntensity, catEyeGlow, lerpSpeed);
    }
    for (const bm of this.concertBeamMats) {
      bm.opacity = THREE.MathUtils.lerp(bm.opacity, concertOpacity, lerpSpeed);
    }
    for (const rMat of this.roadMaterials) {
      rMat.roughness = THREE.MathUtils.lerp(rMat.roughness, roadWetRoughness, lerpSpeed);
    }
    // Mountain snow cap gets denser in snow phase
    this.snowZoneCapMat.opacity = THREE.MathUtils.lerp(
      this.snowZoneCapMat.opacity,
      phase === 'snow' ? 0.85 : 0.34,
      lerpSpeed
    );

    // Rain particle updates around camera/bus anchor
    this.rainPoints.visible = rainIntensity > 0.05;
    if (this.rainPoints.visible) {
      const rp = this.rainPositions;
      const dropSpd = (26 + rainIntensity * 14) * dt;
      for (let i = 0; i < this.rainCount; i++) {
        const idx = i * 3;
        rp[idx + 1] -= dropSpd;
        if (rp[idx + 1] < 0) {
          rp[idx] = anchorX + (Math.random() - 0.5) * 62;
          rp[idx + 1] = 20 + Math.random() * 14;
          rp[idx + 2] = anchorZ + (Math.random() - 0.5) * 62;
        }
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Snow strictly falls in Munnar high-altitude zone
    const snowOn = phase === 'snow' || inMountainSnow;
    this.snowPoints.visible = snowOn;
    if (snowOn) {
      const sp = this.snowPositions;
      for (let i = 0; i < this.snowCount; i++) {
        const idx = i * 3;
        sp[idx + 1] -= 3.2 * dt;
        sp[idx] += Math.sin(this.cycleClock * 1.4 + i) * 0.8 * dt;
        if (sp[idx + 1] < 10) {
          sp[idx] = -200 + (Math.random() - 0.5) * 140;
          sp[idx + 1] = 34 + Math.random() * 14;
          sp[idx + 2] = -200 + (Math.random() - 0.5) * 140;
        }
      }
      this.snowPoints.geometry.attributes.position.needsUpdate = true;
    }

    return {
      phase,
      timeOfDayLabel,
      rainIntensity,
      snowActiveInZone: snowOn && inMountainSnow,
      isNight,
      isDaytime: !isNight && phase !== 'sunset',
    };
  }
}
