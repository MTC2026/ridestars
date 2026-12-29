import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ActiveWeatherPhase } from './types';

interface GradePreset {
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
  exposure: number;
  contrast: number;
  saturation: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  vignette: number;
}

const GRADE_PRESETS: Record<ActiveWeatherPhase, GradePreset> = {
  summer: {
    bloomStrength: 0.16,
    bloomThreshold: 0.96,
    bloomRadius: 0.35,
    exposure: 1.03,
    contrast: 1.06,
    saturation: 1.12,
    shadowTint: [0.96, 0.99, 1.02],
    highlightTint: [1.04, 1.01, 0.95],
    vignette: 0.14,
  },
  morning: {
    bloomStrength: 0.24,
    bloomThreshold: 0.88,
    bloomRadius: 0.42,
    exposure: 1.02,
    contrast: 1.04,
    saturation: 1.08,
    shadowTint: [0.95, 0.98, 1.06],
    highlightTint: [1.06, 1.0, 0.92],
    vignette: 0.16,
  },
  rain: {
    bloomStrength: 0.44,
    bloomThreshold: 0.76,
    bloomRadius: 0.52,
    exposure: 1.05,
    contrast: 1.08,
    saturation: 0.92,
    shadowTint: [0.92, 0.98, 1.06],
    highlightTint: [0.98, 1.01, 1.04],
    vignette: 0.22,
  },
  heavy_rain: {
    bloomStrength: 0.54,
    bloomThreshold: 0.72,
    bloomRadius: 0.56,
    exposure: 1.06,
    contrast: 1.1,
    saturation: 0.86,
    shadowTint: [0.88, 0.96, 1.08],
    highlightTint: [0.96, 1.0, 1.06],
    vignette: 0.26,
  },
  fog: {
    bloomStrength: 0.3,
    bloomThreshold: 0.82,
    bloomRadius: 0.48,
    exposure: 0.98,
    contrast: 0.96,
    saturation: 0.9,
    shadowTint: [0.97, 0.99, 1.02],
    highlightTint: [1.01, 1.01, 1.0],
    vignette: 0.16,
  },
  snow: {
    bloomStrength: 0.26,
    bloomThreshold: 0.9,
    bloomRadius: 0.4,
    exposure: 1.0,
    contrast: 1.05,
    saturation: 0.96,
    shadowTint: [0.93, 0.97, 1.07],
    highlightTint: [1.01, 1.03, 1.05],
    vignette: 0.16,
  },
  sunset: {
    bloomStrength: 0.42,
    bloomThreshold: 0.78,
    bloomRadius: 0.52,
    exposure: 1.04,
    contrast: 1.1,
    saturation: 1.18,
    shadowTint: [0.95, 0.92, 1.06], // cool violet-teal shadows
    highlightTint: [1.1, 0.98, 0.86], // golden Kerala sunset highlights
    vignette: 0.22,
  },
  night: {
    bloomStrength: 0.72,
    bloomThreshold: 0.6,
    bloomRadius: 0.62,
    exposure: 1.12,
    contrast: 1.12,
    saturation: 1.14,
    shadowTint: [0.88, 0.95, 1.14], // deep cinematic indigo-cyan shadows
    highlightTint: [1.08, 1.01, 0.9], // warm tungsten headlight/lamp highlights
    vignette: 0.28,
  },
};

const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.03 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.12 },
    uShadowTint: { value: new THREE.Vector3(0.96, 0.99, 1.02) },
    uHighlightTint: { value: new THREE.Vector3(1.04, 1.01, 0.95) },
    uVignette: { value: 0.14 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = max(vec3(0.0), texel.rgb * uExposure);

      // Compute luminance in linear space for split-toning & saturation
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // Split-tone color grading (cool shadows / warm highlights)
      float toneWeight = smoothstep(0.04, 0.85, luma);
      vec3 gradeTint = mix(uShadowTint, uHighlightTint, toneWeight);
      col *= gradeTint;

      // Subtle midtone contrast curve around linear pivot (0.18)
      col = max(vec3(0.0), pow(max(col / 0.18, vec3(0.0001)), vec3(uContrast)) * 0.18);

      // Saturation adjustment preserving luminance
      float luma2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(vec3(0.0), mix(vec3(luma2), col, uSaturation));

      // Subtle optical edge vignette (keeps center completely crisp)
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.42, 0.96, length(centered) * 1.32) * uVignette;
      col *= vig;

      gl_FragColor = vec4(col, texel.a);
    }
  `,
};

export interface PostPipeline {
  render: (enabled: boolean) => void;
  setSize: (width: number, height: number, pixelRatio: number) => void;
  updateAtmosphere: (phase: ActiveWeatherPhase, dt: number, bloomBoost: number) => void;
  dispose: () => void;
}

export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number
): PostPipeline {
  const safeW = Math.max(2, width);
  const safeH = Math.max(2, height);

  // HDR HalfFloat render target so emissive lights > 1.0 bloom accurately without clipping
  const rt = new THREE.WebGLRenderTarget(safeW, safeH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });

  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Half-resolution UnrealBloomPass for lush night glow at high FPS
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(2, Math.floor(safeW / 2)), Math.max(2, Math.floor(safeH / 2))),
    0.16,
    0.35,
    0.96
  );
  composer.addPass(bloomPass);

  // Filmic color grading + split toning + gentle vignette
  const gradePass = new ShaderPass(ColorGradingShader);
  composer.addPass(gradePass);

  // Tone mapping (ACESFilmic) + sRGB conversion
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const shadowTarget = new THREE.Vector3();
  const highlightTarget = new THREE.Vector3();

  return {
    render: (enabled: boolean) => {
      if (enabled) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    },
    setSize: (w: number, h: number, pr: number) => {
      const cw = Math.max(2, w);
      const ch = Math.max(2, h);
      composer.setPixelRatio(pr);
      composer.setSize(cw, ch);
      bloomPass.resolution.set(Math.max(2, Math.floor(cw / 2)), Math.max(2, Math.floor(ch / 2)));
    },
    updateAtmosphere: (phase: ActiveWeatherPhase, dt: number, bloomBoost: number) => {
      const p = GRADE_PRESETS[phase] ?? GRADE_PRESETS.summer;
      const k = Math.min(1, dt * 1.8);

      bloomPass.strength = THREE.MathUtils.lerp(bloomPass.strength, p.bloomStrength * bloomBoost, k);
      bloomPass.threshold = THREE.MathUtils.lerp(bloomPass.threshold, p.bloomThreshold, k);
      bloomPass.radius = THREE.MathUtils.lerp(bloomPass.radius, p.bloomRadius, k);

      const u = gradePass.uniforms;
      u.uExposure.value = THREE.MathUtils.lerp(u.uExposure.value, p.exposure, k);
      u.uContrast.value = THREE.MathUtils.lerp(u.uContrast.value, p.contrast, k);
      u.uSaturation.value = THREE.MathUtils.lerp(u.uSaturation.value, p.saturation, k);
      u.uVignette.value = THREE.MathUtils.lerp(u.uVignette.value, p.vignette, k);

      shadowTarget.set(p.shadowTint[0], p.shadowTint[1], p.shadowTint[2]);
      highlightTarget.set(p.highlightTint[0], p.highlightTint[1], p.highlightTint[2]);
      (u.uShadowTint.value as THREE.Vector3).lerp(shadowTarget, k);
      (u.uHighlightTint.value as THREE.Vector3).lerp(highlightTarget, k);
    },
    dispose: () => {
      bloomPass.dispose();
      rt.dispose();
      composer.dispose();
    },
  };
}
