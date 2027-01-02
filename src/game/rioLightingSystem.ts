import * as THREE from 'three';
import { RIO_SCENE_CONFIG, formatGlslVec3 } from './rioSceneConfig';

export const WORLD_LIGHTMAP_SIZE = 1024;

// Lunar direction over the Atlantic Ocean & Ilhas Cagarras (~15.0 deg elevation, seaward +Z and slightly ahead -X along Orla)
export const RIO_MOON_DIR = new THREE.Vector3(-0.30, 0.2588, 0.9182).normalize();

export const RIO_LIGHT_CONFIG = {
  moonDir: RIO_MOON_DIR,
  sodiumColorLinear: RIO_SCENE_CONFIG.lighting.lampColorLinear,
  floodlightColorHex: 0xd6e6ff,
  floodlightColorLinear: [0.84, 0.90, 1.00] as const,
  kioskWarmColorHex: 0xffb958,
  kioskWarmColorLinear: [1.0, 0.60, 0.18] as const,
  heightFogColorHex: 0x0a1529,
  heightFogDensity: 0.00175,
  heightFogFalloff: 0.024,
  oceanY: -1.35,
  // Circuit spline extrema [-5315, +4635] x [-1121, +1850] + full Lagoa Rodrigo de Freitas north shoreline (z ~ -2600)
  worldBoundsMinX: -5440,
  worldBoundsMaxX: 4760,
  worldBoundsMinZ: -2720,
  worldBoundsMaxZ: 1960,
} as const;

export type RioWorldLightChannel = 0 | 1 | 2;

interface RegisteredWorldLight {
  x: number;
  z: number;
  radiusM: number;
  intensity: number;
  channel: RioWorldLightChannel;
}

const registeredWorldLights: RegisteredWorldLight[] = [];

const worldLightData = new Uint8Array(WORLD_LIGHTMAP_SIZE * WORLD_LIGHTMAP_SIZE * 4);
const worldLightFloatScratch = new Float32Array(WORLD_LIGHTMAP_SIZE * WORLD_LIGHTMAP_SIZE * 3);

// Initialize opaque alpha and dark neutral RGB
for (let i = 0; i < WORLD_LIGHTMAP_SIZE * WORLD_LIGHTMAP_SIZE; i++) {
  worldLightData[i * 4 + 3] = 255;
}

export const worldLightMapTexture = new THREE.DataTexture(
  worldLightData,
  WORLD_LIGHTMAP_SIZE,
  WORLD_LIGHTMAP_SIZE,
  THREE.RGBAFormat,
  THREE.UnsignedByteType
);
worldLightMapTexture.minFilter = THREE.LinearFilter;
worldLightMapTexture.magFilter = THREE.LinearFilter;
worldLightMapTexture.wrapS = THREE.ClampToEdgeWrapping;
worldLightMapTexture.wrapT = THREE.ClampToEdgeWrapping;
worldLightMapTexture.generateMipmaps = false;
worldLightMapTexture.colorSpace = THREE.NoColorSpace;
worldLightMapTexture.needsUpdate = true;

export const rioGlobalLightUniforms = {
  uWorldLightMap: { value: worldLightMapTexture },
  uWorldLightMin: {
    value: new THREE.Vector2(RIO_LIGHT_CONFIG.worldBoundsMinX, RIO_LIGHT_CONFIG.worldBoundsMinZ),
  },
  uWorldLightInvSize: {
    value: new THREE.Vector2(
      1 / (RIO_LIGHT_CONFIG.worldBoundsMaxX - RIO_LIGHT_CONFIG.worldBoundsMinX),
      1 / (RIO_LIGHT_CONFIG.worldBoundsMaxZ - RIO_LIGHT_CONFIG.worldBoundsMinZ)
    ),
  },
  uMoonDir: { value: RIO_MOON_DIR.clone() },
  uTime: { value: 0 },
  uHeightFogColor: { value: new THREE.Color(RIO_LIGHT_CONFIG.heightFogColorHex) },
  uHeightFogDensity: { value: RIO_LIGHT_CONFIG.heightFogDensity },
  uHeightFogFalloff: { value: RIO_LIGHT_CONFIG.heightFogFalloff },
  uOceanY: { value: RIO_LIGHT_CONFIG.oceanY },
  uRainWetness: { value: 0.0 },
};

export function clearWorldLights(): void {
  registeredWorldLights.length = 0;
}

export function getWorldLightCount(): number {
  return registeredWorldLights.length;
}

export function registerWorldLight(
  x: number,
  z: number,
  radiusM: number,
  intensity: number,
  channel: RioWorldLightChannel
): void {
  if (!Number.isFinite(x) || !Number.isFinite(z) || radiusM <= 0 || intensity <= 0) return;
  registeredWorldLights.push({
    x,
    z,
    radiusM,
    intensity: Math.min(1.5, Math.max(0.01, intensity)),
    channel,
  });
}

/**
 * Bakes all registered global light emitters across the 11.3 km Rio circuit into the
 * 1024x1024 RGBA8 DataTexture (R = sodium streetlamps, G = beach floodlights, B = kiosks/portarias/portals).
 * Uses quadratic smoothstep (1 - u^2)^2 and non-clipping soft screen accumulation:
 * 1 - (1 - cur) * (1 - w * intensity).
 */
export function bakeWorldLightMap(
  minX = RIO_LIGHT_CONFIG.worldBoundsMinX,
  maxX = RIO_LIGHT_CONFIG.worldBoundsMaxX,
  minZ = RIO_LIGHT_CONFIG.worldBoundsMinZ,
  maxZ = RIO_LIGHT_CONFIG.worldBoundsMaxZ
): THREE.DataTexture {
  const width = WORLD_LIGHTMAP_SIZE;
  const height = WORLD_LIGHTMAP_SIZE;
  const spanX = Math.max(1.0, maxX - minX);
  const spanZ = Math.max(1.0, maxZ - minZ);
  const invSpanX = 1.0 / spanX;
  const invSpanZ = 1.0 / spanZ;
  const texelScaleX = width * invSpanX;
  const texelScaleZ = height * invSpanZ;

  worldLightFloatScratch.fill(0);

  for (let i = 0; i < registeredWorldLights.length; i++) {
    const light = registeredWorldLights[i];
    // Enforce >= 25 m effective radius so 1024x1024 bilinear filtering spans >= 5 texels in X (zero rectangular artifacts)
    const r = Math.max(light.radiusM, 25.0);
    const r2 = r * r;

    const ix0 = Math.max(0, Math.floor((light.x - r - minX) * texelScaleX));
    const ix1 = Math.min(width - 1, Math.ceil((light.x + r - minX) * texelScaleX));
    const iz0 = Math.max(0, Math.floor((light.z - r - minZ) * texelScaleZ));
    const iz1 = Math.min(height - 1, Math.ceil((light.z + r - minZ) * texelScaleZ));
    if (ix1 < ix0 || iz1 < iz0) continue;

    const chOffset = light.channel;
    const maxChInten = chOffset === 2 ? 1.05 : 0.84;
    const inten = Math.min(maxChInten, light.intensity);

    for (let iz = iz0; iz <= iz1; iz++) {
      const wz = minZ + ((iz + 0.5) / height) * spanZ;
      const dz = wz - light.z;
      const dz2 = dz * dz;
      if (dz2 >= r2) continue;

      const rowBase = iz * width;
      for (let ix = ix0; ix <= ix1; ix++) {
        const wx = minX + ((ix + 0.5) / width) * spanX;
        const dx = wx - light.x;
        const dist2 = dx * dx + dz2;
        if (dist2 >= r2) continue;

        const u = Math.sqrt(dist2) / r;
        const t = 1.0 - u * u;
        const att = t * t * t;
        // S3-V1: Concentrate sodium streetlamp pools (ch 0) with pow(att, 1.35) for crisp golden pools vs cool shadow troughs every 28 m!
        const falloff = chOffset === 0 ? Math.pow(att, 1.35) : att;
        const add = Math.min(maxChInten, falloff * inten);
        const idx3 = (rowBase + ix) * 3 + chOffset;
        const cur = worldLightFloatScratch[idx3];
        worldLightFloatScratch[idx3] = 1.0 - (1.0 - cur) * (1.0 - add);
      }
    }
  }

  const totalTexels = width * height;
  for (let p = 0; p < totalTexels; p++) {
    const p3 = p * 3;
    const p4 = p * 4;
    // Soft headroom clamp (<= 248) avoids hard 255 clipping across dense light overlaps
    const r = Math.min(0.972, worldLightFloatScratch[p3]);
    const g = Math.min(0.972, worldLightFloatScratch[p3 + 1]);
    const b = Math.min(0.972, worldLightFloatScratch[p3 + 2]);
    worldLightData[p4] = r <= 0 ? 0 : Math.round(r * 255);
    worldLightData[p4 + 1] = g <= 0 ? 0 : Math.round(g * 255);
    worldLightData[p4 + 2] = b <= 0 ? 0 : Math.round(b * 255);
    worldLightData[p4 + 3] = 255;
  }

  rioGlobalLightUniforms.uWorldLightMin.value.set(minX, minZ);
  rioGlobalLightUniforms.uWorldLightInvSize.value.set(invSpanX, invSpanZ);
  worldLightMapTexture.needsUpdate = true;
  return worldLightMapTexture;
}

/**
 * Reusable GLSL declarations & 2D spatial lightmap sampling helper for roads, sidewalks, sand & coastal surfaces.
 * Expects `vRioWorldPos` (highp vec3) in fragment scope.
 */
export function getWorldLightSampleGLSL(): string {
  return `
uniform sampler2D uWorldLightMap;
uniform highp vec2 uWorldLightMin;
uniform highp vec2 uWorldLightInvSize;

mediump vec3 rioSampleWorldLightRaw(highp vec2 worldXZ) {
  highp vec2 uvRaw = (worldXZ - uWorldLightMin) * uWorldLightInvSize;
  mediump float edgeMask =
    smoothstep(0.0, 0.004, float(uvRaw.x)) *
    smoothstep(1.0, 0.996, float(uvRaw.x)) *
    smoothstep(0.0, 0.004, float(uvRaw.y)) *
    smoothstep(1.0, 0.996, float(uvRaw.y));
  highp vec2 uvClamped = clamp(uvRaw, vec2(0.0005), vec2(0.9995));
  return texture2D(uWorldLightMap, uvClamped).rgb * edgeMask;
}

mediump vec3 rioSampleWorldLightColor(highp vec2 worldXZ) {
  mediump vec3 w = rioSampleWorldLightRaw(worldXZ);
  mediump vec3 cSodium = ${formatGlslVec3(RIO_LIGHT_CONFIG.sodiumColorLinear, 3)};
  mediump vec3 cFlood = ${formatGlslVec3(RIO_LIGHT_CONFIG.floodlightColorLinear, 3)};
  mediump vec3 cWarm = ${formatGlslVec3(RIO_LIGHT_CONFIG.kioskWarmColorLinear, 3)};
  return cSodium * w.r + cFlood * w.g + cWarm * w.b;
}

// Samples world lightmap + finite-difference 2D gradient to reconstruct dominant 3D emitter direction in world space
mediump vec3 rioSampleWorldLightColorAndDirWS(highp vec2 worldXZ, out mediump vec3 outLightDirWS) {
  mediump vec3 wC = rioSampleWorldLightRaw(worldXZ);
  mediump vec3 wPx = rioSampleWorldLightRaw(worldXZ + vec2(4.5, 0.0));
  mediump vec3 wPz = rioSampleWorldLightRaw(worldXZ + vec2(0.0, 4.5));
  mediump vec3 lumaW = vec3(0.32, 0.45, 0.23);
  mediump float lC = dot(wC, lumaW);
  mediump float gx = dot(wPx, lumaW) - lC;
  mediump float gz = dot(wPz, lumaW) - lC;
  outLightDirWS = normalize(vec3(gx * 2.2, max(0.09, lC * 0.26 + 0.08), gz * 2.2));
  mediump vec3 cSodium = ${formatGlslVec3(RIO_LIGHT_CONFIG.sodiumColorLinear, 3)};
  mediump vec3 cFlood = ${formatGlslVec3(RIO_LIGHT_CONFIG.floodlightColorLinear, 3)};
  mediump vec3 cWarm = ${formatGlslVec3(RIO_LIGHT_CONFIG.kioskWarmColorLinear, 3)};
  return cSodium * wC.r + cFlood * wC.g + cWarm * wC.b;
}
`;
}

/**
 * Reusable GLSL declarations & inline atmospheric Height Fog + sea-mist helper.
 * Applied inside `#include <fog_fragment>` to attenuate buildings, mountains, ocean & road edges smoothly.
 */
export function getHeightFogGLSL(): string {
  return `
uniform mediump vec3 uHeightFogColor;
uniform mediump float uHeightFogDensity;
uniform mediump float uHeightFogFalloff;
uniform highp float uOceanY;

mediump float rioEvalHeightFogFactor(highp vec3 worldPos) {
  highp float distCam = length(cameraPosition - worldPos);
  mediump float relH = max(0.0, float(worldPos.y - uOceanY));
  mediump float heightDecay = exp(-uHeightFogFalloff * relH);
  mediump float opticalDepth = max(0.0, float(distCam) - 38.0) * uHeightFogDensity * heightDecay;
  return clamp(1.0 - exp(-opticalDepth), 0.0, 0.56);
}
`;
}

export interface RioCarShaderUniforms {
  uTime: { value: number };
  uCarPos: { value: THREE.Vector3 };
  uCarFwd: { value: THREE.Vector3 };
  uCarBrake: { value: number };
  uCarNitro: { value: number };
}

/**
 * Unified Studio GLSL Asphalt shader ('rio_global_road_studio_v1') shared across the entire 11.3 km Rio network:
 * - Reads 1024x1024 global uWorldLightMap (Orla, Av. 2, cross-streets, hidden streets, Niemeyer, SC, Joa, Barra)
 * - Lagrange D_GGX_FP16 specular streaks (roughnessFactor >= 0.089, Geometric Specular AA kernelR2 <= 0.10)
 * - Grazing Fresnel sheen + subtle Moon reflection
 * - Calibrated dual low-beam headlights (zFwd >= 1.85 m), compact brake taillights & nitro spill
 * - Inline Height Fog
 */
export function applyGlobalRoadStudioShader<T extends THREE.MeshStandardMaterial>(
  mat: T,
  carUniforms: RioCarShaderUniforms,
  cacheTag: string,
  laneCount = 3.0
): T {
  mat.fog = true;
  mat.customProgramCacheKey = () => `rio_global_road_studio_v3_${cacheTag}`;
  const lanesStr = laneCount.toFixed(1);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = carUniforms.uTime;
    shader.uniforms.uCarPos = carUniforms.uCarPos;
    shader.uniforms.uCarFwd = carUniforms.uCarFwd;
    shader.uniforms.uCarBrake = carUniforms.uCarBrake;
    shader.uniforms.uCarNitro = carUniforms.uCarNitro;
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;
    shader.uniforms.uRainWetness = rioGlobalLightUniforms.uRainWetness;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec2 vRoadUv;
        varying highp vec3 vRioWorldPos;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vRoadUv = uv;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            rioWPos = instanceMatrix * rioWPos;
          #endif
          rioWPos = modelMatrix * rioWPos;
          vRioWorldPos = rioWPos.xyz;
        }`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform highp float uTime;
        uniform highp vec3 uCarPos;
        uniform mediump vec3 uCarFwd;
        uniform mediump float uCarBrake;
        uniform mediump float uCarNitro;
        uniform mediump vec3 uMoonDir;
        uniform mediump float uRainWetness;
        varying highp vec2 vRoadUv;
        varying highp vec3 vRioWorldPos;
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}
        mediump float rioEvalRoadPuddleMask(highp vec2 worldXZ) {
          highp vec2 p1 = worldXZ * 0.135;
          highp vec2 p2 = worldXZ * 0.255 + vec2(3.1, -1.7);
          mediump float w1 = sin(float(p1.x) * 1.15 + cos(float(p1.y) * 0.92)) * 0.5 + 0.5;
          mediump float w2 = sin(float(p2.x) * 0.85 - float(p2.y) * 1.10 + sin(float(p1.y) * 1.40)) * 0.5 + 0.5;
          mediump float puddleNoise = w1 * 0.58 + w2 * 0.42;
          return smoothstep(0.32, 0.72, puddleNoise) * uRainWetness;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (uRainWetness > 0.001) {
          mediump float cPuddle = rioEvalRoadPuddleMask(vRioWorldPos.xz);
          diffuseColor.rgb *= mix(1.0, 0.72, clamp(uRainWetness * 0.85 + cPuddle * 0.15, 0.0, 1.0));
        }`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          mediump float lanePhase = abs(fract(float(vRoadUv.x) * ${lanesStr}) - 0.5);
          mediump float trackPolish = smoothstep(0.28, 0.12, abs(lanePhase - 0.19));
          mediump float edgeMask = smoothstep(0.0, 0.08, float(vRoadUv.x)) * smoothstep(1.0, 0.92, float(vRoadUv.x));
          mediump float rBase = mix(0.74, 0.30, trackPolish * edgeMask);
          mediump float rFinal = rBase;
          if (uRainWetness > 0.001) {
            mediump float rPuddle = rioEvalRoadPuddleMask(vRioWorldPos.xz);
            mediump float rDamp = mix(rBase, min(rBase, 0.28), uRainWetness);
            rFinal = mix(rDamp, 0.085, rPuddle);
          }
          mediump vec3 dndu = dFdx(normal);
          mediump vec3 dndv = dFdy(normal);
          mediump float kernelR2 = min(2.0 * 0.15 * (dot(dndu, dndu) + dot(dndv, dndv)), 0.10);
          roughnessFactor = clamp(sqrt(rFinal * rFinal + kernelR2), 0.085, 0.96);
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump vec3 N_v = normalize(geometryNormal);
          mediump vec3 V_v = normalize(geometryViewDir);
          mediump float puddleMask = uRainWetness > 0.001 ? rioEvalRoadPuddleMask(vRioWorldPos.xz) : 0.0;
          mediump float wetSpecBoost = uRainWetness > 0.001 ? mix(1.0, 1.95, puddleMask) : 1.0;
          mediump float rSafe = max(roughnessFactor, 0.085);
          mediump float aGGX = max(rSafe * rSafe, 0.0072);
          mediump float NoV = clamp(max(dot(N_v, V_v), 0.0), 0.0, 1.0);
          mediump float fresnelView = 0.03 + 0.72 * pow(1.0 - NoV, 4.2);

          // 1. Global 2D World LightMap (sodium + cool beach flood + warm kiosk/portal) + Lagrange D_GGX_FP16 streaks
          mediump vec3 lightDirWS;
          mediump vec3 worldLightCol = rioSampleWorldLightColorAndDirWS(vRioWorldPos.xz, lightDirWS);
          mediump vec3 L_dir_v = normalize((viewMatrix * vec4(lightDirWS, 0.0)).xyz);
          mediump vec3 H = normalize(L_dir_v + V_v);
          mediump float NoH = max(dot(N_v, H), 0.0);
          mediump vec3 NxH = cross(N_v, H);
          mediump float kLag = NoH * aGGX;
          mediump float dDen = max(dot(NxH, NxH) + kLag * kLag, 1e-4);
          mediump float fLag = aGGX / dDen;
          mediump float D_ggx = (fLag * fLag) * 0.318309886;

          // S3-V1/S3-V3: Chroma-preserving luminance compression keeps dry & wet puddle reflections rich golden-amber / silver-blue (ZERO milky white washout!)
          mediump vec3 streetDiffRaw = worldLightCol * diffuseColor.rgb * 0.84;
          mediump vec3 streetSpecRaw = worldLightCol * (D_ggx * fresnelView * 0.58 * wetSpecBoost);
          mediump vec3 streetSum = streetDiffRaw + streetSpecRaw;
          mediump float streetLuma = dot(streetSum, vec3(0.2126, 0.7152, 0.0722));
          mediump float streetCompScale = (streetLuma / (1.0 + streetLuma * 0.55)) / max(streetLuma, 1e-4);
          mediump vec3 streetDiffComp = streetDiffRaw * streetCompScale;
          mediump vec3 streetSpecComp = streetSpecRaw * streetCompScale;

          // Cool silver-blue lunar specular sheen along polished asphalt tire tracks & rain puddles
          mediump vec3 moonL_v = normalize((viewMatrix * vec4(uMoonDir, 0.0)).xyz);
          mediump vec3 H_m = normalize(moonL_v + V_v);
          mediump float NoH_m = max(dot(N_v, H_m), 0.0);
          mediump vec3 NxH_m = cross(N_v, H_m);
          mediump float kM = NoH_m * aGGX;
          mediump float dDenM = max(dot(NxH_m, NxH_m) + kM * kM, 1e-4);
          mediump float fLagM = aGGX / dDenM;
          mediump float D_moon = (fLagM * fLagM) * 0.318309886;

          reflectedLight.indirectSpecular += streetSpecComp + vec3(0.72, 0.84, 1.0) * (D_moon * fresnelView * 0.14 * mix(1.0, 1.65, puddleMask));

          // 2. Calibrated analytical low-beam headlights (zFwd >= 1.85 m), compact brake taillights & nitro
          highp float dyCar = vRioWorldPos.y - uCarPos.y;
          mediump float heightMask = exp(-0.55 * dyCar * dyCar);
          highp vec2 dPos = vRioWorldPos.xz - uCarPos.xz;
          mediump vec2 fwd = normalize(uCarFwd.xz + vec2(0.0, 1e-5));
          mediump vec2 right = vec2(-fwd.y, fwd.x);
          highp float zFwd = dot(dPos, fwd);
          highp float xLat = dot(dPos, right);

          mediump float latFence = 1.0 - smoothstep(4.2, 6.2, float(abs(xLat)));
          mediump float fwdEnv = smoothstep(1.85, 3.4, float(zFwd))
            * smoothstep(32.0, 6.5, float(zFwd))
            * exp(-0.070 * max(float(zFwd) - 1.85, 0.0));
          mediump float beamW = 0.56 + max(float(zFwd) - 1.5, 0.0) * 0.105;
          mediump float leftLobe = exp(-pow((float(xLat) + 0.72) / beamW, 2.0));
          mediump float rightLobe = exp(-pow((float(xLat) - 0.72) / beamW, 2.0));
          mediump float headRaw = (leftLobe + rightLobe) * fwdEnv * latFence * heightMask;
          mediump float headDiffuse = (headRaw * 0.38) / (1.0 + headRaw * 0.55);
          mediump vec3 headCol = vec3(1.0, 0.96, 0.88);
          mediump vec3 headDiff = headCol * diffuseColor.rgb * (headDiffuse * 1.15);
          reflectedLight.directDiffuse += streetDiffComp + headDiff / (1.0 + headDiff * 0.60);
          reflectedLight.indirectSpecular += headCol * headDiffuse * 0.28 * (1.0 - rSafe * 0.65);

          highp float zBack = -zFwd;
          mediump float rearEnv = smoothstep(0.85, 1.35, float(zBack)) * exp(-0.78 * max(float(zBack) - 1.1, 0.0));
          mediump float tailDual = exp(-pow((float(abs(xLat)) - 0.72) / (0.24 + 0.06 * max(float(zBack), 0.0)), 2.0));
          mediump float brakeGain = mix(0.025, 0.14, clamp(uCarBrake, 0.0, 1.0));
          mediump float brakeRaw = brakeGain * rearEnv * tailDual * heightMask * latFence;
          mediump float brakeComp = brakeRaw / (1.0 + brakeRaw * 0.90);
          mediump vec3 brakeCol = vec3(1.0, 0.08, 0.10);
          reflectedLight.directDiffuse += brakeCol * diffuseColor.rgb * brakeComp * 0.65;
          reflectedLight.indirectSpecular += brakeCol * brakeComp * 0.75;

          if (uCarNitro > 0.001) {
            highp vec2 relN = dPos + fwd * 1.45;
            mediump float dN = float(length(relN));
            mediump float nFlicker = 0.90 + 0.10 * sin(float(uTime) * 42.0);
            mediump float nitroRaw = exp(-0.18 * dN * dN) * uCarNitro * nFlicker * heightMask;
            mediump float nitroComp = (nitroRaw * 0.55) / (1.0 + nitroRaw * 0.85);
            mediump vec3 nitroCol = mix(vec3(0.16, 0.86, 1.0), vec3(0.58, 0.32, 1.0), smoothstep(1.2, 4.0, dN));
            reflectedLight.directDiffuse += nitroCol * diffuseColor.rgb * nitroComp * 1.2;
            reflectedLight.indirectSpecular += nitroCol * nitroComp * 0.45;
          }
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFog);
        }`
      );
  };
  return mat;
}

/**
 * Injects global uWorldLightMap diffuse spill (and optional car headlights) + Height Fog
 * onto sidewalks, hardscape, road markings, or curbs across the entire circuit.
 */
export function applyGlobalSurfaceLightShader<T extends THREE.Material & { fog?: boolean }>(
  mat: T,
  cacheTag: string,
  opts: {
    lightGain?: number;
    carUniforms?: RioCarShaderUniforms;
    heightFade?: boolean;
    reinhardK?: number;
  } = {}
): T {
  const lightGain = (opts.lightGain ?? 0.65).toFixed(3);
  const carUniforms = opts.carUniforms;
  const heightFade = opts.heightFade === true;
  const reinhardK = (opts.reinhardK ?? 0.35).toFixed(2);
  mat.fog = true;
  mat.customProgramCacheKey = () =>
    `rio_global_surface_lit_v2_${cacheTag}_${heightFade ? 'hf' : 'flat'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;
    if (carUniforms) {
      shader.uniforms.uCarPos = carUniforms.uCarPos;
      shader.uniforms.uCarFwd = carUniforms.uCarFwd;
    }

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying highp vec3 vRioWorldPos;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            rioWPos = instanceMatrix * rioWPos;
          #endif
          rioWPos = modelMatrix * rioWPos;
          vRioWorldPos = rioWPos.xyz;
        }`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vRioWorldPos;
        ${carUniforms ? 'uniform highp vec3 uCarPos;\nuniform mediump vec3 uCarFwd;' : ''}
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          ${heightFade ? 'mediump float hFade = exp(-max(float(vRioWorldPos.y) - 1.2, 0.0) * 0.24);' : 'mediump float hFade = 1.0;'}
          mediump vec3 wSpill = rioSampleWorldLightColor(vRioWorldPos.xz) * diffuseColor.rgb * (${lightGain} * 1.55 * hFade);
          ${
            carUniforms
              ? `
          highp float dyCar = vRioWorldPos.y - uCarPos.y;
          mediump float heightMask = exp(-0.55 * dyCar * dyCar);
          highp vec2 dPos = vRioWorldPos.xz - uCarPos.xz;
          mediump vec2 fwd = normalize(uCarFwd.xz + vec2(0.0, 1e-5));
          mediump vec2 right = vec2(-fwd.y, fwd.x);
          highp float zFwd = dot(dPos, fwd);
          highp float xLat = dot(dPos, right);
          mediump float latFence = 1.0 - smoothstep(4.2, 6.2, float(abs(xLat)));
          mediump float fwdEnv = smoothstep(1.85, 3.4, float(zFwd)) * smoothstep(32.0, 6.5, float(zFwd)) * exp(-0.070 * max(float(zFwd) - 1.85, 0.0));
          mediump float beamW = 0.56 + max(float(zFwd) - 1.5, 0.0) * 0.105;
          mediump float headRaw = (exp(-pow((float(xLat) + 0.72) / beamW, 2.0)) + exp(-pow((float(xLat) - 0.72) / beamW, 2.0))) * fwdEnv * latFence * heightMask;
          mediump vec3 totalSurfDiff = wSpill + vec3(1.0, 0.96, 0.88) * diffuseColor.rgb * ((headRaw * 0.34) / (1.0 + headRaw * 0.55));
          reflectedLight.directDiffuse += totalSurfDiff / (1.0 + totalSurfDiff * ${reinhardK});
          `
              : `
          reflectedLight.directDiffuse += wSpill / (1.0 + wSpill * ${reinhardK});
          `
          }
        }`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFog);
        }`
      );
  };
  return mat;
}

/**
 * Injects world-position varying + inline Height Fog into `#include <fog_fragment>` on any MeshStandardMaterial or MeshLambertMaterial.
 */
export function applyRioHeightFogShader<T extends THREE.Material & { fog?: boolean }>(
  mat: T,
  cacheTag: string
): T {
  mat.fog = true;
  mat.customProgramCacheKey = () => `rio_height_fog_v1_${cacheTag}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying highp vec3 vRioWorldPos;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            rioWPos = instanceMatrix * rioWPos;
          #endif
          rioWPos = modelMatrix * rioWPos;
          vRioWorldPos = rioWPos.xyz;
        }`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vRioWorldPos;
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, hFog);
        }`
      );
  };
  return mat;
}

