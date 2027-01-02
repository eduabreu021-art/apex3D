import * as THREE from 'three';
import type { RioAtmosphereSample } from './rioCircuit';
import {
  RIO_CURB_STEP_HEIGHT_M,
  RIO_CURB_WIDTH_M,
  RIO_ORLA_MANHOLES,
  RIO_SECTOR_BOUNDARIES,
  RIO_SPLINE_TUNNEL_RANGES,
  RIO_SPRINT_FINISH_S,
  RIO_SPRINT_MAX_S,
  RIO_SPRINT_MIN_S,
  RIO_SPRINT_TOTAL_LENGTH_M,
  SPRINT_LENGTH_M,
  type RioRoadLateralBounds,
  type RioSplineFrame,
  type RioTunnelRange,
  clampRioSprintS,
  createRioSplineFrame,
  getOrlaC1EntryS,
  getRoadHalfWidth,
  getRoadLateralBoundsInto,
  getTrackSector,
  sampleRioSplineInto,
} from './rioSpline3d';
import {
  MIRANTE_S_CENTER,
  MIRANTE_S_END,
  MIRANTE_S_START,
  ORLA_BLOCK_ROWS,
  ORLA_CANAL_HALF_W,
  ORLA_CANAL_WATER_HALF_W,
  ORLA_ROAD_EAST_MIN_S,
  ORLA_URBAN_MAX_S_OFFSET,
  TIM_MAIA_VIADUCT_S_END,
  TIM_MAIA_VIADUCT_S_START,
  type RioContinentalTerrainResult,
  clampOutsideRoadCorridor,
  createCariocaGnaisseTextures,
  createRioContinentalTerrain,
  evalMiranteEnvelope,
  getOrlaCanalCenterS,
  getOrlaLagoaSouthShoreD,
  getOrlaMedianLampStationsS,
  getOrlaUrbanGrid,
  isInOrlaIntersectionOrCanal,
  rioLiveShaderUniforms,
  sampleOrlaExtendedFrameInto,
} from './rioTerrain3d';
import { RIO_SCENE_CONFIG, formatGlslVec3 } from './rioSceneConfig';
import {
  RIO_LIGHT_CONFIG,
  applyGlobalRoadStudioShader,
  applyGlobalSurfaceLightShader,
  applyRioHeightFogShader,
  bakeWorldLightMap,
  clearWorldLights,
  getHeightFogGLSL,
  getWorldLightSampleGLSL,
  registerWorldLight,
  rioGlobalLightUniforms,
} from './rioLightingSystem';

function applyOrlaInteriorMappingShader(
  mat: THREE.MeshLambertMaterial,
  cols: number,
  floors: number
): THREE.MeshLambertMaterial {
  mat.fog = true;
  mat.customProgramCacheKey = () => `rio_orla_interior_mapping_v4_s3v7_${cols}_${floors}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aBldgStyle;
        varying highp vec2 vFacadeUv;
        varying highp vec2 vRoomUv;
        varying highp vec3 vRioWorldPos;
        varying highp vec3 vLocalPos;
        varying mediump vec3 vRioWorldNormal;
        varying mediump vec3 vLocalNormal;
        varying mediump vec3 vObjViewDir;
        varying highp vec4 vBldgStyle;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vFacadeUv = uv;
        vBldgStyle = aBldgStyle;
        {
          float isFacBand = step(0.198, uv.y) * step(uv.y, 0.848);
          float fyNorm = clamp((uv.y - 0.203125) / 0.640625, 0.0, 0.999);
          vec2 scaledFacUv = vec2(
            uv.x * (aBldgStyle.y / 14.0),
            0.203125 + fyNorm * (aBldgStyle.x / 18.0) * 0.640625
          );
          vec2 adjUv = mix(uv, scaledFacUv, isFacBand);
          vRoomUv = scaledFacUv;
          #ifdef USE_MAP
            vMapUv = adjUv;
          #endif
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv = adjUv;
          #endif
        }`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vLocalPos = transformed;
          vLocalNormal = objectNormal;
          highp vec4 rioWPos = vec4(transformed, 1.0);
          vec3 rioWNorm = objectNormal;
          mat3 instBasis = mat3(1.0);
          #ifdef USE_INSTANCING
            rioWPos = instanceMatrix * rioWPos;
            rioWNorm = mat3(instanceMatrix) * rioWNorm;
            instBasis = mat3(instanceMatrix);
          #endif
          rioWPos = modelMatrix * rioWPos;
          mat3 worldBasis = mat3(modelMatrix) * instBasis;
          vec3 axX = normalize(worldBasis[0]);
          vec3 axY = normalize(worldBasis[1]);
          vec3 axZ = normalize(worldBasis[2]);
          vec3 wView = rioWPos.xyz - cameraPosition;
          vObjViewDir = vec3(dot(wView, axX), dot(wView, axY), dot(wView, axZ));
          vRioWorldPos = rioWPos.xyz;
          vRioWorldNormal = normalize(mat3(modelMatrix) * rioWNorm);
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        varying highp vec2 vFacadeUv;
        varying highp vec2 vRoomUv;
        varying highp vec3 vRioWorldPos;
        varying highp vec3 vLocalPos;
        varying mediump vec3 vRioWorldNormal;
        varying mediump vec3 vLocalNormal;
        varying mediump vec3 vObjViewDir;
        varying highp vec4 vBldgStyle;
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          mediump float storyMask = smoothstep(0.195, 0.210, vFacadeUv.y) * smoothstep(0.848, 0.832, vFacadeUv.y);
          mediump float plinthMask = 1.0 - smoothstep(0.188, 0.200, vFacadeUv.y);
          mediump float soffitMask = step(0.850, vFacadeUv.y) * step(0.25, vFacadeUv.x) * step(vFacadeUv.x, 0.50);
          mediump float wallMask = 1.0 - smoothstep(0.25, 0.45, abs(vLocalNormal.y));

          // Ground-floor portaria & entrance marquee glow modulated by per-building lobbyGlow (Row 0 vs Back rows)
          totalEmissiveRadiance *= mix(1.0, vBldgStyle.w, plinthMask);
          totalEmissiveRadiance *= mix(1.0, 0.55 + 0.45 * vBldgStyle.w, soffitMask);

          if (storyMask > 0.01) {
            mediump float paneAperture = clamp(dot(totalEmissiveRadiance, vec3(0.3333)) * 2.25, 0.0, 1.0);
            mediump float paneMask = storyMask * wallMask * smoothstep(0.06, 0.22, paneAperture);
            highp vec2 roomGrid = vec2(
              vRoomUv.x * 14.0,
              clamp((vRoomUv.y - 0.203125) / 0.640625, 0.0, 0.9999) * 18.0
            );
            highp vec2 cellId = floor(roomGrid);
            highp vec2 roomUV = fract(roomGrid);
            mediump vec2 p2 = roomUV * 2.0 - 1.0;

            // Apartment-grouped deterministic occupancy (~30% Row 0, ~24% back rows) + 3 interior color temperatures
            // Quantized integer bSeed + trig-free hash12 prevents any per-pixel barycentric interpolation noise!
            highp float aptX = floor(cellId.x * 0.5);
            highp float bSeed = floor(vBldgStyle.z * 255.0 + 0.5);
            highp vec3 p3a = fract(vec3(aptX + bSeed * 1.13, cellId.y + bSeed * 2.37, aptX + bSeed * 1.13) * 0.1031);
            p3a += dot(p3a, p3a.yzx + 33.33);
            highp float aptHash = fract((p3a.x + p3a.y) * p3a.z);
            highp vec3 p3p = fract(vec3(cellId.x + bSeed * 1.71, cellId.y + bSeed * 3.19, cellId.x + bSeed * 1.71) * 0.1031);
            p3p += dot(p3p, p3p.yzx + 33.33);
            highp float paneHash = fract((p3p.x + p3p.y) * p3p.z);
            mediump float occRate = mix(0.28, 0.35, step(0.70, vBldgStyle.w));
            mediump float isLit = step(1.0 - occRate, aptHash) * step(0.14, paneHash);

            highp float tempRoll = fract(aptHash * 17.31 + fract(bSeed * 0.0391));
            mediump vec3 roomCol = vec3(1.00, 0.72, 0.36); // 65% warm amber
            roomCol = mix(roomCol, vec3(1.00, 0.85, 0.62), step(0.65, tempRoll)); // 20% warm tungsten
            roomCol = mix(roomCol, vec3(0.68, 0.84, 1.00), step(0.85, tempRoll)); // 15% cool TV/LED
            mediump float aptBright = 0.78 + 0.34 * fract(aptHash * 43.17);

            // Branchless 3D Interior Mapping box raycast in local metric building space (roomDepth = 0.65)
            mediump vec3 Nloc = normalize(vLocalNormal);
            mediump vec3 Tloc = normalize(vec3(Nloc.z, 0.0, -Nloc.x) + vec3(1e-4, 0.0, 0.0));
            mediump vec3 Vloc = normalize(vObjViewDir);
            mediump vec3 ray = vec3(dot(Vloc, Tloc), Vloc.y, max(0.18, -dot(Vloc, Nloc)));
            mediump vec2 wallS = step(vec2(0.0), ray.xy) * 2.0 - 1.0;
            mediump vec2 invXY = 1.0 / (ray.xy + wallS * 1e-4);
            mediump vec2 tXY = (wallS - p2) * invXY;
            mediump float tz = 0.65 / ray.z;
            mediump float tHit = min(tz, min(tXY.x, tXY.y));
            mediump vec3 hitP = vec3(p2, 0.0) + ray * tHit;

            mediump float isBack = step(tz - 0.002, tHit);
            mediump float isCeil = (1.0 - isBack) * step(0.90, hitP.y);
            mediump float isFloor = (1.0 - isBack) * step(hitP.y, -0.90);

            mediump vec2 lampD = hitP.xz - vec2(0.0, 0.32);
            mediump float ceilSpot = exp(-5.5 * dot(lampD, lampD));
            mediump float backArt = smoothstep(0.46, 0.24, abs(hitP.x)) * smoothstep(0.44, 0.22, abs(hitP.y - 0.10)) * 0.16;
            mediump float sideShade = 0.56 + 0.16 * smoothstep(-0.85, 0.85, hitP.y);
            mediump float backShade = (0.80 + 0.18 * smoothstep(-0.65, 0.85, hitP.y) - backArt) * (0.90 + 0.20 * ceilSpot);
            mediump float ceilShade = 1.10 + 0.34 * ceilSpot;

            mediump float roomShade = mix(sideShade, 0.40, isFloor);
            roomShade = mix(roomShade, ceilShade, isCeil);
            roomShade = mix(roomShade, backShade, isBack);
            mediump float curtain = 1.0 - 0.26 * smoothstep(0.76, 0.98, abs(p2.x));
            // S3-V7 Bloco E: Randomized per-apartment vertical roller-blind / curtain drop (15%..45%) breaking uniform grid
            mediump float blindDrop = 0.15 + 0.30 * float(fract(aptHash * 29.7 + fract(bSeed * 0.073)));
            mediump float blindMask = 1.0 - 0.76 * smoothstep(1.0 - blindDrop - 0.03, 1.0 - blindDrop + 0.02, float(roomUV.y));
            mediump float finalInterior = clamp(roomShade * curtain * blindMask * aptBright, 0.20, 1.38);

            // Replace raw white aperture mask in facade band with 3D illuminated rooms (walls/slabs remain 0.0!)
            mediump vec3 interiorEm = totalEmissiveRadiance * roomCol * finalInterior * isLit;
            totalEmissiveRadiance = mix(totalEmissiveRadiance, interiorEm * wallMask, storyMask);
            diffuseColor.rgb = mix(
              diffuseColor.rgb,
              mix(diffuseColor.rgb, roomCol * (0.34 + 0.28 * finalInterior), 0.52 * isLit),
              paneMask
            );
          }
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          // S3-V7 Bloco E: Smoother vertical lightmap fade + gentle sea/moon-facing lunar lift so upper balconies read against night sky
          mediump float bldgHFade = exp(-max(float(vRioWorldPos.y) - 2.5, 0.0) * 0.085);
          mediump vec3 wSpill = rioSampleWorldLightColor(vRioWorldPos.xz) * diffuseColor.rgb * 0.62 * bldgHFade;
          reflectedLight.directDiffuse += wSpill / (1.0 + wSpill * 0.82);
          mediump float moonFace = 0.35 + 0.65 * max(dot(normalize(vRioWorldNormal), normalize(uMoonDir)), 0.0);
          reflectedLight.directDiffuse += vec3(0.055, 0.068, 0.090) * diffuseColor.rgb * moonFace;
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

function applyOrlaWindFoliageShader(
  mat: THREE.MeshLambertMaterial,
  mode: 'amendoeira' | 'palm'
): THREE.MeshLambertMaterial {
  mat.fog = true;
  mat.customProgramCacheKey = () => `rio_orla_wind_foliage_v7_s3v8b_${mode}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = rioLiveShaderUniforms.uTime;
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;
    shader.uniforms.uHeightFogColor = rioGlobalLightUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    const swayBlock =
      mode === 'amendoeira'
        ? `
          float swayW = smoothstep(3.80, 6.80, position.y);
          vec4 wavesIn = vec4(
            float(uTime) * 0.25 + worldPhase,
            float(uTime) * 0.44 + worldPhase * 1.65 + position.x * 0.05,
            float(uTime) * 0.20 - position.z * 0.04 + worldPhase * 0.62,
            float(uTime) * 0.37 + position.y * 0.06
          );
          vec4 waves = rioSmoothTriangleWave(wavesIn) * 2.0 - 1.0;
          transformed.x += (waves.x * 0.095 + waves.y * 0.037) * gust * swayW;
          transformed.z += (waves.z * 0.074 - waves.y * 0.031) * gust * swayW;
          transformed.y += abs(waves.w) * 0.028 * gust * swayW;
        `
        : `
          float tipDist = length(position.xz - vec2(0.45, 0.0));
          float swayW = smoothstep(0.38, 3.25, tipDist);
          vec4 wavesIn = vec4(
            float(uTime) * 0.27 + worldPhase + tipDist * 0.09,
            float(uTime) * 0.49 + worldPhase * 1.42 - position.x * 0.05,
            float(uTime) * 0.23 + worldPhase * 0.80 + position.z * 0.05,
            float(uTime) * 0.39 - tipDist * 0.07
          );
          vec4 waves = rioSmoothTriangleWave(wavesIn) * 2.0 - 1.0;
          transformed.x += (waves.x * 0.172 + waves.y * 0.065) * gust * swayW;
          transformed.z += (waves.z * 0.114 - waves.y * 0.053) * gust * swayW;
          transformed.y -= (waves.x * 0.058 + waves.w * 0.030) * gust * swayW;
        `;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform highp float uTime;
        varying highp vec3 vRioWorldPos;
        varying mediump vec3 vWorldNormal;
        vec4 rioSmoothCurve(vec4 x) {
          return x * x * (3.0 - 2.0 * x);
        }
        vec4 rioTriangleWave(vec4 x) {
          return abs(fract(x + 0.5) * 2.0 - 1.0);
        }
        vec4 rioSmoothTriangleWave(vec4 x) {
          return rioSmoothCurve(rioTriangleWave(x));
        }`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          highp vec4 anchorW = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            anchorW = instanceMatrix * anchorW;
          #endif
          anchorW = modelMatrix * anchorW;
          float worldPhase = dot(vec2(anchorW.xz), vec2(0.055, 0.038));
          float gust = 0.72 + 0.42 * sin(float(uTime) * 0.45 + worldPhase * 0.35);
          ${swayBlock}
        }`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = vec4(transformed, 1.0);
          vec3 rioWNorm = objectNormal;
          #ifdef USE_INSTANCING
            rioWPos = instanceMatrix * rioWPos;
            rioWNorm = mat3(instanceMatrix) * rioWNorm;
          #endif
          rioWPos = modelMatrix * rioWPos;
          vRioWorldPos = rioWPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * rioWNorm);
        }`
      );
    const lightBlock =
      mode === 'amendoeira'
        ? `
          mediump float upLight = clamp(0.74 - vWorldNormal.y * 0.55, 0.22, 1.0);
          mediump vec3 wSpill = rioSampleWorldLightColor(vRioWorldPos.xz) * diffuseColor.rgb * 0.95 * upLight;
          reflectedLight.directDiffuse += wSpill / (1.0 + wSpill * 0.72);
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.32, 0.44, 0.40) * (0.55 + 0.45 * smoothstep(-0.25, 1.0, vWorldNormal.y));
        `
        : `
          mediump vec3 wSpill = rioSampleWorldLightColor(vRioWorldPos.xz) * diffuseColor.rgb * 0.95;
          reflectedLight.directDiffuse += wSpill / (1.0 + wSpill * 0.72);
          mediump float moonAlign = 0.65 + 0.35 * max(dot(normalize(vWorldNormal), normalize(uMoonDir)), 0.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.42, 0.56, 0.52) * smoothstep(0.0, 1.0, vWorldNormal.y * 0.5 + 0.5) * moonAlign;
        `;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        varying highp vec3 vRioWorldPos;
        varying mediump vec3 vWorldNormal;
        ${getWorldLightSampleGLSL()}
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= (0.30 + 2.80 * diffuseColor.rgb);`
      )
      .replace(
        '#include <alphatest_fragment>',
        mode === 'palm'
          ? `highp float palmCamDist = length(cameraPosition - vRioWorldPos);
          diffuseColor.a = clamp(diffuseColor.a * (1.0 + clamp(palmCamDist * 0.0055, 0.0, 0.85)), 0.0, 1.0);
          #include <alphatest_fragment>`
          : '#include <alphatest_fragment>'
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          ${lightBlock}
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

// S2-A.13d Shared Horizon-Matched Height Fog shader (exact HORIZON_NIGHT_COLOR #122642 for Cagarras & Cristo)
function applyRioHorizonFogShader<T extends THREE.MeshStandardMaterial>(
  mat: T,
  cacheTag: string,
  farFuseStart = 2200.0,
  farFuseEnd = 4600.0
): T {
  mat.fog = true;
  mat.customProgramCacheKey = () => `rio_horizon_fog_v1_${cacheTag}`;
  const f0 = farFuseStart.toFixed(1);
  const f1 = farFuseEnd.toFixed(1);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeightFogColor = rioLiveShaderUniforms.uHorizonNightColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vRioWorldPos;`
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
        varying highp vec3 vRioWorldPos;
        ${getHeightFogGLSL()}`
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        {
          mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
          mediump float distF = smoothstep(${f0}, ${f1}, float(length(cameraPosition - vRioWorldPos)));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, clamp(max(hFog, distF * 0.85), 0.0, 0.92));
        }`
      );
  };
  return mat;
}

// S2-A.13d Procedural Nocturnal Atlantic Forest (#0e1b18) + Granite Outcrop (#1e242c where normal.y < 0.72) hillside shader (+0 draw calls!)
function applyRioNightHillShader<T extends THREE.MeshStandardMaterial>(
  mat: T,
  cacheTag: string
): T {
  mat.fog = true;
  mat.customProgramCacheKey = () => `rio_night_hill_v1_a13d_${cacheTag}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeightFogColor = rioLiveShaderUniforms.uHorizonNightColor;
    shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
    shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vRioWorldPos;
        varying mediump vec3 vRioWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          highp vec4 rioWPos = vec4(transformed, 1.0);
          vec3 rioWNorm = objectNormal;
          #ifdef USE_INSTANCING
            rioWPos = instanceMatrix * rioWPos;
            rioWNorm = mat3(instanceMatrix) * rioWNorm;
          #endif
          rioWPos = modelMatrix * rioWPos;
          vRioWorldPos = rioWPos.xyz;
          vRioWorldNormal = normalize(mat3(modelMatrix) * rioWNorm);
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        varying highp vec3 vRioWorldPos;
        varying mediump vec3 vRioWorldNormal;
        ${getHeightFogGLSL()}
        mediump float hillHash(mediump vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        mediump float hillNoise(mediump vec2 p) {
          mediump vec2 i = floor(p);
          mediump vec2 f = fract(p);
          mediump vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hillHash(i), hillHash(i + vec2(1.0, 0.0)), u.x),
            mix(hillHash(i + vec2(0.0, 1.0)), hillHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          mediump vec3 wN = normalize(vRioWorldNormal);
          mediump vec2 pMacro = vec2(vRioWorldPos.xz) * 0.014;
          mediump vec2 pMicro = vec2(vRioWorldPos.xz) * 0.052 + vec2(vRioWorldPos.y * 0.025, 0.0);
          mediump float canopyVar = hillNoise(pMacro) * 0.62 + hillNoise(pMicro) * 0.38;
          // Deep Atlantic Forest (#0e1b18 linear ~ 0.0046, 0.0116, 0.0096) & Carioca Granite (#1e242c linear ~ 0.013, 0.018, 0.026)
          mediump vec3 colForest = vec3(0.036, 0.072, 0.056) * (0.76 + 0.44 * canopyVar);
          mediump vec3 colGranite = vec3(0.095, 0.112, 0.138) * (0.78 + 0.40 * hillNoise(pMicro * 1.4));
          mediump float rockMask = smoothstep(0.75, 0.56, wN.y);
          mediump float ridgeRock = smoothstep(290.0, 490.0, float(vRioWorldPos.y)) * 0.55;
          mediump float rockBlend = clamp(max(rockMask, ridgeRock), 0.0, 1.0);
          mediump vec3 hillNightAlbedo = mix(colForest, colGranite, rockBlend);
          // Blend subtly with existing vertex/map tone so dark silhouettes gain authentic nocturnal relief
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.34, hillNightAlbedo, 0.72);
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump vec3 wN = normalize(vRioWorldNormal);
          mediump vec3 wV = normalize(vec3(cameraPosition - vRioWorldPos));
          mediump float moonRim = max(dot(wN, normalize(uMoonDir)), 0.0);
          mediump float elevMask = smoothstep(30.0, 260.0, float(vRioWorldPos.y));
          // S3-V4.2: Ultra-subtle rock-modulated lunar contour (kills futuristic dome glow)
          mediump float rockNoise = hillNoise(vec2(vRioWorldPos.xz) * 0.028 + vec2(vRioWorldPos.y * 0.035, 0.0));
          mediump float crestFresnel = pow(clamp(1.0 - max(dot(wN, wV), 0.0), 0.0, 1.0), 4.5) * smoothstep(130.0, 360.0, float(vRioWorldPos.y)) * max(0.0, moonRim);
          reflectedLight.indirectDiffuse += vec3(0.016, 0.030, 0.052) * moonRim * (0.30 + 0.70 * elevMask);
          reflectedLight.indirectDiffuse += vec3(0.022, 0.036, 0.058) * crestFresnel * (0.35 + 0.65 * rockNoise);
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

// ============================================================================
// RIO GEODESIC COASTAL SPRINT — 3D WORLD SCENE (IPANEMA -> NIEMEYER -> SÃO CONRADO -> JOÁ -> BARRA)
// - Expanded Atlantic ocean: 20,000 x 12,000 m covering X ∈ [-10500, +9500], Z ∈ [-2500, +9500]
// - Variable carriageway roadHalfWidth(s) extruded across 6 Uint16 FrontSide CCW chunks
// - Real Mirante do Leblon (C2): crescent median, triangular island, curved bay, Tim Maia cycleway & piers, kiosks, granite headland
// - Elevado das Bandeiras (~890 m) & Ponte da Joatinga (~500 m) on 1 InstancedMesh of piers in sea
// - 2 SOLID REAL TUNNELS (Túnel de São Conrado ~260 m + Túnel da Joatinga ~420 m):
//     * Arched inner concrete vault 8.80 m x 6.20 m (#7c8086, roughness 0.82, inward CCW FrontSide)
//     * Rioluz 4500K-5000K LED luminaires (#e8f1ff, emissiveIntensity 1.6) + cat's-eyes
//     * Watertight solid granite massif buried to OCEAN_Y - 25 m with recessed headwall plugs (0 sky leaks!)
// - Geodetic Hero Landmarks:
//     * Morro Dois Irmãos twin-peak at (1281, -21.35, -775), summit 465 m
//     * Pedra da Gávea tabletop monolith at (-3535, -21.35, +188), summit 655 m
//     * Hotel Nacional 34-story cylindrical tower beside C9 (-691, 6.0, +176)
// - São Conrado Miolo overhanging tropical canopy corridor (InstancedMesh, alphaTest=0.5, transparent=false)
// - ZERO PointLights/SpotLights, 100% Uint16Array, FrontSide CCW, matrixAutoUpdate=false, clean dispose()
// ============================================================================

export interface RioWorld3DOptions {
  asphaltMaterial: THREE.MeshStandardMaterial;
  maxAnisotropy?: number;
}

export type { RioTunnelRange };

export const RIO_TUNNEL_RANGES: readonly RioTunnelRange[] = RIO_SPLINE_TUNNEL_RANGES;
export const RIO_ELEVADO_START_S = RIO_SECTOR_BOUNDARIES.joaElevadoStart;
export const RIO_ELEVADO_END_S = RIO_SECTOR_BOUNDARIES.joaTunelJoaStart;
export const RIO_PONTE_START_S = RIO_SECTOR_BOUNDARIES.joaPonteStart;
export const RIO_PONTE_END_S = RIO_SECTOR_BOUNDARIES.barraChegadaStart;
export const RIO_BRIDGE_START_S = RIO_ELEVADO_START_S;
export const RIO_BRIDGE_END_S = RIO_PONTE_END_S;

const OCEAN_Y = -1.35;
const WORLD_CHUNK_COUNT = 1;
const WORLD_STEP_M = 4.0;
const ASPHALT_UV_REPEAT_M = 12.0;
const CURB_UV_REPEAT_M = 5.0;
const PROMENADE_UV_REPEAT_M = 7.0;
const BARRIER_UV_REPEAT_M = 8.0;

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function getRioTunnelFactor(s: number): number {
  const m = clampRioSprintS(s);
  let best = 0;
  for (let i = 0; i < RIO_TUNNEL_RANGES.length; i++) {
    const t = RIO_TUNNEL_RANGES[i];
    const enter = smoothstep(t.startS - 18, t.startS + 14, m);
    const exit = 1 - smoothstep(t.endS - 14, t.endS + 18, m);
    const f = enter * exit;
    if (f > best) best = f;
  }
  return clamp01(best);
}

function isInTunnel(s: number, padM = 0): boolean {
  for (let i = 0; i < RIO_TUNNEL_RANGES.length; i++) {
    const t = RIO_TUNNEL_RANGES[i];
    if (s >= t.startS - padM && s <= t.endS + padM) return true;
  }
  return false;
}

function isOnElevatedSpan(s: number, padM = 0): boolean {
  return (
    (s >= RIO_ELEVADO_START_S - padM && s <= RIO_ELEVADO_END_S + padM) ||
    (s >= RIO_PONTE_START_S - padM && s <= RIO_PONTE_END_S + padM)
  );
}

// ============================================================================
// PROCEDURAL CANVAS TEXTURES (<= 256x256, CLEANLY TRACKED FOR DISPOSE)
// ============================================================================

function makeCanvas(
  w: number,
  h: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  aniso: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(2, Math.max(1, aniso));
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createNocturnalAsphaltTexture(aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#252931';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(hash01(i * 1.37) * 256);
    const y = Math.floor(hash01(i * 2.91 + 7) * 256);
    const v = 30 + Math.floor(hash01(i * 4.19 + 13) * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = 'rgba(14,17,22,0.22)';
  ctx.fillRect(40, 0, 28, 256);
  ctx.fillRect(188, 0, 28, 256);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createPromenadeMosaicTexture(aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#c8c3b8';
  ctx.fillRect(0, 0, 128, 128);
  // Ipanema/Leblon geometric Carioca Portuguese stone pattern
  ctx.fillStyle = '#2e333c';
  for (let y = 0; y < 128; y += 32) {
    for (let x = 0; x < 128; x += 32) {
      ctx.fillRect(x + 4, y + 4, 24, 6);
      ctx.fillRect(x + 4, y + 4, 6, 24);
      ctx.fillRect(x + 14, y + 14, 10, 10);
    }
  }
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createCurbStoneTexture(aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#8e9298';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#6c7078';
  for (let y = 0; y < 128; y += 32) ctx.fillRect(0, y, 128, 2);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createConcreteBarrierTexture(aniso: number): THREE.CanvasTexture {
  // Clean urban highway concrete Jersey barrier (ZERO red/white or racing stripes!)
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#868d96';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#626870';
  for (let y = 0; y < 128; y += 32) ctx.fillRect(0, y, 128, 2);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createTunnelConcreteTexture(aniso: number): THREE.CanvasTexture {
  // Light tunnel concrete (#7c8086) with clean tile/panel seams & slight lower road grime
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#858a91';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1100; i++) {
    const x = Math.floor(hash01(i * 3.1) * 128);
    const y = Math.floor(hash01(i * 5.7) * 128);
    const v = 114 + Math.floor(hash01(i * 7.3) * 30);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Subtle ceramic/concrete panel joints
  ctx.fillStyle = 'rgba(56,62,70,0.34)';
  for (let y = 0; y < 128; y += 32) ctx.fillRect(0, y, 128, 2);
  for (let x = 0; x < 128; x += 32) ctx.fillRect(x, 0, 2, 128);
  return finalizeTexture(canvas, 1, 1, aniso, true);
}

function createNocturnalOceanTextures(
  aniso: number,
  repeatX: number,
  repeatY: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const sz = 128;
  const { canvas: cCol, ctx: ctxC } = makeCanvas(sz, sz);
  const { canvas: cBmp, ctx: ctxB } = makeCanvas(sz, sz);
  ctxC.fillStyle = '#dce8f6';
  ctxC.fillRect(0, 0, sz, sz);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, sz, sz);

  // Isotropic tileable nocturnal sea surface micro-ripples (0 periodic zebra bands / herringbone seams)
  const cellVal = (ix: number, iy: number, period: number, seed: number): number => {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    return hash01(wx * 19.31 + wy * 37.73 + seed);
  };
  const smoothNoiseP = (u: number, v: number, period: number, seed: number): number => {
    const fx = u * period;
    const fy = v * period;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = cellVal(x0, y0, period, seed);
    const b = cellVal(x0 + 1, y0, period, seed);
    const c = cellVal(x0, y0 + 1, period, seed);
    const d = cellVal(x0 + 1, y0 + 1, period, seed);
    const ab = a + (b - a) * sx;
    const cd = c + (d - c) * sx;
    return ab + (cd - ab) * sy;
  };

  for (let y = 0; y < sz; y++) {
    const v = y / sz;
    for (let x = 0; x < sz; x++) {
      const u = x / sz;
      const n1 = smoothNoiseP(u, v, 8, 3.1);
      const n2 = smoothNoiseP(u, v, 16, 11.7);
      const n3 = smoothNoiseP(u, v, 32, 29.3);
      const h = (n1 * 0.52 + n2 * 0.32 + n3 * 0.16) - 0.5;
      const lum = Math.max(96, Math.min(160, Math.floor(128 + h * 46)));
      ctxB.fillStyle = `rgb(${lum},${lum},${lum})`;
      ctxB.fillRect(x, y, 1, 1);
      if (h > 0.14) {
        ctxC.fillStyle = 'rgba(232,242,255,0.10)';
        ctxC.fillRect(x, y, 1, 1);
      }
    }
  }
  const map = finalizeTexture(cCol, repeatX, repeatY, Math.min(2, aniso), true);
  const bumpMap = finalizeTexture(cBmp, repeatX, repeatY, Math.min(2, aniso), false);
  map.minFilter = THREE.LinearMipmapNearestFilter;
  bumpMap.minFilter = THREE.LinearMipmapNearestFilter;
  return { map, bumpMap };
}

function createNocturnalBuildingFacadeTextures(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  // 512x512 Leblon / Ipanema residential high-rise facade (SRGBColorSpace):
  // Readable concrete/plaster (#686d75 base modulated by per-building tint to #4e5259 / #5c5750 / #444b54),
  // horizontal balcony slabs, vertical pilasters, lit ground-floor pilotis/lobby, proportional windows!
  const size = 512;
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(size, size);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(size, size);

  ctxD.fillStyle = '#6c7078';
  ctxD.fillRect(0, 0, size, size);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, size, size);

  // Subtle architectural plaster texture noise
  for (let i = 0; i < 1600; i++) {
    const x = hash01(i * 1.9 + 5) * size;
    const y = hash01(i * 3.7 + 11) * size;
    ctxD.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(24,28,34,0.06)';
    ctxD.fillRect(x, y, 4, 4);
  }

  // Vertical structural pilasters separating apartment bays (4 bays across width)
  for (let bay = 0; bay <= 4; bay++) {
    const px = bay * 128;
    ctxD.fillStyle = '#7e838c';
    ctxD.fillRect(px - 6, 0, 12, size);
    ctxD.fillStyle = '#474c54';
    ctxD.fillRect(px + 6, 0, 4, size);
  }

  // 10 residential stories (rows 0..9, top 86% of facade) + lit ground-floor pilotis (bottom 14%)
  const pilotisTopY = 440;
  const floors = 10;
  const floorH = pilotisTopY / floors; // 44 px per story

  for (let row = 0; row < floors; row++) {
    const yTop = Math.floor(row * floorH);

    // Concrete horizontal balcony slab & shadow overhang
    ctxD.fillStyle = '#8b9099';
    ctxD.fillRect(0, yTop, size, 6);
    ctxD.fillStyle = '#3d424b';
    ctxD.fillRect(0, yTop + 6, size, 4);

    // Glass/aluminum balcony railing band
    ctxD.fillStyle = '#535964';
    ctxD.fillRect(0, yTop + floorH - 10, size, 8);
    ctxD.fillStyle = '#777e88';
    ctxD.fillRect(0, yTop + floorH - 11, size, 2);

    // 8 proportional apartment windows (2 per bay)
    for (let col = 0; col < 8; col++) {
      const bay = Math.floor(col / 2);
      const sub = col % 2;
      const wx = bay * 128 + 16 + sub * 52;
      const wy = yTop + 12;
      const ww = 42;
      const wh = 20;

      // Recessed dark window frame & glass
      ctxD.fillStyle = '#1e242e';
      ctxD.fillRect(wx, wy, ww, wh);
      ctxD.strokeStyle = '#7b808a';
      ctxD.lineWidth = 1.5;
      ctxD.strokeRect(wx, wy, ww, wh);

      // Center mullion
      ctxD.fillStyle = '#474d56';
      ctxD.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);

      const litRoll = hash01(row * 23.7 + col * 41.3 + 3.1);
      if (litRoll > 0.58) {
        // Warm residential interior glow (#ffd38a) with subtle blind/curtain shading
        const isCool = hash01(row * 7.3 + col * 19.1) > 0.84;
        const winCol = isCool ? '#d8e9ff' : '#ffd38a';
        ctxD.fillStyle = isCool ? '#8fa8c2' : '#b89a67';
        ctxD.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        ctxE.fillStyle = winCol;
        ctxE.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        // Subtle curtain divider so window never looks like a flat neon rectangle
        ctxE.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctxE.fillRect(wx + ww * 0.5 - 2, wy + 2, 4, wh - 4);
      } else {
        // Unlit nocturnal sky reflection on glass
        ctxD.fillStyle = '#283242';
        ctxD.fillRect(wx + 2, wy + 2, ww - 4, Math.floor((wh - 4) * 0.45));
      }
    }
  }

  // Ground-floor Leblon/Ipanema pilotis & illuminated portaria lobby (bottom 72 px)
  ctxD.fillStyle = '#454a52';
  ctxD.fillRect(0, pilotisTopY, size, size - pilotisTopY);
  ctxD.fillStyle = '#8b9099';
  ctxD.fillRect(0, pilotisTopY, size, 8);
  for (let bay = 0; bay < 4; bay++) {
    const bx = bay * 128 + 14;
    ctxD.fillStyle = '#262b33';
    ctxD.fillRect(bx, pilotisTopY + 14, 100, 48);
    // Warm lobby glass & recessed ceiling downlight
    ctxE.fillStyle = bay % 2 === 0 ? '#ffd38a' : '#d6b47c';
    ctxE.fillRect(bx + 8, pilotisTopY + 18, 84, 34);
    ctxD.fillStyle = '#8c7a5c';
    ctxD.fillRect(bx + 8, pilotisTopY + 18, 84, 34);
  }

  return {
    map: finalizeTexture(cDiff, 1, 1, aniso, true),
    emissiveMap: finalizeTexture(cEm, 1, 1, aniso, true),
  };
}

/**
 * 1024x1024 Single-Material Architectural Atlas for 4 real Carioca Ipanema/Leblon typologies:
 *   1 = Residencial Ipanema/Leblon (light stucco/travertine + dark polished granite plinth + warm glazed lobby)
 *   2 = Hotel da Orla (Fasano / Praia Ipanema / Mar Ipanema: light stone + dark bronze glass + double-height travertine lobby)
 *   3 = Modernista Carioca (gray-beige granite panels + vertical brises + dark basalt podium)
 *   4 = Clássico Residencial de Charme (warm stucco/terracotta + shuttered windows + rustic stone plinth)
 *
 * STRICT 4-REGION UV ATLAS (ZERO material arrays, ZERO giant flat cream ground rectangle, ZERO roof windows!):
 *   - canvasY ∈ [0, 148]   (v ∈ [0.855, 1.000]), u ∈ [0.50, 1.00]: Windowless matte concrete roof/parapet/water-tank (+ T2 rooftop accent strip)
 *   - canvasY ∈ [0, 148]   (v ∈ [0.855, 1.000]), u ∈ [0.00, 0.50]: Balcony slab fascia (top half) + tinted glass railing & warm marquee soffit (lower half)
 *   - canvasY ∈ [160, 816] (v ∈ [0.203, 0.844]), u ∈ [0.00, 1.00]: Upper architectural facade stories
 *   - canvasY ∈ [824, 1024](v ∈ [0.000, 0.195]), u ∈ [0.00, 1.00]: Ground-floor granite plinth, stone pilasters & glazed portaria/lobby
 */
function createCariocaOrlaFacadeTextures(
  typology: 1 | 2 | 3 | 4,
  aniso: number
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  // S3-V6: 1024x1024 crisp diffuse (aniso <= 2) + 512x512 differential aperture emissiveMap (aniso = 1),
  // both LinearMipmapNearestFilter + SRGBColorSpace. Facade band draws an exact 18x14 architectural grid
  // synced 1:1 with vertex-scaled aBldgStyle (floors 3..18, cols 3..14) — ZERO wrap/mipmap seams!
  const size = 1024;
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(1024, 1024);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(512, 512);
  ctxE.scale(0.5, 0.5);
  const seedBase = typology * 37.3 + 11.7;

  // --------------------------------------------------------------------------
  // REGION 1: ROOF / PARAPET / WATER TANK (u ∈ [0.50, 1.0], canvasY ∈ [0, 156])
  // --------------------------------------------------------------------------
  const roofBaseCol =
    typology === 4 ? '#6e7278' : typology === 3 ? '#7c828a' : typology === 2 ? '#989186' : '#646970';
  ctxD.fillStyle = roofBaseCol;
  ctxD.fillRect(512, 0, 512, 156);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(512, 0, 512, 156);
  ctxD.strokeStyle = 'rgba(30, 34, 40, 0.30)';
  ctxD.lineWidth = 2;
  for (let gx = 544; gx < 1024; gx += 64) {
    ctxD.beginPath();
    ctxD.moveTo(gx, 0);
    ctxD.lineTo(gx, 156);
    ctxD.stroke();
  }
  for (let i = 0; i < 650; i++) {
    const rx = 516 + hash01(i * 3.1 + seedBase) * 504;
    const ry = 4 + hash01(i * 5.7 + seedBase) * 144;
    ctxD.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(18,21,26,0.065)';
    ctxD.fillRect(rx, ry, 6, 4);
  }
  if (typology === 1) {
    ctxD.fillStyle = '#2d4732';
    ctxD.fillRect(534, 54, 96, 66);
    ctxD.fillStyle = '#35523a';
    ctxD.fillRect(542, 62, 80, 50);
    ctxD.fillStyle = '#495059';
    ctxD.fillRect(836, 48, 132, 74);
  } else if (typology === 4) {
    ctxD.fillStyle = '#495059';
    ctxD.fillRect(796, 44, 156, 76);
    ctxD.fillStyle = '#35523a';
    ctxD.fillRect(546, 60, 74, 48);
  } else if (typology === 3) {
    ctxD.fillStyle = '#495059';
    ctxD.fillRect(790, 52, 180, 68);
    ctxD.strokeStyle = '#aeb6bf';
    ctxD.lineWidth = 3;
    ctxD.strokeRect(790, 52, 180, 68);
  } else if (typology === 2) {
    ctxD.fillStyle = '#c4bcb0';
    ctxD.fillRect(520, 6, 496, 38);
    ctxD.fillStyle = '#1f8fa8';
    ctxD.fillRect(540, 14, 188, 20);
    ctxE.fillStyle = '#382e22';
    ctxE.fillRect(520, 6, 496, 38);
    ctxE.fillStyle = '#c29c64';
    ctxE.fillRect(746, 14, 242, 18);
    ctxE.fillStyle = '#1f8fa8';
    ctxE.fillRect(540, 14, 188, 20);
  }

  // --------------------------------------------------------------------------
  // REGION 2: BALCONY SLABS, GLASS RAILINGS & MARQUEE SOFFIT (u ∈ [0, 0.50], canvasY ∈ [0, 152])
  // --------------------------------------------------------------------------
  ctxD.fillStyle = typology === 2 ? '#c6bfb4' : typology === 3 ? '#c4c9d0' : typology === 4 ? '#c7beb0' : '#c4c0b8';
  ctxD.fillRect(0, 0, 512, 74);
  ctxD.fillStyle = 'rgba(22, 26, 32, 0.42)';
  ctxD.fillRect(0, 52, 512, 22);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, 512, 74);

  ctxD.fillStyle = typology === 2 ? '#1c232d' : typology === 3 ? '#203141' : '#232e3b';
  ctxD.fillRect(0, 74, 256, 80);
  ctxD.fillStyle = typology === 2 ? '#a8967b' : '#8f98a2';
  ctxD.fillRect(0, 74, 256, 8);
  ctxD.fillStyle = 'rgba(14, 18, 24, 0.58)';
  ctxD.fillRect(0, 82, 256, 6);
  for (let px = 16; px < 256; px += 32) {
    ctxD.fillStyle = 'rgba(146, 154, 164, 0.40)';
    ctxD.fillRect(px, 82, 3, 72);
  }
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 74, 256, 80);

  ctxD.fillStyle = '#bab2a0';
  ctxD.fillRect(256, 74, 256, 80);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(256, 74, 256, 80);
  ctxE.fillStyle = typology === 2 ? '#f2be72' : '#ddb272';
  ctxE.fillRect(270, 88, 228, 52);
  for (let lx = 290; lx <= 480; lx += 46) {
    ctxE.fillStyle = '#ffecc4';
    ctxE.beginPath();
    ctxE.arc(lx, 114, 9, 0, Math.PI * 2);
    ctxE.fill();
  }

  // --------------------------------------------------------------------------
  // REGION 3: UPPER FACADE STORIES (canvasY ∈ [160, 816], u ∈ [0, 1])
  // S3-V6: Clean 18x14 architectural grid (albedo <= 0.80 sRGB), deep 18% slab-underside AO,
  // smoked-glass guardrails/brises/shutters, neutral dark glass in map, crisp white aperture mask in emissiveMap!
  // --------------------------------------------------------------------------
  const facY0 = 160;
  const facY1 = 816;
  const facH = facY1 - facY0; // 656 px (exact match to v ∈ [0.203, 0.844])
  const GRID_FLOORS = 18;
  const GRID_COLS = 14;
  const fH = facH / GRID_FLOORS; // 36.444 px
  const colW = size / GRID_COLS; // 73.143 px

  const baseWall =
    typology === 1 ? '#c6c2b9' : typology === 2 ? '#c4bcb0' : typology === 3 ? '#1e3240' : '#c5bdb2';
  const slabLight =
    typology === 1 ? '#ccc9c1' : typology === 2 ? '#c9c1b5' : typology === 3 ? '#c4c9cf' : '#c8c0b4';
  const pilasterCol =
    typology === 1 ? '#c2beb5' : typology === 2 ? '#bcb4a7' : typology === 3 ? '#414f5d' : '#bfb7ab';

  ctxD.fillStyle = baseWall;
  ctxD.fillRect(0, facY0 - 4, size, facH + 8);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, facY0 - 4, size, facH + 8);

  // Fine mineral stucco / pastilha / architectural concrete micro-grain
  for (let i = 0; i < 3200; i++) {
    const x = hash01(i * 2.1 + seedBase) * size;
    const y = facY0 + hash01(i * 3.9 + seedBase) * facH;
    ctxD.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(22,26,32,0.055)';
    ctxD.fillRect(x, y, 4, 4);
  }
  if (typology === 3) {
    // Subtle diagonal coastal sky reflection across contemporary curtain-wall glass
    ctxD.fillStyle = 'rgba(116, 160, 188, 0.12)';
    ctxD.beginPath();
    ctxD.moveTo(0, facY0 + facH * 0.36);
    ctxD.lineTo(size, facY0 + facH * 0.08);
    ctxD.lineTo(size, facY0 + facH * 0.24);
    ctxD.lineTo(0, facY0 + facH * 0.54);
    ctxD.closePath();
    ctxD.fill();
  } else if (typology === 4) {
    // Subtle heritage pastilha ceramic micro-grid
    ctxD.strokeStyle = 'rgba(64, 58, 52, 0.12)';
    ctxD.lineWidth = 1;
    for (let gx = 0; gx < size; gx += 18) {
      ctxD.beginPath();
      ctxD.moveTo(gx, facY0);
      ctxD.lineTo(gx, facY1);
      ctxD.stroke();
    }
  }

  for (let r = 0; r < GRID_FLOORS; r++) {
    const yTop = facY0 + r * fH;
    const ySlabH = typology === 3 ? 6.5 : 5.5;
    const yAoH = 5.5;

    // Projecting horizontal floor slab edge (albedo <= 0.80 sRGB)
    ctxD.fillStyle = slabLight;
    ctxD.fillRect(0, yTop, size, ySlabH);
    // Deep slab-underside AO shadow (~18-24% darkening on top of recessed veranda/window)
    const aoGrad = ctxD.createLinearGradient(0, yTop + ySlabH, 0, yTop + ySlabH + yAoH);
    aoGrad.addColorStop(0.0, 'rgba(14, 18, 24, 0.52)');
    aoGrad.addColorStop(1.0, 'rgba(14, 18, 24, 0.0)');
    ctxD.fillStyle = aoGrad;
    ctxD.fillRect(0, yTop + ySlabH, size, yAoH);

    for (let c = 0; c < GRID_COLS; c++) {
      const x0 = c * colW;
      // Vertical structural pilaster / travertine fin / anodized mullion between bays
      const pilW = typology === 2 ? 12 : typology === 3 ? 5 : typology === 4 ? 14 : 9;
      ctxD.fillStyle = pilasterCol;
      ctxD.fillRect(x0, yTop, pilW * 0.5, fH);
      ctxD.fillRect(x0 + colW - pilW * 0.5, yTop, pilW * 0.5, fH);
      ctxD.fillStyle = 'rgba(18, 22, 28, 0.34)';
      ctxD.fillRect(x0 + pilW * 0.5, yTop + ySlabH, 2.5, fH - ySlabH);

      // Clean recessed window / balcony glass opening + emissive aperture mask
      let wx = x0 + pilW * 0.5 + 3.5;
      let ww = colW - pilW - 7;
      let wy = yTop + ySlabH + 2.5;
      let wh = fH - ySlabH - 10.5;
      if (typology === 4) {
        // Classic Carioca shuttered window (venezianas verde-ardósia) + narrow casement
        const shutW = 9;
        wx = x0 + pilW * 0.5 + shutW + 2;
        ww = colW - pilW - shutW * 2 - 4;
        wh = fH - ySlabH - 7.5;
        ctxD.fillStyle = '#3b524c';
        ctxD.fillRect(wx - shutW - 1, wy, shutW, wh);
        ctxD.fillRect(wx + ww + 1, wy, shutW, wh);
        ctxD.fillStyle = 'rgba(16, 24, 22, 0.45)';
        for (let sy = wy + 3; sy < wy + wh - 1; sy += 4) {
          ctxD.fillRect(wx - shutW, sy, shutW - 2, 1.5);
          ctxD.fillRect(wx + ww + 2, sy, shutW - 2, 1.5);
        }
      } else if (typology === 3) {
        wx = x0 + 3.5;
        ww = colW - 7;
        wh = fH - ySlabH - 9.5;
      }

      // Neutral dark reflective glass base in diffuse map
      ctxD.fillStyle = typology === 2 ? '#141c25' : typology === 3 ? '#152533' : '#162330';
      ctxD.fillRect(wx, wy, ww, wh);
      // Subtle upper coastal sky tint on unlit glass
      ctxD.fillStyle = 'rgba(54, 82, 108, 0.34)';
      ctxD.fillRect(wx + 1, wy + 1, ww - 2, wh * 0.38);
      // Crisp window perimeter frame
      ctxD.strokeStyle = typology === 2 ? '#6b5b47' : typology === 4 ? '#c4bcb0' : '#6c7682';
      ctxD.lineWidth = 1.5;
      ctxD.strokeRect(wx, wy, ww, wh);

      // White aperture mask in emissiveMap (shader replaces with 3D interior rooms & 3 temperatures!)
      ctxE.fillStyle = '#ffffff';
      ctxE.fillRect(wx + 1.5, wy + 1.5, ww - 3, wh - 3);

      // Fine vertical mullions + upper transom bar cut cleanly out of BOTH diffuse & emissive aperture mask
      const mulCol = typology === 2 ? '#443a2f' : typology === 4 ? '#4d463e' : '#3a4552';
      ctxD.fillStyle = mulCol;
      ctxE.fillStyle = '#000000';
      if (typology === 4) {
        const mx = wx + ww * 0.5 - 1;
        ctxD.fillRect(mx, wy, 2.2, wh);
        ctxE.fillRect(mx - 0.5, wy, 3.2, wh);
        ctxD.fillRect(wx, wy + wh * 0.45, ww, 2);
        ctxE.fillRect(wx, wy + wh * 0.45 - 0.5, ww, 3);
      } else {
        const m1 = wx + ww * 0.34;
        const m2 = wx + ww * 0.67;
        ctxD.fillRect(m1, wy, 2, wh);
        ctxD.fillRect(m2, wy, 2, wh);
        ctxE.fillRect(m1 - 0.5, wy, 3, wh);
        ctxE.fillRect(m2 - 0.5, wy, 3, wh);
        ctxD.fillRect(wx, wy + wh * 0.28, ww, 1.5);
        ctxE.fillRect(wx, wy + wh * 0.28 - 0.5, ww, 2.5);
      }

      // Balcony smoked-glass guardrail / classic wrought-iron balconette across bottom of each floor
      const railY = yTop + fH - 8.5;
      if (typology === 4) {
        ctxD.fillStyle = '#c5bdb0';
        ctxD.fillRect(wx - 2, wy + wh, ww + 4, 2.5);
        ctxD.fillStyle = '#20252c';
        ctxD.fillRect(wx - 2, railY + 1, ww + 4, 1.8);
        ctxE.fillStyle = '#000000';
        ctxE.fillRect(wx - 2, railY + 1, ww + 4, 2.5);
      } else {
        // Smoked-glass parapet slightly damping lower interior glow (55% transmittance)
        ctxD.fillStyle = typology === 3 ? 'rgba(42, 68, 86, 0.72)' : 'rgba(30, 40, 52, 0.72)';
        ctxD.fillRect(x0 + pilW * 0.5, railY, colW - pilW, 7.5);
        ctxD.fillStyle = typology === 2 ? '#a5957e' : '#aeb6bf';
        ctxD.fillRect(x0 + pilW * 0.5, railY, colW - pilW, 1.8);
        ctxE.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctxE.fillRect(x0, railY, colW, 8.5);
      }
    }
  }

  // --------------------------------------------------------------------------
  // REGION 4: GROUND-FLOOR CARIOCA RESIDENTIAL PORTARIA (canvasY ∈ [824, 1024])
  // Light/granite flanking pillars, marquee shadow band, recessed glass & warm #f2b866 hall glow!
  // --------------------------------------------------------------------------
  const plY0 = 824;
  const plH = size - plY0; // 200 px
  const plinthBase =
    typology === 1 ? '#545860' : typology === 2 ? '#68625a' : typology === 3 ? '#464b54' : '#5e5852';
  ctxD.fillStyle = plinthBase;
  ctxD.fillRect(0, plY0, size, plH);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, plY0, size, plH);

  // Polished stone ashlar joints & mineral grain
  ctxD.strokeStyle = 'rgba(18, 20, 24, 0.40)';
  ctxD.lineWidth = 2;
  for (let gy = plY0 + 36; gy < size; gy += 36) {
    ctxD.beginPath();
    ctxD.moveTo(0, gy);
    ctxD.lineTo(size, gy);
    ctxD.stroke();
  }
  for (let gx = 0; gx < size; gx += 64) {
    ctxD.beginPath();
    ctxD.moveTo(gx, plY0);
    ctxD.lineTo(gx, size);
    ctxD.stroke();
  }
  for (let i = 0; i < 1100; i++) {
    const sx = hash01(i * 4.3 + seedBase) * size;
    const sy = plY0 + hash01(i * 7.1 + seedBase) * plH;
    ctxD.fillStyle = i % 3 === 0 ? 'rgba(205, 212, 222, 0.12)' : 'rgba(16, 18, 22, 0.22)';
    ctxD.fillRect(sx, sy, 4, 4);
  }
  // Upper marquee fascia + deep underside shadow band
  ctxD.fillStyle = typology === 2 ? '#b4aa9c' : '#8a8e96';
  ctxD.fillRect(0, plY0, size, 14);
  ctxD.fillStyle = 'rgba(14, 17, 22, 0.56)';
  ctxD.fillRect(0, plY0 + 14, size, 12);

  // Architectural flanking stone pillars framing the portaria
  const sideGraniteW = 148;
  ctxD.fillStyle = typology === 2 ? '#8c8478' : typology === 1 ? '#80848c' : '#40454e';
  ctxD.fillRect(0, plY0 + 14, sideGraniteW, plH - 14);
  ctxD.fillRect(size - sideGraniteW, plY0 + 14, sideGraniteW, plH - 14);

  const paintGlazedPortariaBay = (
    bx: number,
    by: number,
    bw: number,
    bh: number,
    mullionCount: number,
    isHotel: boolean
  ) => {
    ctxD.fillStyle = isHotel ? '#2d261f' : '#1f242c';
    ctxD.fillRect(bx - 6, by - 6, bw + 12, bh + 6);
    ctxE.fillStyle = '#000000';
    ctxE.fillRect(bx - 6, by - 6, bw + 12, bh + 6);

    const hallGrad = ctxD.createLinearGradient(bx, by, bx, by + bh);
    hallGrad.addColorStop(0.0, '#1e2936');
    hallGrad.addColorStop(0.32, '#3a3630');
    hallGrad.addColorStop(0.72, isHotel ? '#9a784c' : '#826746');
    hallGrad.addColorStop(1.0, '#2e2720');
    ctxD.fillStyle = hallGrad;
    ctxD.fillRect(bx, by, bw, bh);

    // Warm Carioca lobby interior glow (#f2b866) strictly inside recessed glass panes
    const emGrad = ctxE.createLinearGradient(bx, by, bx, by + bh);
    emGrad.addColorStop(0.0, '#281e12');
    emGrad.addColorStop(0.28, isHotel ? '#c6934c' : '#a87d40');
    emGrad.addColorStop(0.72, isHotel ? '#f6c476' : '#f2b866');
    emGrad.addColorStop(1.0, '#4c381e');
    ctxE.fillStyle = emGrad;
    ctxE.fillRect(bx + 4, by + 26, bw - 8, bh - 38);

    // Diagonal street-sky glass reflection
    ctxD.fillStyle = 'rgba(136, 168, 198, 0.16)';
    ctxD.beginPath();
    ctxD.moveTo(bx + 8, by + bh - 12);
    ctxD.lineTo(bx + bw * 0.42, by + 8);
    ctxD.lineTo(bx + bw * 0.56, by + 8);
    ctxD.lineTo(bx + bw * 0.22, by + bh - 12);
    ctxD.closePath();
    ctxD.fill();

    // Horizontal transom bar + kickplate + thin vertical mullions
    const frameCol = isHotel ? '#6a5946' : '#343b46';
    const frameHighlight = isHotel ? '#948068' : '#5c6674';
    ctxD.fillStyle = frameCol;
    ctxE.fillStyle = '#000000';
    ctxD.fillRect(bx, by + 28, bw, 6);
    ctxE.fillRect(bx, by + 28, bw, 6);
    ctxD.fillRect(bx, by + bh - 14, bw, 14);
    ctxE.fillRect(bx, by + bh - 14, bw, 14);

    const stepX = bw / mullionCount;
    for (let m = 1; m < mullionCount; m++) {
      const mx = Math.round(bx + m * stepX);
      ctxD.fillStyle = frameCol;
      ctxD.fillRect(mx - 3, by, 6, bh);
      ctxD.fillStyle = frameHighlight;
      ctxD.fillRect(mx - 1, by, 2, bh);
      ctxE.fillStyle = '#000000';
      ctxE.fillRect(mx - 3, by, 6, bh);
    }
  };

  if (typology === 2) {
    paintGlazedPortariaBay(184, plY0 + 26, 304, 162, 6, true);
    paintGlazedPortariaBay(536, plY0 + 26, 304, 162, 6, true);
    ctxD.fillStyle = '#8a8278';
    ctxD.fillRect(496, plY0 + 14, 32, plH - 14);
  } else {
    paintGlazedPortariaBay(284, plY0 + 28, 456, 160, 8, false);
    for (const flankX of [36, 868]) {
      const bw = 120;
      const by = plY0 + 52;
      const bh = 114;
      ctxD.fillStyle = '#22262d';
      ctxD.fillRect(flankX - 4, by - 4, bw + 8, bh + 4);
      ctxD.fillStyle = '#2c3139';
      ctxD.fillRect(flankX, by, bw, bh);
      ctxE.fillStyle = '#000000';
      ctxE.fillRect(flankX, by, bw, bh);
      ctxD.fillStyle = '#444b56';
      for (let ly = by + 10; ly < by + bh - 6; ly += 14) {
        ctxD.fillRect(flankX + 6, ly, bw - 12, 5);
      }
    }
  }

  const diffTex = finalizeTexture(cDiff, 1, 1, Math.min(2, aniso), true);
  const emTex = finalizeTexture(cEm, 1, 1, 1, true);
  return {
    map: diffTex,
    emissiveMap: emTex,
  };
}

// S3-V7: 256x512 Palm Frond Alpha-Cutout Texture (zero black mipmap halo: RGB pre-filled with #3c5a2c, legible nocturnal palm green!)
function createPalmFrondAlphaTexture(aniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const { canvas: cColor, ctx: ctxC } = makeCanvas(w, h);
  const { canvas: cMask, ctx: ctxM } = makeCanvas(w, h);

  // Fill entire RGB canvas with tropical palm green #466832 so alpha=0 texels NEVER bleed dark halos in mipmaps!
  ctxC.fillStyle = '#466832';
  ctxC.fillRect(0, 0, w, h);
  ctxM.fillStyle = '#000000';
  ctxM.fillRect(0, 0, w, h);

  // Vertical frond growth: canvas y=506 (v=0 base) -> y=8 (v=1 tip)
  const rachisGrad = ctxC.createLinearGradient(0, h, 0, 0);
  rachisGrad.addColorStop(0.0, '#466832');
  rachisGrad.addColorStop(0.55, '#59783c');
  rachisGrad.addColorStop(1.0, '#637d42');

  const drawFrondPaths = (ctx: CanvasRenderingContext2D, isMask: boolean) => {
    // Central rachis spine at u=0.5 (x=128)
    ctx.strokeStyle = isMask ? '#ffffff' : rachisGrad;
    ctx.lineCap = 'round';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h - 4);
    ctx.lineTo(w * 0.5, 16);
    ctx.stroke();

    // 28 pairs of slender pointed coconut leaflets angled 34°-48° with real air gaps between blades (~25% thicker base near rachis)
    const pairs = 28;
    for (let i = 0; i < pairs; i++) {
      const t = (i + 0.5) / pairs; // 0 = base, 1 = tip
      const yBase = h - 18 - t * (h - 36);
      const env =
        t < 0.28
          ? 0.34 + 0.66 * Math.sin((t / 0.28) * Math.PI * 0.5)
          : Math.cos(((t - 0.28) / 0.72) * Math.PI * 0.5);
      const bladeLen = Math.max(18, (w * 0.475) * (0.14 + 0.86 * Math.max(0, env)));
      const bladeW = 4.2 + 2.8 * Math.max(0, env);
      const angRad = ((34 + t * 14) * Math.PI) / 180;
      const dyTip = -Math.sin(angRad) * bladeLen * 0.78;

      for (const side of [-1, 1]) {
        const x0 = w * 0.5 + side * 2;
        const xTip = x0 + side * Math.cos(angRad) * bladeLen;
        const yTip = Math.max(4, yBase + dyTip);
        const xCtrl = x0 + side * Math.cos(angRad) * bladeLen * 0.52;
        const yCtrl = yBase + dyTip * 0.36 - 4.0;

        if (isMask) {
          ctx.fillStyle = '#ffffff';
        } else {
          const g = ctx.createLinearGradient(x0, yBase, xTip, yTip);
          if (t < 0.45) {
            g.addColorStop(0.0, '#3a572a');
            g.addColorStop(0.55, '#4e7338');
            g.addColorStop(1.0, '#5d7f40');
          } else {
            g.addColorStop(0.0, '#436531');
            g.addColorStop(0.55, '#547a3c');
            g.addColorStop(1.0, '#668244');
          }
          ctx.fillStyle = g;
        }
        ctx.beginPath();
        ctx.moveTo(x0, yBase + bladeW * 0.60);
        ctx.quadraticCurveTo(xCtrl, yCtrl + bladeW * 0.54, xTip, yTip);
        ctx.quadraticCurveTo(xCtrl, yCtrl - bladeW * 0.54, x0, yBase - bladeW * 0.60);
        ctx.closePath();
        ctx.fill();

        if (!isMask) {
          ctx.strokeStyle = 'rgba(118, 152, 82, 0.42)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x0, yBase);
          ctx.quadraticCurveTo(xCtrl, yCtrl, xTip, yTip);
          ctx.stroke();
        }
      }
    }
  };

  drawFrondPaths(ctxC, false);
  drawFrondPaths(ctxM, true);

  // Copy alpha channel from cMask while keeping leaf-green RGB on alpha=0 texels (zero black halo!)
  if (typeof ctxC.getImageData === 'function' && typeof ctxM.getImageData === 'function') {
    const imgC = ctxC.getImageData(0, 0, w, h);
    const imgM = ctxM.getImageData(0, 0, w, h);
    if (imgC && imgM && imgC.data && imgM.data && imgC.data.length === imgM.data.length) {
      const cd = imgC.data;
      const md = imgM.data;
      for (let i = 0; i < cd.length; i += 4) {
        cd[i + 3] = md[i];
      }
      ctxC.putImageData(imgC, 0, 0);
    }
  }

  const tex = new THREE.CanvasTexture(cColor);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(8, Math.max(1, aniso));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// S3-V7: 256x256 Seamless Tileable Amendoeira Foliage Texture (high internal contrast: #1d2e1e gaps -> #3b5e35 mid -> #567e4a outer)
function createAmendoeiraFoliageTexture(aniso: number): THREE.CanvasTexture {
  const s = 256;
  const { canvas, ctx } = makeCanvas(s, s);
  // Shadowed interior canopy gaps (#1d2e1e)
  ctx.fillStyle = '#1d2e1e';
  ctx.fillRect(0, 0, s, s);

  const drawWrappedLeaf = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    fillHex: string,
    veinAlpha: number
  ) => {
    for (let ox = -s; ox <= s; ox += s) {
      const px = cx + ox;
      if (px + rx * 1.4 < 0 || px - rx * 1.4 > s) continue;
      for (let oy = -s; oy <= s; oy += s) {
        const py = cy + oy;
        if (py + rx * 1.4 < 0 || py - rx * 1.4 > s) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.fillStyle = fillHex;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        if (veinAlpha > 0) {
          ctx.strokeStyle = `rgba(128, 168, 106, ${veinAlpha.toFixed(2)})`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(-rx * 0.78, 0);
          ctx.lineTo(rx * 0.78, 0);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  };

  // Layer 1: deep inner broad leaves (#284226 .. #31502e)
  for (let i = 0; i < 85; i++) {
    const cx = hash01(i * 3.17 + 1.1) * s;
    const cy = hash01(i * 5.41 + 2.7) * s;
    const rx = 14 + hash01(i * 7.13) * 10;
    const ry = rx * (0.56 + hash01(i * 9.31) * 0.16);
    const rot = hash01(i * 11.7) * Math.PI * 2;
    drawWrappedLeaf(cx, cy, rx, ry, rot, i % 2 === 0 ? '#284226' : '#31502e', 0.0);
  }
  // Layer 2: mid-depth overlapping Terminalia catappa leaves (#3b5e35 .. #456d3e)
  for (let i = 0; i < 95; i++) {
    const cx = hash01(i * 4.31 + 19.3) * s;
    const cy = hash01(i * 6.83 + 27.1) * s;
    const rx = 12 + hash01(i * 8.19 + 5.1) * 9;
    const ry = rx * (0.54 + hash01(i * 10.7 + 3.3) * 0.16);
    const rot = hash01(i * 13.3 + 7.9) * Math.PI * 2;
    drawWrappedLeaf(cx, cy, rx, ry, rot, i % 2 === 0 ? '#3b5e35' : '#456d3e', 0.20);
  }
  // Layer 3: outer illuminated broad oval leaves (#567e4a .. #5e8851)
  for (let i = 0; i < 72; i++) {
    const cx = hash01(i * 5.77 + 61.7) * s;
    const cy = hash01(i * 7.97 + 43.9) * s;
    const rx = 10 + hash01(i * 9.43 + 11.3) * 8;
    const ry = rx * (0.52 + hash01(i * 12.1 + 8.7) * 0.16);
    const rot = hash01(i * 15.7 + 14.1) * Math.PI * 2;
    drawWrappedLeaf(cx, cy, rx, ry, rot, i % 2 === 0 ? '#567e4a' : '#5e8851', 0.34);
  }

  return finalizeTexture(canvas, 1, 1, Math.min(2, aniso), true);
}

interface BuildingMeshAcc {
  pos: number[];
  norm: number[];
  uv: number[];
  idx: number[];
}

function createBuildingMeshAcc(): BuildingMeshAcc {
  return { pos: [], norm: [], uv: [], idx: [] };
}

function pushBldgQuad(
  acc: BuildingMeshAcc,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  dx: number, dy: number, dz: number,
  nx: number, ny: number, nz: number,
  u0: number, v0: number, u1: number, v1: number
): void {
  const base = acc.pos.length / 3;
  acc.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
  acc.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  acc.uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
  acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
}

type UVRect = readonly [number, number, number, number]; // [u0, v0, u1, v1]

const UV_ROOF: UVRect = [0.52, 0.862, 0.98, 0.946];
const UV_HOTEL_CROWN: UVRect = [0.52, 0.958, 0.98, 0.990];
const UV_SLAB: UVRect = [0.02, 0.934, 0.48, 0.994];
const UV_RAIL: UVRect = [0.02, 0.858, 0.23, 0.922];
const UV_SOFFIT: UVRect = [0.27, 0.858, 0.48, 0.922];
const UV_FACADE: UVRect = [0.0, 0.205, 1.0, 0.840];
const UV_PLINTH: UVRect = [0.0, 0.005, 1.0, 0.190];

const BLDG_SKIP_TOP = 1;
const BLDG_SKIP_PX = 2;
const BLDG_SKIP_NX = 4;
const BLDG_SKIP_PZ = 8;
const BLDG_SKIP_NZ = 16;

function pushBldgBox(
  acc: BuildingMeshAcc,
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  sideUV: UVRect,
  topUV: UVRect = UV_ROOF,
  botUV: UVRect | null = null,
  skipMask = 0
): void {
  const [su0, sv0, su1, sv1] = sideUV;
  const [tu0, tv0, tu1, tv1] = topUV;
  // +Y top: (+Z) x (+X) = +Y
  if ((skipMask & BLDG_SKIP_TOP) === 0) {
    pushBldgQuad(acc, x0, y1, z0, x0, y1, z1, x1, y1, z0, x1, y1, z1, 0, 1, 0, tu0, tv0, tu1, tv1);
  }
  // -Y bottom (optional, e.g., underside of projecting balconies & glowing marquees!): (+X) x (+Z) = -Y
  if (botUV) {
    const [bu0, bv0, bu1, bv1] = botUV;
    pushBldgQuad(acc, x0, y0, z0, x1, y0, z0, x0, y0, z1, x1, y0, z1, 0, -1, 0, bu0, bv0, bu1, bv1);
  }
  // +Z face: (+X) x (+Y) = +Z
  if ((skipMask & BLDG_SKIP_PZ) === 0) {
    pushBldgQuad(acc, x0, y0, z1, x1, y0, z1, x0, y1, z1, x1, y1, z1, 0, 0, 1, su0, sv0, su1, sv1);
  }
  // -Z face: (-X) x (+Y) = -Z
  if ((skipMask & BLDG_SKIP_NZ) === 0) {
    pushBldgQuad(acc, x1, y0, z0, x0, y0, z0, x1, y1, z0, x0, y1, z0, 0, 0, -1, su0, sv0, su1, sv1);
  }
  // +X face: (-Z) x (+Y) = +X
  if ((skipMask & BLDG_SKIP_PX) === 0) {
    pushBldgQuad(acc, x1, y0, z1, x1, y0, z0, x1, y1, z1, x1, y1, z0, 1, 0, 0, su0, sv0, su1, sv1);
  }
  // -X face (FRONT ocean-facing when rotQuarter=0): (+Z) x (+Y) = -X
  if ((skipMask & BLDG_SKIP_NX) === 0) {
    pushBldgQuad(acc, x0, y0, z0, x0, y0, z1, x0, y1, z0, x0, y1, z1, -1, 0, 0, su0, sv0, su1, sv1);
  }
}

function finalizeBuildingGeomUint16(acc: BuildingMeshAcc): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const vCount = acc.pos.length / 3;
  // S2-A.9 Baked Vertical Ambient Occlusion (0.56 at y=0 -> 1.00 via smoothstep(0, 4.8 m) = yNorm 0.15)
  // + Subtle Directional Face Shading (front -X & roof +Y = 1.00, lateral ±Z = 0.91, soffit -Y = 0.88, shaded rear +X = 0.84)
  const col = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const vy = acc.pos[i * 3 + 1];
    const nx = acc.norm[i * 3];
    const ny = acc.norm[i * 3 + 1];
    const nz = acc.norm[i * 3 + 2];
    const t = Math.max(0, Math.min(1, vy / 0.15));
    const smooth = t * t * (3 - 2 * t);
    const aoY = 0.56 + (1.0 - 0.56) * smooth;
    let faceShade = 0.91;
    if (ny > 0.5 || nx < -0.5) faceShade = 1.0;
    else if (ny < -0.5) {
      // S3-O.2 Deep architectural soffit shadow on projecting balcony/loggia undersides (vy > 0.14 -> #3c424c tone),
      // while preserving warm lit ground-floor entrance marquee soffits (vy <= 0.14)!
      faceShade = vy > 0.14 ? 0.34 : 0.88;
    } else if (nx > 0.5) faceShade = 0.84;
    else if (Math.abs(nz) > 0.5) faceShade = 0.91;
    const c = Math.max(0.32, Math.min(1.0, aoY * faceShade));
    col[i * 3] = c;
    col[i * 3 + 1] = c;
    col[i * 3 + 2] = c;
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.Uint16BufferAttribute(acc.idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * S2-A.9 Chamfered City-Block Prism Geometry (exact 22 tris <= 32, 40 verts, Uint16Array, FrontSide CCW):
 * - Nominal 42.0 m (X) x 108.0 m (Z) normalized to [-0.5, +0.5] with 45° corner chamfers (3.2 m at nominal scale),
 * - Height y ∈ [0, 1] scaled by 0.14 m, ZERO bottom face, top UV [0, 1] x [0, 1] mapped to perimeter sidewalk/courtyard texture,
 * - Baked vertical curb contact AO (0.72 at y=0 touching street asphalt -> 0.94 at y=1 top edge).
 */
function createChamferedCityBlockGeomUint16(): THREE.BufferGeometry {
  const hx = 0.5;
  const hz = 0.5;
  const cx = 3.2 / 42.0; // exact 3.2 m chamfer on standard 42 m block depth
  const cz = 3.2 / 108.0; // exact 3.2 m chamfer on standard 108 m block length

  // 8 perimeter corners strictly CCW when viewed from +Y!
  const ring: readonly [number, number][] = [
    [hx, hz - cz],
    [hx, -hz + cz],
    [hx - cx, -hz],
    [-hx + cx, -hz],
    [-hx, -hz + cz],
    [-hx, hz - cz],
    [-hx + cx, hz],
    [hx - cx, hz],
  ];

  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  // 1. Octagonal top face (+Y, 6 triangles, full [0,1]x[0,1] UV)
  for (let i = 0; i < 8; i++) {
    const [x, z] = ring[i];
    pos.push(x, 1.0, z);
    norm.push(0, 1, 0);
    uv.push(x + 0.5, z + 0.5);
    col.push(1.0, 1.0, 1.0);
  }
  for (let i = 1; i < 7; i++) {
    idx.push(0, i, i + 1);
  }

  // 2. 8 vertical side/chamfer curb faces (16 triangles, FrontSide CCW outward, base contact AO 0.72 -> 0.94!)
  for (let i = 0; i < 8; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % 8];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.max(1e-6, Math.hypot(dx, dz));
    const nx = -dz / len;
    const nz = dx / len;
    const base = pos.length / 3;
    // Order: A_bot, B_bot, A_top, B_top -> (B_bot - A_bot) x (A_top - A_bot) = (-dz, 0, +dx) outward!
    pos.push(ax, 0.0, az, bx, 0.0, bz, ax, 1.0, az, bx, 1.0, bz);
    norm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    // Sample granite curb edge band of top texture (u=0.008, v=0.5)
    uv.push(0.008, 0.5, 0.008, 0.5, 0.008, 0.5, 0.008, 0.5);
    col.push(0.72, 0.72, 0.72, 0.72, 0.72, 0.72, 0.94, 0.94, 0.94, 0.94, 0.94, 0.94);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * S2-A.9 256x256 SRGBColorSpace City-Block Top Texture (anisotropy <= 2):
 * - Outer granite curb edge (#62656a) + ~3.6 m perimeter Portuguese-stone sidewalk (#7d7b74 granular),
 * - Central ~82% shaded inner-block courtyard ground (#1b231e..#252a27) with organic garden/shadow patches!
 */
function createOrlaCityBlockTopTexture(aniso: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);

  // Outer granite curb frame (#62656a)
  ctx.fillStyle = '#62656a';
  ctx.fillRect(0, 0, size, size);

  // Perimeter light Portuguese-stone sidewalk (~3.6 m border: 4..26 px on 256 px canvas)
  ctx.fillStyle = '#7d7b74';
  ctx.fillRect(4, 4, size - 8, size - 8);
  for (let i = 0; i < 1600; i++) {
    const x = 4 + hash01(i * 3.17 + 1.3) * (size - 8);
    const y = 4 + hash01(i * 5.41 + 7.9) * (size - 8);
    // Only speckle the sidewalk perimeter strip
    if (x > 25 && x < size - 25 && y > 25 && y < size - 25) continue;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(154, 151, 142, 0.35)' : 'rgba(84, 82, 76, 0.32)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle dark lot-wall drop shadow ringing the inside of the perimeter sidewalk
  ctx.fillStyle = '#202422';
  ctx.fillRect(24, 24, size - 48, size - 48);

  // Central ~82% shaded inner-block courtyard ground (#1b231e..#252a27)
  const inner = 26;
  const innerSpan = size - inner * 2;
  ctx.fillStyle = '#212724';
  ctx.fillRect(inner, inner, innerSpan, innerSpan);

  // Organic shaded courtyard soil, dark garden beds & service patio pockets
  for (let i = 0; i < 56; i++) {
    const px = inner + hash01(i * 7.31 + 2.1) * (innerSpan - 28);
    const py = inner + hash01(i * 4.93 + 9.7) * (innerSpan - 28);
    const pw = 12 + hash01(i * 11.7) * 28;
    const ph = 12 + hash01(i * 13.3) * 28;
    const pick = i % 4;
    ctx.fillStyle =
      pick === 0 ? '#1b231e' : pick === 1 ? '#1d2b21' : pick === 2 ? '#252a27' : '#282c2a';
    ctx.fillRect(px, py, pw, ph);
  }
  // Fine ground grain noise inside courtyard
  for (let i = 0; i < 1100; i++) {
    const x = inner + hash01(i * 2.17 + 5.5) * innerSpan;
    const y = inner + hash01(i * 6.31 + 1.9) * innerSpan;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(20, 32, 24, 0.32)' : 'rgba(54, 62, 56, 0.22)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = finalizeTexture(canvas, 1, 1, Math.min(2, aniso), true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * S2-A.10 128x128 Soft Pure-Black Radial Contact Shadow Texture (anisotropy = 1) for rioOrlaContactShadows:
 * Pure black RGB (#000000) with smooth radial alpha (0.55 center -> 0.0 edge) grounding cars, kiosks, trees & barriers!
 */
function createOrlaContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const g = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.49);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.55)');
  g.addColorStop(0.45, 'rgba(0, 0, 0, 0.36)');
  g.addColorStop(0.76, 'rgba(0, 0, 0, 0.14)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = finalizeTexture(canvas, 1, 1, 1, false);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * T1 — Residencial Ipanema/Leblon com Varandas 3D & Cobertura Recuada (<= 160 tris, Uint16, FrontSide CCW):
 * - Dark polished granite ground plinth (0..0.105) + forward entrance marquee (+0.08 local, warm lit soffit) + 2 piers
 * - Main shaft (0.105..0.855) + 5 tiers of physically projecting 3D front balcony slabs + glass railings
 * - Roof parapet band + recessed penthouse + matte concrete water tank (exact 156 tris <= 160!)
 */
function createCariocaT1ResidencialVarandasGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Dark granite ground plinth + forward marquee (+1.6 m on -X front) + 2 piers
  pushBldgBox(acc, -0.505, 0.505, 0.0, 0.105, -0.505, 0.505, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP); // 8 tris
  pushBldgBox(acc, -0.585, -0.50, 0.092, 0.112, -0.27, 0.27, UV_SLAB, UV_ROOF, UV_SOFFIT, BLDG_SKIP_PX); // 10 tris
  pushBldgBox(acc, -0.575, -0.545, 0.0, 0.092, -0.25, -0.21, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP | BLDG_SKIP_PX); // 6 tris
  pushBldgBox(acc, -0.575, -0.545, 0.0, 0.092, 0.21, 0.25, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP | BLDG_SKIP_PX); // 6 tris

  // 2. Main residential tower shaft (top capped by parapet band)
  pushBldgBox(acc, -0.50, 0.50, 0.105, 0.855, -0.50, 0.50, UV_FACADE, UV_ROOF, null, BLDG_SKIP_TOP); // 8 tris

  // 3. S3-O.2 5 tiers of closed-end 3D front (-X) verandas: slimmer shadowed floor slab + smoked-glass front railing +
  //    left/right solid cheek walls tying both ends back into the main facade (eliminates "floating gray shelf" look!)
  const balcTiers = [0.22, 0.36, 0.50, 0.64, 0.78];
  for (let i = 0; i < balcTiers.length; i++) {
    const by = balcTiers[i];
    // Slimmer balcony floor slab with deeply shaded underside (ny = -1 -> faceShade 0.34!)
    pushBldgBox(acc, -0.544, -0.498, by, by + 0.011, -0.47, 0.47, UV_SLAB, UV_SLAB, UV_SLAB, BLDG_SKIP_PX); // 10 tris
    // Front smoked-glass / iron railing with crisp upper handrail
    pushBldgBox(acc, -0.544, -0.534, by + 0.011, by + 0.043, -0.47, 0.47, UV_RAIL, UV_SLAB, null, BLDG_SKIP_PX); // 8 tris
    // Left & right return cheek walls closing balcony ends cleanly into main wall (x = -0.534..-0.498)
    pushBldgBox(acc, -0.534, -0.498, by + 0.011, by + 0.043, -0.470, -0.452, UV_SLAB, UV_SLAB, null, BLDG_SKIP_PX | BLDG_SKIP_NX); // 6 tris
    pushBldgBox(acc, -0.534, -0.498, by + 0.011, by + 0.043, 0.452, 0.470, UV_SLAB, UV_SLAB, null, BLDG_SKIP_PX | BLDG_SKIP_NX); // 6 tris
  }

  // 4. Roof parapet crown + recessed penthouse + matte concrete water tank
  pushBldgBox(acc, -0.505, 0.505, 0.855, 0.885, -0.505, 0.505, UV_SLAB, UV_ROOF); // 10 tris
  const pentUV: UVRect = [0.0, 0.205, 1.0, 0.34];
  pushBldgBox(acc, -0.37, 0.37, 0.885, 0.945, -0.37, 0.37, pentUV, UV_ROOF); // 10 tris
  pushBldgBox(acc, -0.17, 0.17, 0.945, 1.00, -0.17, 0.17, UV_ROOF, UV_ROOF); // 10 tris
  // Total: 8+10+6+6+8+5*(10+8+6+6)+10+10+10 = 218 tris (Uint16, FrontSide CCW!)
  return finalizeBuildingGeomUint16(acc);
}

/**
 * T2 — Hotel da Orla (Fasano / Praia Ipanema / Mar Ipanema style, Uint16, FrontSide CCW):
 * - Double-height travertine/granite lobby podium + grand projecting warm-lit drop-off marquee + 2 stone columns
 * - Deep 3D architectural loggia grid (5 deeply-shaded slab fins x 4 bold travertine vertical fins over recessed bronze glass)
 * - Rooftop terrace/pool crown parapet with warm accent + recessed sky-bar pavilion
 */
function createCariocaT2HotelOrlaGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Double-height lobby podium + grand beachfront drop-off marquee (+2.4 m on -X) + 2 stone columns
  pushBldgBox(acc, -0.508, 0.508, 0.0, 0.135, -0.508, 0.508, UV_PLINTH, UV_SLAB); // 10 tris
  pushBldgBox(acc, -0.620, -0.50, 0.118, 0.145, -0.43, 0.43, UV_SLAB, UV_ROOF, UV_SOFFIT, BLDG_SKIP_PX); // 10 tris
  pushBldgBox(acc, -0.605, -0.565, 0.0, 0.118, -0.39, -0.34, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP); // 8 tris
  pushBldgBox(acc, -0.605, -0.565, 0.0, 0.118, 0.34, 0.39, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP); // 8 tris

  // 2. Main hotel tower volume recessed deeper behind loggia fins for stronger travertine vs bronze glass contrast
  pushBldgBox(acc, -0.478, 0.485, 0.135, 0.920, -0.495, 0.495, UV_FACADE, UV_ROOF, null, BLDG_SKIP_TOP); // 8 tris

  // 3. Deep 3D front balcony horizontal slab fins (deeply shaded underside!) & bold vertical travertine stone fins
  const hFins = [0.26, 0.41, 0.56, 0.71, 0.86];
  for (let i = 0; i < hFins.length; i++) {
    const fy = hFins[i];
    pushBldgBox(acc, -0.538, -0.476, fy, fy + 0.013, -0.50, 0.50, UV_SLAB, UV_SLAB, UV_SLAB, BLDG_SKIP_PX); // 10 tris
  }
  const vFinsZ = [-0.495, -0.17, 0.17, 0.495];
  for (let i = 0; i < vFinsZ.length; i++) {
    const fz = vFinsZ[i];
    pushBldgBox(acc, -0.540, -0.476, 0.135, 0.920, fz - 0.020, fz + 0.020, UV_SLAB, UV_SLAB, null, BLDG_SKIP_TOP | BLDG_SKIP_PX); // 6 tris
  }
  // Subtle rear corner stone fins for crisp 3/4 oblique views
  pushBldgBox(acc, 0.482, 0.530, 0.135, 0.920, -0.495, -0.460, UV_SLAB, UV_SLAB, null, BLDG_SKIP_TOP | BLDG_SKIP_NX); // 6 tris
  pushBldgBox(acc, 0.482, 0.530, 0.135, 0.920, 0.460, 0.495, UV_SLAB, UV_SLAB, null, BLDG_SKIP_TOP | BLDG_SKIP_NX); // 6 tris

  // 4. Rooftop terrace / pool deck crown + recessed sky lounge
  pushBldgBox(acc, -0.515, 0.515, 0.920, 0.955, -0.515, 0.515, UV_HOTEL_CROWN, UV_ROOF, UV_SLAB); // 12 tris
  pushBldgBox(acc, -0.32, 0.28, 0.955, 0.998, -0.30, 0.30, UV_ROOF, UV_ROOF); // 10 tris
  // Total: 10+10+8+8+8+50+24+12+12+10 = 152 tris (<= 160!)
  return finalizeBuildingGeomUint16(acc);
}

/**
 * T3 — Modernista Carioca com Granito, Brises e Volume Escalonado (<= 160 tris, Uint16, FrontSide CCW):
 * - Dark granite/basalt base podium + wider lower block + stepped offset tower + 5 vertical brise-soleil ribs (110 tris!)
 */
function createCariocaT3ModernistaEscalonadoGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Dark granite base podium + crisp modernist canopy
  pushBldgBox(acc, -0.50, 0.50, 0.0, 0.105, -0.50, 0.50, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP); // 8 tris
  pushBldgBox(acc, -0.565, -0.50, 0.092, 0.110, -0.24, 0.24, UV_SLAB, UV_ROOF, UV_SOFFIT, BLDG_SKIP_PX); // 10 tris

  // 2. Wider lower podium stories (0.105..0.355) + cantilevered cornice slab
  const lowFacUV: UVRect = [0.0, 0.205, 1.0, 0.46];
  pushBldgBox(acc, -0.495, 0.495, 0.105, 0.355, -0.495, 0.495, lowFacUV, UV_ROOF, null, BLDG_SKIP_TOP); // 8 tris
  pushBldgBox(acc, -0.525, 0.520, 0.355, 0.375, -0.520, 0.520, UV_SLAB, UV_ROOF, UV_SLAB); // 12 tris

  // 3. Stepped, laterally shifted main tower + mid & top horizontal concrete slab bands
  pushBldgBox(acc, -0.465, 0.435, 0.375, 0.915, -0.485, 0.345, UV_FACADE, UV_ROOF, null, BLDG_SKIP_TOP); // 8 tris
  pushBldgBox(acc, -0.505, 0.460, 0.635, 0.653, -0.500, 0.365, UV_SLAB, UV_SLAB, UV_SLAB); // 12 tris
  pushBldgBox(acc, -0.505, 0.460, 0.905, 0.928, -0.500, 0.365, UV_SLAB, UV_ROOF, UV_SLAB); // 12 tris

  // 4. 5 full-height 3D vertical modernist brise-soleil fins on front (-X)
  const briseZ = [-0.46, -0.27, -0.08, 0.11, 0.31];
  for (let i = 0; i < briseZ.length; i++) {
    const bz = briseZ[i];
    pushBldgBox(acc, -0.508, -0.462, 0.375, 0.905, bz - 0.014, bz + 0.014, UV_SLAB, UV_SLAB, null, BLDG_SKIP_TOP | BLDG_SKIP_PX); // 6 tris
  }

  // 5. Recessed rooftop machine room / elevator core
  pushBldgBox(acc, -0.24, 0.18, 0.928, 1.00, -0.28, 0.14, UV_ROOF, UV_ROOF); // 10 tris
  // Total: 8+10+8+12+8+12+12+30+10 = 110 tris (<= 160!)
  return finalizeBuildingGeomUint16(acc);
}

/**
 * T4 — Clássico Residencial de Charme (Esquinas e Transversais, Uint16, FrontSide CCW):
 * - Rustic stone/granite plinth + framed entrance overhang + 3 wrap-around classic cornices
 * - 3 tiers of closed-end twin 3D front balconettes (slim shaded slab + smoked rail + side cheek walls) + attic penthouse
 */
function createCariocaT4ClassicoCharmeGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Rustic stone/granite plinth + classic entrance porch overhang
  pushBldgBox(acc, -0.505, 0.505, 0.0, 0.125, -0.505, 0.505, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP); // 8 tris
  pushBldgBox(acc, -0.558, -0.50, 0.108, 0.128, -0.19, 0.19, UV_SLAB, UV_ROOF, UV_SOFFIT, BLDG_SKIP_PX); // 10 tris

  // 2. Classic stucco main body (top capped by crown cornice)
  pushBldgBox(acc, -0.490, 0.490, 0.125, 0.905, -0.490, 0.490, UV_FACADE, UV_ROOF, null, BLDG_SKIP_TOP); // 8 tris

  // 3. Protruding horizontal classic belt-course & crown cornice moldings wrapping all 4 elevations
  pushBldgBox(acc, -0.515, 0.515, 0.122, 0.138, -0.515, 0.515, UV_SLAB, UV_SLAB, UV_SLAB); // 12 tris
  pushBldgBox(acc, -0.512, 0.512, 0.515, 0.530, -0.512, 0.512, UV_SLAB, UV_SLAB, UV_SLAB); // 12 tris
  pushBldgBox(acc, -0.525, 0.525, 0.895, 0.922, -0.525, 0.525, UV_SLAB, UV_ROOF, UV_SLAB); // 12 tris

  // 4. S3-O.2 Closed-end 3D front (-X) twin balconettes at 3 mid/upper tiers (slim shaded slab + smoked rail + side returns!)
  const tiers = [0.31, 0.53, 0.74];
  const baysZ: readonly [number, number][] = [[-0.38, -0.08], [0.08, 0.38]];
  for (let i = 0; i < tiers.length; i++) {
    const ty = tiers[i];
    for (let bi = 0; bi < baysZ.length; bi++) {
      const [z0, z1] = baysZ[bi];
      // Slimmer shaded balcony floor slab
      pushBldgBox(acc, -0.524, -0.488, ty, ty + 0.010, z0, z1, UV_SLAB, UV_SLAB, UV_SLAB, BLDG_SKIP_PX); // 10 tris
      // Smoked-glass / iron railing + crisp handrail
      pushBldgBox(acc, -0.524, -0.514, ty + 0.010, ty + 0.041, z0, z1, UV_RAIL, UV_SLAB, null, BLDG_SKIP_PX | BLDG_SKIP_PZ | BLDG_SKIP_NZ); // 4 tris
      // Side return cheek walls closing both ends of balconette cleanly into main wall
      pushBldgBox(acc, -0.514, -0.488, ty + 0.010, ty + 0.041, z0, z0 + 0.016, UV_SLAB, UV_SLAB, null, BLDG_SKIP_PX | BLDG_SKIP_NX); // 6 tris
      pushBldgBox(acc, -0.514, -0.488, ty + 0.010, ty + 0.041, z1 - 0.016, z1, UV_SLAB, UV_SLAB, null, BLDG_SKIP_PX | BLDG_SKIP_NX); // 6 tris
    }
  }

  // 5. Classic attic parapet & concrete rooftop penthouse
  pushBldgBox(acc, -0.22, 0.22, 0.922, 0.985, -0.22, 0.22, UV_ROOF, UV_ROOF); // 10 tris
  // Total: 8+10+8+36+3*2*(10+4+6+6)+10 = 228 tris (Uint16, FrontSide CCW!)
  return finalizeBuildingGeomUint16(acc);
}

/**
 * S2-A.10 Back-Row Classic / Charm Building Geometry (Uint16Array, FrontSide CCW, EXACTLY 36 tris <= 44!):
 * - Dark granite ground plinth (8 tris) + main classic/modernist stucco body (8 tris)
 * - Wrap-around classic roof cornice collar (10 tris) + terracotta-roofed water tank/penthouse (10 tris)
 * - Reuses orlaBldgMat4 (classic shuttered windows + authentic terracotta Carioca roof!).
 */
function createCariocaBackClassicGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Dark granite ground plinth (0..0.11, 4 vertical sides = 8 tris)
  pushBldgBox(acc, -0.50, 0.50, 0.0, 0.11, -0.50, 0.50, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP);
  // 2. Main classic/modernist tower body (0.11..0.89, 4 vertical sides = 8 tris, capped by cornice)
  pushBldgBox(acc, -0.49, 0.49, 0.11, 0.89, -0.49, 0.49, UV_FACADE, UV_ROOF, null, BLDG_SKIP_TOP);
  // 3. Classic overhanging cornice parapet collar (0.89..0.93, 5 faces = 10 tris)
  pushBldgBox(acc, -0.515, 0.515, 0.89, 0.93, -0.515, 0.515, UV_SLAB, UV_ROOF);
  // 4. Rooftop water-tank / stair-core penthouse (0.93..1.00, 5 faces = 10 tris)
  pushBldgBox(acc, -0.23, 0.23, 0.93, 1.00, -0.23, 0.23, UV_ROOF, UV_ROOF);
  // Exact total = 8 + 8 + 10 + 10 = 36 tris (<= 44!)
  return finalizeBuildingGeomUint16(acc);
}

/**
 * S2-A.10 Back-Row Contemporary High-Rise Geometry (Uint16Array, FrontSide CCW, EXACTLY 40 tris <= 44!):
 * - Dark granite ground podium (8 tris) + sleek blue-green glass curtain-wall shaft (8 tris)
 * - Cantilevered white rooftop penthouse slab collar (14? -> 12 tris with underside) + recessed duplex glass penthouse (12 -> 10 tris)
 * - Reuses orlaBldgMat3 (blue-green glass curtain wall + crisp white slabs!).
 */
function createCariocaBackContemporaryGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // 1. Dark granite ground podium (0..0.10, 4 sides = 8 tris)
  pushBldgBox(acc, -0.50, 0.50, 0.0, 0.10, -0.50, 0.50, UV_PLINTH, UV_SLAB, null, BLDG_SKIP_TOP);
  // 2. Contemporary glass curtain-wall shaft (0.10..0.85, 4 sides = 8 tris)
  pushBldgBox(acc, -0.485, 0.485, 0.10, 0.85, -0.485, 0.485, UV_FACADE, UV_ROOF, null, BLDG_SKIP_TOP);
  // 3. Cantilevered crisp white rooftop slab terrace (0.85..0.88, 6 faces incl. soffit = 12 tris)
  pushBldgBox(acc, -0.525, 0.525, 0.85, 0.88, -0.525, 0.525, UV_SLAB, UV_ROOF, UV_SLAB);
  // 4. Recessed glass duplex penthouse offset slightly toward rear +X so front terrace holds rooftop pool/deck! (10 tris)
  const duplexUV: UVRect = [0.0, 0.205, 1.0, 0.36];
  pushBldgBox(acc, -0.10, 0.38, 0.88, 1.00, -0.34, 0.34, duplexUV, UV_ROOF);
  // Exact total = 8 + 8 + 12 + 10 = 38 tris (<= 44!)
  return finalizeBuildingGeomUint16(acc);
}

/**
 * S2-A.10 Rooftop Pool & Tropical Deck Feature (Uint16Array, FrontSide CCW, EXACTLY 10 tris):
 * - Warm light timber/stone rooftop deck (#c6bfb0) + recessed turquoise pool water (#1f8fa8) + green planter bed (#35593b).
 * - Placed on ~28% of contemporary towers & Row-0 hotels so aerial/free-camera views showcase Carioca rooftop life!
 */
function createOrlaRooftopPoolDeckGeomUint16(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const cTmp = new THREE.Color();
  // Sample clean neutral light patch inside Band 1 (u ∈ [0.02, 0.10], v ∈ [0.91, 0.98]) so vertexColors render pure!
  const pushUp = (x0: number, x1: number, z0: number, z1: number, y: number, hex: number) => {
    cTmp.setHex(hex);
    const base = pos.length / 3;
    pos.push(x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z1);
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uv.push(0.02, 0.91, 0.02, 0.98, 0.10, 0.91, 0.10, 0.98);
    col.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  // Light stone/wood leisure deck base (2 tris)
  pushUp(-0.46, -0.14, -0.40, 0.40, 0.03, 0xc8c1b4);
  // Crisp white pool coping rim (2 tris)
  pushUp(-0.41, -0.19, -0.26, 0.26, 0.05, 0xe8e4dc);
  // Vivid turquoise swimming pool water #1f8fa8 (2 tris)
  pushUp(-0.39, -0.21, -0.23, 0.23, 0.07, 0x1f8fa8);
  // Flanking lush rooftop garden beds #35593b (2 + 2 = 4 tris)
  pushUp(-0.44, -0.16, -0.39, -0.29, 0.06, 0x35593b);
  pushUp(-0.44, -0.16, 0.29, 0.39, 0.06, 0x35593b);
  // Exact total = 10 tris!
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * S2-A.11 Carioca Street-Life Commercial Shopfront + Awning + Cobogó Band (Uint16Array, FrontSide CCW, EXACTLY 18 tris <= 24!):
 * - Width 5.40 m along local Z (z ∈ [-2.70, +2.70]), projects 1.65 m outward toward -X (x ∈ [-1.65, 0.0]).
 * - Sloped bistro awning (y = 3.42 -> 2.84 m) + front valance apron + 2 side gussets (8 tris)
 * - Upper commercial signboard / cobogó trim fascia (y = 3.42..3.94 m, 4 tris)
/**
 * S2-A.11c 4-Typology Carioca Ground-Floor Atlas (512×512 albedo SRGBColorSpace + 256×256 emissiveMap SRGBColorSpace, aniso <= 2):
 * - Quadrant 0 (offset [0.0, 0.5] TL): Loja com vitrine e divisórias escuras
 * - Quadrant 1 (offset [0.5, 0.5] TR): Bar / restaurante de esquina com toldo e marquise quente
 * - Quadrant 2 (offset [0.0, 0.0] BL): Galeria / shopping com vão largo e faixa superior sóbria
 * - Quadrant 3 (offset [0.5, 0.0] BR): Térreo residencial / portaria com cobogó contido
 */
function createOrlaCommercialShopfrontTextures(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const size = 512;
  const qSize = 256;
  const clampedAniso = Math.min(2, Math.max(1, aniso));

  const { canvas: cDiff, ctx: dCtx } = makeCanvas(size, size);
  const { canvas: cEm, ctx: eCtx } = makeCanvas(size, size);

  dCtx.fillStyle = '#2e333a';
  dCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const drawQuadrant = (qx: number, qy: number, qType: 0 | 1 | 2 | 3) => {
    dCtx.save();
    dCtx.translate(qx, qy);
    eCtx.save();
    eCtx.translate(qx, qy);

    // Base backing inside quadrant (qSize = 256)
    dCtx.fillStyle = '#32373e';
    dCtx.fillRect(0, 0, qSize, qSize);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, qSize, qSize);

    if (qType === 0) {
      // QUADRANT 0: Loja com vitrine e divisórias escuras (y 4..6 = fascia escura, y 3.1..4 = toldo loja, y 0..3.1 = 3 vitrines c/ divisórias escuras)
      dCtx.fillStyle = '#232830';
      dCtx.fillRect(0, 0, qSize, 82);
      dCtx.fillStyle = '#4f5560';
      dCtx.fillRect(0, 0, qSize, 6);
      dCtx.fillRect(0, 76, qSize, 6);
      // Center boutique signage panel (restrained glow)
      dCtx.fillStyle = '#d4cec2';
      dCtx.fillRect(48, 26, 160, 28);
      eCtx.fillStyle = '#73654d';
      eCtx.fillRect(52, 30, 152, 20);
      eCtx.fillStyle = '#2b2822';
      for (let tx = 64; tx < 194; tx += 16) eCtx.fillRect(tx, 36, 9, 8);

      // Marquee / awning band (canvasY 82..123)
      dCtx.fillStyle = '#ece9e1';
      dCtx.fillRect(0, 82, qSize, 41);
      dCtx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      for (let sx = 0; sx < qSize; sx += 14) dCtx.fillRect(sx, 82, 3, 41);
      dCtx.fillStyle = '#20242b';
      dCtx.fillRect(0, 117, qSize, 6);

      // Ground-floor vitrines with strong dark bronze mullions & granite plinth
      dCtx.fillStyle = '#1b1f26';
      dCtx.fillRect(0, 123, qSize, 133);
      dCtx.fillStyle = '#4c5057';
      dCtx.fillRect(0, 242, qSize, 14);

      const bays = [
        { x: 10, w: 72, diff: '#dbd7ce', glow: '#bfa985' },
        { x: 92, w: 72, diff: '#d2dce4', glow: '#9eb2c2' },
        { x: 174, w: 72, diff: '#dbd7ce', glow: '#bfa985' },
      ];
      for (let i = 0; i < bays.length; i++) {
        const b = bays[i];
        dCtx.fillStyle = b.diff;
        dCtx.fillRect(b.x, 132, b.w, 108);
        eCtx.fillStyle = b.glow;
        eCtx.fillRect(b.x + 2, 134, b.w - 4, 104);
        // Dark interior display shelves + vertical & horizontal dark mullions
        dCtx.fillStyle = 'rgba(28, 32, 38, 0.42)';
        dCtx.fillRect(b.x + 6, 200, b.w - 12, 34);
        dCtx.fillRect(b.x + 8, 162, b.w - 16, 6);
        eCtx.fillStyle = 'rgba(20, 22, 26, 0.55)';
        eCtx.fillRect(b.x + 6, 202, b.w - 12, 32);
        eCtx.fillRect(b.x + 8, 162, b.w - 16, 6);
        dCtx.fillStyle = '#191d24';
        dCtx.fillRect(b.x + b.w * 0.5 - 2, 132, 4, 108);
        eCtx.fillStyle = '#0e1014';
        eCtx.fillRect(b.x + b.w * 0.5 - 2, 132, 4, 108);
      }
    } else if (qType === 1) {
      // QUADRANT 1: Bar / restaurante de esquina com toldo listrado quente e marquise acolhedora
      dCtx.fillStyle = '#cdb89d';
      dCtx.fillRect(0, 0, qSize, 82);
      dCtx.fillStyle = '#8f755a';
      dCtx.fillRect(0, 0, qSize, 7);
      dCtx.fillRect(0, 74, qSize, 8);
      // Small warm mezzanine bistro windows
      for (let wx = 18; wx < qSize - 24; wx += 48) {
        dCtx.fillStyle = '#382a20';
        dCtx.fillRect(wx, 20, 32, 42);
        eCtx.fillStyle = '#b07b40';
        eCtx.fillRect(wx + 4, 24, 24, 34);
      }

      // Warm striped bistro awning band (canvasY 82..123)
      for (let sx = 0; sx < qSize; sx += 16) {
        dCtx.fillStyle = (sx / 16) % 2 === 0 ? '#b83c2e' : '#e6d8c0';
        dCtx.fillRect(sx, 82, 16, 41);
      }
      dCtx.fillStyle = '#992c20';
      dCtx.fillRect(0, 117, qSize, 6);
      // Bistro backlit name plaque
      dCtx.fillStyle = '#291e18';
      dCtx.fillRect(62, 92, 132, 20);
      eCtx.fillStyle = '#c48f4f';
      eCtx.fillRect(66, 95, 124, 14);

      // Open bar/cafe dining ground-floor bays (amber-toned interior, zero white blowout)
      dCtx.fillStyle = '#2a1f19';
      dCtx.fillRect(0, 123, qSize, 133);
      dCtx.fillStyle = '#5c493b';
      dCtx.fillRect(0, 240, qSize, 16);
      for (let bx = 12; bx < qSize - 20; bx += 60) {
        dCtx.fillStyle = '#c99b68';
        dCtx.fillRect(bx, 132, 50, 106);
        eCtx.fillStyle = '#ba7c3a';
        eCtx.fillRect(bx + 2, 134, 46, 102);
        // Dark bar counter & hanging pendant silhouette
        dCtx.fillStyle = '#33231a';
        dCtx.fillRect(bx, 204, 50, 34);
        eCtx.fillStyle = '#2a1c14';
        eCtx.fillRect(bx, 204, 50, 34);
        eCtx.fillStyle = '#d4a362';
        eCtx.fillRect(bx + 18, 144, 14, 10);
      }
    } else if (qType === 2) {
      // QUADRANT 2: Galeria / shopping com vão largo e faixa superior sóbria
      dCtx.fillStyle = '#2b3038';
      dCtx.fillRect(0, 0, qSize, 82);
      dCtx.fillStyle = '#8b8374';
      dCtx.fillRect(0, 8, qSize, 3);
      dCtx.fillRect(0, 72, qSize, 4);
      // Clean metallic architectural gallery band (subtle restrained emblem)
      dCtx.fillStyle = '#404652';
      dCtx.fillRect(36, 22, 184, 38);
      eCtx.fillStyle = '#8a8272';
      eCtx.fillRect(72, 34, 112, 12);

      // Sleek dark architectural steel marquee (canvasY 82..123)
      dCtx.fillStyle = '#464d57';
      dCtx.fillRect(0, 82, qSize, 41);
      dCtx.fillStyle = '#7b828c';
      dCtx.fillRect(0, 82, qSize, 5);
      dCtx.fillStyle = '#252930';
      dCtx.fillRect(0, 117, qSize, 6);

      // Wide central gallery atrium entrance (58% width) flanked by dark slim flanking storefronts
      dCtx.fillStyle = '#1e2228';
      dCtx.fillRect(0, 123, qSize, 133);
      dCtx.fillStyle = '#52565e';
      dCtx.fillRect(0, 244, qSize, 12);
      // Left & right dark side display windows
      dCtx.fillStyle = '#858d96';
      dCtx.fillRect(8, 134, 40, 106);
      dCtx.fillRect(208, 134, 40, 106);
      eCtx.fillStyle = '#626c75';
      eCtx.fillRect(10, 136, 36, 102);
      eCtx.fillRect(210, 136, 36, 102);
      // Wide central gallery hall opening (subdued architectural depth)
      dCtx.fillStyle = '#b8ae9e';
      dCtx.fillRect(58, 130, 140, 114);
      eCtx.fillStyle = '#8a7e6b';
      eCtx.fillRect(62, 134, 132, 110);
      dCtx.fillStyle = '#262b33';
      dCtx.fillRect(102, 130, 4, 114);
      dCtx.fillRect(150, 130, 4, 114);
      eCtx.fillStyle = '#2a2824';
      eCtx.fillRect(102, 130, 4, 114);
      eCtx.fillRect(150, 130, 4, 114);
    } else {
      // QUADRANT 3: Térreo residencial / portaria com cobogó contido
      dCtx.fillStyle = '#d4d0c5';
      dCtx.fillRect(0, 0, qSize, 82);
      dCtx.fillStyle = '#8e8a80';
      dCtx.fillRect(0, 0, qSize, 7);
      dCtx.fillRect(0, 75, qSize, 7);
      // Geometric Carioca cobogó lattice with subdued sparse interior light (only ~40% subtly lit)
      const cCols = 10;
      const cRows = 3;
      const cellW = (qSize - 24) / cCols;
      const cellH = 58 / cRows;
      for (let r = 0; r < cRows; r++) {
        for (let c = 0; c < cCols; c++) {
          const cx = 12 + c * cellW + cellW * 0.5;
          const cy = 12 + r * cellH + cellH * 0.5;
          const rx = cellW * 0.30;
          const ry = cellH * 0.30;
          dCtx.fillStyle = '#403c36';
          dCtx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
          if ((c + r * 2) % 3 === 0) {
            eCtx.fillStyle = '#8f744c';
            eCtx.fillRect(cx - rx * 0.78, cy - ry * 0.78, rx * 1.56, ry * 1.56);
          }
          dCtx.fillStyle = '#ccc8bc';
          dCtx.fillRect(cx - 1.5, cy - ry, 3, ry * 2);
          dCtx.fillRect(cx - rx, cy - 1.5, rx * 2, 3);
        }
      }

      // Slim concrete residential canopy (canvasY 82..123)
      dCtx.fillStyle = '#84888e';
      dCtx.fillRect(0, 82, qSize, 41);
      dCtx.fillStyle = '#5a5e64';
      dCtx.fillRect(0, 117, qSize, 6);
      dCtx.fillStyle = '#d4d0c4';
      dCtx.fillRect(108, 94, 40, 16);

      // Granite residential wall + vertical fence slats + subdued central glass lobby (portaria)
      dCtx.fillStyle = '#585c62';
      dCtx.fillRect(0, 123, qSize, 133);
      dCtx.fillStyle = '#252930';
      for (let fx = 8; fx < 84; fx += 9) dCtx.fillRect(fx, 132, 3, 108);
      for (let fx = 172; fx < 248; fx += 9) dCtx.fillRect(fx, 132, 3, 108);
      // Central smoked glass lobby entrance (portaria)
      dCtx.fillStyle = '#20242b';
      dCtx.fillRect(88, 128, 80, 124);
      dCtx.fillStyle = '#b09a78';
      dCtx.fillRect(94, 134, 68, 112);
      eCtx.fillStyle = '#a68b65';
      eCtx.fillRect(96, 136, 64, 108);
      dCtx.fillStyle = '#242830';
      dCtx.fillRect(126, 134, 4, 112);
      eCtx.fillStyle = '#181a1e';
      eCtx.fillRect(126, 134, 4, 112);
    }

    dCtx.restore();
    eCtx.restore();
  };

  drawQuadrant(0, 0, 0);
  drawQuadrant(qSize, 0, 1);
  drawQuadrant(0, qSize, 2);
  drawQuadrant(qSize, qSize, 3);

  const { canvas: cEmSmall, ctx: esCtx } = makeCanvas(256, 256);
  esCtx.drawImage(cEm, 0, 0, 256, 256);

  const map = new THREE.CanvasTexture(cDiff);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = clampedAniso;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(cEmSmall);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.anisotropy = clampedAniso;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

function createOrlaCornerAwningGeomUint16(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  // Map quadrant-normalized UV [0..1] strictly into 1 quadrant [0.006..0.494] so aAtlasOffset selects 4 distinct facades!
  const qUv = (val: number): number => 0.006 + val * 0.488;

  // Outward CCW quad: (b - a) x (c - a) = outward normal
  const pushUVQuad = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    dx: number, dy: number, dz: number, du: number, dv: number
  ) => {
    ab.set(bx - ax, by - ay, bz - az);
    ac.set(cx - ax, cy - ay, cz - az);
    fn.crossVectors(ab, ac).normalize();
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    norm.push(fn.x, fn.y, fn.z, fn.x, fn.y, fn.z, fn.x, fn.y, fn.z, fn.x, fn.y, fn.z);
    uv.push(qUv(au), qUv(av), qUv(bu), qUv(bv), qUv(cu), qUv(cv), qUv(du), qUv(dv));
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  // S2-A.11c Setback geometry: 10.0 m wide (z ∈ [-5, +5]) × 6.0 m tall (y ∈ [0, 6]) × 2.65 m total depth (x ∈ [-0.85, +1.80])
  // Anchored at d = +104.5 m (south, >= 2.50 m clear sidewalk to curb +107.0 m!) & +123.5 m (north, >= 2.50 m to curb +121.0 m!)
  // Front shopfront vitrine is at xVit = 0.00 m (>= 2.50 m free sidewalk to curb!), marquee tip xTip = -0.85 m (>= 1.65 m clear!)
  const hz = 5.0;
  const xBack = 1.80;
  const xMezz = -0.15;
  const xVit = 0.00;
  const xTip = -0.85; // 0.85 m projecting marquee/awning

  // 1. Ground-floor lit retail vitrine wall (-X outward, y ∈ [0, 3.10], v ∈ [0.00, 0.52]): 2 tris
  pushUVQuad(
    xVit, 0.00, -hz, 0.0, 0.00,
    xVit, 0.00, hz, 1.0, 0.00,
    xVit, 3.10, -hz, 0.0, 0.52,
    xVit, 3.10, hz, 1.0, 0.52
  );
  // 2. Upper facade / cobogó mezzanine wall (-X outward, y ∈ [4.00, 6.00], v ∈ [0.68, 0.97]): 2 tris
  pushUVQuad(
    xMezz, 4.00, -hz, 0.0, 0.68,
    xMezz, 4.00, hz, 1.0, 0.68,
    xMezz, 6.00, -hz, 0.0, 0.97,
    xMezz, 6.00, hz, 1.0, 0.97
  );
  // 3. Left (-Z) and Right (+Z) mezzanine/body side walls (4 tris)
  pushUVQuad(
    xBack, 0.00, -hz, 0.01, 0.01,
    xVit, 0.00, -hz, 0.03, 0.01,
    xBack, 6.00, -hz, 0.01, 0.04,
    xMezz, 6.00, -hz, 0.03, 0.04
  );
  pushUVQuad(
    xVit, 0.00, hz, 0.01, 0.01,
    xBack, 0.00, hz, 0.03, 0.01,
    xMezz, 6.00, hz, 0.01, 0.04,
    xBack, 6.00, hz, 0.03, 0.04
  );
  // 4. Top roof cap (+Y, matte coping): 2 tris
  pushUVQuad(
    xMezz, 6.00, -hz, 0.02, 0.98,
    xMezz, 6.00, hz, 0.98, 0.98,
    xBack, 6.00, -hz, 0.02, 0.995,
    xBack, 6.00, hz, 0.98, 0.995
  );
  // 5. Rear wall (+X, non-emissive stone): 2 tris
  pushUVQuad(
    xBack, 0.00, hz, 0.01, 0.97,
    xBack, 0.00, -hz, 0.99, 0.97,
    xBack, 6.00, hz, 0.01, 0.995,
    xBack, 6.00, -hz, 0.99, 0.995
  );
  // 6. Projecting 0.85 m marquee / awning / signboard (y ∈ [3.10, 4.00], v ∈ [0.52, 0.68]): 10 tris
  pushUVQuad(
    xTip, 3.85, -hz, 0.0, 0.56,
    xTip, 3.85, hz, 1.0, 0.56,
    xMezz, 4.00, -hz, 0.0, 0.68,
    xMezz, 4.00, hz, 1.0, 0.68
  );
  pushUVQuad(
    xVit, 3.10, -hz, 0.0, 0.52,
    xVit, 3.10, hz, 1.0, 0.52,
    xTip, 3.10, -hz, 0.0, 0.56,
    xTip, 3.10, hz, 1.0, 0.56
  );
  pushUVQuad(
    xTip, 3.10, -hz, 0.0, 0.53,
    xTip, 3.10, hz, 1.0, 0.53,
    xTip, 3.85, -hz, 0.0, 0.66,
    xTip, 3.85, hz, 1.0, 0.66
  );
  pushUVQuad(
    xMezz, 3.10, -hz, 0.02, 0.54,
    xTip, 3.10, -hz, 0.12, 0.54,
    xMezz, 3.92, -hz, 0.02, 0.66,
    xTip, 3.85, -hz, 0.12, 0.66
  );
  pushUVQuad(
    xTip, 3.10, hz, 0.02, 0.54,
    xMezz, 3.10, hz, 0.12, 0.54,
    xTip, 3.85, hz, 0.02, 0.66,
    xMezz, 3.92, hz, 0.12, 0.66
  );
  // Exact total = 2 + 2 + 4 + 2 + 2 + 10 = 22 tris (<= 28!)

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * S2-A.11c Lightweight Carioca BRS Bus Shelter + Transit Totem Ensemble (36 tris, Uint16Array, FrontSide CCW):
 * Local +Z/-Z = 3.60 m along avenue, -X projects 1.05 m toward curb, +X at 0 anchors 1.10 m clear from shopfronts.
 */
function createOrlaStreetFurnitureGeomUint16(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addBox = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    hex: number
  ) => {
    const b = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    b.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
    parts.push(paintGeomSolidColor(b, hex));
  };
  // 2 slim dark aluminum shelter posts + back windscreen frame
  addBox(-0.08, 0.02, 0.0, 2.52, -1.35, -1.25, 0x2b313a);
  addBox(-0.08, 0.02, 0.0, 2.52, 1.25, 1.35, 0x2b313a);
  addBox(-0.04, 0.01, 0.25, 2.25, -1.25, 1.25, 0x3b4654); // smoked windscreen panel
  // Cantilever shelter canopy + BRS blue accent trim
  addBox(-1.05, 0.08, 2.46, 2.58, -1.60, 1.60, 0x2b313a);
  addBox(-1.07, -1.03, 2.44, 2.60, -1.60, 1.60, 0x2b6ec4);
  // Passenger bench seat
  addBox(-0.46, -0.05, 0.44, 0.52, -1.05, 1.05, 0x6c7480);
  // Integrated illuminated BRS bus-stop totem flanking the shelter
  addBox(-0.34, -0.08, 0.0, 2.75, 1.72, 2.08, 0x252b34);
  addBox(-0.36, -0.06, 2.05, 2.68, 1.70, 2.10, 0x2b74d6);
  addBox(-0.37, -0.05, 1.35, 1.98, 1.73, 2.07, 0xd4c7ab);

  return mergeSimpleGeometriesUint16(parts);
}

/**
 * 256x256 SRGBColorSpace wrought-iron fence texture for rioOrlaFencesAndPlinths (anisotropy: 1, alphaTest: 0.55):
 * Solid granite plinth & pillars are now 100% opaque FrontSide geometry baked into rioOrlaCityBlocks (Early-Z friendly!).
 */
function createOrlaFenceGraniteAtlasTexture(_aniso: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // S3-O.2: Neutral bright metallic wrought-iron base so per-lot instanceColor multiplies accurately into
  // matte black (#282d35), graphite (#4c535e), dark bronze (#594b3d), or brushed aluminum (#8e96a0)!
  const ironMain = '#cfd4dc';
  const ironHighlight = '#eef2f7';
  const ironShadow = '#848b96';

  // Top horizontal rail, upper decorative double rail, mid tie rail, and bottom rail
  ctx.fillStyle = ironMain;
  ctx.fillRect(0, 26, size, 16);
  ctx.fillRect(0, 58, size, 11);
  ctx.fillRect(0, 222, size, 24);
  ctx.fillStyle = ironHighlight;
  ctx.fillRect(0, 26, size, 5);
  ctx.fillRect(0, 58, size, 3);
  ctx.fillRect(0, 222, size, 5);
  ctx.fillStyle = ironShadow;
  ctx.fillRect(0, 39, size, 3);
  ctx.fillRect(0, 242, size, 4);

  // Crisp vertical wrought-iron pickets + spear finials every 16 px (6 px wide for clean mip survival)
  for (let px = 8; px < size; px += 16) {
    ctx.fillStyle = ironMain;
    ctx.fillRect(px - 3, 14, 6, 230);
    ctx.fillStyle = ironHighlight;
    ctx.fillRect(px - 3, 14, 2, 230);
    ctx.fillStyle = ironShadow;
    ctx.fillRect(px + 2, 14, 1, 230);
    // Spear tip finial
    ctx.fillStyle = ironMain;
    ctx.fillRect(px - 4, 18, 8, 9);
    ctx.fillStyle = ironHighlight;
    ctx.fillRect(px - 2, 6, 4, 13);
  }

  // Stronger vertical pedestrian gate post & intercom latch plate near right quarter
  ctx.fillStyle = ironMain;
  ctx.fillRect(188, 14, 9, 230);
  ctx.fillStyle = ironHighlight;
  ctx.fillRect(188, 14, 3, 230);
  ctx.fillStyle = '#aeb5bf';
  ctx.fillRect(197, 120, 12, 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * S2-A.6 Early-Z Optimized Wrought-Iron Panel (Uint16Array, EXACTLY 1 quad = 2 tris/instance, FrontSide outward -X!):
 * Solid opaque granite base wall (0..0.78 m) & granite pillar (0..2.15 m) are baked separately into
 * opaque FrontSide rioOrlaCityBlocks (alphaTest: 0) to eliminate 91% of Early-Z killing alphaTest fragments!
 */
function createOrlaFenceBayGeometryUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  // Thin wrought-iron picket panel (y = 0.78..2.10 m, z = -2.37..+2.75 m, FrontSide normal -X facing avenue/street)
  pushBldgQuad(
    acc,
    0, 0.78, -2.37,
    0, 0.78, 2.75,
    0, 2.10, -2.37,
    0, 2.10, 2.75,
    -1, 0, 0,
    0.01, 0.02, 0.99, 0.98
  );
  return finalizeBuildingGeomUint16(acc);
}

/**
 * S2-A.11: 256x256 SRGBColorSpace natural night Atlantic Forest front-garden foliage texture (aniso = 1, alphaTest: 0.55)
 * Deep natural greens (#1a3622 shadow, #26492e mid, #345e3b rim) — ZERO saturated neon/lime-green!
 */
function createOrlaFrontGardenTexture(_aniso: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.scale(0.5, 0.5);

  const darkGreens = ['#142a1a', '#18321f', '#1a3622', '#1e3c26'];
  const midGreens = ['#214229', '#26492e', '#2a5033', '#23452b'];
  const lightGreens = ['#2e5636', '#345e3b', '#38633f', '#2c5334'];

  // 1. Dense low hedge core mass (irregular botanical bush silhouette grounded at bottom y = 496)
  for (let i = 0; i < 420; i++) {
    const seed = i * 11.3 + 5.7;
    const tX = (hash01(seed * 1.3) - 0.5) * 2; // [-1, 1]
    const tY = hash01(seed * 2.7); // [0, 1]
    const archH = Math.sqrt(Math.max(0.02, 1.0 - tX * tX * 0.85));
    const lx = 256 + tX * 212;
    const ly = 486 - tY * archH * 335;
    if (lx < 16 || lx > 496 || ly < 40 || ly > 498) continue;
    const rx = 20 + hash01(seed * 4.1) * 24;
    const ry = 10 + hash01(seed * 5.9) * 14;
    const rot = (hash01(seed * 7.3) - 0.5) * Math.PI;
    const pal = tY < 0.35 ? darkGreens : tY < 0.72 ? midGreens : lightGreens;
    ctx.fillStyle = pal[Math.floor(hash01(seed * 9.1) * pal.length)];
    ctx.beginPath();
    ctx.ellipse(lx, ly, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Spiky tropical dracaena / bird-of-paradise / dwarf-palm fronds emerging from upper bush crown
  for (let f = 0; f < 22; f++) {
    const ang = -Math.PI * 0.88 + (f / 21) * Math.PI * 0.76 + (hash01(f * 4.7) - 0.5) * 0.14;
    const len = 155 + hash01(f * 8.3) * 110;
    const bx = 256 + (hash01(f * 3.1) - 0.5) * 150;
    const by = 370 + (hash01(f * 6.9) - 0.5) * 65;
    const tipX = bx + Math.cos(ang) * len;
    const tipY = by + Math.sin(ang) * len;
    const midX = (bx + tipX) * 0.5 + (hash01(f * 9.7) - 0.5) * 24;
    const midY = (by + tipY) * 0.5 - 18;
    ctx.strokeStyle = f % 3 === 0 ? '#345e3b' : '#26492e';
    ctx.lineWidth = 10 + (f % 4) * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.stroke();
    // Subtle central rib
    ctx.strokeStyle = '#3d6944';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.stroke();
  }

  // 3. Subtle tropical Carioca garden blossoms (bougainvillea / ixora coral & warm ivory accents)
  const bloomCols = ['#e6dcc4', '#d8826a', '#e8c27a'];
  for (let b = 0; b < 34; b++) {
    const seed = b * 17.9 + 31.3;
    const bx = 92 + hash01(seed * 1.9) * 328;
    const by = 160 + hash01(seed * 3.7) * 250;
    ctx.fillStyle = bloomCols[b % bloomCols.length];
    ctx.beginPath();
    ctx.arc(bx, by, 5 + (b % 4), 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * S2-A.7 Organic Tropical Front-Garden Cluster (Uint16Array, EXACTLY 3 lightly tilted planes = 6 tris/inst!):
 * Sits embedded inside the opaque granite planter soil beneath it, breaking up identical vertical cross-cards.
 */
function createOrlaFrontGardenGeometryUint16(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const specs: readonly [number, number, number, number][] = [
    // [yawRad, tiltXRad, widthM, offsetZ]
    [0.08, 0.16, 2.05, 0.04],
    [Math.PI / 3 + 0.12, -0.18, 1.95, -0.05],
    [(2 * Math.PI) / 3 - 0.09, 0.14, 1.88, 0.03],
  ];
  for (let k = 0; k < specs.length; k++) {
    const [yaw, tilt, w, oz] = specs[k];
    const card = new THREE.PlaneGeometry(w, 1.0, 1, 1);
    card.translate(0, 0.48, 0);
    card.rotateX(tilt);
    card.rotateY(yaw);
    card.translate(0, 0, oz);
    parts.push(card);
  }
  return mergeSimpleGeometriesUint16(parts);
}

function createHotelNacionalGlassTextures(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  // Iconic Oscar Niemeyer horizontal glass ribbon facade for cylindrical 34-story Hotel Nacional
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(256, 256);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(256, 256);

  ctxD.fillStyle = '#2c3440';
  ctxD.fillRect(0, 0, 256, 256);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, 256, 256);

  const floors = 32;
  const fh = 256 / floors;
  for (let f = 0; f < floors; f++) {
    const y = Math.floor(f * fh);
    // Crisp light concrete slab ring
    ctxD.fillStyle = '#9aa3af';
    ctxD.fillRect(0, y, 256, 2);
    // Dark tinted glass curtain strip
    ctxD.fillStyle = '#1b2836';
    ctxD.fillRect(0, y + 2, 256, Math.max(2, Math.floor(fh) - 2));

    for (let seg = 0; seg < 16; seg++) {
      const r = hash01(f * 23.1 + seg * 11.7);
      if (r > 0.36) {
        const sx = seg * 16 + 2;
        ctxE.fillStyle = r > 0.72 ? '#ffe4b0' : '#cbe5ff';
        ctxE.fillRect(sx, y + 3, 12, Math.max(2, Math.floor(fh) - 3));
      }
    }
  }
  return {
    map: finalizeTexture(cDiff, 2, 1, aniso, true),
    emissiveMap: finalizeTexture(cEm, 2, 1, aniso, true),
  };
}

function createOrganicCanopyTexture(aniso: number): THREE.CanvasTexture {
  // 512x512 dense overlapping tropical figueira / Mata Atlântica leaf clusters (~68–74% opaque core,
  // ragged leaf-by-leaf alpha cutout fringe, alphaTest = 0.5, transparent = false) — ZERO thin "duster"!
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);

  const deepLeaves = ['#14321b', '#193d21', '#1e4726', '#24522c'];
  const midLeaves = ['#24542c', '#2b5f32', '#326a37', '#26582e'];
  const litLeaves = ['#38713b', '#417b42', '#346a37', '#2d6133'];

  // 1. Deep shaded interior foliage mass composed of dense overlapping leaf sub-clusters
  //    (irregular multi-lobe silhouette — NEVER a geometric circle!)
  const clusterCenters: readonly [number, number, number][] = [
    [256, 248, 128],
    [164, 260, 108],
    [348, 254, 110],
    [206, 166, 98],
    [310, 168, 100],
    [136, 326, 86],
    [376, 322, 88],
    [256, 336, 96],
    [256, 134, 82],
  ];

  // Dense core fill layer (overlapping broad dark figueira leaves for ~70% interior opacity)
  for (let c = 0; c < clusterCenters.length; c++) {
    const [cx0, cy0, maxR] = clusterCenters[c];
    for (let i = 0; i < 88; i++) {
      const seed = c * 131 + i * 7.13;
      const ang = hash01(seed * 1.7) * Math.PI * 2;
      const rad = Math.pow(hash01(seed * 3.3), 0.62) * maxR * 0.96;
      const lx = cx0 + Math.cos(ang) * rad;
      const ly = cy0 + Math.sin(ang) * rad;
      if (lx < 20 || lx > 492 || ly < 20 || ly > 488) continue;
      const rx = 20 + hash01(seed * 5.1) * 20;
      const ry = 10 + hash01(seed * 8.3) * 11;
      const rot = ang + (hash01(seed * 11.9) - 0.5) * 1.3;
      ctx.fillStyle = deepLeaves[Math.floor(hash01(seed * 13.7) * deepLeaves.length)];
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Subtle woody branching interior boughs peeking between leaf masses
  ctx.strokeStyle = '#332418';
  ctx.lineWidth = 5;
  for (let b = 0; b < 6; b++) {
    const ang = -Math.PI * 0.82 + (b / 5) * Math.PI * 0.64 + (hash01(b * 9.3) - 0.5) * 0.14;
    const len = 125 + hash01(b * 4.7) * 65;
    ctx.beginPath();
    ctx.moveTo(256, 392);
    ctx.lineTo(256 + Math.cos(ang) * len * 0.52, 392 + Math.sin(ang) * len * 0.52);
    ctx.lineTo(256 + Math.cos(ang + 0.12) * len, 392 + Math.sin(ang + 0.12) * len);
    ctx.stroke();
  }

  // 3. Mid-tone layered tropical leaf fans creating rich botanical depth
  for (let c = 0; c < clusterCenters.length; c++) {
    const [cx0, cy0, maxR] = clusterCenters[c];
    for (let i = 0; i < 64; i++) {
      const seed = c * 197 + i * 9.41;
      const ang = hash01(seed * 2.1) * Math.PI * 2;
      const rad = Math.pow(hash01(seed * 4.1), 0.68) * maxR;
      const lx = cx0 + Math.cos(ang) * rad;
      const ly = cy0 + Math.sin(ang) * rad - 6;
      if (lx < 18 || lx > 494 || ly < 18 || ly > 488) continue;
      const rx = 15 + hash01(seed * 5.7) * 16;
      const ry = 7 + hash01(seed * 7.9) * 8;
      const rot = ang + (hash01(seed * 12.3) - 0.5) * 1.1;
      const palette = ly < 230 ? litLeaves : midLeaves;
      ctx.fillStyle = palette[Math.floor(hash01(seed * 15.1) * palette.length)];
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Irregular outer leaf-by-leaf jagged perimeter breaking up every edge organically
  for (let i = 0; i < 140; i++) {
    const ang = (i / 140) * Math.PI * 2 + (hash01(i * 3.7) - 0.5) * 0.18;
    const lobe = 1.0 + 0.16 * Math.sin(ang * 5 + 0.4) + 0.11 * Math.cos(ang * 7 - 0.8);
    const rad = (158 + (hash01(i * 7.3) - 0.5) * 58) * lobe;
    const lx = 256 + Math.cos(ang) * rad;
    const ly = 248 + Math.sin(ang) * rad * 0.90;
    if (lx < 14 || lx > 498 || ly < 14 || ly > 496) continue;
    ctx.fillStyle = (i % 3 === 0 ? litLeaves : midLeaves)[i % 4];
    ctx.beginPath();
    ctx.ellipse(lx, ly, 15 + (i % 9), 6 + (i % 5), ang + 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * S2-A.7: San Francisco Rush N64 style directional chevron barrier textures (256x256 map + 256x256 emissiveMap):
 * - Top 78% (canvasY ∈ [0, 200], v ∈ [0.22, 1.0]): high-contrast amber-yellow chevrons (#f2b629) on matte black (#16181d)
 *   pointing in +u (mapped to +T forward race direction on the -X/-R avenue-facing panel!) + discrete hazard trim strips.
 * - Bottom 22% (canvasY ∈ [200, 256], v ∈ [0.0, 0.22]): dark galvanized steel trestle/stand legs (#2e333b).
 */
function createRushChevronBarrierTextures(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const size = 256;
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(size, size);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(size, size);

  // Matte black sign panel background (canvasY ∈ [0, 200])
  ctxD.fillStyle = '#16181d';
  ctxD.fillRect(0, 0, size, 200);
  ctxE.fillStyle = '#08090c';
  ctxE.fillRect(0, 0, size, 200);

  // Subtle top & bottom diagonal hazard border strips (y = 0..18 and y = 182..200)
  for (const bandY of [0, 182]) {
    ctxD.fillStyle = '#16181d';
    ctxD.fillRect(0, bandY, size, 18);
    ctxD.fillStyle = '#d99e1e';
    ctxE.fillStyle = '#9e7012';
    for (let sx = -24; sx < size + 24; sx += 28) {
      ctxD.beginPath();
      ctxD.moveTo(sx, bandY + 18);
      ctxD.lineTo(sx + 12, bandY + 18);
      ctxD.lineTo(sx + 22, bandY);
      ctxD.lineTo(sx + 10, bandY);
      ctxD.closePath();
      ctxD.fill();
      ctxE.beginPath();
      ctxE.moveTo(sx, bandY + 18);
      ctxE.lineTo(sx + 12, bandY + 18);
      ctxE.lineTo(sx + 22, bandY);
      ctxE.lineTo(sx + 10, bandY);
      ctxE.closePath();
      ctxE.fill();
    }
  }

  // 3 bold San Francisco Rush amber-yellow chevron arrows (#f2b629) pointing RIGHT (+u -> +T race direction!)
  const chevTop = 28;
  const chevMid = 100;
  const chevBot = 172;
  const chevThick = 34;
  const chevNose = 46;
  for (let i = 0; i < 3; i++) {
    const x0 = 14 + i * 78;
    const drawChev = (ctx: CanvasRenderingContext2D, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(x0, chevTop);
      ctx.lineTo(x0 + chevThick, chevTop);
      ctx.lineTo(x0 + chevThick + chevNose, chevMid);
      ctx.lineTo(x0 + chevThick, chevBot);
      ctx.lineTo(x0, chevBot);
      ctx.lineTo(x0 + chevNose, chevMid);
      ctx.closePath();
      ctx.fill();
    };
    drawChev(ctxD, '#f2b629');
    drawChev(ctxE, '#f2b629');
  }

  // Dark steel metal frame / trestle stand region (canvasY ∈ [200, 256], v ∈ [0.0, 0.22])
  ctxD.fillStyle = '#323740';
  ctxD.fillRect(0, 200, size, 56);
  ctxD.fillStyle = '#474e59';
  ctxD.fillRect(0, 200, size, 12);
  ctxE.fillStyle = '#0d0f13';
  ctxE.fillRect(0, 200, size, 56);

  const map = finalizeTexture(cDiff, 1, 1, Math.min(2, aniso), true);
  const emissiveMap = finalizeTexture(cEm, 1, 1, 1, true);
  emissiveMap.magFilter = THREE.LinearFilter;
  return { map, emissiveMap };
}

/**
 * S2-A.7 Rush Directional Chevron Barrier Module (Uint16Array, FrontSide CCW, EXACTLY 28 tris):
 * - Width 3.40 m along local Z (z ∈ [-1.70, +1.70], where -Z = +T forward!), height 1.35 m (y = 0..1.35 m).
 * - Horizontal chevron sign board (y = 0.45..1.35 m) facing -X (-R avenue/player) with +u mapped to -Z (+T)!
 * - 2 sturdy dark metal trestle legs grounded cleanly at y = 0.00 m (= yPista(s)).
 */
function createRushChevronBarrierGeomUint16(): THREE.BufferGeometry {
  const acc = createBuildingMeshAcc();
  const UV_STEEL: UVRect = [0.04, 0.02, 0.96, 0.19];

  // 1. Main horizontal chevron board: x ∈ [-0.07, +0.07], y ∈ [0.45, 1.35], z ∈ [-1.70, +1.70]
  //    Front face (-X = -R facing avenue) with custom UV so u=0 at z=+1.70 (-T) and u=1 at z=-1.70 (+T)!
  //    CCW check: (b-a) x (c-a) = (0,0,+3.4) x (0,+0.9,0) = (-3.06, 0, 0) -> -X outward FrontSide!
  pushBldgQuad(
    acc,
    -0.07, 0.45, -1.70, // a: ahead (+T), bottom -> u = 1
    -0.07, 0.45,  1.70, // b: behind (-T), bottom -> u = 0
    -0.07, 1.35, -1.70, // c: ahead (+T), top    -> u = 1
    -0.07, 1.35,  1.70, // d: behind (-T), top    -> u = 0
    -1, 0, 0,
    1.0, 0.225, 0.0, 0.995
  ); // 2 tris
  //    Back face (+X = +R facing cross-street), top, bottom, and 2 narrow end caps -> steel frame (10 tris)
  pushBldgBox(
    acc,
    -0.07, 0.07,
    0.45, 1.35,
    -1.70, 1.70,
    UV_STEEL,
    UV_STEEL,
    UV_STEEL,
    BLDG_SKIP_NX
  ); // 10 tris (total board = 12 tris)

  // 2. Two grounded dark-metal A-frame / post trestle legs at z = ±1.18 m, y = 0.00..0.45 m (no bottom/top faces = 8 tris each!)
  for (const lz of [-1.18, 1.18]) {
    pushBldgBox(
      acc,
      -0.26, 0.26,
      0.0, 0.45,
      lz - 0.06, lz + 0.06,
      UV_STEEL,
      UV_STEEL,
      null,
      BLDG_SKIP_TOP
    ); // 8 tris each -> 16 tris
  }
  // Exact total = 2 + 10 + 16 = 28 tris!
  return finalizeBuildingGeomUint16(acc);
}

/**
 * S2-A.7 Continuous Welded Tube Builder (Uint16Array, FrontSide CCW, vertex-colored):
 * Guarantees 0.000 m ring discontinuities and verified outward CCW normals (dPos/da x T_curve = +radialOut).
 */
interface WeldedTubeRing {
  cx: number;
  cy: number;
  cz: number;
  r: number;
  colorHex: number;
}

function buildContinuousTubeUint16(
  rings: readonly WeldedTubeRing[],
  radialSegs: number
): THREE.BufferGeometry {
  const nRings = rings.length;
  const cols = radialSegs + 1;
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const cTmp = new THREE.Color();
  const tVec = new THREE.Vector3();
  const uVec = new THREE.Vector3();
  const vVec = new THREE.Vector3();
  const refVec = new THREE.Vector3();

  for (let i = 0; i < nRings; i++) {
    const r0 = rings[Math.max(0, i - 1)];
    const r1 = rings[Math.min(nRings - 1, i + 1)];
    tVec.set(r1.cx - r0.cx, r1.cy - r0.cy, r1.cz - r0.cz);
    if (tVec.lengthSq() < 1e-9) tVec.set(0, 1, 0);
    tVec.normalize();

    // Choose stable reference not parallel to tangent -> right-handed frame (U, V, T) with U x V = +T
    if (Math.abs(tVec.z) < 0.85) {
      refVec.set(0, 0, 1);
    } else {
      refVec.set(1, 0, 0);
    }
    uVec.crossVectors(refVec, tVec).normalize();
    vVec.crossVectors(tVec, uVec).normalize();

    const cur = rings[i];
    cTmp.setHex(cur.colorHex);
    const vFrac = nRings > 1 ? i / (nRings - 1) : 0;
    for (let k = 0; k <= radialSegs; k++) {
      const a = (k / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = ca * uVec.x + sa * vVec.x;
      const ny = ca * uVec.y + sa * vVec.y;
      const nz = ca * uVec.z + sa * vVec.z;
      pos.push(cur.cx + nx * cur.r, cur.cy + ny * cur.r, cur.cz + nz * cur.r);
      norm.push(nx, ny, nz);
      col.push(cTmp.r, cTmp.g, cTmp.b);
      // Map cleanly into neutral light concrete patch [0.02..0.10, 0.91..0.98] of 1K Orla Trim Sheet
      uv.push(0.02 + (k / radialSegs) * 0.08, 0.91 + vFrac * 0.07);
    }
  }

  for (let i = 0; i < nRings - 1; i++) {
    const row0 = i * cols;
    const row1 = (i + 1) * cols;
    for (let k = 0; k < radialSegs; k++) {
      const v00 = row0 + k;
      const v01 = row0 + k + 1;
      const v10 = row1 + k;
      const v11 = row1 + k + 1;
      // Verified outward CCW: (v01 - v00) x (v10 - v00) = (+dPos/da) x (+T) = +radialOut!
      idx.push(v00, v01, v10, v01, v11, v10);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  return g;
}

/**
 * S2-A.7 Sculpted Automotive Silhouette for Parked Cars (Uint16Array, FrontSide CCW, EXACTLY 66 tris ∈ [56, 72]):
 * - Length 4.35 m (z ∈ [-2.175, +2.175], front hood at -Z = +T, rear trunk/taillights at +Z = -T)
 * - Width 1.82 m (x ∈ [-0.91, +0.91]), hood y = 0.28..0.82 m, trunk y = 0.28..0.90 m
 * - Sloped windshield & rear glass cabin y = 0.82..1.42 m (top width 1.46 m)
 * - 4 dark tire blocks (#1c1e22) touching exact y = 0.000 m (= yPista(s)), ZERO hidden bottom faces!
 */
/**
 * S3-O.2 90s Brazilian Parked Car Low-Poly Silhouette (240–320 tris, FrontSide CCW, Uint16Array):
 * - Dimensions: L = 4.28 m (z ∈ [-2.14, +2.14]), W = 1.74 m (x ∈ [-0.87, +0.87]), H = 1.40 m,
 *   wheelbase = 2.52 m (z = ±1.26 m), ground clearance = 0.16 m, 4 cylindrical 8-seg wheels (r = 0.30 m, w = 0.20 m, y_min = 0.000 m!).
 * - Pure white (#ffffff) body panels receive nocturnal instanceColor paint; dark trim (#16191f), dark slate greenhouse (#1c2430),
 *   recessed silver hubcaps (#d4dce6), chamfered crystal headlights (#c8d0dc) & ruby taillights (#7a161a) keep sharp contrast.
 */
type UvRect = readonly [number, number, number, number]; // [u0, v0, u1, v1] with v0=bottom, v1=top

function uvCell(
  px0: number,
  py0: number,
  px1: number,
  py1: number,
  size = 1024,
  insetPx = 4
): UvRect {
  const u0 = (px0 + insetPx) / size;
  const u1 = (px1 - insetPx) / size;
  const v0 = 1.0 - (py1 - insetPx) / size;
  const v1 = 1.0 - (py0 + insetPx) / size;
  return [u0, v0, u1, v1];
}

function remapGeomUvRect(geom: THREE.BufferGeometry, rect: UvRect): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = rect;
  const posAttr = geom.getAttribute('position');
  if (!posAttr) return geom;
  let uvAttr = geom.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uvAttr) {
    const arr = new Float32Array(posAttr.count * 2);
    const um = 0.5 * (u0 + u1);
    const vm = 0.5 * (v0 + v1);
    for (let i = 0; i < posAttr.count; i++) {
      arr[i * 2] = um;
      arr[i * 2 + 1] = vm;
    }
    geom.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
    return geom;
  }
  const du = u1 - u0;
  const dv = v1 - v0;
  for (let i = 0; i < uvAttr.count; i++) {
    const u = Math.max(0, Math.min(1, uvAttr.getX(i)));
    const v = Math.max(0, Math.min(1, uvAttr.getY(i)));
    uvAttr.setXY(i, u0 + u * du, v0 + v * dv);
  }
  uvAttr.needsUpdate = true;
  return geom;
}

/**
 * S3-V5 1024×1024 Architectural Orla Trim Sheet UV Layout (8 horizontal bands of 128 px, 4 px gutter inset):
 *   Band 1 (y 0..128):   Exposed Carioca architectural concrete + clean neutral stucco patch
 *   Band 2 (y 128..256): Slatted naval ipê wood (kiosk soffits, decks, bar fronts, GMar stilts)
 *   Band 3 (y 256..384): Corrugated dark graphite metal roof (kiosk upper canopy)
 *   Band 4 (y 384..512): Woven beach umbrella canvas (tinted cleanly by vertexColor)
 *   Band 5 (y 512..640): 5 exclusive Carioca graffiti murals for Postos 8–12 (base walls ONLY)
 *   Band 6-7A Left (x 0..256, y 640..896): 256×256 (1:1 aspect) GMar 3-pane window + red "GMAR • SALVA-VIDAS"
 *   Band 6 Right (x 256..1024, y 640..768): Clean light architectural concrete (~#cfc8bc) with micro-relief (Posto monolith shaft, ZERO numerals!)
 *   Band 7 (y 768..896): 7B Kiosk Menu+Vitrine (x 342..682) | 7C Comlurb ribbed orange (x 684..1024)
 *   Band 8 (y 896..1024): Dark architectural granite / basalt stone trim
 */
const ORLA_TRIM_UV = {
  CONCRETE: uvCell(140, 0, 1024, 128, 1024, 4),
  NEUTRAL_CONCRETE: uvCell(12, 12, 124, 116, 1024, 4),
  WOOD: uvCell(0, 128, 1024, 256, 1024, 4),
  ROOF_DARK: uvCell(0, 256, 1024, 384, 1024, 4),
  CANVAS: uvCell(0, 384, 1024, 512, 1024, 4),
  POSTO_MURALS: [
    uvCell(0, 512, 204, 640, 1024, 4),
    uvCell(205, 512, 409, 640, 1024, 4),
    uvCell(410, 512, 614, 640, 1024, 4),
    uvCell(615, 512, 819, 640, 1024, 4),
    uvCell(820, 512, 1024, 640, 1024, 4),
  ] as readonly UvRect[],
  POSTO_SHAFT_CONCRETE: uvCell(264, 640, 1020, 768, 1024, 4),
  GMAR_WALL: uvCell(0, 640, 256, 896, 1024, 4),
  KIOSK_COUNTER: uvCell(342, 768, 682, 896, 1024, 4),
  COMLURB: uvCell(684, 768, 1024, 896, 1024, 4),
  DARK_STONE: uvCell(0, 896, 1024, 1024, 1024, 4),
} as const;

function createOrlaTrimSheetTextures(aniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 1024;
  const cCol = document.createElement('canvas');
  cCol.width = S;
  cCol.height = S;
  const ctx = cCol.getContext('2d');

  const cBump = document.createElement('canvas');
  cBump.width = S;
  cBump.height = S;
  const btx = cBump.getContext('2d');

  if (ctx && btx) {
    // Seeded deterministic PRNG for clean consistent architectural weathering
    let seed = 133791;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Base fill
    ctx.fillStyle = '#c8cacd';
    ctx.fillRect(0, 0, S, S);
    btx.fillStyle = '#808080';
    btx.fillRect(0, 0, S, S);

    // ------------------------------------------------------------------------
    // BAND 1 (y 0..128): Exposed Carioca Architectural Concrete + Neutral Patch
    // ------------------------------------------------------------------------
    ctx.fillStyle = '#d4d6d8';
    ctx.fillRect(0, 0, S, 128);
    // Subtle neutral stucco micro-speckle across whole band
    for (let i = 0; i < 4200; i++) {
      const rx = rnd() * S;
      const ry = rnd() * 128;
      const lum = Math.floor(194 + (rnd() - 0.5) * 30);
      ctx.fillStyle = `rgb(${lum},${lum},${lum - 1})`;
      ctx.fillRect(rx, ry, 2 + rnd() * 3, 2);
      const bLum = Math.floor(128 + (rnd() - 0.5) * 24);
      btx.fillStyle = `rgb(${bLum},${bLum},${bLum})`;
      btx.fillRect(rx, ry, 2, 2);
    }
    // Architectural form-board seams & tie-rod dimples strictly on x ∈ [136..1024] (leaving x ∈ [0..132] neutral!)
    for (const sy of [32, 64, 96]) {
      ctx.fillStyle = 'rgba(72,78,84,0.28)';
      ctx.fillRect(136, sy, S - 136, 2);
      btx.fillStyle = '#404040';
      btx.fillRect(136, sy, S - 136, 2);
    }
    for (let sx = 224; sx < S; sx += 112) {
      ctx.fillStyle = 'rgba(78,84,90,0.22)';
      ctx.fillRect(sx, 0, 2, 128);
      btx.fillStyle = '#484848';
      btx.fillRect(sx, 0, 2, 128);
      // Tie-rod holes
      for (const ty of [16, 48, 80, 112]) {
        ctx.fillStyle = 'rgba(60,64,70,0.36)';
        ctx.beginPath();
        ctx.arc(sx + 56, ty, 2.3, 0, Math.PI * 2);
        ctx.fill();
        btx.fillStyle = '#363636';
        btx.beginPath();
        btx.arc(sx + 56, ty, 2.3, 0, Math.PI * 2);
        btx.fill();
      }
    }
    // Bottom coastal damp/weathering gradient on Band 1 architectural section
    const dampG = ctx.createLinearGradient(0, 96, 0, 128);
    dampG.addColorStop(0, 'rgba(60,66,70,0)');
    dampG.addColorStop(1, 'rgba(54,60,64,0.26)');
    ctx.fillStyle = dampG;
    ctx.fillRect(136, 96, S - 136, 32);

    // ------------------------------------------------------------------------
    // BAND 2 (y 128..256): Slatted Naval Ipê Wood (Warm planks + dark grooves)
    // ------------------------------------------------------------------------
    const plankCount = 8;
    const plankH = 128 / plankCount;
    for (let p = 0; p < plankCount; p++) {
      const py = 128 + p * plankH;
      const tone = (p % 3 === 0 ? 10 : p % 3 === 1 ? -6 : 2) + (rnd() - 0.5) * 10;
      const r = Math.min(240, Math.max(120, Math.round(176 + tone)));
      const g = Math.min(200, Math.max(84, Math.round(126 + tone * 0.78)));
      const b = Math.min(150, Math.max(54, Math.round(82 + tone * 0.55)));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, py, S, plankH);

      btx.fillStyle = '#9c9c9c';
      btx.fillRect(0, py, S, plankH);

      // Longitudinal fine wood grain fibers
      for (let f = 0; f < 34; f++) {
        const fy = py + 2 + rnd() * (plankH - 4);
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(72,42,20,0.16)' : 'rgba(232,190,140,0.12)';
        ctx.fillRect(0, fy, S, 1 + rnd() * 1.4);
      }
      // Deep plank seam groove
      ctx.fillStyle = '#2d1c10';
      ctx.fillRect(0, py + plankH - 2.2, S, 2.2);
      btx.fillStyle = '#1c1c1c';
      btx.fillRect(0, py + plankH - 2.6, S, 2.6);

      // Occasional staggered end-butt joints
      const buttX = ((p * 271 + 140) % (S - 80)) + 40;
      ctx.fillStyle = 'rgba(42,26,14,0.65)';
      ctx.fillRect(buttX, py, 2, plankH);
      btx.fillStyle = '#282828';
      btx.fillRect(buttX, py, 2, plankH);
    }

    // ------------------------------------------------------------------------
    // BAND 3 (y 256..384): Corrugated Matte Graphite Roof / Standing-Seam Metal
    // ------------------------------------------------------------------------
    ctx.fillStyle = '#323842';
    ctx.fillRect(0, 256, S, 128);
    btx.fillStyle = '#707070';
    btx.fillRect(0, 256, S, 128);
    for (let rx = 0; rx < S; rx += 32) {
      const ribG = ctx.createLinearGradient(rx, 0, rx + 32, 0);
      ribG.addColorStop(0.0, '#1e232a');
      ribG.addColorStop(0.16, '#464f5c');
      ribG.addColorStop(0.30, '#363d48');
      ribG.addColorStop(0.85, '#2b313a');
      ribG.addColorStop(1.0, '#1e232a');
      ctx.fillStyle = ribG;
      ctx.fillRect(rx, 256, 32, 128);

      btx.fillStyle = '#c8c8c8';
      btx.fillRect(rx + 2, 256, 5, 128);
      btx.fillStyle = '#2a2a2a';
      btx.fillRect(rx, 256, 2, 128);
    }
    // Subtle brushed matte grain
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(rnd() * S, 256 + rnd() * 128, 3, 12);
    }

    // ------------------------------------------------------------------------
    // BAND 4 (y 384..512): Woven Beach Umbrella Canvas (neutral off-white)
    // ------------------------------------------------------------------------
    ctx.fillStyle = '#e8e5de';
    ctx.fillRect(0, 384, S, 128);
    btx.fillStyle = '#848484';
    btx.fillRect(0, 384, S, 128);
    // Crisp cross-hatch woven textile threads
    for (let x = 0; x < S; x += 6) {
      ctx.fillStyle = x % 12 === 0 ? 'rgba(90,84,72,0.10)' : 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, 384, 2, 128);
      btx.fillStyle = x % 12 === 0 ? '#989898' : '#727272';
      btx.fillRect(x, 384, 2, 128);
    }
    for (let y = 384; y < 512; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(90,84,72,0.09)' : 'rgba(255,255,255,0.10)';
      ctx.fillRect(0, y, S, 2);
      btx.fillStyle = y % 12 === 0 ? '#909090' : '#767676';
      btx.fillRect(0, y, S, 2);
    }
    // Stitched hem band near bottom of canvas
    ctx.fillStyle = 'rgba(72,68,60,0.22)';
    ctx.fillRect(0, 498, S, 3);
    btx.fillStyle = '#484848';
    btx.fillRect(0, 498, S, 3);

    // ------------------------------------------------------------------------
    // BAND 5 (y 512..640): 5 Exclusive Carioca Graffiti Murals (Postos 8..12)
    // ------------------------------------------------------------------------
    const muralBounds: readonly [number, number][] = [
      [0, 204], [205, 409], [410, 614], [615, 819], [820, 1024],
    ];
    for (let mi = 0; mi < 5; mi++) {
      const [mx0, mx1] = muralBounds[mi];
      const mw = mx1 - mx0;
      const my0 = 512;
      const mh = 128;
      ctx.save();
      ctx.beginPath();
      ctx.rect(mx0, my0, mw, mh);
      ctx.clip();

      // Concrete base coat for mural wall
      ctx.fillStyle = '#c5c8cc';
      ctx.fillRect(mx0, my0, mw, mh);
      btx.fillStyle = '#808080';
      btx.fillRect(mx0, my0, mw, mh);

      if (mi === 0) {
        // Posto 8 (Arpoador): Sunset wave, Arpoador rock silhouette & cobalt/coral surf art
        const bg = ctx.createLinearGradient(mx0, my0, mx0, my0 + mh);
        bg.addColorStop(0, '#2a4d7c');
        bg.addColorStop(0.55, '#c4633e');
        bg.addColorStop(1, '#d8a048');
        ctx.fillStyle = bg;
        ctx.fillRect(mx0 + 4, my0 + 4, mw - 8, mh - 8);
        // Sun disc
        ctx.fillStyle = '#e5bc58';
        ctx.beginPath();
        ctx.arc(mx0 + mw * 0.68, my0 + 44, 24, 0, Math.PI * 2);
        ctx.fill();
        // Arpoador rock headland
        ctx.fillStyle = '#202632';
        ctx.beginPath();
        ctx.moveTo(mx0, my0 + 104);
        ctx.lineTo(mx0 + 42, my0 + 58);
        ctx.lineTo(mx0 + 88, my0 + 70);
        ctx.lineTo(mx0 + 122, my0 + 106);
        ctx.closePath();
        ctx.fill();
        // Stylized turquoise/white curl wave
        ctx.strokeStyle = '#38a3b2';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(mx0 + 6, my0 + 102);
        ctx.bezierCurveTo(mx0 + 66, my0 + 60, mx0 + 132, my0 + 120, mx0 + mw - 6, my0 + 74);
        ctx.stroke();
        ctx.strokeStyle = '#ece9e0';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        // Crisp street lettering
        ctx.font = '900 22px "Arial Black", Impact, sans-serif';
        ctx.fillStyle = '#182230';
        ctx.fillText('ARPOADOR', mx0 + 22, my0 + 34);
        ctx.fillStyle = '#e8c45e';
        ctx.fillText('ARPOADOR', mx0 + 20, my0 + 32);
      } else if (mi === 1) {
        // Posto 9 (Ipanema): Tropical toucan & botanical monstera mural
        ctx.fillStyle = '#1f4f5c';
        ctx.fillRect(mx0 + 4, my0 + 4, mw - 8, mh - 8);
        // Large monstera leaves
        const leafCols = ['#2f7d58', '#449964', '#246648'];
        for (let li = 0; li < 6; li++) {
          ctx.fillStyle = leafCols[li % 3];
          ctx.beginPath();
          ctx.ellipse(mx0 + 26 + li * 31, my0 + 96 - (li % 2) * 28, 22, 13, -0.5 + li * 0.25, 0, Math.PI * 2);
          ctx.fill();
        }
        // Stylized colorful toucan beak & chest
        ctx.fillStyle = '#1b1f26';
        ctx.beginPath();
        ctx.ellipse(mx0 + 94, my0 + 68, 20, 28, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e0b030';
        ctx.beginPath();
        ctx.arc(mx0 + 98, my0 + 54, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d96226';
        ctx.beginPath();
        ctx.moveTo(mx0 + 106, my0 + 44);
        ctx.quadraticCurveTo(mx0 + 158, my0 + 40, mx0 + 156, my0 + 62);
        ctx.lineTo(mx0 + 106, my0 + 60);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#d94858';
        ctx.fillRect(mx0 + 144, my0 + 48, 12, 12);
        // Coral spray tag
        ctx.font = 'italic 900 24px "Arial Black", sans-serif';
        ctx.fillStyle = '#e6c860';
        ctx.fillText('IPANEMA 9', mx0 + 18, my0 + 114);
      } else if (mi === 2) {
        // Posto 10 (Ipanema): Geometric Dois Irmãos + Carioca mosaic waves
        ctx.fillStyle = '#d4cbc0';
        ctx.fillRect(mx0 + 4, my0 + 4, mw - 8, mh - 8);
        // Bold magenta & turquoise diagonal graphic blocks
        ctx.fillStyle = '#257c8c';
        ctx.beginPath();
        ctx.moveTo(mx0, my0);
        ctx.lineTo(mx0 + 135, my0);
        ctx.lineTo(mx0 + 75, my0 + 128);
        ctx.lineTo(mx0, my0 + 128);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#c44b5a';
        ctx.beginPath();
        ctx.arc(mx0 + 150, my0 + 44, 30, 0, Math.PI * 2);
        ctx.fill();
        // Twin peaks silhouette
        ctx.fillStyle = '#232c3d';
        ctx.beginPath();
        ctx.moveTo(mx0 + 14, my0 + 102);
        ctx.lineTo(mx0 + 66, my0 + 36);
        ctx.lineTo(mx0 + 104, my0 + 68);
        ctx.lineTo(mx0 + 144, my0 + 26);
        ctx.lineTo(mx0 + 190, my0 + 102);
        ctx.closePath();
        ctx.fill();
        // Black & white Ipanema wave strip along base
        ctx.strokeStyle = '#181c22';
        ctx.lineWidth = 7;
        ctx.beginPath();
        for (let wx = mx0; wx <= mx1; wx += 12) {
          const wy = my0 + 108 + Math.sin((wx - mx0) * 0.14) * 7;
          if (wx === mx0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.stroke();
      } else if (mi === 3) {
        // Posto 11 (Leblon): Bauhaus-tropical terracotta, cobalt & lime waves
        ctx.fillStyle = '#273a5e';
        ctx.fillRect(mx0 + 4, my0 + 4, mw - 8, mh - 8);
        ctx.fillStyle = '#c45a38';
        ctx.fillRect(mx0 + 16, my0 + 18, 74, 88);
        ctx.fillStyle = '#d4aa3c';
        ctx.beginPath();
        ctx.arc(mx0 + 132, my0 + 64, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5da35a';
        ctx.beginPath();
        ctx.moveTo(mx0 + 70, my0 + 118);
        ctx.lineTo(mx0 + 132, my0 + 40);
        ctx.lineTo(mx0 + 192, my0 + 118);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ece9e0';
        ctx.lineWidth = 4;
        ctx.strokeRect(mx0 + 24, my0 + 26, mw - 48, mh - 52);
        ctx.font = '900 21px "Arial Black", sans-serif';
        ctx.fillStyle = '#ece9e0';
        ctx.fillText('RIO • LEBLON', mx0 + 24, my0 + 68);
      } else {
        // Posto 12 (Leblon): Nocturnal Rio palms + neon-cyan/gold urban stencil
        const bg = ctx.createLinearGradient(mx0, my0, mx0 + mw, my0 + mh);
        bg.addColorStop(0, '#22284a');
        bg.addColorStop(0.5, '#583464');
        bg.addColorStop(1, '#265c6e');
        ctx.fillStyle = bg;
        ctx.fillRect(mx0 + 4, my0 + 4, mw - 8, mh - 8);
        // Golden sunset halo
        ctx.fillStyle = '#dda644';
        ctx.beginPath();
        ctx.arc(mx0 + 102, my0 + 66, 32, 0, Math.PI * 2);
        ctx.fill();
        // Two curved palm silhouettes
        ctx.strokeStyle = '#181c26';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(mx0 + 42, my0 + 122);
        ctx.quadraticCurveTo(mx0 + 54, my0 + 76, mx0 + 66, my0 + 44);
        ctx.moveTo(mx0 + 162, my0 + 122);
        ctx.quadraticCurveTo(mx0 + 148, my0 + 78, mx0 + 138, my0 + 48);
        ctx.stroke();
        for (const [px, py] of [[mx0 + 66, my0 + 44], [mx0 + 138, my0 + 48]] as const) {
          for (let fr = 0; fr < 5; fr++) {
            const ang = -2.6 + fr * 0.65;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(ang) * 26, py + Math.sin(ang) * 18);
            ctx.stroke();
          }
        }
        ctx.font = '900 22px "Arial Black", sans-serif';
        ctx.fillStyle = '#4ec4d2';
        ctx.fillText('POSTO 12', mx0 + 36, my0 + 114);
      }

      // Subtle concrete wall texture & base weathering over mural
      const mGrime = ctx.createLinearGradient(0, my0 + mh - 24, 0, my0 + mh);
      mGrime.addColorStop(0, 'rgba(38,40,44,0)');
      mGrime.addColorStop(1, 'rgba(34,36,40,0.34)');
      ctx.fillStyle = mGrime;
      ctx.fillRect(mx0, my0 + mh - 24, mw, 24);
      ctx.restore();
    }

    // ------------------------------------------------------------------------
    // BAND 6 RIGHT (x 256..1024, y 640..768): S3-V5.1 Clean Light Architectural Concrete (~#cfc8bc)
    // Smooth warm-neutral stucco with fine micro-relief for Posto monolith shafts (ZERO text/numerals!)
    // ------------------------------------------------------------------------
    {
      const cx0 = 256, cy0 = 640, cw = S - 256, ch = 128;
      ctx.fillStyle = '#cfc8bc';
      ctx.fillRect(cx0, cy0, cw, ch);
      btx.fillStyle = '#808080';
      btx.fillRect(cx0, cy0, cw, ch);
      // Subtle mineral micro-grain (±6% natural concrete texture)
      for (let i = 0; i < 3200; i++) {
        const rx = cx0 + rnd() * cw;
        const ry = cy0 + rnd() * ch;
        const d = (rnd() - 0.5) * 18;
        const r = Math.min(230, Math.max(175, Math.round(207 + d)));
        const g = Math.min(224, Math.max(168, Math.round(200 + d)));
        const b = Math.min(214, Math.max(156, Math.round(188 + d)));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(rx, ry, 2 + rnd() * 2.5, 2);
        const bLum = Math.floor(128 + (rnd() - 0.5) * 20);
        btx.fillStyle = `rgb(${bLum},${bLum},${bLum})`;
        btx.fillRect(rx, ry, 2, 2);
      }
      // Subtle architectural cast-concrete horizontal shadow lines
      for (const sy of [cy0 + 42, cy0 + 86]) {
        ctx.fillStyle = 'rgba(84,78,70,0.14)';
        ctx.fillRect(cx0, sy, cw, 1.5);
        btx.fillStyle = '#626262';
        btx.fillRect(cx0, sy, cw, 1.5);
      }
    }

    // ------------------------------------------------------------------------
    // BAND 6-7A LEFT (x 0..256, y 640..896): S3-V5.1 Aspect-Matched 256×256 (1:1) GMar Cabin Facade
    // Matches real GMar cabin face dimensions (2.20×2.15 m = 1.02:1 & 2.00×2.15 m = 0.93:1) with ZERO stretch!
    // ------------------------------------------------------------------------
    {
      const gx = 0, gy = 640, gw = 256, gh = 256;
      // Upper warm off-white cabin fiberglass/concrete wall
      ctx.fillStyle = '#d8d5ce';
      ctx.fillRect(gx, gy, gw, gh);
      btx.fillStyle = '#848484';
      btx.fillRect(gx, gy, gw, gh);

      // Lower firefighter-red wainscot band (#b82520 — exact controlled AgX crimson)
      const redBandY = gy + 144; // y = 784..896 -> 112 px tall
      const redBandH = gh - 144;
      ctx.fillStyle = '#b82520';
      ctx.fillRect(gx, redBandY, gw, redBandH);
      // Clean ice-white horizontal divider stripe (#e4e0d8)
      ctx.fillStyle = '#e4e0d8';
      ctx.fillRect(gx, redBandY - 4, gw, 5);
      btx.fillStyle = '#a0a0a0';
      btx.fillRect(gx, redBandY - 4, gw, 5);

      // 3-pane panoramic dark-tinted observation window proportioned to 1:1 cabin wall
      const wx0 = gx + 20, wy0 = gy + 24, ww = gw - 40, wh = 102;
      ctx.fillStyle = '#182430';
      ctx.fillRect(wx0, wy0, ww, wh);
      btx.fillStyle = '#3e3e3e';
      btx.fillRect(wx0, wy0, ww, wh);
      // Subtle diagonal ocean reflection across panes
      const glG = ctx.createLinearGradient(wx0, wy0, wx0 + ww, wy0 + wh);
      glG.addColorStop(0.0, 'rgba(130,175,215,0.22)');
      glG.addColorStop(0.45, 'rgba(130,175,215,0.04)');
      glG.addColorStop(0.65, 'rgba(180,210,240,0.18)');
      glG.addColorStop(1.0, 'rgba(40,65,90,0.06)');
      ctx.fillStyle = glG;
      ctx.fillRect(wx0, wy0, ww, wh);
      // Aluminum frame + 2 vertical mullions dividing into 3 crisp panes
      ctx.strokeStyle = '#d8dde4';
      ctx.lineWidth = 4;
      ctx.strokeRect(wx0, wy0, ww, wh);
      ctx.fillStyle = '#d8dde4';
      ctx.fillRect(wx0 + ww / 3 - 2, wy0, 4, wh);
      ctx.fillRect(wx0 + (2 * ww) / 3 - 2, wy0, 4, wh);
      btx.fillStyle = '#b4b4b4';
      btx.fillRect(wx0 + ww / 3 - 2, wy0, 4, wh);
      btx.fillRect(wx0 + (2 * ww) / 3 - 2, wy0, 4, wh);

      // S3-V5.1 Crisp bold ice-white lettering (#e4e0d8) with >= 8% lateral padding (maxW = 0.84*gw)
      // and >= 12% vertical padding inside the 112 px red band (no horizontal stretching!)
      ctx.fillStyle = '#e4e0d8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 22px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
      ctx.fillText('GMAR • SALVA-VIDAS', gx + gw * 0.5, redBandY + redBandH * 0.50, gw * 0.84);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    // ------------------------------------------------------------------------
    // BAND 7B (x 342..682, y 768..896): Kiosk Menu + Smoked-Glass Drink Vitrine
    // ------------------------------------------------------------------------
    {
      const kx = 342, ky = 768, kw = 340, kh = 128;
      // Warm wooden kiosk counter surround
      ctx.fillStyle = '#6f4e32';
      ctx.fillRect(kx, ky, kw, kh);
      btx.fillStyle = '#888888';
      btx.fillRect(kx, ky, kw, kh);
      // Vertical wood slats across lower apron
      for (let sx = kx; sx < kx + kw; sx += 14) {
        ctx.fillStyle = 'rgba(32,18,10,0.38)';
        ctx.fillRect(sx, ky, 2, kh);
        btx.fillStyle = '#4a4a4a';
        btx.fillRect(sx, ky, 2, kh);
      }
      // Left half: Dark matte slate chalkboard menu
      ctx.fillStyle = '#1c2128';
      ctx.fillRect(kx + 12, ky + 10, 152, 82);
      ctx.strokeStyle = '#a8845a';
      ctx.lineWidth = 3;
      ctx.strokeRect(kx + 12, ky + 10, 152, 82);
      ctx.fillStyle = '#e8c47a';
      ctx.font = '800 13px Arial, sans-serif';
      ctx.fillText('ORLA RIO • BAR', kx + 24, ky + 29);
      ctx.fillStyle = '#dce0e6';
      ctx.font = '600 11px Arial, sans-serif';
      ctx.fillText('• ÁGUA DE COCO', kx + 22, ky + 48);
      ctx.fillText('• CHOPP GELADO', kx + 22, ky + 64);
      ctx.fillText('• AÇAÍ & PETISCOS', kx + 22, ky + 80);

      // Right half: Smoked-glass refrigerated beverage vitrine
      const vx = kx + 178, vy = ky + 10, vw = 150, vh = 82;
      ctx.fillStyle = '#172532';
      ctx.fillRect(vx, vy, vw, vh);
      btx.fillStyle = '#424242';
      btx.fillRect(vx, vy, vw, vh);
      // 2 illuminated glass shelves + colorful beverage silhouettes
      const bottleCols = ['#42a868', '#d4a038', '#c84238', '#4898c8', '#d4d8dc'];
      for (const shY of [vy + 34, vy + 68]) {
        ctx.fillStyle = 'rgba(215,230,245,0.45)';
        ctx.fillRect(vx + 6, shY, vw - 12, 2);
        for (let bi = 0; bi < 10; bi++) {
          ctx.fillStyle = bottleCols[(bi + shY) % bottleCols.length];
          ctx.fillRect(vx + 12 + bi * 13, shY - 19, 7, 18);
        }
      }
      // Diagonal glass glare
      const vg = ctx.createLinearGradient(vx, vy, vx + vw, vy + vh);
      vg.addColorStop(0, 'rgba(180,215,245,0.20)');
      vg.addColorStop(0.5, 'rgba(180,215,245,0.02)');
      vg.addColorStop(1, 'rgba(180,215,245,0.14)');
      ctx.fillStyle = vg;
      ctx.fillRect(vx, vy, vw, vh);
      ctx.strokeStyle = '#323a46';
      ctx.lineWidth = 3;
      ctx.strokeRect(vx, vy, vw, vh);
    }

    // ------------------------------------------------------------------------
    // BAND 7C (x 684..1024, y 768..896): Official COMLURB Ribbed Orange Panel
    // ------------------------------------------------------------------------
    {
      const cx0 = 684, cy0 = 768, cw = 340, ch = 128;
      ctx.fillStyle = '#df5916';
      ctx.fillRect(cx0, cy0, cw, ch);
      btx.fillStyle = '#808080';
      btx.fillRect(cx0, cy0, cw, ch);
      // Molded vertical polyethylene ribs
      for (let rx = cx0 + 18; rx < cx0 + cw - 10; rx += 28) {
        ctx.fillStyle = 'rgba(110,32,6,0.24)';
        ctx.fillRect(rx, cy0 + 8, 5, ch - 16);
        ctx.fillStyle = 'rgba(255,170,110,0.20)';
        ctx.fillRect(rx + 5, cy0 + 8, 4, ch - 16);
        btx.fillStyle = '#b4b4b4';
        btx.fillRect(rx + 2, cy0 + 8, 6, ch - 16);
        btx.fillStyle = '#484848';
        btx.fillRect(rx, cy0 + 8, 2, ch - 16);
      }
      // Subtle molded top rim shadow & white COMLURB stencil band
      ctx.fillStyle = 'rgba(60,18,4,0.30)';
      ctx.fillRect(cx0, cy0, cw, 10);
      ctx.fillStyle = '#f2f4f6';
      ctx.fillRect(cx0 + 36, cy0 + 44, cw - 72, 36);
      ctx.fillStyle = '#d64c0c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 28px "Arial Black", Helvetica, sans-serif';
      ctx.fillText('COMLURB', cx0 + cw * 0.5, cy0 + 63);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    // ------------------------------------------------------------------------
    // BAND 8 (y 896..1024): Dark Architectural Basalt / Rio Granite Stone
    // ------------------------------------------------------------------------
    ctx.fillStyle = '#3a3f46';
    ctx.fillRect(0, 896, S, 128);
    btx.fillStyle = '#7e7e7e';
    btx.fillRect(0, 896, S, 128);
    for (let i = 0; i < 4800; i++) {
      const rx = rnd() * S;
      const ry = 896 + rnd() * 128;
      const lum = Math.floor(42 + rnd() * 44);
      ctx.fillStyle = `rgb(${lum},${lum + 2},${lum + 6})`;
      ctx.fillRect(rx, ry, 2 + rnd() * 2.5, 2);
      const bLum = Math.floor(96 + rnd() * 64);
      btx.fillStyle = `rgb(${bLum},${bLum},${bLum})`;
      btx.fillRect(rx, ry, 2, 2);
    }
    // Crisp architectural stone masonry joints
    for (const sy of [938, 980]) {
      ctx.fillStyle = 'rgba(18,20,24,0.52)';
      ctx.fillRect(0, sy, S, 2);
      btx.fillStyle = '#343434';
      btx.fillRect(0, sy, S, 2);
    }
    for (let sx = 0; sx < S; sx += 128) {
      ctx.fillStyle = 'rgba(18,20,24,0.42)';
      ctx.fillRect(sx, 896, 2, 128);
      btx.fillStyle = '#3a3a3a';
      btx.fillRect(sx, 896, 2, 128);
    }
  }

  const clampedAniso = Math.max(2, Math.min(2, aniso));
  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.minFilter = THREE.LinearMipmapNearestFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = clampedAniso;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.minFilter = THREE.LinearMipmapNearestFilter;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.generateMipmaps = true;
  bumpMap.anisotropy = clampedAniso;
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * S3-V5 512×512 Procedural Lunar Disk Texture (authentic nearside maria + Tycho/Copernicus craters):
 * Mapped cleanly onto the orthonormal moon tangent plane inside rioSkyCloudDome (0 extra draw calls!).
 */
function createProceduralMoonTexture(): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    let seed = 88421;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const cx = S * 0.5;
    const cy = S * 0.5;
    const R = S * 0.49;

    // 1. Lunar highlands base albedo (controlled warm silver-gray, zero harsh clipping)
    const baseG = ctx.createRadialGradient(cx - 24, cy - 28, 20, cx, cy, R);
    baseG.addColorStop(0.0, '#d8d5cc');
    baseG.addColorStop(0.65, '#c7c4bb');
    baseG.addColorStop(1.0, '#adaaa2');
    ctx.fillStyle = baseG;
    ctx.fillRect(0, 0, S, S);

    // 2. Multi-scale regolith highland mottling
    for (let i = 0; i < 650; i++) {
      const rx = rnd() * S;
      const ry = rnd() * S;
      const rad = 6 + rnd() * 24;
      const bright = rnd() > 0.48;
      ctx.fillStyle = bright ? 'rgba(228,225,216,0.11)' : 'rgba(132,130,126,0.11)';
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Authentic Lunar Maria (overlapping organic dark basalt basins: Imbrium, Serenitatis, Tranquillitatis, Procellarum, Crisium, Nubium)
    const mariaBasins: readonly [number, number, number, number, number, number][] = [
      // [nx, ny, rx, ry, rot, alpha] in [-1..1] disk space
      [-0.26, -0.34, 0.30, 0.26, -0.3, 0.52], // Mare Imbrium
      [-0.48, -0.04, 0.26, 0.36, 0.2, 0.46],  // Oceanus Procellarum
      [0.14, -0.26, 0.22, 0.20, 0.1, 0.50],   // Mare Serenitatis
      [0.34, 0.04, 0.24, 0.22, -0.2, 0.54],   // Mare Tranquillitatis
      [0.64, -0.14, 0.12, 0.14, 0.15, 0.58],  // Mare Crisium (distinct isolated oval!)
      [0.48, 0.24, 0.18, 0.16, 0.3, 0.46],    // Mare Fecunditatis
      [-0.18, 0.22, 0.22, 0.16, -0.2, 0.40],  // Mare Nubium
      [0.18, 0.30, 0.14, 0.12, 0.1, 0.38],    // Mare Nectaris
      [-0.08, -0.58, 0.28, 0.10, 0.05, 0.40], // Mare Frigoris
    ];
    for (const [nx, ny, rx, ry, rot, alpha] of mariaBasins) {
      ctx.save();
      ctx.translate(cx + nx * R, cy + ny * R);
      ctx.rotate(rot);
      const grad = ctx.createRadialGradient(0, 0, rx * R * 0.18, 0, 0, Math.max(rx, ry) * R);
      grad.addColorStop(0.0, `rgba(82,86,96,${alpha})`);
      grad.addColorStop(0.72, `rgba(96,100,110,${alpha * 0.78})`);
      grad.addColorStop(1.0, 'rgba(110,112,118,0)');
      ctx.fillStyle = grad;
      ctx.scale(1, ry / rx);
      ctx.beginPath();
      ctx.arc(0, 0, rx * R, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Irregular sub-blobs along maria rims so basins look organic rather than geometric ovals
    for (let i = 0; i < 160; i++) {
      const m = mariaBasins[i % mariaBasins.length];
      const ang = rnd() * Math.PI * 2;
      const dist = (0.35 + rnd() * 0.65) * Math.max(m[2], m[3]) * R;
      const px = cx + m[0] * R + Math.cos(ang) * dist;
      const py = cy + m[1] * R + Math.sin(ang) * dist * 0.85;
      const br = 8 + rnd() * 20;
      ctx.fillStyle = rnd() > 0.32 ? 'rgba(92,96,106,0.16)' : 'rgba(202,199,190,0.14)';
      ctx.beginPath();
      ctx.arc(px, py, br, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Bright Ray Craters (Tycho in south-central, Copernicus west-center, Kepler)
    const rayCraters: readonly [number, number, number, number][] = [
      [-0.08, 0.62, 11, 130],  // Tycho (prominent south rays!)
      [-0.30, -0.08, 9, 75],   // Copernicus
      [-0.54, -0.10, 6, 48],   // Kepler
    ];
    for (const [nx, ny, cRad, rayLen] of rayCraters) {
      const px = cx + nx * R;
      const py = cy + ny * R;
      // Subtle radial bright ejecta rays
      for (let ri = 0; ri < 14; ri++) {
        const ang = (ri / 14) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
        const len = rayLen * (0.55 + rnd() * 0.55);
        const rg = ctx.createLinearGradient(px, py, px + Math.cos(ang) * len, py + Math.sin(ang) * len);
        rg.addColorStop(0.0, 'rgba(232,229,220,0.34)');
        rg.addColorStop(0.55, 'rgba(224,221,212,0.12)');
        rg.addColorStop(1.0, 'rgba(224,221,212,0)');
        ctx.strokeStyle = rg;
        ctx.lineWidth = 2.0 + rnd() * 2.5;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
        ctx.stroke();
      }
      // Bright crater halo + shaded floor
      ctx.fillStyle = 'rgba(234,231,222,0.75)';
      ctx.beginPath();
      ctx.arc(px, py, cRad * 1.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(130,130,128,0.65)';
      ctx.beginPath();
      ctx.arc(px + 1.2, py + 1.0, cRad * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. ~55 Crisp Secondary Impact Craters (shaded rim + sunlit lip)
    for (let ci = 0; ci < 55; ci++) {
      const ang = rnd() * Math.PI * 2;
      const dist = Math.sqrt(rnd()) * R * 0.90;
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      const rad = 2.8 + rnd() * 9.5;
      // Dark interior floor
      ctx.fillStyle = 'rgba(78,80,86,0.30)';
      ctx.beginPath();
      ctx.arc(px + rad * 0.14, py + rad * 0.12, rad, 0, Math.PI * 2);
      ctx.fill();
      // Sunlit upper-left crescent rim
      ctx.strokeStyle = 'rgba(236,233,225,0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, rad, Math.PI * 0.75, Math.PI * 1.85);
      ctx.stroke();
    }

    // 6. Fine crisp lunar dust micro-grain
    for (let i = 0; i < 2400; i++) {
      const lum = Math.floor(155 + (rnd() - 0.5) * 60);
      ctx.fillStyle = `rgba(${lum},${lum},${lum - 3},0.16)`;
      ctx.fillRect(rnd() * S, rnd() * S, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * S3-V5 512×512 Parked Car Micro-Atlas UV Layout:
 *   Top-Left  (u < 0.5, v > 0.5): Paintable bodywork ONLY (receives instanceColor tint in shader paint mask!)
 *   Top-Right (u > 0.5, v > 0.5): Smoked reflective glass (untinted!)
 *   Bot-Left  (u < 0.5, v < 0.5): Crystal headlights, ruby taillights, grille+Mercosul plate, dark trim (untinted!)
 *   Bot-Right (u > 0.5, v < 0.5): 5-spoke silver alloy wheel + tire sidewall, tire tread, rear Mercosul plate (untinted!)
 */
const CAR_ATLAS_UV = {
  // S3-V5.1: 6 px safety gutter keeps all bodywork UVs inside u <= 0.4883 < 0.492 & v >= 0.5117 > 0.508 (zero mipmap tint bleed!)
  PAINT: uvCell(0, 0, 256, 256, 512, 6),
  PAINT_CLEAN: uvCell(16, 16, 180, 140, 512, 6),
  PAINT_SIDE: uvCell(8, 8, 248, 248, 512, 6),
  GLASS: uvCell(256, 0, 512, 256, 512, 4),
  HEADLIGHT: uvCell(0, 256, 128, 384, 512, 4),
  TAILLIGHT: uvCell(128, 256, 256, 384, 512, 4),
  GRILLE_PLATE: uvCell(0, 384, 128, 512, 512, 4),
  TRIM_BUMPER: uvCell(128, 384, 256, 460, 512, 4),
  CONTACT_AO: uvCell(128, 464, 256, 512, 512, 4),
  WHEEL_FACE: uvCell(256, 256, 430, 430, 512, 4),
  TIRE_TREAD: uvCell(432, 256, 512, 512, 512, 4),
  REAR_PLATE: uvCell(256, 432, 430, 512, 512, 4),
} as const;

function createParkedCarMicroAtlasTextures(aniso: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const cCol = document.createElement('canvas');
  cCol.width = S;
  cCol.height = S;
  const ctx = cCol.getContext('2d');

  const cRough = document.createElement('canvas');
  cRough.width = S;
  cRough.height = S;
  const rtx = cRough.getContext('2d');

  if (ctx && rtx) {
    // 1. TOP-LEFT (0..256, 0..256): Paintable Metallic Clearcoat Bodywork (white base -> instanceColor tints!)
    ctx.fillStyle = '#f2f4f7';
    ctx.fillRect(0, 0, 256, 256);
    // Glossy clearcoat roughness ≈ 0.24 (61/255)
    rtx.fillStyle = '#3d3d3d';
    rtx.fillRect(0, 0, 256, 256);
    // Subtle vertical door shut-lines & lower body rub-strip accent on side panel zone
    ctx.fillStyle = 'rgba(40,46,56,0.22)';
    ctx.fillRect(116, 148, 2, 102);
    ctx.fillRect(216, 148, 2, 102);
    ctx.fillStyle = 'rgba(30,34,42,0.32)';
    ctx.fillRect(4, 214, 248, 8);
    rtx.fillStyle = '#8e8e8e';
    rtx.fillRect(4, 214, 248, 8);

    // 2. TOP-RIGHT (256..512, 0..256): Smoked Reflective Automotive Glass (untinted!)
    const glG = ctx.createLinearGradient(256, 0, 512, 256);
    glG.addColorStop(0.0, '#223244');
    glG.addColorStop(0.38, '#131d28');
    glG.addColorStop(0.62, '#2a3d52');
    glG.addColorStop(1.0, '#101822');
    ctx.fillStyle = glG;
    ctx.fillRect(256, 0, 256, 256);
    // Subtle ceramic black frit border
    ctx.strokeStyle = '#0c1016';
    ctx.lineWidth = 10;
    ctx.strokeRect(261, 5, 246, 246);
    // Very glossy glass roughness ≈ 0.12 (31/255)
    rtx.fillStyle = '#1f1f1f';
    rtx.fillRect(256, 0, 256, 256);

    // 3A. HEADLIGHT (0..128, 256..384): Dual-reflector crystal lens + amber blinker corner
    ctx.fillStyle = '#252b34';
    ctx.fillRect(0, 256, 128, 128);
    const hlG = ctx.createLinearGradient(6, 264, 122, 376);
    hlG.addColorStop(0, '#dbe2ea');
    hlG.addColorStop(0.5, '#b6c2d0');
    hlG.addColorStop(1, '#8c99a8');
    ctx.fillStyle = hlG;
    ctx.fillRect(6, 264, 90, 112);
    // Amber corner turn indicator
    ctx.fillStyle = '#d48422';
    ctx.fillRect(96, 264, 26, 112);
    // Bright projector bowls
    for (const px of [34, 72]) {
      ctx.fillStyle = '#eef2f6';
      ctx.beginPath();
      ctx.arc(px, 320, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5c6674';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    rtx.fillStyle = '#2a2a2a';
    rtx.fillRect(0, 256, 128, 128);

    // 3B. TAILLIGHT (128..256, 256..384): Deep ruby 3-chamber taillight + reverse lens
    ctx.fillStyle = '#241418';
    ctx.fillRect(128, 256, 128, 128);
    ctx.fillStyle = '#8e1820';
    ctx.fillRect(134, 262, 116, 116);
    // Upper bright ruby reflector chambers
    ctx.fillStyle = '#b4222b';
    ctx.fillRect(140, 268, 48, 50);
    ctx.fillRect(194, 268, 48, 50);
    // Lower white reverse bar + amber blinker
    ctx.fillStyle = '#d2d6dc';
    ctx.fillRect(140, 324, 52, 46);
    ctx.fillStyle = '#c4741c';
    ctx.fillRect(198, 324, 44, 46);
    rtx.fillStyle = '#303030';
    rtx.fillRect(128, 256, 128, 128);

    // 3C. GRILLE + MERCOSUL PLATE (0..128, 384..512)
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 384, 128, 128);
    // Horizontal dark-chrome grille slats
    for (let gy = 394; gy < 504; gy += 12) {
      ctx.fillStyle = '#3c434e';
      ctx.fillRect(6, gy, 116, 4);
    }
    // Centered Mercosul license plate
    ctx.fillStyle = '#e6ebf0';
    ctx.fillRect(26, 452, 76, 36);
    ctx.fillStyle = '#19408c';
    ctx.fillRect(26, 452, 76, 9);
    ctx.fillStyle = '#161a20';
    ctx.font = '900 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RJX4E92', 64, 478);
    ctx.textAlign = 'left';
    rtx.fillStyle = '#888888';
    rtx.fillRect(0, 384, 128, 128);

    // 3D. MATTE DARK BUMPER / TRIM (128..256, 384..460) + CONTACT AO PLATE (128..256, 464..512)
    ctx.fillStyle = '#20242b';
    ctx.fillRect(128, 384, 128, 78);
    ctx.fillStyle = '#2c313a';
    ctx.fillRect(132, 418, 120, 10);
    rtx.fillStyle = '#c8c8c8'; // matte plastic trim roughness ≈ 0.78
    rtx.fillRect(128, 384, 128, 78);

    // S3-V7 Bloco D: Dedicated ultra-matte pure-dark Contact AO plate region (roughness 0.98, metalness 0.0, outside vCarUv paint mask!)
    ctx.fillStyle = '#07090c';
    ctx.fillRect(128, 462, 128, 50);
    rtx.fillStyle = '#fafafa'; // roughness ≈ 0.98
    rtx.fillRect(128, 462, 128, 50);

    // 4A. WHEEL FACE (256..430, 256..430): Radial tire sidewall + 5-spoke silver alloy rim
    const wCx = 343, wCy = 343, wR = 82;
    ctx.fillStyle = '#1b1e24';
    ctx.fillRect(256, 256, 174, 174);
    rtx.fillStyle = '#dcdcdc'; // matte tire rubber roughness ≈ 0.86
    rtx.fillRect(256, 256, 174, 174);

    // Tire outer sidewall ring highlight
    ctx.strokeStyle = '#2b3038';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(wCx, wCy, wR - 10, 0, Math.PI * 2);
    ctx.stroke();

    // Metallic alloy rim outer lip (roughness ≈ 0.26)
    const rimR = 54;
    ctx.fillStyle = '#1c2028';
    ctx.beginPath();
    ctx.arc(wCx, wCy, rimR, 0, Math.PI * 2);
    ctx.fill();
    rtx.fillStyle = '#444444';
    rtx.beginPath();
    rtx.arc(wCx, wCy, rimR, 0, Math.PI * 2);
    rtx.fill();

    // Subtle brake rotor disc behind spokes
    ctx.fillStyle = '#3a404a';
    ctx.beginPath();
    ctx.arc(wCx, wCy, rimR * 0.68, 0, Math.PI * 2);
    ctx.fill();

    // Outer silver alloy rim lip
    ctx.strokeStyle = '#cdd5df';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(wCx, wCy, rimR - 3.5, 0, Math.PI * 2);
    ctx.stroke();

    // 5 crisp metallic alloy spokes
    for (let sp = 0; sp < 5; sp++) {
      const ang = (sp / 5) * Math.PI * 2 - Math.PI * 0.5;
      ctx.save();
      ctx.translate(wCx, wCy);
      ctx.rotate(ang);
      const spG = ctx.createLinearGradient(-8, 0, 8, 0);
      spG.addColorStop(0, '#9ea8b4');
      spG.addColorStop(0.5, '#dde4ec');
      spG.addColorStop(1, '#8c96a4');
      ctx.fillStyle = spG;
      ctx.beginPath();
      ctx.moveTo(-7, 10);
      ctx.lineTo(-5, rimR - 5);
      ctx.lineTo(5, rimR - 5);
      ctx.lineTo(7, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // Hub center cap + 5 lug bolts
    ctx.fillStyle = '#c4ccd6';
    ctx.beginPath();
    ctx.arc(wCx, wCy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#252b34';
    ctx.beginPath();
    ctx.arc(wCx, wCy, 5, 0, Math.PI * 2);
    ctx.fill();

    // 4B. TIRE TREAD (432..512, 256..512)
    ctx.fillStyle = '#191c22';
    ctx.fillRect(432, 256, 80, 256);
    ctx.fillStyle = '#262b33';
    for (let ty = 260; ty < 508; ty += 16) {
      ctx.fillRect(438, ty, 24, 9);
      ctx.fillRect(474, ty + 6, 26, 9);
    }
    rtx.fillStyle = '#e0e0e0';
    rtx.fillRect(432, 256, 80, 256);

    // 4C. REAR MERCOSUL LICENSE PLATE (256..430, 432..512)
    ctx.fillStyle = '#1b1f26';
    ctx.fillRect(256, 432, 174, 80);
    ctx.fillStyle = '#e8edf2';
    ctx.fillRect(272, 444, 142, 56);
    ctx.fillStyle = '#183d8a';
    ctx.fillRect(272, 444, 142, 14);
    ctx.fillStyle = '#f0f4f8';
    ctx.font = '700 8px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BRASIL', 343, 454);
    ctx.fillStyle = '#151920';
    ctx.font = '900 22px monospace';
    ctx.fillText('RIO2B95', 343, 486);
    ctx.textAlign = 'left';
    rtx.fillStyle = '#6c6c6c';
    rtx.fillRect(256, 432, 174, 80);
  }

  const clampedAniso = Math.min(2, Math.max(1, aniso));
  const map = new THREE.CanvasTexture(cCol);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.minFilter = THREE.LinearMipmapNearestFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = clampedAniso;
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.minFilter = THREE.LinearMipmapNearestFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.anisotropy = clampedAniso;
  roughnessMap.needsUpdate = true;

  return { map, roughnessMap };
}

/**
 * S3-V5 Refined Carioca Parked Car Mesh (720–1,050 tris, FrontSide CCW, Uint16Array, 100% UV-mapped to CAR_ATLAS_UV):
 * - Dimensions: L = 4.32 m (z ∈ [-2.16, +2.16]), body W = 1.70 m (±0.85 m), wheel track W = 1.77 m (±0.885 m), H = 1.40 m
 * - Sculpted 2-tier flanks (lower body + shoulder beltline crease), cambered hood & roof, beveled bumpers + air dam,
 *   Mercosul front/rear plates, dual crystal headlights, ruby taillights, sculpted wing mirrors + door handles,
 *   and 4 16-segment cylindrical wheels with beveled tire shoulders, radial UV-mapped 5-spoke alloy rims & 10-seg fender arches!
 * - Paintable bodywork maps strictly to u < 0.5 && v > 0.5 so shader instanceColor NEVER tints glass/lights/plates/wheels!
 */
function createParkedCarSilhouetteGeomUint16(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  // Emits 1 FrontSide CCW quad (a=botLeft, b=botRight, c=topLeft, d=topRight) with explicit UV rect
  const pushQ = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    rect: UvRect
  ) => {
    ab.set(bx - ax, by - ay, bz - az);
    ac.set(cx - ax, cy - ay, cz - az);
    fn.crossVectors(ab, ac).normalize();
    const [u0, v0, u1, v1] = rect;
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    norm.push(fn.x, fn.y, fn.z, fn.x, fn.y, fn.z, fn.x, fn.y, fn.z, fn.x, fn.y, fn.z);
    uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const pushBox = (
    x0: number, x1: number,
    y0: number, y1: number,
    z0: number, z1: number,
    rect: UvRect,
    skipBottom = true
  ) => {
    pushQ(x0, y1, z0, x0, y1, z1, x1, y1, z0, x1, y1, z1, rect); // +Y
    if (!skipBottom) pushQ(x0, y0, z0, x1, y0, z0, x0, y0, z1, x1, y0, z1, rect); // -Y
    pushQ(x1, y0, z0, x0, y0, z0, x1, y1, z0, x0, y1, z0, rect); // -Z
    pushQ(x0, y0, z1, x1, y0, z1, x0, y1, z1, x1, y1, z1, rect); // +Z
    pushQ(x0, y0, z0, x0, y0, z1, x0, y1, z0, x0, y1, z1, rect); // -X
    pushQ(x1, y0, z1, x1, y0, z0, x1, y1, z1, x1, y1, z0, rect); // +X
  };

  const W = 0.848;
  const W_SHLD = 0.858; // subtle sculpted mid-door shoulder swell
  const W_BELT = 0.834;
  const W_ROOF = 0.605;
  const xWell = 0.735;

  const zBmpF = -2.16;
  const zNose = -2.09;
  const zHoodMid = -1.48;
  const zCowl = -0.84;
  const zRoofF = -0.18;
  const zRoofMid = 0.24;
  const zRoofR = 0.66;
  const zRearGlass = 1.24;
  const zTail = 2.09;
  const zBmpR = 2.16;

  const yClear = 0.16;
  const ySill = 0.34;
  const yBmpTop = 0.45;
  const yShld = 0.62;
  const yNose = 0.67;
  const yHoodMid = 0.765;
  const yCowl = 0.83;
  const yDeck0 = 0.89;
  const yDeck1 = 0.83;
  const yRoof = 1.39;
  const yRoofCrown = 1.425;

  const R_PAINT = CAR_ATLAS_UV.PAINT_CLEAN;
  const R_SIDE = CAR_ATLAS_UV.PAINT_SIDE;
  const R_GLASS = CAR_ATLAS_UV.GLASS;
  const R_HEAD = CAR_ATLAS_UV.HEADLIGHT;
  const R_TAIL = CAR_ATLAS_UV.TAILLIGHT;
  const R_GRILLE = CAR_ATLAS_UV.GRILLE_PLATE;
  const R_TRIM = CAR_ATLAS_UV.TRIM_BUMPER;
  const R_RPLATE = CAR_ATLAS_UV.REAR_PLATE;
  const R_TREAD = CAR_ATLAS_UV.TIRE_TREAD;
  const R_WHEEL = CAR_ATLAS_UV.WHEEL_FACE;

  // 1. Sculpted Front & Rear Bumpers + Front Lower Air Dam Valance
  pushBox(-W, W, yClear + 0.04, yBmpTop, zBmpF, zNose + 0.05, R_TRIM, true);
  pushBox(-W + 0.06, W - 0.06, yClear, yClear + 0.05, zBmpF + 0.03, zNose + 0.05, R_TRIM, true); // lower lip spoiler
  pushBox(-W, W, yClear + 0.02, yBmpTop + 0.04, zTail - 0.05, zBmpR, R_TRIM, true);
  // Painted upper bumper trim strips
  pushBox(-W + 0.02, W - 0.02, yBmpTop - 0.06, yBmpTop + 0.01, zBmpF - 0.01, zNose + 0.03, R_PAINT, true);
  pushBox(-W + 0.02, W - 0.02, yBmpTop - 0.02, yBmpTop + 0.05, zTail - 0.03, zBmpR + 0.01, R_PAINT, true);

  // 2. Front Fascia: Recessed Grille + Centered Mercosul Plate + Chamfered Wrap-Around Crystal Headlights
  pushQ(0.45, yBmpTop, zNose, -0.45, yBmpTop, zNose, 0.45, yNose - 0.01, zNose, -0.45, yNose - 0.01, zNose, R_GRILLE);
  // Left & Right wrap-around headlights (-Z front + corner chamfer)
  pushQ(-0.45, yBmpTop, zNose, -0.80, yBmpTop, zNose + 0.03, -0.45, yNose - 0.01, zNose, -0.80, yNose - 0.01, zNose + 0.03, R_HEAD);
  pushQ(-0.80, yBmpTop, zNose + 0.03, -W, yBmpTop, zNose + 0.14, -0.80, yNose - 0.01, zNose + 0.03, -W, yNose, zNose + 0.14, R_HEAD);
  pushQ(0.80, yBmpTop, zNose + 0.03, 0.45, yBmpTop, zNose, 0.80, yNose - 0.01, zNose + 0.03, 0.45, yNose - 0.01, zNose, R_HEAD);
  pushQ(W, yBmpTop, zNose + 0.14, 0.80, yBmpTop, zNose + 0.03, W, yNose, zNose + 0.14, 0.80, yNose - 0.01, zNose + 0.03, R_HEAD);
  // Painted nose header lip
  pushQ(0.80, yNose - 0.01, zNose, -0.80, yNose - 0.01, zNose, 0.83, yNose + 0.03, zNose + 0.07, -0.83, yNose + 0.03, zNose + 0.07, R_PAINT);

  // 3. Sculpted 2-Segment Cambered Hood + Rear Trunk Deck + Rear Fascia with Ruby Taillights & Mercosul Plate
  // Cambered hood (center spine + left/right fenders for clean specular roll-off!)
  pushQ(-0.83, yNose + 0.03, zNose + 0.07, -W_BELT, yHoodMid, zHoodMid, 0.0, yNose + 0.055, zNose + 0.06, 0.0, yHoodMid + 0.035, zHoodMid, R_PAINT);
  pushQ(0.0, yNose + 0.055, zNose + 0.06, 0.0, yHoodMid + 0.035, zHoodMid, 0.83, yNose + 0.03, zNose + 0.07, W_BELT, yHoodMid, zHoodMid, R_PAINT);
  pushQ(-W_BELT, yHoodMid, zHoodMid, -W_BELT, yCowl, zCowl, 0.0, yHoodMid + 0.035, zHoodMid, 0.0, yCowl + 0.03, zCowl, R_PAINT);
  pushQ(0.0, yHoodMid + 0.035, zHoodMid, 0.0, yCowl + 0.03, zCowl, W_BELT, yHoodMid, zHoodMid, W_BELT, yCowl, zCowl, R_PAINT);

  // Sculpted rear trunk deck with subtle lip
  pushQ(-W_BELT, yDeck0, zRearGlass, -0.83, yDeck1 + 0.01, zTail - 0.03, 0.0, yDeck0 + 0.02, zRearGlass, 0.0, yDeck1 + 0.03, zTail - 0.03, R_PAINT);
  pushQ(0.0, yDeck0 + 0.02, zRearGlass, 0.0, yDeck1 + 0.03, zTail - 0.03, W_BELT, yDeck0, zRearGlass, 0.83, yDeck1 + 0.01, zTail - 0.03, R_PAINT);
  // Rear fascia center + recessed Mercosul plate + wrap-around ruby taillights
  pushQ(-0.46, yBmpTop + 0.04, zTail, 0.46, yBmpTop + 0.04, zTail, -0.46, yDeck1 + 0.01, zTail - 0.02, 0.46, yDeck1 + 0.01, zTail - 0.02, R_PAINT);
  pushQ(-0.26, yBmpTop + 0.11, zTail + 0.015, 0.26, yBmpTop + 0.11, zTail + 0.015, -0.26, yBmpTop + 0.30, zTail + 0.01, 0.26, yBmpTop + 0.30, zTail + 0.01, R_RPLATE);
  pushQ(-0.82, yBmpTop + 0.04, zTail - 0.02, -0.46, yBmpTop + 0.04, zTail, -0.82, yDeck1, zTail - 0.03, -0.46, yDeck1, zTail - 0.02, R_TAIL);
  pushQ(-W, yBmpTop + 0.04, zTail - 0.14, -0.82, yBmpTop + 0.04, zTail - 0.02, -W, yDeck1, zTail - 0.14, -0.82, yDeck1, zTail - 0.03, R_TAIL);
  pushQ(0.46, yBmpTop + 0.04, zTail, 0.82, yBmpTop + 0.04, zTail - 0.02, 0.46, yDeck1, zTail - 0.02, 0.82, yDeck1, zTail - 0.03, R_TAIL);
  pushQ(0.82, yBmpTop + 0.04, zTail - 0.02, W, yBmpTop + 0.04, zTail - 0.14, 0.82, yDeck1, zTail - 0.03, W, yDeck1, zTail - 0.14, R_TAIL);

  // 4. Sculpted 2-Tier Left (-X) & Right (+X) Body Flanks (lower door flare -> shoulder crease -> beltline) + Rocker Sills + Recessed Wheel Wells
  // Left (-X)
  pushQ(-W, ySill, zNose + 0.06, -W, ySill, zCowl, -W_SHLD, yShld, zNose + 0.08, -W_SHLD, yShld, zCowl, R_PAINT);
  pushQ(-W_SHLD, yShld, zNose + 0.08, -W_SHLD, yShld, zCowl, -0.83, yNose + 0.03, zNose + 0.07, -W_BELT, yCowl, zCowl, R_PAINT);
  pushQ(-W, ySill, zCowl, -W, ySill, zRearGlass, -W_SHLD, yShld, zCowl, -W_SHLD, yShld, zRearGlass, R_SIDE);
  pushQ(-W_SHLD, yShld, zCowl, -W_SHLD, yShld, zRearGlass, -W_BELT, yCowl, zCowl, -W_BELT, yDeck0, zRearGlass, R_SIDE);
  pushQ(-W, ySill, zRearGlass, -W, ySill, zTail - 0.06, -W_SHLD, yShld, zRearGlass, -W_SHLD, yShld, zTail - 0.08, R_PAINT);
  pushQ(-W_SHLD, yShld, zRearGlass, -W_SHLD, yShld, zTail - 0.08, -W_BELT, yDeck0, zRearGlass, -0.83, yDeck1 + 0.01, zTail - 0.03, R_PAINT);
  pushQ(-W, yClear, zNose + 0.04, -W, yClear, zTail - 0.04, -W, ySill, zNose + 0.04, -W, ySill, zTail - 0.04, R_TRIM);
  // Recessed dark wheel-well backing plates at x = -0.735 m (strictly inside tire xOut = -0.885 m!)
  pushQ(-xWell, yClear + 0.02, -1.62, -xWell, yClear + 0.02, -0.90, -xWell, 0.64, -1.52, -xWell, 0.64, -1.00, R_TRIM);
  pushQ(-xWell, yClear + 0.02, 0.90, -xWell, yClear + 0.02, 1.62, -xWell, 0.64, 1.00, -xWell, 0.64, 1.52, R_TRIM);

  // Right (+X)
  pushQ(W, ySill, zCowl, W, ySill, zNose + 0.06, W_SHLD, yShld, zCowl, W_SHLD, yShld, zNose + 0.08, R_PAINT);
  pushQ(W_SHLD, yShld, zCowl, W_SHLD, yShld, zNose + 0.08, W_BELT, yCowl, zCowl, 0.83, yNose + 0.03, zNose + 0.07, R_PAINT);
  pushQ(W, ySill, zRearGlass, W, ySill, zCowl, W_SHLD, yShld, zRearGlass, W_SHLD, yShld, zCowl, R_SIDE);
  pushQ(W_SHLD, yShld, zRearGlass, W_SHLD, yShld, zCowl, W_BELT, yDeck0, zRearGlass, W_BELT, yCowl, zCowl, R_SIDE);
  pushQ(W, ySill, zTail - 0.06, W, ySill, zRearGlass, W_SHLD, yShld, zTail - 0.08, W_SHLD, yShld, zRearGlass, R_PAINT);
  pushQ(W_SHLD, yShld, zTail - 0.08, W_SHLD, yShld, zRearGlass, 0.83, yDeck1 + 0.01, zTail - 0.03, W_BELT, yDeck0, zRearGlass, R_PAINT);
  pushQ(W, yClear, zTail - 0.04, W, yClear, zNose + 0.04, W, ySill, zTail - 0.04, W, ySill, zNose + 0.04, R_TRIM);
  pushQ(xWell, yClear + 0.02, -0.90, xWell, yClear + 0.02, -1.62, xWell, 0.64, -1.00, xWell, 0.64, -1.52, R_TRIM);
  pushQ(xWell, yClear + 0.02, 1.62, xWell, yClear + 0.02, 0.90, xWell, 0.64, 1.52, xWell, 0.64, 1.00, R_TRIM);

  // 5. Cambered Trapezoidal Greenhouse (crowned roof + sloped windshield/rear glass + A/B/C pillars)
  // 2×2 cambered roof for crisp nocturnal specular catch-light
  pushQ(-W_ROOF, yRoof, zRoofF, -W_ROOF, yRoof, zRoofMid, 0.0, yRoofCrown, zRoofF, 0.0, yRoofCrown + 0.01, zRoofMid, R_PAINT);
  pushQ(0.0, yRoofCrown, zRoofF, 0.0, yRoofCrown + 0.01, zRoofMid, W_ROOF, yRoof, zRoofF, W_ROOF, yRoof, zRoofMid, R_PAINT);
  pushQ(-W_ROOF, yRoof, zRoofMid, -W_ROOF, yRoof, zRoofR, 0.0, yRoofCrown + 0.01, zRoofMid, 0.0, yRoofCrown, zRoofR, R_PAINT);
  pushQ(0.0, yRoofCrown + 0.01, zRoofMid, 0.0, yRoofCrown, zRoofR, W_ROOF, yRoof, zRoofMid, W_ROOF, yRoof, zRoofR, R_PAINT);

  // Sloped windshield glass + painted A-pillars
  pushQ(W_BELT - 0.09, yCowl, zCowl, -(W_BELT - 0.09), yCowl, zCowl, W_ROOF - 0.06, yRoof, zRoofF, -(W_ROOF - 0.06), yRoof, zRoofF, R_GLASS);
  pushQ(-(W_BELT - 0.09), yCowl, zCowl, -W_BELT, yCowl, zCowl, -(W_ROOF - 0.06), yRoof, zRoofF, -W_ROOF, yRoof, zRoofF, R_PAINT);
  pushQ(W_BELT, yCowl, zCowl, W_BELT - 0.09, yCowl, zCowl, W_ROOF, yRoof, zRoofF, W_ROOF - 0.06, yRoof, zRoofF, R_PAINT);

  // Sloped rear window glass + painted C-pillars
  pushQ(-(W_BELT - 0.12), yDeck0, zRearGlass, W_BELT - 0.12, yDeck0, zRearGlass, -(W_ROOF - 0.08), yRoof, zRoofR, W_ROOF - 0.08, yRoof, zRoofR, R_GLASS);
  pushQ(-W_BELT, yDeck0, zRearGlass, -(W_BELT - 0.12), yDeck0, zRearGlass, -W_ROOF, yRoof, zRoofR, -(W_ROOF - 0.08), yRoof, zRoofR, R_PAINT);
  pushQ(W_BELT - 0.12, yDeck0, zRearGlass, W_BELT, yDeck0, zRearGlass, W_ROOF - 0.08, yRoof, zRoofR, W_ROOF, yRoof, zRoofR, R_PAINT);

  // Side greenhouse windows + dark B-pillar + painted C-pillar flank
  const zB0 = 0.15;
  const zB1 = 0.29;
  pushQ(-W_BELT, yCowl, zCowl + 0.07, -W_BELT, yCowl + 0.03, zB0, -W_ROOF, yRoof, zRoofF + 0.04, -W_ROOF, yRoof, zB0, R_GLASS);
  pushQ(-W_BELT, yCowl + 0.03, zB0, -W_BELT, yCowl + 0.04, zB1, -W_ROOF, yRoof, zB0, -W_ROOF, yRoof, zB1, R_TRIM);
  pushQ(-W_BELT, yCowl + 0.04, zB1, -W_BELT, yDeck0, zRearGlass - 0.14, -W_ROOF, yRoof, zB1, -W_ROOF, yRoof, zRoofR - 0.05, R_GLASS);
  pushQ(-W_BELT, yDeck0, zRearGlass - 0.14, -W_BELT, yDeck0, zRearGlass, -W_ROOF, yRoof, zRoofR - 0.05, -W_ROOF, yRoof, zRoofR, R_PAINT);

  pushQ(W_BELT, yCowl + 0.03, zB0, W_BELT, yCowl, zCowl + 0.07, W_ROOF, yRoof, zB0, W_ROOF, yRoof, zRoofF + 0.04, R_GLASS);
  pushQ(W_BELT, yCowl + 0.04, zB1, W_BELT, yCowl + 0.03, zB0, W_ROOF, yRoof, zB1, W_ROOF, yRoof, zB0, R_TRIM);
  pushQ(W_BELT, yDeck0, zRearGlass - 0.14, W_BELT, yCowl + 0.04, zB1, W_ROOF, yRoof, zRoofR - 0.05, W_ROOF, yRoof, zB1, R_GLASS);
  pushQ(W_BELT, yDeck0, zRearGlass, W_BELT, yDeck0, zRearGlass - 0.14, W_ROOF, yRoof, zRoofR, W_ROOF, yRoof, zRoofR - 0.05, R_PAINT);

  // 6. Wing Mirrors (painted cap + dark stalk) + 4 Flush Door Handles
  pushBox(-W_BELT - 0.15, -W_BELT - 0.02, yCowl + 0.03, yCowl + 0.12, -0.65, -0.53, R_PAINT, true);
  pushBox(-W_BELT - 0.04, -W_BELT + 0.02, yCowl + 0.01, yCowl + 0.07, -0.62, -0.56, R_TRIM, true);
  pushBox(W_BELT + 0.02, W_BELT + 0.15, yCowl + 0.03, yCowl + 0.12, -0.65, -0.53, R_PAINT, true);
  pushBox(W_BELT - 0.02, W_BELT + 0.04, yCowl + 0.01, yCowl + 0.07, -0.62, -0.56, R_TRIM, true);
  for (const hz of [-0.14, 0.56]) {
    pushBox(-W_SHLD - 0.018, -W_SHLD + 0.005, 0.72, 0.755, hz - 0.07, hz + 0.07, R_TRIM, true);
    pushBox(W_SHLD - 0.005, W_SHLD + 0.018, 0.72, 0.755, hz - 0.07, hz + 0.07, R_TRIM, true);
  }
  // Subtle roof drip rails & rear trunk lip spoiler (+30 tris -> crisp silhouette & 812 tris/car inside [720, 1050]!)
  pushBox(-W_ROOF + 0.02, -W_ROOF + 0.055, yRoof - 0.005, yRoof + 0.024, zRoofF + 0.04, zRoofR - 0.04, R_TRIM, true);
  pushBox(W_ROOF - 0.055, W_ROOF - 0.02, yRoof - 0.005, yRoof + 0.024, zRoofF + 0.04, zRoofR - 0.04, R_TRIM, true);
  pushBox(-0.78, 0.78, yDeck1 + 0.005, yDeck1 + 0.048, zTail - 0.14, zTail - 0.03, R_PAINT, true);

  // 7. 4 High-Detail 16-Segment Wheels (r = 0.30 m, EXACT y_min = 0.000 m, xOut = ±0.885 m clear outside body ±0.848 m)
  //    + Beveled Tire Shoulder + Radial UV-Mapped 5-Spoke Alloy Rim Disc + Inner Sidewall + 10-Segment Fender Arch Molding!
  const whSegs = 16;
  const whR = 0.30;
  const shldR = 0.278;
  const archInR = 0.314;
  const archOutR = 0.356;
  const archSegs = 10;
  const [wu0, wv0, wu1, wv1] = R_WHEEL;
  const wUm = 0.5 * (wu0 + wu1);
  const wVm = 0.5 * (wv0 + wv1);
  const wUr = 0.49 * (wu1 - wu0);
  const wVr = 0.49 * (wv1 - wv0);
  const [trU0, trV0, trU1, trV1] = R_TREAD;
  const trUm = 0.5 * (trU0 + trU1);
  const trVm = 0.5 * (trV0 + trV1);

  const pushTriUv = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    nx: number, ny: number, nz: number
  ) => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uv.push(au, av, bu, bv, cu, cv);
    idx.push(base, base + 1, base + 2);
  };

  for (const xSign of [-1, 1] as const) {
    const xIn = xSign * 0.675;
    const xShld = xSign * 0.868;
    const xOut = xSign * 0.885; // +37 mm clean outside xBody = ±0.848 m!
    const xArchIn = xSign * W;
    const xArchOut = xSign * 0.874;
    const xMinW = Math.min(xIn, xShld);
    const xMaxW = Math.max(xIn, xShld);
    const xMinA = Math.min(xArchIn, xArchOut);
    const xMaxA = Math.max(xArchIn, xArchOut);

    for (const zc of [-1.26, 1.26] as const) {
      // Phase starts at -PI/2 so k=0 lands EXACTLY at sin(-PI/2) = -1 -> y_min = 0.000 m!
      for (let k = 0; k < whSegs; k++) {
        const a0 = -Math.PI * 0.5 + (k / whSegs) * Math.PI * 2;
        const a1 = -Math.PI * 0.5 + ((k + 1) / whSegs) * Math.PI * 2;
        const s0 = Math.sin(a0), c0 = Math.cos(a0);
        const s1 = Math.sin(a1), c1 = Math.cos(a1);
        const y0 = whR + s0 * whR, z0 = zc + c0 * whR;
        const y1 = whR + s1 * whR, z1 = zc + c1 * whR;
        const sy0 = whR + s0 * shldR, sz0 = zc + c0 * shldR;
        const sy1 = whR + s1 * shldR, sz1 = zc + c1 * shldR;

        // Tire tread band (outward radial normal)
        pushQ(xMinW, y0, z0, xMaxW, y0, z0, xMinW, y1, z1, xMaxW, y1, z1, R_TREAD);

        // Beveled outer tire shoulder + radial alloy wheel face + solid inner tire backing
        const u0 = wUm + c0 * wUr, v0 = wVm + s0 * wVr;
        const u1 = wUm + c1 * wUr, v1 = wVm + s1 * wVr;
        if (xSign < 0) {
          pushQ(xShld, y0, z0, xShld, y1, z1, xOut, sy0, sz0, xOut, sy1, sz1, R_TREAD);
          pushTriUv(xOut, whR, zc, wUm, wVm, xOut, sy0, sz0, u0, v0, xOut, sy1, sz1, u1, v1, -1, 0, 0);
          pushTriUv(xIn, whR, zc, trUm, trVm, xIn, y1, z1, trU1, trV1, xIn, y0, z0, trU0, trV0, 1, 0, 0);
        } else {
          pushQ(xShld, y1, z1, xShld, y0, z0, xOut, sy1, sz1, xOut, sy0, sz0, R_TREAD);
          pushTriUv(xOut, whR, zc, wUm, wVm, xOut, sy1, sz1, u1, v1, xOut, sy0, sz0, u0, v0, 1, 0, 0);
          pushTriUv(xIn, whR, zc, trUm, trVm, xIn, y0, z0, trU0, trV0, xIn, y1, z1, trU1, trV1, -1, 0, 0);
        }
      }

      // Upper semicircular 10-segment dark fender arch molding
      for (let k = 0; k < archSegs; k++) {
        const a0 = (k / archSegs) * Math.PI;
        const a1 = ((k + 1) / archSegs) * Math.PI;
        const s0 = Math.sin(a0), c0 = Math.cos(a0);
        const s1 = Math.sin(a1), c1 = Math.cos(a1);
        const oy0 = whR + s0 * archOutR, oz0 = zc + c0 * archOutR;
        const oy1 = whR + s1 * archOutR, oz1 = zc + c1 * archOutR;
        const iy0 = whR + s0 * archInR, iz0 = zc + c0 * archInR;
        const iy1 = whR + s1 * archInR, iz1 = zc + c1 * archInR;

        pushQ(xMinA, oy0, oz0, xMaxA, oy0, oz0, xMinA, oy1, oz1, xMaxA, oy1, oz1, R_TRIM);
        if (xSign < 0) {
          pushQ(xArchOut, oy0, oz0, xArchOut, oy1, oz1, xArchOut, iy0, iz0, xArchOut, iy1, iz1, R_TRIM);
        } else {
          pushQ(xArchOut, oy1, oz1, xArchOut, oy0, oz0, xArchOut, iy1, iz1, xArchOut, iy0, iz0, R_TRIM);
        }
      }
    }
  }

  // S3-V7 Bloco D: Integrated flat Contact AO shadow plate under chassis (y = 0.014 m, +2 tris = 814 tris <= 860, yMin = 0.0000!)
  // Slightly wider/longer than floorpan (x ∈ [-0.94, +0.94], z ∈ [-2.24, +2.24]) -> anchors parked car on reflective asphalt (+0 DC!)
  pushQ(-0.94, 0.014, -2.24, -0.94, 0.014, 2.24, 0.94, 0.014, -2.24, 0.94, 0.014, 2.24, CAR_ATLAS_UV.CONTACT_AO);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * S3-O.2 Official Prefeitura do Rio Street Sign Atlas (512×256, 4 horizontal bands of 64 px, SRGBColorSpace):
 *   Band 0 (v ∈ [0.75, 1.00]): "AV. VIEIRA SOUTO"   / "IPANEMA · RJ"
 *   Band 1 (v ∈ [0.50, 0.75]): "R. GARCIA D'ÁVILA"  / "IPANEMA · RJ"
 *   Band 2 (v ∈ [0.25, 0.50]): "R. FARME DE AMOEDO" / "IPANEMA · RJ"
 *   Band 3 (v ∈ [0.00, 0.25]): "AV. DELFIM MOREIRA" / "LEBLON · RJ"
 */
function createOrlaStreetSignTextures(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  // S3-V4.2: High-clarity 1024x512 diffuse (4 bands x 128 px) + 512x256 differential emissiveMap (zero AgX washout!)
  const W = 1024;
  const H = 512;
  const bandH = 128;
  const EW = 512;
  const EH = 256;
  const eBandH = 64;
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(W, H);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(EW, EH);

  const drawRoundRect = (
    ctx: CanvasRenderingContext2D,
    x: number, y: number, w: number, h: number, r: number
  ) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  const signs: readonly { street: string; sub: string }[] = [
    { street: 'AV. VIEIRA SOUTO', sub: 'IPANEMA · CEP 22420-000' },
    { street: "R. GARCIA D'ÁVILA", sub: 'IPANEMA · CEP 22421-010' },
    { street: 'R. FARME DE AMOEDO', sub: 'IPANEMA · CEP 22420-020' },
    { street: 'AV. DELFIM MOREIRA', sub: 'LEBLON · CEP 22441-000' },
  ];

  for (let i = 0; i < signs.length; i++) {
    const y0 = i * bandH;
    // Deep official Rio navy gradient (#092a5e -> #051b3e) + subtle vignette
    const bgGrad = ctxD.createLinearGradient(0, y0, 0, y0 + bandH);
    bgGrad.addColorStop(0, '#092a5e');
    bgGrad.addColorStop(0.55, '#07224d');
    bgGrad.addColorStop(1, '#051b3e');
    ctxD.fillStyle = bgGrad;
    ctxD.fillRect(0, y0, W, bandH);

    // Crisp rounded white frame (lineWidth=6, margin=10, r=10)
    drawRoundRect(ctxD, 10, y0 + 10, W - 20, bandH - 20, 10);
    ctxD.strokeStyle = '#f4f7fb';
    ctxD.lineWidth = 6;
    ctxD.stroke();

    // 4 metallic corner micro-bolts
    const bolts: readonly [number, number][] = [
      [26, y0 + 24], [W - 26, y0 + 24],
      [26, y0 + bandH - 24], [W - 26, y0 + bandH - 24],
    ];
    for (const [bx, by] of bolts) {
      ctxD.fillStyle = '#031126';
      ctxD.beginPath();
      ctxD.arc(bx, by + 1, 5.5, 0, Math.PI * 2);
      ctxD.fill();
      ctxD.fillStyle = '#9aa8bc';
      ctxD.beginPath();
      ctxD.arc(bx, by, 4.2, 0, Math.PI * 2);
      ctxD.fill();
    }

    // Crisp divider rule
    ctxD.fillStyle = '#dce6f4';
    ctxD.fillRect(36, y0 + 84, W - 72, 3);

    // High-legibility condensed street title with crisp 2 px dark drop-shadow
    ctxD.save();
    ctxD.shadowColor = 'rgba(2, 10, 26, 0.78)';
    ctxD.shadowOffsetX = 0;
    ctxD.shadowOffsetY = 2;
    ctxD.shadowBlur = 2;
    ctxD.fillStyle = '#ffffff';
    ctxD.textAlign = 'center';
    ctxD.textBaseline = 'middle';
    ctxD.font = '800 54px "Arial Narrow", "Roboto Condensed", Arial, Helvetica, sans-serif';
    ctxD.fillText(signs[i].street, W * 0.5, y0 + 49, W - 96);
    ctxD.restore();

    ctxD.fillStyle = '#c8daf2';
    ctxD.textAlign = 'center';
    ctxD.textBaseline = 'middle';
    ctxD.font = '700 24px "Arial Narrow", Arial, Helvetica, sans-serif';
    ctxD.fillText(signs[i].sub, W * 0.5, y0 + 104, W - 96);

    // Differential emissiveMap (512x256): dark navy #040f24 field + controlled #8db5eb text/border (zero washout!)
    const ey0 = i * eBandH;
    ctxE.fillStyle = '#040f24';
    ctxE.fillRect(0, ey0, EW, eBandH);
    drawRoundRect(ctxE, 5, ey0 + 5, EW - 10, eBandH - 10, 5);
    ctxE.strokeStyle = '#7da4db';
    ctxE.lineWidth = 3;
    ctxE.stroke();
    ctxE.fillStyle = '#6c92c8';
    ctxE.fillRect(18, ey0 + 42, EW - 36, 1.5);
    ctxE.fillStyle = '#9cc2f2';
    ctxE.textAlign = 'center';
    ctxE.textBaseline = 'middle';
    ctxE.font = '800 27px "Arial Narrow", "Roboto Condensed", Arial, Helvetica, sans-serif';
    ctxE.fillText(signs[i].street, EW * 0.5, ey0 + 24.5, EW - 48);
    ctxE.fillStyle = '#7aa2d8';
    ctxE.font = '700 12px "Arial Narrow", Arial, Helvetica, sans-serif';
    ctxE.fillText(signs[i].sub, EW * 0.5, ey0 + 52, EW - 48);
  }

  const signAniso = Math.min(8, Math.max(1, aniso));
  const map = new THREE.CanvasTexture(cDiff);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = signAniso;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(cEm);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.generateMipmaps = true;
  emissiveMap.minFilter = THREE.LinearMipmapLinearFilter;
  emissiveMap.magFilter = THREE.LinearFilter;
  emissiveMap.anisotropy = signAniso;
  emissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

/**
 * S3-V3 Procedural 256×256 sunken Carioca CEDAE/Light cast-iron manhole cover textures (map + bumpMap + roughnessMap):
 *   - r ∈ [0.76, 1.00]: irregular darker asphalt repair patch (#171a1f) with smooth alpha feathering
 *   - r ∈ [0.64, 0.76]: deep sunken 3–4 cm step recess AO (#07080a) + opposite worn bevel rim (#3d424b)
 *   - r ∈ [0.00, 0.64]: cast-iron waffle/radial cover (#262a30, roughness 0.42 ridges / 0.85 grooves) + 2 opposite pry-bar slots
 */
function createOrlaManholeTextures(aniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 256;
  const cx = S * 0.5;
  const cy = S * 0.5;
  const R = S * 0.5;

  const { canvas: cMap, ctx: ctxM } = makeCanvas(S, S);
  const { canvas: cBump, ctx: ctxB } = makeCanvas(S, S);
  const { canvas: cRough, ctx: ctxR } = makeCanvas(S, S);

  ctxM.clearRect(0, 0, S, S);
  ctxB.fillStyle = '#b4b4b4';
  ctxB.fillRect(0, 0, S, S);
  ctxR.fillStyle = 'rgb(224,224,224)'; // ~0.88 rough asphalt default
  ctxR.fillRect(0, 0, S, S);

  // 1. Irregular darker asphalt patch (r ∈ [0.76, 1.00]) with soft radial alpha edge
  ctxM.save();
  ctxM.beginPath();
  const patchPts = 36;
  for (let i = 0; i <= patchPts; i++) {
    const a = (i / patchPts) * Math.PI * 2;
    const jitter = 0.91 + 0.055 * Math.sin(a * 5.0 + 0.7) + 0.03 * Math.cos(a * 11.0 - 1.2);
    const px = cx + Math.cos(a) * R * jitter;
    const py = cy + Math.sin(a) * R * jitter;
    if (i === 0) ctxM.moveTo(px, py);
    else ctxM.lineTo(px, py);
  }
  ctxM.closePath();
  const patchGrad = ctxM.createRadialGradient(cx, cy, R * 0.62, cx, cy, R * 0.98);
  patchGrad.addColorStop(0.0, 'rgba(23, 26, 31, 0.98)');
  patchGrad.addColorStop(0.55, 'rgba(23, 26, 31, 0.90)');
  patchGrad.addColorStop(0.82, 'rgba(23, 26, 31, 0.42)');
  patchGrad.addColorStop(1.0, 'rgba(23, 26, 31, 0.0)');
  ctxM.fillStyle = patchGrad;
  ctxM.fill();
  ctxM.restore();

  // Subtle asphalt aggregate noise on outer patch
  for (let i = 0; i < 420; i++) {
    const ang = hash01(i * 1.37) * Math.PI * 2;
    const rad = R * (0.74 + hash01(i * 2.91 + 7.1) * 0.21);
    const gx = cx + Math.cos(ang) * rad;
    const gy = cy + Math.sin(ang) * rad;
    const v = Math.floor(18 + hash01(i * 4.13) * 26);
    ctxM.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
    ctxM.fillRect(gx, gy, 2, 2);
  }

  // 2. Sunken step ring (r ∈ [0.64, 0.76]): deep AO shadow half + worn bevel edge opposite
  const rStepOut = R * 0.76;
  const rCover = R * 0.64;

  // Base dark recess
  ctxM.beginPath();
  ctxM.arc(cx, cy, rStepOut, 0, Math.PI * 2);
  ctxM.fillStyle = '#0e1014';
  ctxM.fill();

  // Deep AO shadow crescent (upper-left half against light)
  ctxM.save();
  ctxM.beginPath();
  ctxM.arc(cx, cy, rStepOut, Math.PI * 0.72, Math.PI * 1.88);
  ctxM.lineWidth = R * 0.13;
  ctxM.strokeStyle = '#07080a';
  ctxM.stroke();
  // Worn lighter asphalt/iron bevel rim on opposite lip
  ctxM.beginPath();
  ctxM.arc(cx, cy, rStepOut - 1.5, -Math.PI * 0.14, Math.PI * 0.74);
  ctxM.lineWidth = 4.5;
  ctxM.strokeStyle = '#3d424b';
  ctxM.stroke();
  ctxM.restore();

  // Bump depression for sunken step ring
  ctxB.beginPath();
  ctxB.arc(cx, cy, rStepOut, 0, Math.PI * 2);
  ctxB.fillStyle = '#141414';
  ctxB.fill();

  // 3. Cast-iron CEDAE/Light lid (r ∈ [0.0, 0.64])
  ctxM.save();
  ctxM.beginPath();
  ctxM.arc(cx, cy, rCover, 0, Math.PI * 2);
  ctxM.fillStyle = '#262a30';
  ctxM.fill();
  ctxM.clip();

  ctxB.save();
  ctxB.beginPath();
  ctxB.arc(cx, cy, rCover, 0, Math.PI * 2);
  ctxB.fillStyle = '#484848';
  ctxB.fill();
  ctxB.clip();

  ctxR.save();
  ctxR.beginPath();
  ctxR.arc(cx, cy, rCover, 0, Math.PI * 2);
  ctxR.fillStyle = 'rgb(217,217,217)'; // 0.85 roughness in grooves
  ctxR.fill();
  ctxR.clip();

  // Waffle / checkerboard cast-iron tread ridges (roughness 0.42 = rgb 107 on raised ridges)
  const cell = 12;
  for (let y = cy - rCover; y < cy + rCover; y += cell) {
    for (let x = cx - rCover; x < cx + rCover; x += cell) {
      ctxM.fillStyle = '#343a43';
      ctxM.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      ctxM.fillStyle = '#16191f';
      ctxM.fillRect(x, y, cell, 2);
      ctxM.fillRect(x, y, 2, cell);

      ctxB.fillStyle = '#a2a2a2';
      ctxB.fillRect(x + 2, y + 2, cell - 4, cell - 4);

      ctxR.fillStyle = 'rgb(107,107,107)'; // 0.42 roughness on worn metal crests
      ctxR.fillRect(x + 2, y + 2, cell - 4, cell - 4);
    }
  }

  // Concentric cast-iron structural ribs & central medallion
  for (const frac of [0.61, 0.42, 0.21]) {
    ctxM.beginPath();
    ctxM.arc(cx, cy, R * frac, 0, Math.PI * 2);
    ctxM.lineWidth = frac > 0.5 ? 5 : 3.5;
    ctxM.strokeStyle = '#3c424c';
    ctxM.stroke();

    ctxB.beginPath();
    ctxB.arc(cx, cy, R * frac, 0, Math.PI * 2);
    ctxB.lineWidth = frac > 0.5 ? 5 : 3.5;
    ctxB.strokeStyle = '#c4c4c4';
    ctxB.stroke();

    ctxR.beginPath();
    ctxR.arc(cx, cy, R * frac, 0, Math.PI * 2);
    ctxR.lineWidth = frac > 0.5 ? 5 : 3.5;
    ctxR.strokeStyle = 'rgb(107,107,107)';
    ctxR.stroke();
  }

  // 8 radial ribs
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x0 = cx + Math.cos(a) * R * 0.21;
    const y0 = cy + Math.sin(a) * R * 0.21;
    const x1 = cx + Math.cos(a) * R * 0.61;
    const y1 = cy + Math.sin(a) * R * 0.61;
    ctxM.beginPath(); ctxM.moveTo(x0, y0); ctxM.lineTo(x1, y1);
    ctxM.lineWidth = 3; ctxM.strokeStyle = '#383e48'; ctxM.stroke();
    ctxB.beginPath(); ctxB.moveTo(x0, y0); ctxB.lineTo(x1, y1);
    ctxB.lineWidth = 3; ctxB.strokeStyle = '#bcbcbc'; ctxB.stroke();
  }

  // 2 opposite pry-bar keyholes
  for (const sign of [-1, 1]) {
    const hx = cx + sign * R * 0.49 - 6;
    const hy = cy - 3.5;
    ctxM.fillStyle = '#060709';
    ctxM.fillRect(hx, hy, 12, 7);
    ctxB.fillStyle = '#080808';
    ctxB.fillRect(hx, hy, 12, 7);
    ctxR.fillStyle = 'rgb(240,240,240)';
    ctxR.fillRect(hx, hy, 12, 7);
  }

  ctxM.restore();
  ctxB.restore();
  ctxR.restore();

  const anisoClamped = Math.min(4, Math.max(1, aniso));
  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = anisoClamped;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = anisoClamped;
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = anisoClamped;
  roughnessMap.needsUpdate = true;

  return { map, bumpMap, roughnessMap };
}

/**
 * S3-O.2 Double-Sided Corner Street Sign Geometry (0.98 × 0.38 × 0.04 m, exact 12 tris, FrontSide CCW, Uint16Array):
 * Positioned in pole local space at (-0.50, 3.35, 0.09). Base UVs sample bottom band v ∈ [0.008, 0.242];
 * per-instance InstancedBufferAttribute aSignVOffset ∈ {0.0, 0.25, 0.50, 0.75} selects all 4 Carioca street names!
 */
function createOrlaStreetSignGeomUint16(): THREE.BufferGeometry {
  const cx = -0.50;
  const cy = 3.35;
  const cz = 0.09;
  const hx = 0.49;
  const hy = 0.19;
  const hz = 0.02;
  const x0 = cx - hx, x1 = cx + hx;
  const y0 = cy - hy, y1 = cy + hy;
  const z0 = cz - hz, z1 = cz + hz;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const pushQ = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cxQ: number, cyQ: number, czQ: number, cu: number, cv: number,
    dx: number, dy: number, dz: number, du: number, dv: number,
    nx: number, ny: number, nz: number
  ) => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cxQ, cyQ, czQ, dx, dy, dz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uv.push(au, av, bu, bv, cu, cv, du, dv);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  const vLo = 0.008;
  const vHi = 0.242;
  const vEdge = 0.004;
  // Front face (+Z normal, readable left->right): (x0,y0)->(x1,y0) x (x0,y1) = +Z
  pushQ(x0, y0, z1, 0.006, vLo, x1, y0, z1, 0.994, vLo, x0, y1, z1, 0.006, vHi, x1, y1, z1, 0.994, vHi, 0, 0, 1);
  // Back face (-Z normal, readable left->right from behind): (x1,y0)->(x0,y0) x (x1,y1) = -Z
  pushQ(x1, y0, z0, 0.006, vLo, x0, y0, z0, 0.994, vLo, x1, y1, z0, 0.006, vHi, x0, y1, z0, 0.994, vHi, 0, 0, -1);
  // 4 thin metallic edge faces (sample dark navy margin UV)
  pushQ(x0, y1, z1, 0.004, vEdge, x1, y1, z1, 0.004, vEdge, x0, y1, z0, 0.004, vEdge, x1, y1, z0, 0.004, vEdge, 0, 1, 0);
  pushQ(x0, y0, z0, 0.004, vEdge, x1, y0, z0, 0.004, vEdge, x0, y0, z1, 0.004, vEdge, x1, y0, z1, 0.004, vEdge, 0, -1, 0);
  pushQ(x0, y0, z0, 0.004, vEdge, x0, y0, z1, 0.004, vEdge, x0, y1, z0, 0.004, vEdge, x0, y1, z1, 0.004, vEdge, -1, 0, 0);
  pushQ(x1, y0, z1, 0.004, vEdge, x1, y0, z0, 0.004, vEdge, x1, y1, z1, 0.004, vEdge, x1, y1, z0, 0.004, vEdge, 1, 0, 0);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * S3-V4 Unified 512x512 Luminoso Carioca Signage Atlas (1 CanvasTexture for rioOrlaIconicSignage):
 * - Top half (v ∈ [0.5, 1.0], canvas y 0..256): 5 official Prefeitura Posto cells (102x256 px) "8".."12"
 * - Bottom-left (u ∈ [0.0, 0.5], v ∈ [0.0, 0.5], canvas y 256..512): 2 Digital Clock / MUPI cells (128x256 px)
 * - Bottom-right (u ∈ [0.5, 1.0], v ∈ [0.0, 0.5], canvas y 256..512): 2 Green Overhead Highway Signs (256x128 px)
 */
function createOrlaIconicSignageTexture(aniso: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  // S3-V4.2: 1024x1024 crisp diffuse + 512x512 differential emissiveMap (MUPIs shine bright, Postos & Green Signs stay crisp!)
  const { canvas: cDiff, ctx: ctxD } = makeCanvas(1024, 1024);
  const { canvas: cEm, ctx: ctxE } = makeCanvas(512, 512);

  const drawRoundRect = (
    ctx: CanvasRenderingContext2D,
    x: number, y: number, w: number, h: number, r: number
  ) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  // Polygonal highway arrows (thick crisp vector paths, never skinny Unicode glyphs)
  const drawUpArrow = (ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 18 * s);
    ctx.lineTo(cx + 15 * s, cy - 1 * s);
    ctx.lineTo(cx + 6 * s, cy - 1 * s);
    ctx.lineTo(cx + 6 * s, cy + 18 * s);
    ctx.lineTo(cx - 6 * s, cy + 18 * s);
    ctx.lineTo(cx - 6 * s, cy - 1 * s);
    ctx.lineTo(cx - 15 * s, cy - 1 * s);
    ctx.closePath();
    ctx.fill();
  };

  const drawLeftArrow = (ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(cx - 18 * s, cy);
    ctx.lineTo(cx - 1 * s, cy - 15 * s);
    ctx.lineTo(cx - 1 * s, cy - 6 * s);
    ctx.lineTo(cx + 18 * s, cy - 6 * s);
    ctx.lineTo(cx + 18 * s, cy + 6 * s);
    ctx.lineTo(cx - 1 * s, cy + 6 * s);
    ctx.lineTo(cx - 1 * s, cy + 15 * s);
    ctx.closePath();
    ctx.fill();
  };

  const renderAtlas = (ctx: CanvasRenderingContext2D, scale: number, isEmissive: boolean) => {
    ctx.save();
    ctx.scale(scale, scale);

    ctx.fillStyle = isEmissive ? '#080c12' : '#161e2a';
    ctx.fillRect(0, 0, 1024, 1024);

    // 1) Top half (y ∈ [0..512], v ∈ [0.5..1.0]): 5 Official Prefeitura Postos 8–12 (each 204x512)
    const postoNums = ['8', '9', '10', '11', '12'];
    for (let i = 0; i < 5; i++) {
      const x0 = i * 204;
      // Calibrated concrete-white #ced4dc in diffuse; controlled #4a5058 in emissiveMap (zero AgX washout!)
      ctx.fillStyle = isEmissive ? '#4a5058' : '#ced4dc';
      ctx.fillRect(x0, 0, 204, 512);

      // Left vertical navy Prefeitura strip (#07285e diffuse / #081224 emissive)
      ctx.fillStyle = isEmissive ? '#081224' : '#07285e';
      ctx.fillRect(x0 + 4, 4, 42, 504);

      // Subtle outer concrete frame
      ctx.strokeStyle = isEmissive ? '#2e343e' : '#9aa6b4';
      ctx.lineWidth = 4;
      ctx.strokeRect(x0 + 4, 4, 196, 504);

      // Vertical "PREFEITURA" text inside left navy bar
      ctx.save();
      ctx.translate(x0 + 25, 256);
      ctx.rotate(-Math.PI * 0.5);
      ctx.fillStyle = isEmissive ? '#4d6584' : '#e6edf7';
      ctx.font = '800 26px "Arial Narrow", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PREFEITURA', 0, 0);
      ctx.restore();

      // Header "POSTO"
      ctx.fillStyle = isEmissive ? '#0c1a32' : '#184078';
      ctx.font = '800 28px "Arial Narrow", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('POSTO', x0 + 125, 76);

      // Giant heavy bold navy number (#052052 diffuse / #081224 emissive -> extreme night contrast!)
      ctx.fillStyle = isEmissive ? '#081224' : '#052052';
      ctx.font = postoNums[i].length > 1
        ? '900 142px "Arial Black", Impact, Arial, sans-serif'
        : '900 185px "Arial Black", Impact, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(postoNums[i], x0 + 125, 248);

      // Fine horizontal divider + "ORLA RIO" + official wave footer
      ctx.fillStyle = isEmissive ? '#182438' : '#07285e';
      ctx.fillRect(x0 + 62, 378, 126, 4);

      ctx.fillStyle = isEmissive ? '#122038' : '#1a4278';
      ctx.font = '800 22px "Arial Narrow", Arial, sans-serif';
      ctx.fillText('ORLA RIO', x0 + 125, 412);

      ctx.fillStyle = isEmissive ? '#0f2744' : '#1d6fb8';
      ctx.fillRect(x0 + 46, 452, 152, 14);
      ctx.fillStyle = isEmissive ? '#081224' : '#07285e';
      ctx.fillRect(x0 + 46, 470, 152, 26);
    }

    // 2) Bottom-left (x ∈ [0..512], y ∈ [512..1024]): 2 Digital Clock / MUPI cells (each 256x512)
    const mupiConfigs: readonly {
      timeStr: string;
      ledCol: string;
      gradA: string;
      gradB: string;
      accent: string;
      waveCol: string;
      title: string;
      sub: string;
    }[] = [
      {
        timeStr: '23:42 · 26°C',
        ledCol: isEmissive ? '#ffd27d' : '#ffc960',
        gradA: isEmissive ? '#0a334d' : '#08273c',
        gradB: '#040e1a',
        accent: isEmissive ? '#34e6d4' : '#22c7b8',
        waveCol: isEmissive ? '#ffd166' : '#f2c864',
        title: 'RIO',
        sub: 'ZONA SUL · ORLA',
      },
      {
        timeStr: '23:43 · 25°C',
        ledCol: isEmissive ? '#7ef0ff' : '#64e8ff',
        gradA: isEmissive ? '#142d4c' : '#0f223a',
        gradB: '#050d1a',
        accent: isEmissive ? '#ffca5c' : '#f2b84b',
        waveCol: isEmissive ? '#45e6d4' : '#32d4c2',
        title: 'ORLA',
        sub: 'IPANEMA · LEBLON',
      },
    ];
    for (let m = 0; m < 2; m++) {
      const cfg = mupiConfigs[m];
      const mx = m * 256;
      const my = 512;

      // Graphite internal bezel
      ctx.fillStyle = isEmissive ? '#0a0e14' : '#121820';
      ctx.fillRect(mx, my, 256, 512);

      // Pure-black LED digital clock header (#06090e)
      ctx.fillStyle = '#06090e';
      ctx.fillRect(mx + 12, my + 16, 232, 72);
      ctx.strokeStyle = isEmissive ? '#3a4a60' : '#2f3c4e';
      ctx.lineWidth = 4;
      ctx.strokeRect(mx + 12, my + 16, 232, 72);

      // Heavy tabular LED clock + temperature digits
      ctx.fillStyle = cfg.ledCol;
      ctx.font = '900 30px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.timeStr, mx + 128, my + 53);

      // High-contrast nocturnal Carioca poster area (glows vividly in emissiveMap!)
      const pGrad = ctx.createLinearGradient(mx, my + 102, mx, my + 494);
      pGrad.addColorStop(0, cfg.gradA);
      pGrad.addColorStop(1, cfg.gradB);
      ctx.fillStyle = pGrad;
      ctx.fillRect(mx + 16, my + 102, 224, 392);

      // Crisp moon/sun disc + Dois Irmãos twin-peak silhouette
      ctx.fillStyle = cfg.accent;
      ctx.beginPath();
      ctx.arc(mx + 128, my + 244, 66, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#061120';
      ctx.beginPath();
      ctx.moveTo(mx + 16, my + 310);
      ctx.lineTo(mx + 84, my + 236);
      ctx.lineTo(mx + 116, my + 276);
      ctx.lineTo(mx + 158, my + 218);
      ctx.lineTo(mx + 208, my + 286);
      ctx.lineTo(mx + 240, my + 306);
      ctx.lineTo(mx + 240, my + 494);
      ctx.lineTo(mx + 16, my + 494);
      ctx.closePath();
      ctx.fill();

      // Clean Carioca golden/turquoise ocean waves
      ctx.strokeStyle = cfg.waveCol;
      ctx.lineWidth = 6;
      for (let w = 0; w < 3; w++) {
        const wy = my + 356 + w * 28;
        ctx.beginPath();
        ctx.moveTo(mx + 30, wy);
        ctx.bezierCurveTo(mx + 86, wy - 16, mx + 170, wy + 16, mx + 226, wy);
        ctx.stroke();
      }

      ctx.fillStyle = isEmissive ? '#ffffff' : '#f4f8fc';
      ctx.font = '900 48px "Arial Black", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.title, mx + 128, my + 162);

      ctx.fillStyle = isEmissive ? '#dce8f8' : '#c8d8ec';
      ctx.font = '800 20px "Arial Narrow", Arial, sans-serif';
      ctx.fillText(cfg.sub, mx + 128, my + 462);
    }

    // 3) Bottom-right (x ∈ [512..1024], y ∈ [512..1024]): 2 Official Green Overhead Highway Signs (512x256 each)
    const greenSigns: readonly { line1: string; line2: string; y0: number; leftArrow: boolean }[] = [
      { line1: 'LAGOA · COPACABANA', line2: 'AV. VIEIRA SOUTO', y0: 512, leftArrow: true },
      { line1: 'LEBLON · SÃO CONRADO', line2: 'AV. DELFIM MOREIRA', y0: 768, leftArrow: false },
    ];
    for (let g = 0; g < greenSigns.length; g++) {
      const gs = greenSigns[g];
      // Official dark highway green #064d29 in diffuse; restrained #0a2617 in emissiveMap
      ctx.fillStyle = isEmissive ? '#0a2617' : '#064d29';
      ctx.fillRect(512, gs.y0, 512, 256);

      // Crisp 8 px rounded white highway border (#f4f7f5 diffuse / #a6b8ae retroreflective emissive)
      const strokeFg = isEmissive ? '#a6b8ae' : '#f4f7f5';
      drawRoundRect(ctx, 526, gs.y0 + 14, 484, 228, 14);
      ctx.strokeStyle = strokeFg;
      ctx.lineWidth = 8;
      ctx.stroke();

      // Divider rule
      ctx.fillStyle = isEmissive ? '#7c9085' : '#cce0d4';
      ctx.fillRect(548, gs.y0 + 150, 440, 4);

      // Thick clean polygonal arrows
      if (gs.leftArrow) {
        drawLeftArrow(ctx, 566, gs.y0 + 88, 1.15, strokeFg);
      }
      drawUpArrow(ctx, 970, gs.y0 + 88, 1.15, strokeFg);

      // Heavy condensed highway typography
      ctx.fillStyle = strokeFg;
      ctx.font = '800 42px "Arial Narrow", "Roboto Condensed", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gs.line1, gs.leftArrow ? 768 : 750, gs.y0 + 90, 355);

      ctx.fillStyle = isEmissive ? '#8fa499' : '#d8ece0';
      ctx.font = '700 30px "Arial Narrow", Arial, sans-serif';
      ctx.fillText(gs.line2, 768, gs.y0 + 196, 430);
    }

    ctx.restore();
  };

  renderAtlas(ctxD, 1.0, false);
  renderAtlas(ctxE, 0.5, true);

  const signAniso = Math.min(8, Math.max(1, aniso));
  const map = new THREE.CanvasTexture(cDiff);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = true;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = signAniso;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(cEm);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.flipY = true;
  emissiveMap.generateMipmaps = true;
  emissiveMap.minFilter = THREE.LinearMipmapLinearFilter;
  emissiveMap.magFilter = THREE.LinearFilter;
  emissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.anisotropy = signAniso;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

/**
 * S3-V4 Unit thin double-sided signage panel (1.0 x 1.0 x 0.06 m, 12 tris, Uint16Array).
 * Both +Z and -Z faces read cleanly left-to-right with base UVs in [0, 1]; per-instance
 * InstancedBufferAttribute vec4 aAtlasRect = (u0, v0, du, dv) maps each instance to its cell!
 */
function createOrlaIconicSignageGeomUint16(): THREE.BufferGeometry {
  const hx = 0.5, hy = 0.5, hz = 0.03;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const pushQ = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cxQ: number, cyQ: number, czQ: number, cu: number, cv: number,
    dx: number, dy: number, dz: number, du: number, dv: number,
    nx: number, ny: number, nz: number
  ) => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cxQ, cyQ, czQ, dx, dy, dz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uv.push(au, av, bu, bv, cu, cv, du, dv);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  // Front face (+Z normal)
  pushQ(-hx, -hy, hz, 0, 0, hx, -hy, hz, 1, 0, -hx, hy, hz, 0, 1, hx, hy, hz, 1, 1, 0, 0, 1);
  // Back face (-Z normal, readable left->right)
  pushQ(hx, -hy, -hz, 0, 0, -hx, -hy, -hz, 1, 0, hx, hy, -hz, 0, 1, -hx, hy, -hz, 1, 1, 0, 0, -1);
  // 4 slim edge faces (sample cell border corner UV 0.01, 0.01)
  pushQ(-hx, hy, hz, 0.01, 0.01, hx, hy, hz, 0.01, 0.01, -hx, hy, -hz, 0.01, 0.01, hx, hy, -hz, 0.01, 0.01, 0, 1, 0);
  pushQ(-hx, -hy, -hz, 0.01, 0.01, hx, -hy, -hz, 0.01, 0.01, -hx, -hy, hz, 0.01, 0.01, hx, -hy, hz, 0.01, 0.01, 0, -1, 0);
  pushQ(-hx, -hy, -hz, 0.01, 0.01, -hx, -hy, hz, 0.01, 0.01, -hx, hy, -hz, 0.01, 0.01, -hx, hy, hz, 0.01, 0.01, -1, 0, 0);
  pushQ(hx, -hy, hz, 0.01, 0.01, hx, -hy, -hz, 0.01, 0.01, hx, hy, hz, 0.01, 0.01, hx, hy, -hz, 0.01, 0.01, 1, 0, 0);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * S2-A.8 High-Visibility Reflective Orange Traffic Cone Prototype (h = 0.85 m, base r = 0.24 m,
 * bright reflective white center stripe #f5f8fc, Uint16Array, FrontSide CCW):
 * Grounded at exact y = 0.000 m, baked directly into opaque rioOrlaCityBlocks (0 extra draw calls!).
 */
function makeTrafficConeGeomUint16(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = remapGeomUvRect(new THREE.BoxGeometry(0.52, 0.06, 0.52), ORLA_TRIM_UV.NEUTRAL_CONCRETE);
  base.translate(0, 0.03, 0);
  parts.push(paintGeomSolidColor(base, 0x1e2228));

  const lower = buildContinuousTubeUint16(
    [
      { cx: 0, cy: 0.06, cz: 0, r: 0.24, colorHex: 0xe85d1a },
      { cx: 0, cy: 0.42, cz: 0, r: 0.145, colorHex: 0xe85d1a },
    ],
    6
  );
  const band = buildContinuousTubeUint16(
    [
      { cx: 0, cy: 0.42, cz: 0, r: 0.145, colorHex: 0xf5f8fc },
      { cx: 0, cy: 0.60, cz: 0, r: 0.098, colorHex: 0xf5f8fc },
    ],
    6
  );
  const tip = buildContinuousTubeUint16(
    [
      { cx: 0, cy: 0.60, cz: 0, r: 0.098, colorHex: 0xe85d1a },
      { cx: 0, cy: 0.85, cz: 0, r: 0.032, colorHex: 0xe85d1a },
    ],
    6
  );
  parts.push(lower, band, tip);
  return mergeSimpleGeometriesUint16(parts);
}

function createCetRioSignsAtlasTexture(
  specs: readonly { line1: string; line2: string; isWarning: boolean }[],
  aniso: number
): THREE.CanvasTexture {
  const w = 1024;
  const rowH = 256;
  const h = rowH * specs.length;
  const { canvas, ctx } = makeCanvas(w, h);
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const yOff = i * rowH;
    ctx.save();
    ctx.translate(0, yOff);
    ctx.fillStyle = '#0b6639';
    ctx.fillRect(0, 0, w, rowH);

    const grad = ctx.createLinearGradient(0, 0, 0, rowH);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.0)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, rowH);

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(16, 16, w - 32, rowH - 32, 16);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (sp.line2.length > 0) {
      ctx.fillStyle = '#ffffff';
      ctx.font = sp.isWarning ? '800 54px Inter, Arial, sans-serif' : '800 50px Inter, Arial, sans-serif';
      ctx.fillText(sp.line1, w * 0.5, 98);

      ctx.fillStyle = sp.isWarning ? '#fde68a' : '#d9f2e4';
      ctx.font = '700 32px Inter, Arial, sans-serif';
      ctx.fillText(sp.line2, w * 0.5, 178);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 54px Inter, Arial, sans-serif';
      ctx.fillText(sp.line1, w * 0.5, rowH * 0.52);
    }
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(2, Math.max(1, aniso));
  tex.needsUpdate = true;
  return tex;
}

function createBannerTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  aniso: number
): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = '#0d1524';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 256, 7);
  ctx.fillRect(0, 57, 256, 7);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 32);
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(subtitle, 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * S2-A.11d: 128x128 SRGBColorSpace radar speed-limit sign texture (aniso: 1, crisp 60 km/h regulation plate).
 */
function createOrlaRadarSignTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size, size);
  // Top-left UV patch (u < 0.25, v > 0.75 -> canvasY < 32, canvasX < 32): dark metallic pole/frame slate
  ctx.fillStyle = '#2c333d';
  ctx.fillRect(0, 0, size, size);

  // White regulatory speed limit signboard occupying u ∈ [0.22, 0.96], v ∈ [0.06, 0.94] -> canvasX [28..122], canvasY [8..120]
  ctx.fillStyle = '#eef1f5';
  ctx.fillRect(30, 8, 90, 112);
  ctx.strokeStyle = '#1d232b';
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 10, 86, 108);

  // Red circular border for 60 km/h limit
  const cx = 75;
  const cy = 50;
  ctx.beginPath();
  ctx.arc(cx, cy, 31, 0, Math.PI * 2);
  ctx.fillStyle = '#f6f8fa';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#cc2424';
  ctx.stroke();

  ctx.fillStyle = '#12161c';
  ctx.font = 'bold 31px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('60', cx, cy - 2);
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('km/h', cx, cy + 19);

  // Footer band: FISCALIZAÇÃO
  ctx.fillStyle = '#1a2028';
  ctx.fillRect(34, 91, 82, 23);
  ctx.fillStyle = '#f0c446';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('RADAR', cx, 103);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * S2-A.11d: Compact speed enforcement radar totem (Uint16Array, FrontSide CCW, 36 tris):
 * Vertical pole + camera head + crisp 60 km/h regulatory plate facing oncoming +T traffic (-Z local face).
 */
function createOrlaRadarTotemGeomUint16(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushQuadUV = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    dx: number, dy: number, dz: number, du: number, dv: number
  ) => {
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const len = Math.max(1e-9, Math.hypot(nx, ny, nz));
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    norm.push(
      nx / len, ny / len, nz / len,
      nx / len, ny / len, nz / len,
      nx / len, ny / len, nz / len,
      nx / len, ny / len, nz / len
    );
    uv.push(au, av, bu, bv, cu, cv, du, dv);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const addSlateBox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const u0 = 0.04;
    const v0 = 0.80;
    const u1 = 0.16;
    const v1 = 0.94;
    pushQuadUV(x0, y1, z0, u0, v0, x0, y1, z1, u0, v1, x1, y1, z0, u1, v0, x1, y1, z1, u1, v1); // +Y
    pushQuadUV(x0, y0, z1, u0, v0, x1, y0, z1, u1, v0, x0, y1, z1, u0, v1, x1, y1, z1, u1, v1); // +Z
    pushQuadUV(x1, y0, z0, u0, v0, x0, y0, z0, u1, v0, x1, y1, z0, u0, v1, x0, y1, z0, u1, v1); // -Z
    pushQuadUV(x1, y0, z1, u0, v0, x1, y0, z0, u1, v0, x1, y1, z1, u0, v1, x1, y1, z0, u1, v1); // +X
    pushQuadUV(x0, y0, z0, u0, v0, x0, y0, z1, u1, v0, x0, y1, z0, u0, v1, x0, y1, z1, u1, v1); // -X
  };

  // Pole + sensor box at top
  addSlateBox(-0.08, 0.08, 0.0, 4.35, -0.08, 0.08);
  addSlateBox(-0.20, 0.20, 4.05, 4.45, -0.24, 0.20);
  // Signboard frame
  addSlateBox(-0.48, 0.48, 2.52, 3.66, -0.04, 0.12);
  // Front (-Z) crisp 60 km/h sign plate facing oncoming +T traffic (actually under yaw=headingYawFromFrame, local +Z faces -T, wait: let's map BOTH front & back sign faces so it reads clearly!)
  // Wait: local +Z faces oncoming +T drivers (moving from -S -> +S)! Let's put sign faces on BOTH +Z and -Z? Only +Z is visible to approaching +T traffic (facing -T). Let's put the main sign face on +Z AND -Z!
  pushQuadUV(
    -0.46, 2.54, 0.125, 0.24, 0.06,
    0.46, 2.54, 0.125, 0.94, 0.06,
    -0.46, 3.64, 0.125, 0.24, 0.94,
    0.46, 3.64, 0.125, 0.94, 0.94
  );
  pushQuadUV(
    0.46, 2.54, -0.045, 0.24, 0.06,
    -0.46, 2.54, -0.045, 0.94, 0.06,
    0.46, 3.64, -0.045, 0.24, 0.94,
    -0.46, 3.64, -0.045, 0.94, 0.94
  );

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// ============================================================================
// GEOMETRY HELPERS (100% UINT16ARRAY, FRONTSIDE CCW, ZERO ALLOC IN RENDER)
// ============================================================================

function buildStripIndicesUint16(rings: number, cols: number): Uint16Array {
  const segs = rings - 1;
  const idx = new Uint16Array(segs * (cols - 1) * 6);
  let p = 0;
  for (let i = 0; i < segs; i++) {
    const r0 = i * cols;
    const r1 = r0 + cols;
    for (let k = 0; k < cols - 1; k++) {
      const a0 = r0 + k;
      const b0 = a0 + 1;
      const a1 = r1 + k;
      const b1 = a1 + 1;
      // FrontSide CCW upward: (a0, b0, a1) & (b0, b1, a1) => R × T = +Y
      idx[p++] = a0;
      idx[p++] = b0;
      idx[p++] = a1;
      idx[p++] = b0;
      idx[p++] = b1;
      idx[p++] = a1;
    }
  }
  return idx;
}

function writeFrameVertex(
  pos: Float32Array,
  norm: Float32Array,
  vIdx: number,
  f: RioSplineFrame,
  lat: number,
  yOff: number,
  nx: number,
  ny: number,
  nz: number
): void {
  const p = vIdx * 3;
  pos[p] = f.posX + f.rightX * lat + f.upX * yOff;
  pos[p + 1] = f.posY + f.rightY * lat + f.upY * yOff;
  pos[p + 2] = f.posZ + f.rightZ * lat + f.upZ * yOff;
  norm[p] = nx;
  norm[p + 1] = ny;
  norm[p + 2] = nz;
}

function mergeSimpleGeometriesUint16(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  let hasUv = true;
  let hasColor = true;
  let hasAnimTag = false;
  for (let i = 0; i < geoms.length; i++) {
    const g = geoms[i];
    const p = g.getAttribute('position');
    if (!p) continue;
    totalVerts += p.count;
    if (!g.getAttribute('uv')) hasUv = false;
    if (!g.getAttribute('color')) hasColor = false;
    if (g.getAttribute('aAnimTag')) hasAnimTag = true;
    const ix = g.getIndex();
    totalIdx += ix ? ix.count : p.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = hasUv ? new Float32Array(totalVerts * 2) : null;
  const col = hasColor ? new Float32Array(totalVerts * 3) : null;
  const animTag = hasAnimTag ? new Float32Array(totalVerts * 2) : null;
  const idx = new Uint16Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (let i = 0; i < geoms.length; i++) {
    const g = geoms[i];
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u = hasUv ? g.getAttribute('uv') : null;
    const c = hasColor ? g.getAttribute('color') : null;
    const a = animTag ? g.getAttribute('aAnimTag') : null;
    const count = p.count;

    for (let k = 0; k < count; k++) {
      const dst3 = (vOff + k) * 3;
      pos[dst3] = p.getX(k);
      pos[dst3 + 1] = p.getY(k);
      pos[dst3 + 2] = p.getZ(k);
      norm[dst3] = n.getX(k);
      norm[dst3 + 1] = n.getY(k);
      norm[dst3 + 2] = n.getZ(k);
      if (uv && u) {
        const dst2 = (vOff + k) * 2;
        uv[dst2] = u.getX(k);
        uv[dst2 + 1] = u.getY(k);
      }
      if (col && c) {
        col[dst3] = c.getX(k);
        col[dst3 + 1] = c.getY(k);
        col[dst3 + 2] = c.getZ(k);
      }
      if (animTag && a) {
        const dst2 = (vOff + k) * 2;
        animTag[dst2] = a.getX(k);
        animTag[dst2 + 1] = a.getY(k);
      }
    }

    const ix = g.getIndex();
    if (ix) {
      for (let k = 0; k < ix.count; k++) {
        idx[iOff++] = ix.getX(k) + vOff;
      }
    } else {
      for (let k = 0; k < count; k++) {
        idx[iOff++] = vOff + k;
      }
    }
    vOff += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (animTag) merged.setAttribute('aAnimTag', new THREE.BufferAttribute(animTag, 2));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingSphere();
  return merged;
}

function paintGeomSolidColor(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const col = new THREE.Color(hex);
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    arr[i * 3] = col.r;
    arr[i * 3 + 1] = col.g;
    arr[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function tagGeomAnim(g: THREE.BufferGeometry, animType: number, phase: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const arr = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    arr[i * 2] = animType;
    arr[i * 2 + 1] = phase;
  }
  g.setAttribute('aAnimTag', new THREE.BufferAttribute(arr, 2));
  return g;
}

function headingYawFromFrame(f: RioSplineFrame): number {
  return Math.atan2(-f.tangentX, -f.tangentZ);
}

/**
 * Builds an organic rounded Carioca coastal granite dome / monolith geometry (Uint16, FrontSide CCW):
 * - Enforces radialSegs >= 18 and heightRings >= 8 (ZERO pointed cones/pyramids!)
 * - Rounded upper dome profile: yNorm = Math.pow(Math.cos(sParam * Math.PI * 0.5), 0.72) (dY/dr = 0 at summit!)
 * - Smooth low-frequency trigonometric silhouette harmonics in (x, z) + smooth computeVertexNormals()
 * - Includes clean cylindrical UVs for Carioca Gnaisse texture + bump mapping.
 */
// Shared deterministic radial sculptor for Morro Dois Irmãos (used identically by mesh & Vidigal neighbor check!)
// Preserves vertical exponent 0.86 in evalDoisIrmaosDomePoint while carving sharp twin peaks (>65% height)
// and a steep near-vertical gneiss cliff face facing Leblon & the Atlantic ocean (south/southeast)!
function evalDoisIrmaosRadiusFactor(
  summitY: number,
  seed: number,
  t: number,
  ang: number
): number {
  const tFromCenter = Math.max(0, Math.min(1, 1.0 - t));
  const baseRad = Math.pow(Math.max(0, Math.sin(tFromCenter * Math.PI * 0.5)), 0.96);
  const isTwinPeak = summitY > 250.0;
  // Crisp twin-peak sharpening above 65% height (irmaoMaior & irmaoMenor) -> unmistakable Carioca gneiss twin horns
  const peakTaper = 1.0 - (isTwinPeak ? 0.44 * smoothstep(0.48, 0.96, t) : 0.14 * smoothstep(0.62, 0.96, t));
  // Steep near-vertical granite wall on Leblon / ocean-facing south-southeast flank (+Z/+X)
  const cliffFace = Math.pow(Math.max(0, Math.sin(ang - 0.16)), 1.55);
  const cliffSteep = 1.0 - cliffFace * (0.28 * Math.sin(t * Math.PI) + 0.14 * smoothstep(0.32, 0.84, t));
  const rib =
    1.0 +
    0.13 * Math.sin(ang * 2 + seed) +
    0.085 * Math.cos(ang * 3 - seed * 1.4) +
    0.065 * Math.sin(ang * 5 + seed * 0.75 + t * 1.8) +
    0.045 * Math.cos(ang * 7 - seed * 2.1 - t * 1.4);
  // S3-V4.2: Deterministic 2-frequency angular gneiss ridged-noise above 35% height (±4.5..7.5 m radial facets)
  // Shared identically with rioVidigalLights (0 floating / 0 buried; preserves vertical exponent 0.86!)
  const rockRidgeEnv = smoothstep(0.35, 0.68, t) * (1.0 - smoothstep(0.95, 1.0, t));
  const rNoise1 = 1.0 - Math.abs(Math.sin(ang * 4.0 + seed * 1.9 + t * 2.4));
  const rNoise2 = 1.0 - Math.abs(Math.sin(ang * 9.0 - seed * 2.7 + t * 4.2));
  const gneissFacets = 1.0 + rockRidgeEnv * ((rNoise1 - 0.5) * 0.032 + (rNoise2 - 0.5) * 0.018);
  return baseRad * peakTaper * cliffSteep * rib * gneissFacets;
}

// Shared deterministic surface evaluator for sculpted Dois Irmãos Carioca granite domes (used by both mesh & Vidigal lights!)
function evalDoisIrmaosDomePoint(
  baseX: number,
  baseY: number,
  baseZ: number,
  radX: number,
  radZ: number,
  summitY: number,
  seed: number,
  t: number,
  ang: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const totalHeight = summitY - baseY;
  const tFromCenter = Math.max(0, Math.min(1, 1.0 - t));
  // Strictly keep 0.86 vertical exponent synchronized with rioVidigalLights inverse (L6634 & L6697)!
  const yNorm = Math.pow(Math.max(0, Math.cos(tFromCenter * Math.PI * 0.5)), 0.86);
  const radFactor = evalDoisIrmaosRadiusFactor(summitY, seed, t, ang);
  const wy = baseY + totalHeight * yNorm;
  const poleFade = Math.sin(t * Math.PI);
  const yOrganic =
    poleFade *
    totalHeight *
    (0.024 * Math.sin(ang * 2 + seed * 1.3) + 0.014 * Math.cos(ang * 3 - seed * 0.9));
  const wx = baseX + Math.cos(ang) * radX * radFactor;
  const wz = baseZ + Math.sin(ang) * radZ * radFactor;
  const safeY = clampOutsideRoadCorridor(wx, wy + yOrganic, wz);
  return out.set(wx, safeY, wz);
}

function buildOrganicGraniteDomeGeometry(
  baseX: number,
  baseY: number,
  baseZ: number,
  radX: number,
  radZ: number,
  summitY: number,
  tabletopRatio: number,
  seed: number,
  rockColorHex: number,
  peakColorHex: number,
  radialSegsIn = 24,
  heightRingsIn = 12,
  islandCapVegetation = false,
  sculptDoisIrmaos = false
): THREE.BufferGeometry {
  const radialSegs = Math.max(18, radialSegsIn);
  const heightRings = Math.max(8, heightRingsIn);
  const totalHeight = summitY - baseY;
  const cols = radialSegs + 1;
  const rings = heightRings + 1;
  const vCount = rings * cols;
  const pos = new Float32Array(vCount * 3);
  const col = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);

  const cBase = new THREE.Color(rockColorHex);
  const cMid = new THREE.Color(rockColorHex).offsetHSL(0, 0, 0.05);
  const cTop = new THREE.Color(peakColorHex);
  const cFoliage = new THREE.Color(islandCapVegetation ? 0x4f554c : 0x3b4b3e);
  const cTmp = new THREE.Color();
  const vScratch = new THREE.Vector3();

  for (let ri = 0; ri < rings; ri++) {
    const t = ri / heightRings; // 0 = buried base -> 1 = rounded summit
    const tFromCenter = 1.0 - t; // 0 = center/summit -> 1 = outer rim/base
    let radiusMult = 0;
    let wy = baseY;

    if (!sculptDoisIrmaos) {
      if (tabletopRatio > 0) {
        // Pedra da Gávea monumental flat-topped monolith with smooth rounded bevel shoulder
        if (t < 0.76) {
          const u = t / 0.76;
          radiusMult = 1.0 - 0.58 * Math.pow(u, 0.88);
          wy = baseY + totalHeight * (0.86 * Math.pow(u, 0.90));
        } else if (t < 0.92) {
          const u = (t - 0.76) / 0.16;
          radiusMult = 0.42 * (1 - 0.12 * smoothstep(0, 1, u));
          wy = baseY + totalHeight * (0.86 + 0.135 * Math.sin(u * Math.PI * 0.5));
        } else {
          const u = (t - 0.92) / 0.08;
          radiusMult = 0.37 * Math.cos(u * Math.PI * 0.5);
          wy = summitY - 1.5 * (1 - Math.sin(u * Math.PI * 0.5));
        }
      } else if (islandCapVegetation) {
        // Exact coastal island rounded granite dome profile:
        // y(t) = yBase + H * Math.pow(Math.cos(t * Math.PI * 0.5), 0.65) (t ∈ [0, 1] from center to rim)
        const yNorm = Math.pow(Math.max(0, Math.cos(tFromCenter * Math.PI * 0.5)), 0.65);
        radiusMult = Math.sin(tFromCenter * Math.PI * 0.5);
        wy = baseY + totalHeight * yNorm;
      } else {
        // Rounded Carioca granite mountain dome profile: yNorm = cos(sParam * pi/2)^0.72 (ZERO sharp tip!)
        const yNorm = Math.pow(Math.max(0, Math.cos(tFromCenter * Math.PI * 0.5)), 0.72);
        radiusMult = Math.pow(Math.max(0, Math.sin(tFromCenter * Math.PI * 0.5)), 0.85);
        wy = baseY + totalHeight * yNorm;
      }
    }

    for (let ci = 0; ci < cols; ci++) {
      const ang = (ci / radialSegs) * Math.PI * 2;
      const vIndex = ri * cols + ci;
      const p = vIndex * 3;
      if (sculptDoisIrmaos) {
        evalDoisIrmaosDomePoint(baseX, baseY, baseZ, radX, radZ, summitY, seed, t, ang, vScratch);
        pos[p] = vScratch.x;
        pos[p + 1] = vScratch.y;
        pos[p + 2] = vScratch.z;
      } else {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        // Smooth low-frequency organic granite contour (ZERO spiky noise or sharp ridges!)
        const rib = islandCapVegetation
          ? 1.0 + 0.16 * Math.sin(2.0 * ang + seed) + 0.09 * Math.cos(3.0 * ang - seed)
          : 1.0 +
            0.13 * Math.sin(ang * 2 + seed) +
            0.08 * Math.cos(ang * 3 - seed * 1.4) +
            0.045 * Math.sin(ang * 5 + seed * 0.75);
        // Gentle smooth dome crown undulation (vanishes at pole t=1 so apex is watertight & smooth!)
        const poleFade = Math.sin(t * Math.PI);
        const yOrganic = islandCapVegetation
          ? 0
          : poleFade *
            totalHeight *
            (0.024 * Math.sin(ang * 2 + seed * 1.3) + 0.014 * Math.cos(ang * 3 - seed * 0.9));

        const rx = radX * radiusMult * rib;
        const rz = radZ * radiusMult * rib;
        const wx = baseX + ca * rx;
        const wz = baseZ + sa * rz;
        const safeY = clampOutsideRoadCorridor(wx, wy + yOrganic, wz);
        pos[p] = wx;
        pos[p + 1] = safeY;
        pos[p + 2] = wz;
      }

      uv[vIndex * 2] = (ci / radialSegs) * 4.0;
      uv[vIndex * 2 + 1] = t * 3.0;

      // Realistic Carioca granite + coastal cap vegetation (islands) or Atlantic forest skirt (mountains)
      const slopeShade = 0.5 + 0.5 * Math.sin(ang * 3 + t * 2.4 + seed);
      cTmp.copy(cBase).lerp(cMid, slopeShade * 0.55);
      if (islandCapVegetation) {
        if (t > 0.45) {
          const capMix = smoothstep(0.45, 0.85, t) * (0.68 + 0.22 * slopeShade);
          cTmp.lerp(cFoliage, capMix);
        }
      } else {
        if (t > 0.62) {
          cTmp.lerp(cTop, smoothstep(0.62, 0.96, t) * 0.55);
        }
        if (t < 0.54) {
          const vegMix = (1 - smoothstep(0.22, 0.54, t)) * (0.58 + 0.28 * slopeShade);
          cTmp.lerp(cFoliage, vegMix);
        }
      }
      col[p] = cTmp.r;
      col[p + 1] = cTmp.g;
      col[p + 2] = cTmp.b;
    }
  }

  // Outward FrontSide CCW winding: (a1 - a0) × (b0 - a0) = (+Y) × (-sin, 0, cos) = (+cos, 0, +sin)
  const idx = new Uint16Array(heightRings * radialSegs * 6);
  let ptr = 0;
  for (let ri = 0; ri < heightRings; ri++) {
    const r0 = ri * cols;
    const r1 = r0 + cols;
    for (let ci = 0; ci < radialSegs; ci++) {
      const a0 = r0 + ci;
      const b0 = a0 + 1;
      const a1 = r1 + ci;
      const b1 = a1 + 1;
      idx[ptr++] = a0;
      idx[ptr++] = a1;
      idx[ptr++] = b0;
      idx[ptr++] = b0;
      idx[ptr++] = a1;
      idx[ptr++] = b1;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

// ============================================================================
// MAIN RIO WORLD 3D CLASS
// ============================================================================

export class RioWorld3D {
  public readonly group: THREE.Group;
  private readonly terrain: RioContinentalTerrainResult;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly oceanTex: THREE.CanvasTexture;
  private readonly oceanBumpTex: THREE.CanvasTexture;
  private readonly oceanMat: THREE.MeshStandardMaterial;
  private readonly skyCloudMat: THREE.ShaderMaterial;
  private readonly skyCloudDome: THREE.Mesh;
  private readonly lampGlowMat: THREE.MeshStandardMaterial;
  private readonly tunnelLedMat: THREE.MeshStandardMaterial;
  private rushBarrierMat: THREE.MeshLambertMaterial | null = null;

  private readonly updateFrameScratch: RioSplineFrame = createRioSplineFrame();
  private readonly dummy = new THREE.Object3D();

  // S2-A.6 / S2-A.13a Zero-allocation macro-sector distance culling registries (toggled by .visible only in update())
  private readonly orlaNearObjects: THREE.Object3D[] = [];
  private readonly miranteNiemeyerNearObjects: THREE.Object3D[] = [];
  private readonly scJoaBarraNearObjects: THREE.Object3D[] = [];
  private lastOrlaNearVisible = true;
  private lastMiranteNiemeyerVisible = false;
  private lastScJoaNearVisible = false;

  constructor(options: RioWorld3DOptions) {
    clearWorldLights();
    const aniso = Math.min(8, Math.max(1, options.maxAnisotropy ?? 4));
    this.group = new THREE.Group();
    this.group.name = 'rioGeodesicSprintWorld3D';

    // 1. Pre-sample full spline frames every 4.0 m for crisp geometry on 22–28 m turns
    const totalRings = Math.ceil(RIO_SPRINT_TOTAL_LENGTH_M / WORLD_STEP_M) + 1;
    const frames: RioSplineFrame[] = new Array(totalRings);
    for (let i = 0; i < totalRings; i++) {
      const f = createRioSplineFrame();
      const s =
        i === totalRings - 1
          ? RIO_SPRINT_MAX_S
          : clampRioSprintS(RIO_SPRINT_MIN_S + i * WORLD_STEP_M);
      sampleRioSplineInto(f, s);
      frames[i] = f;
    }

    const sToRingIdx = (s: number): number =>
      Math.min(
        totalRings - 1,
        Math.max(0, Math.round((clampRioSprintS(s) - RIO_SPRINT_MIN_S) / WORLD_STEP_M))
      );

    // 2. Continuous Continental Terrain + Anti-Clipping Guard + Textured Niemeyer Granite Cliff Walls
    this.terrain = createRioContinentalTerrain({
      oceanY: OCEAN_Y,
      tunnels: RIO_TUNNEL_RANGES.map((t) => ({
        startS: t.startS,
        endS: t.endS,
        vaultHeightM: 6.2,
      })),
      bridgeStartS: RIO_BRIDGE_START_S,
      bridgeEndS: RIO_BRIDGE_END_S,
      maxAnisotropy: aniso,
    });
    this.group.add(this.terrain.group);

    // 3. Procedural Textures & Materials (ZERO PointLights, calibrated nocturnal PBR)
    const asphaltTex = this.trackTex(createNocturnalAsphaltTexture(aniso));
    const promTex = this.trackTex(createPromenadeMosaicTexture(aniso));
    const curbTex = this.trackTex(createCurbStoneTexture(aniso));
    const barrierTex = this.trackTex(createConcreteBarrierTexture(aniso));
    const tunnelConcreteTex = this.trackTex(createTunnelConcreteTexture(aniso));
    const oceanMaps = createNocturnalOceanTextures(aniso, 256, 154);
    this.oceanTex = this.trackTex(oceanMaps.map);
    this.oceanBumpTex = this.trackTex(oceanMaps.bumpMap);
    const bldgMaps = createNocturnalBuildingFacadeTextures(aniso);
    const bldgDiffTex = this.trackTex(bldgMaps.map);
    const bldgEmTex = this.trackTex(bldgMaps.emissiveMap);
    const orlaBldgMaps1 = createCariocaOrlaFacadeTextures(1, aniso);
    const orlaBldgDiff1 = this.trackTex(orlaBldgMaps1.map);
    const orlaBldgEm1 = this.trackTex(orlaBldgMaps1.emissiveMap);
    const orlaBldgMaps2 = createCariocaOrlaFacadeTextures(2, aniso);
    const orlaBldgDiff2 = this.trackTex(orlaBldgMaps2.map);
    const orlaBldgEm2 = this.trackTex(orlaBldgMaps2.emissiveMap);
    const orlaBldgMaps3 = createCariocaOrlaFacadeTextures(3, aniso);
    const orlaBldgDiff3 = this.trackTex(orlaBldgMaps3.map);
    const orlaBldgEm3 = this.trackTex(orlaBldgMaps3.emissiveMap);
    const orlaBldgMaps4 = createCariocaOrlaFacadeTextures(4, aniso);
    const orlaBldgDiff4 = this.trackTex(orlaBldgMaps4.map);
    const orlaBldgEm4 = this.trackTex(orlaBldgMaps4.emissiveMap);
    const palmFrondTex = this.trackTex(createPalmFrondAlphaTexture(aniso));
    const amendoeiraFoliageTex = this.trackTex(createAmendoeiraFoliageTexture(aniso));
    const orlaFenceAtlasTex = this.trackTex(createOrlaFenceGraniteAtlasTexture(aniso));
    const orlaFrontGardenTex = this.trackTex(createOrlaFrontGardenTexture(aniso));
    const hotelMaps = createHotelNacionalGlassTextures(aniso);
    const hotelDiffTex = this.trackTex(hotelMaps.map);
    const hotelEmTex = this.trackTex(hotelMaps.emissiveMap);
    const canopyAlphaTex = this.trackTex(createOrganicCanopyTexture(aniso));
    const orlaCityBlockTopTex = this.trackTex(createOrlaCityBlockTopTexture(aniso));
    const orlaContactShadowTex = this.trackTex(createOrlaContactShadowTexture());
    const rushBarrierMaps = createRushChevronBarrierTextures(aniso);
    const rushBarrierDiffTex = this.trackTex(rushBarrierMaps.map);
    const rushBarrierEmTex = this.trackTex(rushBarrierMaps.emissiveMap);
    const gnaisseMaps = createCariocaGnaisseTextures(aniso);
    const gnaisseDiffTex = this.trackTex(gnaisseMaps.map);
    const gnaisseBumpTex = this.trackTex(gnaisseMaps.bumpMap);
    const gnaisseRoughTex = this.trackTex(gnaisseMaps.roughnessMap);

    const orlaCommercialMaps = createOrlaCommercialShopfrontTextures(aniso);
    const orlaCommercialDiffTex = this.trackTex(orlaCommercialMaps.map);
    const orlaCommercialEmTex = this.trackTex(orlaCommercialMaps.emissiveMap);
    const orlaRadarSignTex = this.trackTex(createOrlaRadarSignTexture());
    const cetRioSignsAtlasTex = this.trackTex(
      createCetRioSignsAtlasTexture(
        [
          { line1: 'AV. DELFIM MOREIRA   |   LEBLON  ↑', line2: 'PRAIA DO LEBLON · PISTA DUPLA', isWarning: false },
          { line1: 'AV. NIEMEYER  •  SÃO CONRADO  •  BARRA  ↰', line2: 'ACESSO À ESQUERDA · PRAÇA ATAHUALPA', isWarning: false },
          { line1: '↰  AV. NIEMEYER   —   REDUZA', line2: 'CURVA FECHADA À ESQUERDA EM 240 M', isWarning: true },
        ],
        aniso
      )
    );

    const sprintKmLabel = `${(SPRINT_LENGTH_M / 1000).toFixed(1)} KM`;
    const startBannerTex = this.trackTex(
      createBannerTexture('LARGADA · IPANEMA', `SPRINT COSTEIRO ${sprintKmLabel}`, '#38bdf8', aniso)
    );
    const finishBannerTex = this.trackTex(
      createBannerTexture('CHEGADA · BARRA', `${sprintKmLabel} · RIO SPRINT`, '#34d399', aniso)
    );
    const tunnelScSignTex = this.trackTex(
      createBannerTexture('TÚNEL SÃO CONRADO', '260 M · COMPLEXO DO JOÁ', '#f59e0b', aniso)
    );
    const tunnelJoaSignTex = this.trackTex(
      createBannerTexture('TÚNEL DA JOATINGA', '420 M · BARRA DA TIJUCA', '#f59e0b', aniso)
    );

    // Configure caller-owned asphalt material with global uWorldLightMap studio shader
    asphaltTex.minFilter = THREE.LinearMipmapNearestFilter;
    asphaltTex.magFilter = THREE.LinearFilter;
    asphaltTex.anisotropy = Math.min(2, Math.max(1, aniso));
    options.asphaltMaterial.map = asphaltTex;
    options.asphaltMaterial.color.setHex(0xffffff);
    options.asphaltMaterial.roughness = 1.0;
    options.asphaltMaterial.metalness = 0.04;
    options.asphaltMaterial.envMapIntensity = 0.36;
    options.asphaltMaterial.emissive.setHex(0x161a22);
    options.asphaltMaterial.emissiveIntensity = 0.14;
    options.asphaltMaterial.side = THREE.FrontSide;
    applyGlobalRoadStudioShader(options.asphaltMaterial, rioLiveShaderUniforms, 'post_orla', 2.0);
    options.asphaltMaterial.needsUpdate = true;

    const lineWhiteMat = this.trackMat(
      applyGlobalSurfaceLightShader(
        new THREE.MeshStandardMaterial({
          color: 0xe6edf5,
          emissive: 0x3b485a,
          emissiveIntensity: 0.22,
          roughness: 0.55,
          metalness: 0.04,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
        'post_orla_white_line',
        { lightGain: 0.62, carUniforms: rioLiveShaderUniforms }
      )
    );
    const lineYellowMat = this.trackMat(
      applyGlobalSurfaceLightShader(
        new THREE.MeshStandardMaterial({
          color: 0xf4c44e,
          emissive: 0x5c420c,
          emissiveIntensity: 0.28,
          roughness: 0.52,
          metalness: 0.05,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
        'post_orla_yellow_line',
        { lightGain: 0.62, carUniforms: rioLiveShaderUniforms }
      )
    );
    const curbMat = this.trackMat(
      applyGlobalSurfaceLightShader(
        new THREE.MeshStandardMaterial({
          map: curbTex,
          color: 0x8e9298,
          roughness: 0.85,
          metalness: 0.02,
        }),
        'post_orla_curb',
        { lightGain: 0.60 }
      )
    );
    const barrierMat = this.trackMat(
      applyRioHeightFogShader(
        new THREE.MeshStandardMaterial({
          map: barrierTex,
          color: 0xa6aeb8,
          roughness: 0.82,
          metalness: 0.06,
        }),
        'post_orla_barrier'
      )
    );
    const promenadeMat = this.trackMat(
      applyGlobalSurfaceLightShader(
        new THREE.MeshStandardMaterial({
          map: promTex,
          color: 0xd0ccc2,
          roughness: 0.86,
          metalness: 0.03,
          emissive: 0x201f1c,
          emissiveIntensity: 0.05,
        }),
        'post_orla_promenade',
        { lightGain: 0.68 }
      )
    );
    const cyclewayMat = this.trackMat(
      applyGlobalSurfaceLightShader(
        new THREE.MeshStandardMaterial({
          color: 0x9b302b,
          roughness: 0.82,
          metalness: 0.04,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
        'post_orla_cycleway',
        { lightGain: 0.60 }
      )
    );
    const sidewalkMat = this.trackMat(
      applyGlobalSurfaceLightShader(
        new THREE.MeshStandardMaterial({
          color: 0x727984,
          roughness: 0.88,
          metalness: 0.04,
          emissive: 0x1e2024,
          emissiveIntensity: 0.05,
        }),
        'post_orla_sidewalk',
        { lightGain: 0.66 }
      )
    );
    const concreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7f8792,
        roughness: 0.84,
        metalness: 0.06,
      })
    );
    const bridgeRailMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa2acb8,
        roughness: 0.42,
        metalness: 0.55,
      })
    );
    const golfWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8f8c83,
        roughness: 0.86,
        metalness: 0.03,
        emissive: 0x1a1c1e,
        emissiveIntensity: 0.04,
      })
    );
    this.lampGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff5db,
        emissive: 0xffc870,
        emissiveIntensity: 1.25,
        roughness: 0.25,
        metalness: 0.05,
      })
    );

    // ------------------------------------------------------------------------
    // 4. VARIABLE-WIDTH ROADWAY, MARKINGS, CURBS & BARRIERS (POST-ORLA CHUNKS)
    //    Starts cleanly at sC1Entry (2164.72 m) because rioTerrain3d.ts Layer D
    //    owns the complete dual-carriageway Orla Ipanema/Leblon cross-section!
    //    ZERO duplicate geometry, ZERO Z-fighting, ZERO barrier blocking beach road!
    // ------------------------------------------------------------------------
    const sOrlaEnd = getOrlaC1EntryS();
    const orlaStartRingIdx = Math.max(0, sToRingIdx(sOrlaEnd));
    const postOrlaRings = Math.max(2, totalRings - orlaStartRingIdx);
    const ringsPerChunk = Math.ceil((postOrlaRings - 1) / WORLD_CHUNK_COUNT);
    const bndScratch: RioRoadLateralBounds = {
      left: -3.4,
      right: 3.4,
      hasMedian: false,
      medianLeft: 0,
      medianRight: 0,
    };

    const pushLineQuad = (
      posArr: number[],
      normArr: number[],
      idxArr: number[],
      f0: RioSplineFrame,
      f1: RioSplineFrame,
      lat0: number,
      lat1: number,
      halfW: number
    ): void => {
      const base = posArr.length / 3;
      const y = 0.025;
      const pts: [RioSplineFrame, number][] = [
        [f0, lat0 - halfW],
        [f0, lat0 + halfW],
        [f1, lat1 - halfW],
        [f1, lat1 + halfW],
      ];
      for (let k = 0; k < 4; k++) {
        const [fr, lt] = pts[k];
        posArr.push(
          fr.posX + fr.rightX * lt + fr.upX * y,
          fr.posY + fr.rightY * lt + fr.upY * y,
          fr.posZ + fr.rightZ * lt + fr.upZ * y
        );
        normArr.push(fr.upX, fr.upY, fr.upZ);
      }
      idxArr.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    };

    const allYPos: number[] = [];
    const allYNorm: number[] = [];
    const allYIdx: number[] = [];

    for (let c = 0; c < WORLD_CHUNK_COUNT; c++) {
      const i0 = orlaStartRingIdx + c * ringsPerChunk;
      const i1 =
        c === WORLD_CHUNK_COUNT - 1
          ? totalRings - 1
          : Math.min(totalRings - 1, orlaStartRingIdx + (c + 1) * ringsPerChunk);
      const rCount = i1 - i0 + 1;
      const segs = rCount - 1;
      if (segs <= 0) continue;

      // 4a. Asphalt strip (5 lateral vertices across [bounds.left(s), bounds.right(s)])
      const aCols = 5;
      const aLatFracs = [-1, -0.5, 0, 0.5, 1];
      const aPos = new Float32Array(rCount * aCols * 3);
      const aNorm = new Float32Array(rCount * aCols * 3);
      const aUv = new Float32Array(rCount * aCols * 2);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        getRoadLateralBoundsInto(bndScratch, f.s);
        const hwEff = bndScratch.right;
        const vCoord = f.s / ASPHALT_UV_REPEAT_M;
        for (let k = 0; k < aCols; k++) {
          const vIdx = li * aCols + k;
          writeFrameVertex(aPos, aNorm, vIdx, f, hwEff * aLatFracs[k], 0, f.upX, f.upY, f.upZ);
          aUv[vIdx * 2] = (aLatFracs[k] + 1) * 0.5;
          aUv[vIdx * 2 + 1] = vCoord;
        }
      }
      const asphaltGeom = new THREE.BufferGeometry();
      asphaltGeom.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
      asphaltGeom.setAttribute('normal', new THREE.BufferAttribute(aNorm, 3));
      asphaltGeom.setAttribute('uv', new THREE.BufferAttribute(aUv, 2));
      asphaltGeom.setIndex(new THREE.BufferAttribute(buildStripIndicesUint16(rCount, aCols), 1));
      asphaltGeom.computeBoundingSphere();
      const asphaltMesh = new THREE.Mesh(this.trackGeo(asphaltGeom), options.asphaltMaterial);
      asphaltMesh.name = `rioAsphaltChunk_${c}`;
      asphaltMesh.renderOrder = 1;
      asphaltMesh.frustumCulled = true;
      this.group.add(asphaltMesh);

      // 4b. Lane markings (dynamic for variable bounds; yellow lines consolidated across post-Orla -> -3 draw calls!)
      const wPos: number[] = [];
      const wNorm: number[] = [];
      const wIdx: number[] = [];
      for (let li = 0; li < segs; li++) {
        const f0 = frames[i0 + li];
        const f1 = frames[i0 + li + 1];
        getRoadLateralBoundsInto(bndScratch, f0.s);
        const hw0 = bndScratch.right;
        getRoadLateralBoundsInto(bndScratch, f1.s);
        const hw1 = bndScratch.right;
        const sec = getTrackSector(f0.s);
        const isTwoWayCliff =
          sec === 'niemeyer_mirante' || sec === 'niemeyer_vidigal' || sec === 'niemeyer_pedreira';
        const isJoa =
          sec === 'joa_acesso' ||
          sec === 'joa_tunel_sc' ||
          sec === 'joa_elevado' ||
          sec === 'joa_tunel_joa' ||
          sec === 'joa_ponte';

        // Continuous white edge lines anchored to variable carriageway edges
        pushLineQuad(wPos, wNorm, wIdx, f0, f1, -(hw0 - 0.16), -(hw1 - 0.16), 0.06);
        pushLineQuad(wPos, wNorm, wIdx, f0, f1, hw0 - 0.16, hw1 - 0.16, 0.06);

        const inDash = Math.floor(f0.s / 6.0) % 2 === 0;
        if (sec === 'sao_conrado_orla') {
          pushLineQuad(allYPos, allYNorm, allYIdx, f0, f1, -0.12, -0.12, 0.05);
          pushLineQuad(allYPos, allYNorm, allYIdx, f0, f1, 0.12, 0.12, 0.05);
          if (inDash) {
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, -hw0 * 0.5, -hw1 * 0.5, 0.055);
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, hw0 * 0.5, hw1 * 0.5, 0.055);
          }
        } else if (isTwoWayCliff || sec === 'orla_ipanema_leblon') {
          pushLineQuad(allYPos, allYNorm, allYIdx, f0, f1, -0.11, -0.11, 0.045);
          pushLineQuad(allYPos, allYNorm, allYIdx, f0, f1, 0.11, 0.11, 0.045);
        } else if (hw0 >= 4.55) {
          if (inDash) {
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, -hw0 * 0.333, -hw1 * 0.333, 0.055);
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, hw0 * 0.333, hw1 * 0.333, 0.055);
          }
        } else if (isJoa || hw0 >= 3.55) {
          if (inDash) {
            pushLineQuad(wPos, wNorm, wIdx, f0, f1, 0, 0, 0.055);
          }
        }
      }
      if (wIdx.length > 0) {
        const gW = new THREE.BufferGeometry();
        gW.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        gW.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
        gW.setIndex(new THREE.BufferAttribute(new Uint16Array(wIdx), 1));
        gW.computeBoundingSphere();
        const mW = new THREE.Mesh(this.trackGeo(gW), lineWhiteMat);
        mW.name = `rioWhiteLinesChunk_${c}`;
        mW.renderOrder = 2;
        mW.frustumCulled = true;
        this.group.add(mW);
      }

      // 4c. Standard Urban Concrete Curbs (0.25 m x 0.16 m, #8e9298, ZERO racetrack zebra!)
      const cCols = 3;
      const cPos = new Float32Array(rCount * cCols * 2 * 3);
      const cNorm = new Float32Array(rCount * cCols * 2 * 3);
      const cUv = new Float32Array(rCount * cCols * 2 * 2);
      const cIdx = new Uint16Array(segs * 2 * (cCols - 1) * 6);
      const urbanCurbH = 0.16;
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        getRoadLateralBoundsInto(bndScratch, f.s);
        const hwEff = bndScratch.right;
        const cOuter = hwEff + RIO_CURB_WIDTH_M;
        const vCoord = f.s / CURB_UV_REPEAT_M;
        const lBase = li * cCols;
        writeFrameVertex(cPos, cNorm, lBase, f, -cOuter, urbanCurbH, f.upX, f.upY, f.upZ);
        writeFrameVertex(cPos, cNorm, lBase + 1, f, -hwEff, urbanCurbH, f.upX, f.upY, f.upZ);
        writeFrameVertex(cPos, cNorm, lBase + 2, f, -hwEff, 0, f.rightX, f.rightY, f.rightZ);
        cUv[lBase * 2] = 0; cUv[lBase * 2 + 1] = vCoord;
        cUv[(lBase + 1) * 2] = 0.8; cUv[(lBase + 1) * 2 + 1] = vCoord;
        cUv[(lBase + 2) * 2] = 1.0; cUv[(lBase + 2) * 2 + 1] = vCoord;

        const rBase = rCount * cCols + li * cCols;
        writeFrameVertex(cPos, cNorm, rBase, f, hwEff, 0, -f.rightX, -f.rightY, -f.rightZ);
        writeFrameVertex(cPos, cNorm, rBase + 1, f, hwEff, urbanCurbH, f.upX, f.upY, f.upZ);
        writeFrameVertex(cPos, cNorm, rBase + 2, f, cOuter, urbanCurbH, f.upX, f.upY, f.upZ);
        cUv[rBase * 2] = 0; cUv[rBase * 2 + 1] = vCoord;
        cUv[(rBase + 1) * 2] = 0.2; cUv[(rBase + 1) * 2 + 1] = vCoord;
        cUv[(rBase + 2) * 2] = 1.0; cUv[(rBase + 2) * 2 + 1] = vCoord;
      }
      let cp = 0;
      for (let side = 0; side < 2; side++) {
        const off = side * rCount * cCols;
        for (let i = 0; i < segs; i++) {
          const r0 = off + i * cCols;
          const r1 = r0 + cCols;
          for (let k = 0; k < cCols - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            cIdx[cp++] = a0; cIdx[cp++] = b0; cIdx[cp++] = a1;
            cIdx[cp++] = b0; cIdx[cp++] = b1; cIdx[cp++] = a1;
          }
        }
      }
      const curbGeom = new THREE.BufferGeometry();
      curbGeom.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      curbGeom.setAttribute('normal', new THREE.BufferAttribute(cNorm, 3));
      curbGeom.setAttribute('uv', new THREE.BufferAttribute(cUv, 2));
      curbGeom.setIndex(new THREE.BufferAttribute(cIdx, 1));
      curbGeom.computeBoundingSphere();
      const curbMesh = new THREE.Mesh(this.trackGeo(curbGeom), curbMat);
      curbMesh.name = `rioCurbsChunk_${c}`;
      curbMesh.renderOrder = 2;
      curbMesh.frustumCulled = true;
      this.group.add(curbMesh);

      // 4d. Combined Left + Right Containment Barriers / New Jersey Walls (outside curbs)
      const bPts = 4;
      const bPos = new Float32Array(rCount * bPts * 2 * 3);
      const bUv = new Float32Array(rCount * bPts * 2 * 2);
      const bIdx = new Uint16Array(segs * 2 * (bPts - 1) * 6);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        getRoadLateralBoundsInto(bndScratch, f.s);
        const sec = getTrackSector(f.s);
        const vCoord = f.s / BARRIER_UV_REPEAT_M;
        const isJoaBarrier =
          sec === 'joa_acesso' ||
          sec === 'joa_tunel_sc' ||
          sec === 'joa_elevado' ||
          sec === 'joa_tunel_joa' ||
          sec === 'joa_ponte';
        const isNiemeyer =
          sec === 'niemeyer_mirante' || sec === 'niemeyer_vidigal' || sec === 'niemeyer_pedreira';

        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const side = sIdx === 0 ? -1 : 1; // -1 = seaDir (left), +1 = landDir (right)
          let h = 0.28;
          let halfThick = 0.16;
          if (isJoaBarrier) {
            h = 0.96; // Rigid New Jersey concrete barrier
            halfThick = 0.24;
          } else if (isNiemeyer || sec === 'orla_ipanema_leblon') {
            h = side < 0 ? 0.78 : 0.62; // Low coastal parapet on left cliff; concrete toe curb on right cliff
            halfThick = 0.22;
          } else if (sec === 'sao_conrado_miolo') {
            h = 0.36;
          }

          const isMiranteLeftOpen =
            side < 0 && f.s >= MIRANTE_S_START - 4.0 && f.s <= MIRANTE_S_END + 4.0;
          const baseLat = side < 0 ? bndScratch.left - 0.62 : bndScratch.right + 0.62;
          const dLat = [-halfThick, -halfThick * 0.55, halfThick * 0.55, halfThick];
          const yProf = isMiranteLeftOpen ? [-0.22, -0.18, -0.18, -0.22] : [0.0, h, h, 0.0];
          const uProf = [0.0, 0.36, 0.64, 1.0];
          const vBase = sIdx * rCount * bPts + li * bPts;
          for (let k = 0; k < bPts; k++) {
            const p = (vBase + k) * 3;
            const lt = baseLat + dLat[k];
            bPos[p] = f.posX + f.rightX * lt + f.upX * yProf[k];
            bPos[p + 1] = f.posY + f.rightY * lt + f.upY * yProf[k];
            bPos[p + 2] = f.posZ + f.rightZ * lt + f.upZ * yProf[k];
            bUv[(vBase + k) * 2] = uProf[k];
            bUv[(vBase + k) * 2 + 1] = vCoord;
          }
        }
      }
      let bp = 0;
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const off = sIdx * rCount * bPts;
        for (let i = 0; i < segs; i++) {
          const r0 = off + i * bPts;
          const r1 = r0 + bPts;
          for (let k = 0; k < bPts - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            bIdx[bp++] = a0; bIdx[bp++] = b0; bIdx[bp++] = a1;
            bIdx[bp++] = b0; bIdx[bp++] = b1; bIdx[bp++] = a1;
          }
        }
      }
      const barrierGeom = new THREE.BufferGeometry();
      barrierGeom.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
      barrierGeom.setAttribute('uv', new THREE.BufferAttribute(bUv, 2));
      barrierGeom.setIndex(new THREE.BufferAttribute(bIdx, 1));
      barrierGeom.computeVertexNormals();
      barrierGeom.computeBoundingSphere();
      const barrierMesh = new THREE.Mesh(this.trackGeo(barrierGeom), barrierMat);
      barrierMesh.name = `rioBarriersChunk_${c}`;
      barrierMesh.renderOrder = 2;
      barrierMesh.frustumCulled = true;
      this.group.add(barrierMesh);
    }
    if (allYIdx.length > 0) {
      const gY = new THREE.BufferGeometry();
      gY.setAttribute('position', new THREE.Float32BufferAttribute(allYPos, 3));
      gY.setAttribute('normal', new THREE.Float32BufferAttribute(allYNorm, 3));
      gY.setIndex(new THREE.BufferAttribute(new Uint16Array(allYIdx), 1));
      gY.computeBoundingSphere();
      const mY = new THREE.Mesh(this.trackGeo(gY), lineYellowMat);
      mY.name = 'rioYellowLinesPostOrla';
      mY.renderOrder = 2;
      mY.frustumCulled = true;
      this.group.add(mY);
    }

    // ------------------------------------------------------------------------
    // 5. SECTOR-SPECIFIC PROMENADES, SIDEWALKS, MIOLO WALLS & MIRANTE DO LEBLON
    // ------------------------------------------------------------------------
    const buildSideStripGeom = (
      sStart: number,
      sEnd: number,
      latFnA: (f: RioSplineFrame) => number,
      latFnB: (f: RioSplineFrame) => number,
      yOff: number,
      uvScaleX: number,
      uvScaleY: number
    ): THREE.BufferGeometry | null => {
      const i0 = sToRingIdx(sStart);
      const i1 = sToRingIdx(sEnd);
      const rCount = i1 - i0 + 1;
      if (rCount < 2) return null;
      const pos = new Float32Array(rCount * 2 * 3);
      const norm = new Float32Array(rCount * 2 * 3);
      const uv = new Float32Array(rCount * 2 * 2);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        const a = latFnA(f);
        const b = latFnB(f);
        const latMin = Math.min(a, b);
        const latMax = Math.max(a, b);
        writeFrameVertex(pos, norm, li * 2, f, latMin, yOff, f.upX, f.upY, f.upZ);
        writeFrameVertex(pos, norm, li * 2 + 1, f, latMax, yOff, f.upX, f.upY, f.upZ);
        const v = f.s / uvScaleY;
        uv[li * 4] = 0; uv[li * 4 + 1] = v;
        uv[li * 4 + 2] = uvScaleX; uv[li * 4 + 3] = v;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(buildStripIndicesUint16(rCount, 2), 1));
      g.computeBoundingSphere();
      return g;
    };

    const B = RIO_SECTOR_BOUNDARIES;
    const medianGrassMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: 0x223c28,
        emissive: 0x0e1d12,
        emissiveIntensity: 0.12,
      })
    );

    // 5a. Orla Ipanema / Leblon (s ∈ [RIO_SPRINT_MIN_S, sOrlaEnd]) dual-carriageway,
    //     segmented central median, curbs, cycleway, 6.50 m mosaic promenade & 48.20 m sand beach
    //     are built cleanly by rioTerrain3d.ts Layer D (zero duplicate geometry / zero Z-fighting!).
    //     Single Source of Truth for ALL Orla blocks, cross-streets, gantries & urban furniture:
    const orlaGrid = getOrlaUrbanGrid();
    const delfimS1 = sOrlaEnd;

    // 5b. Beachfront promenades + red cycleway on São Conrado Orla & Barra (LEFT / seaDir = -R)
    //     Consolidated per-material across both spans (-3 draw calls) & registered for macro-sector culling!
    const beachSpans: { name: string; s0: number; s1: number }[] = [
      { name: 'SaoConradoOrla', s0: B.saoConradoOrlaStart + 15, s1: B.pepinoRoundaboutS - 55 },
      { name: 'Barra', s0: B.barraChegadaStart + 25, s1: RIO_SPRINT_MAX_S },
    ];
    {
      const cycGeoms: THREE.BufferGeometry[] = [];
      const promGeoms: THREE.BufferGeometry[] = [];
      const swGeoms: THREE.BufferGeometry[] = [];
      for (const sp of beachSpans) {
        const gC = buildSideStripGeom(
          sp.s0, sp.s1,
          (f) => -(f.curbOuterW + 2.4),
          (f) => -f.curbOuterW,
          RIO_CURB_STEP_HEIGHT_M + 0.012,
          1, 10
        );
        if (gC) cycGeoms.push(gC);
        const gP = buildSideStripGeom(
          sp.s0, sp.s1,
          (f) => -(f.curbOuterW + 7.4),
          (f) => -(f.curbOuterW + 2.4),
          RIO_CURB_STEP_HEIGHT_M + 0.006,
          1.5, PROMENADE_UV_REPEAT_M
        );
        if (gP) promGeoms.push(gP);
        const gS = buildSideStripGeom(
          sp.s0, sp.s1,
          (f) => f.curbOuterW,
          (f) => f.curbOuterW + 5.0,
          RIO_CURB_STEP_HEIGHT_M + 0.006,
          1.5, 10
        );
        if (gS) swGeoms.push(gS);
      }
      if (cycGeoms.length > 0) {
        const m = new THREE.Mesh(this.trackGeo(mergeSimpleGeometriesUint16(cycGeoms)), cyclewayMat);
        m.name = 'rioCycleway_SaoConradoBarra';
        m.renderOrder = 2;
        m.frustumCulled = true;
        this.group.add(m);
        this.scJoaBarraNearObjects.push(m);
      }
      if (promGeoms.length > 0) {
        const m = new THREE.Mesh(this.trackGeo(mergeSimpleGeometriesUint16(promGeoms)), promenadeMat);
        m.name = 'rioPromenade_SaoConradoBarra';
        m.renderOrder = 2;
        m.frustumCulled = true;
        this.group.add(m);
        this.scJoaBarraNearObjects.push(m);
      }
      if (swGeoms.length > 0) {
        const m = new THREE.Mesh(this.trackGeo(mergeSimpleGeometriesUint16(swGeoms)), sidewalkMat);
        m.name = 'rioSidewalk_SaoConradoBarra';
        m.renderOrder = 2;
        m.frustumCulled = true;
        this.group.add(m);
        this.scJoaBarraNearObjects.push(m);
      }
    }

    // 5c. ROTATÓRIA DA PRAIA DO PEPINO (PRAÇA PEPÊ LOPES) — R = 13.0 m circular central island
    //     Positioned to the left (-R / +seaDir) of the curving transition sao_conrado_orla -> joa_acesso
    const pepinoCenter = new THREE.Vector3();
    {
      const fPep = createRioSplineFrame();
      sampleRioSplineInto(fPep, B.pepinoRoundaboutS);
      const islandR = 13.0;
      // Place center cleanly outside left curb edge so the 13 m island NEVER intrudes on the roadway!
      const centerLat = -(fPep.curbOuterW + islandR + 1.8);
      const cx = fPep.posX + fPep.rightX * centerLat;
      const cz = fPep.posZ + fPep.rightZ * centerLat;
      const cy = fPep.posY;
      pepinoCenter.set(cx, cy, cz);

      const pepGroup = new THREE.Group();
      pepGroup.name = 'rioPepinoRoundaboutIsland';
      pepGroup.position.set(cx, cy, cz);

      // Raised concrete curb ring + subtle outer return apron merged into 1 concrete mesh
      const curbRing = new THREE.CylinderGeometry(islandR, islandR + 0.35, 0.34, 28);
      curbRing.translate(0, 0.17, 0);
      const returnSignParts: THREE.BufferGeometry[] = [curbRing];
      for (const ang of [0.35, 1.35, 2.35]) {
        const post = new THREE.CylinderGeometry(0.07, 0.09, 2.2, 6);
        post.translate(Math.cos(ang) * (islandR - 1.1), 1.1, Math.sin(ang) * (islandR - 1.1));
        returnSignParts.push(post);
      }
      const pepCurbMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(returnSignParts)),
        curbMat
      );
      pepGroup.add(pepCurbMesh);

      // Circular lush lawn cap (R = 12.55 m)
      const grassDisc = new THREE.CylinderGeometry(islandR - 0.45, islandR - 0.35, 0.38, 28);
      grassDisc.translate(0, 0.22, 0);
      const pepGrassMesh = new THREE.Mesh(this.trackGeo(grassDisc), medianGrassMat);
      pepGroup.add(pepGrassMesh);

      // 3 amber chevron/return sign boards around the roundabout perimeter facing oncoming traffic
      const chevParts: THREE.BufferGeometry[] = [];
      for (const ang of [0.35, 1.35, 2.35]) {
        const bd = new THREE.BoxGeometry(1.15, 0.72, 0.1);
        bd.rotateY(-ang + Math.PI * 0.5);
        bd.translate(Math.cos(ang) * (islandR - 1.05), 2.1, Math.sin(ang) * (islandR - 1.05));
        chevParts.push(bd);
      }
      const pepSignMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(chevParts)),
        lineYellowMat
      );
      pepGroup.add(pepSignMesh);
      this.group.add(pepGroup);
      this.scJoaBarraNearObjects.push(pepGroup);
    }

    // 5d. 3 READABLE CET-RIO GREEN HIGHWAY GANTRIES ON AV. VIEIRA SOUTO / AV. DELFIM MOREIRA
    //     Snapped automatically to b.sMid of nearest full block in orlaGrid.blocks (>= 30 m from every cross-street!)
    //     Thin pillars STRICTLY OFF ASPHALT: right d = +5.65 m (sidewalk), center d = -6.55 m (solid median island),
    //     left d = -16.70 m (beyond beach road curb). Clear height y = 5.60 m (board 6.8 m x 1.9 m, 1024x256)!
    {
      const [sCet1, sCet2, sCet3] = orlaGrid.cetRioGantriesS;
      const cetS = [sCet1, sCet2, sCet3];
      const cetPoleMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x626c7a, roughness: 0.44, metalness: 0.65 })
      );
      // Full dual-carriageway thin metallic truss spanning d ∈ [-16.70, +5.65] (22.35 m span)
      // Pillars at exact d = -16.70, -6.55 (solid median island), +5.65 (sidewalk) — ZERO pillar on asphalt!
      const gParts: THREE.BufferGeometry[] = [];
      const pillarDCoords = [-16.70, -6.55, 5.65];
      for (const pd of pillarDCoords) {
        const col = new THREE.CylinderGeometry(0.14, 0.17, 7.6, 8);
        col.translate(pd, 3.8, 0);
        gParts.push(col);
      }
      const spanMin = -16.85;
      const spanMax = 5.80;
      const spanW = spanMax - spanMin;
      const spanCenter = 0.5 * (spanMin + spanMax);
      const trussTop = new THREE.BoxGeometry(spanW, 0.22, 0.24);
      trussTop.translate(spanCenter, 7.35, 0);
      const trussBot = new THREE.BoxGeometry(spanW, 0.20, 0.24);
      trussBot.translate(spanCenter, 6.45, 0);
      gParts.push(trussTop, trussBot);
      const cetFrameGeom = this.trackGeo(mergeSimpleGeometriesUint16(gParts));
      const cetFrameInst = new THREE.InstancedMesh(cetFrameGeom, cetPoleMat, cetS.length);
      cetFrameInst.name = 'rioCetRioGantryPoles';

      const fSign = createRioSplineFrame();
      const sOrientMat = new THREE.Matrix4();
      const boardWorldMat = new THREE.Matrix4();
      const sBX = new THREE.Vector3();
      const sBY = new THREE.Vector3();
      const sBZ = new THREE.Vector3();
      const signBoardGeoms: THREE.BufferGeometry[] = [];

      for (let i = 0; i < cetS.length; i++) {
        sampleRioSplineInto(fSign, cetS[i]);
        sBX.set(fSign.rightX, fSign.rightY, fSign.rightZ).normalize();
        sBY.set(fSign.upX, fSign.upY, fSign.upZ).normalize();
        sBZ.set(-fSign.tangentX, -fSign.tangentY, -fSign.tangentZ).normalize();
        sOrientMat.makeBasis(sBX, sBY, sBZ);
        sOrientMat.setPosition(fSign.posX, fSign.posY, fSign.posZ);
        cetFrameInst.setMatrixAt(i, sOrientMat);

        // Pack 3 CET-Rio boards into 1 Mesh via UV atlas bands (-2 draw calls in Orla frustum!)
        const bg = new THREE.BoxGeometry(6.8, 1.9, 0.14);
        const uvAttr = bg.getAttribute('uv');
        const vMin = (cetS.length - 1 - i) / cetS.length + 0.003;
        const vMax = (cetS.length - i) / cetS.length - 0.003;
        for (let k = 0; k < uvAttr.count; k++) {
          uvAttr.setY(k, vMin + uvAttr.getY(k) * (vMax - vMin));
        }
        boardWorldMat.copy(sOrientMat);
        boardWorldMat.setPosition(
          fSign.posX + fSign.upX * 6.55 - fSign.tangentX * 0.20,
          fSign.posY + fSign.upY * 6.55 - fSign.tangentY * 0.20,
          fSign.posZ + fSign.upZ * 6.55 - fSign.tangentZ * 0.20
        );
        bg.applyMatrix4(boardWorldMat);
        signBoardGeoms.push(bg);
      }
      const signsMergedMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: cetRioSignsAtlasTex,
          emissiveMap: cetRioSignsAtlasTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.42,
          roughness: 0.45,
          metalness: 0.08,
        })
      );
      const signsMergedMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(signBoardGeoms)),
        signsMergedMat
      );
      signsMergedMesh.name = 'rioCetRioSignsMerged';
      signsMergedMesh.frustumCulled = true;
      this.group.add(signsMergedMesh);

      cetFrameInst.instanceMatrix.needsUpdate = true;
      cetFrameInst.computeBoundingSphere();
      cetFrameInst.frustumCulled = true;
      this.group.add(cetFrameInst);
    }

    // São Conrado Miolo: urban sidewalks on BOTH sides merged into 1 draw call (-1 draw call) + Gávea Golf walls!
    {
      const swMioloParts: THREE.BufferGeometry[] = [];
      const swL = buildSideStripGeom(
        B.saoConradoMioloStart + 10, B.saoConradoOrlaStart - 10,
        (f) => -(f.curbOuterW + 4.4),
        (f) => -f.curbOuterW,
        RIO_CURB_STEP_HEIGHT_M + 0.008,
        1.2, 9
      );
      const swR = buildSideStripGeom(
        B.saoConradoMioloStart + 10, B.saoConradoOrlaStart - 10,
        (f) => f.curbOuterW,
        (f) => f.curbOuterW + 4.4,
        RIO_CURB_STEP_HEIGHT_M + 0.008,
        1.2, 9
      );
      if (swL) swMioloParts.push(swL);
      if (swR) swMioloParts.push(swR);
      if (swMioloParts.length > 0) {
        const swMioloMesh = new THREE.Mesh(
          this.trackGeo(mergeSimpleGeometriesUint16(swMioloParts)),
          sidewalkMat
        );
        swMioloMesh.name = 'rioSidewalksMiolo';
        swMioloMesh.renderOrder = 2;
        swMioloMesh.frustumCulled = true;
        this.group.add(swMioloMesh);
        this.scJoaBarraNearObjects.push(swMioloMesh);
      }
    }

    // Continuous 2.6 m Gávea Golf Club & Condominium boundary walls along both edges of sao_conrado_miolo
    {
      const m0 = sToRingIdx(B.saoConradoMioloStart + 25);
      const m1 = sToRingIdx(B.saoConradoOrlaStart - 20);
      const rCount = m1 - m0 + 1;
      const segs = rCount - 1;
      if (segs > 0) {
        const wPts = 4;
        const wPos = new Float32Array(rCount * wPts * 2 * 3);
        const wIdx = new Uint16Array(segs * 2 * (wPts - 1) * 6);
        const wallH = 2.6;
        for (let li = 0; li < rCount; li++) {
          const f = frames[m0 + li];
          for (let sIdx = 0; sIdx < 2; sIdx++) {
            const side = sIdx === 0 ? -1 : 1;
            const baseLat = side * (f.curbOuterW + 4.35);
            const dL = [-0.22, -0.22, 0.22, 0.22];
            const yL = [-0.4, wallH, wallH, -0.4];
            const vBase = sIdx * rCount * wPts + li * wPts;
            for (let k = 0; k < wPts; k++) {
              const p = (vBase + k) * 3;
              const lt = baseLat + dL[k];
              wPos[p] = f.posX + f.rightX * lt + f.upX * yL[k];
              wPos[p + 1] = f.posY + f.rightY * lt + f.upY * yL[k];
              wPos[p + 2] = f.posZ + f.rightZ * lt + f.upZ * yL[k];
            }
          }
        }
        let wp = 0;
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const off = sIdx * rCount * wPts;
          for (let i = 0; i < segs; i++) {
            const r0 = off + i * wPts;
            const r1 = r0 + wPts;
            for (let k = 0; k < wPts - 1; k++) {
              const a0 = r0 + k;
              const b0 = a0 + 1;
              const a1 = r1 + k;
              const b1 = a1 + 1;
              wIdx[wp++] = a0; wIdx[wp++] = b0; wIdx[wp++] = a1;
              wIdx[wp++] = b0; wIdx[wp++] = b1; wIdx[wp++] = a1;
            }
          }
        }
        const gWall = new THREE.BufferGeometry();
        gWall.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
        gWall.setIndex(new THREE.BufferAttribute(wIdx, 1));
        gWall.computeVertexNormals();
        gWall.computeBoundingSphere();
        const mWall = new THREE.Mesh(this.trackGeo(gWall), golfWallMat);
        mWall.name = 'rioSaoConradoGolfWalls';
        mWall.frustumCulled = true;
        this.group.add(mWall);
        this.scJoaBarraNearObjects.push(mWall);
      }
    }

    // Helper to orient a group to a spline frame
    const orientMatrix = new THREE.Matrix4();
    const basisX = new THREE.Vector3();
    const basisY = new THREE.Vector3();
    const basisZ = new THREE.Vector3();
    const orientToFrame = (obj: THREE.Object3D, f: RioSplineFrame): void => {
      basisX.set(f.rightX, f.rightY, f.rightZ).normalize();
      basisY.set(f.upX, f.upY, f.upZ).normalize();
      basisZ.set(-f.tangentX, -f.tangentY, -f.tangentZ).normalize();
      orientMatrix.makeBasis(basisX, basisY, basisZ);
      obj.quaternion.setFromRotationMatrix(orientMatrix);
      obj.position.set(f.posX, f.posY, f.posZ);
    };

    // ------------------------------------------------------------------------
    // 5d. REAL MIRANTE DO LEBLON (C2) INSTANCED PROPS & CICLOVIA TIM MAIA PIERS
    //     (100% replaces legacy rectangular wooden deck `rioMiranteDoLeblonDeck`!)
    //     - 44 concrete piers under Tim Maia elevated cycleway (every 14 m, base OCEAN_Y - 15 m)
    //     - 12 parked cars along curved parking bay (real colors, tires flush at y = yPista)
    //     - 3 low beach kiosks + 9 blue beach umbrellas (#1d6fa5 / #2884bf) on Leblon terrace
    // ------------------------------------------------------------------------
    {
      const fMir = createRioSplineFrame();

      // 1. Tim Maia elevated cycleway concrete piers (1 InstancedMesh, every 14 m along niemeyer_mirante)
      const pierUnitParts: THREE.BufferGeometry[] = [];
      const pierShaft = new THREE.CylinderGeometry(0.42, 0.54, 1.0, 10);
      pierShaft.translate(0, 0.5, 0);
      pierUnitParts.push(pierShaft);
      const pierCap = new THREE.BoxGeometry(2.15, 0.04, 1.15);
      pierCap.translate(0, 0.98, 0);
      pierUnitParts.push(pierCap);
      const pierGeom = this.trackGeo(mergeSimpleGeometriesUint16(pierUnitParts));

      const pierMats: THREE.Matrix4[] = [];
      const pierBaseY = OCEAN_Y - 15.0; // -16.35 m buried deep in coastal rock/seabed!
      for (let s = TIM_MAIA_VIADUCT_S_START; s <= TIM_MAIA_VIADUCT_S_END; s += 14.0) {
        sampleRioSplineInto(fMir, s);
        const hw = getRoadHalfWidth(s);
        const lat = -(hw + 1.5); // centered under 2.60 m cycleway [-(hw+2.8), -(hw+0.2)]
        const wx = fMir.posX + fMir.rightX * lat;
        const wz = fMir.posZ + fMir.rightZ * lat;
        const topY = fMir.posY - 0.36;
        const hPier = Math.max(4.0, topY - pierBaseY);
        this.dummy.position.set(wx, pierBaseY, wz);
        this.dummy.rotation.set(0, headingYawFromFrame(fMir), 0);
        this.dummy.scale.set(1, hPier, 1);
        this.dummy.updateMatrix();
        pierMats.push(this.dummy.matrix.clone());
      }
      const pierInst = new THREE.InstancedMesh(pierGeom, concreteMat, pierMats.length);
      pierInst.name = 'rioTimMaiaCyclewayPiers';
      for (let i = 0; i < pierMats.length; i++) pierInst.setMatrixAt(i, pierMats[i]);
      pierInst.instanceMatrix.needsUpdate = true;
      pierInst.computeBoundingSphere();
      pierInst.frustumCulled = true;
      this.group.add(pierInst);

      // 2. 12 Parked Cars in Curved Parking Bay (consolidated into 1 vertex-colored + instanceColor InstancedMesh, -1 draw call!)
      const carMergedParts: THREE.BufferGeometry[] = [];
      const lowerBody = new THREE.BoxGeometry(1.78, 0.56, 4.30);
      lowerBody.translate(0, 0.56, 0);
      carMergedParts.push(paintGeomSolidColor(lowerBody, 0xffffff));
      const hoodSlope = new THREE.BoxGeometry(1.70, 0.22, 1.35);
      hoodSlope.translate(0, 0.88, -1.30);
      carMergedParts.push(paintGeomSolidColor(hoodSlope, 0xf4f6f8));
      const roofCap = new THREE.BoxGeometry(1.50, 0.14, 1.85);
      roofCap.translate(0, 1.34, 0.18);
      carMergedParts.push(paintGeomSolidColor(roofCap, 0xf2f4f8));
      const cabinGlass = new THREE.BoxGeometry(1.54, 0.44, 2.05);
      cabinGlass.translate(0, 1.08, 0.18);
      carMergedParts.push(paintGeomSolidColor(cabinGlass, 0x222832));
      const fBumper = new THREE.BoxGeometry(1.76, 0.22, 0.18);
      fBumper.translate(0, 0.34, -2.14);
      const rBumper = new THREE.BoxGeometry(1.76, 0.24, 0.18);
      rBumper.translate(0, 0.35, 2.14);
      carMergedParts.push(paintGeomSolidColor(fBumper, 0x262c36), paintGeomSolidColor(rBumper, 0x262c36));
      for (const wx of [-0.84, 0.84]) {
        for (const wz of [-1.32, 1.32]) {
          const w = new THREE.CylinderGeometry(0.31, 0.31, 0.24, 8);
          w.rotateZ(Math.PI * 0.5);
          w.translate(wx, 0.31, wz);
          carMergedParts.push(paintGeomSolidColor(w, 0x1b2028));
        }
      }
      const carMergedGeom = this.trackGeo(mergeSimpleGeometriesUint16(carMergedParts));
      const carMergedMat = this.trackMat(
        new THREE.MeshLambertMaterial({
          color: 0xffffff,
          vertexColors: true,
          emissive: 0x181c22,
          emissiveIntensity: 0.32,
          side: THREE.FrontSide,
        })
      );

      // Calibrated nocturnal car paint palette (ZERO flat black bodies!)
      const parkedCarColors: readonly number[] = [
        0xb8c0c8, // prata
        0xd8dce0, // branco pérola
        0x4e7294, // azul metálico
        0x963c3c, // vermelho vinho
        0x8c929a, // cinza aço
        0xd8dce0, // branco pérola
        0xb8c0c8, // prata
        0x4e7294, // azul metálico
        0x8c929a, // cinza aço
        0x963c3c, // vermelho vinho
        0xd8dce0, // branco pérola
        0xb8c0c8, // prata
      ];
      const carCount = 12;
      const mirCarInst = new THREE.InstancedMesh(carMergedGeom, carMergedMat, carCount);
      mirCarInst.name = 'rioMiranteParkedCars';
      const cCarTmp = new THREE.Color();

      for (let i = 0; i < carCount; i++) {
        const u = i / (carCount - 1);
        const sCar = MIRANTE_S_CENTER - 46.0 + u * 92.0;
        sampleRioSplineInto(fMir, sCar);
        const env = evalMiranteEnvelope(sCar);
        const hw = getRoadHalfWidth(sCar);
        const lat = -(hw + 12.2 * env);
        const wx = fMir.posX + fMir.rightX * lat;
        const wz = fMir.posZ + fMir.rightZ * lat;
        const yaw = headingYawFromFrame(fMir);

        this.dummy.position.set(wx, fMir.posY, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        mirCarInst.setMatrixAt(i, this.dummy.matrix);
        cCarTmp.setHex(parkedCarColors[i % parkedCarColors.length]);
        mirCarInst.setColorAt(i, cCarTmp);
      }
      mirCarInst.instanceMatrix.needsUpdate = true;
      if (mirCarInst.instanceColor) mirCarInst.instanceColor.needsUpdate = true;
      mirCarInst.computeBoundingSphere();
      mirCarInst.frustumCulled = true;
      this.group.add(mirCarInst);
      this.miranteNiemeyerNearObjects.push(mirCarInst);

      // 3. 3 Low Beach Kiosks + 9 Blue Umbrellas (#1d6fa5 & #2884bf) consolidated into 1 vertex-colored mesh (-1 draw call!)
      const mirTerraceParts: THREE.BufferGeometry[] = [];
      const kProtoParts: THREE.BufferGeometry[] = [];
      const kBase = new THREE.BoxGeometry(2.6, 1.12, 4.4);
      kBase.translate(0, 0.56, 0);
      const kCore = new THREE.BoxGeometry(1.9, 2.45, 3.2);
      kCore.translate(0.2, 1.225, 0);
      const kRoof = new THREE.BoxGeometry(3.4, 0.24, 5.2);
      kRoof.translate(-0.15, 2.68, 0);
      kProtoParts.push(
        paintGeomSolidColor(kBase, 0xc2b8a8),
        paintGeomSolidColor(kCore, 0xb8ae9e),
        paintGeomSolidColor(kRoof, 0x9e9485)
      );
      const kioskProto = mergeSimpleGeometriesUint16(kProtoParts);

      const kioskSList: readonly number[] = [
        MIRANTE_S_CENTER - 48.0,
        MIRANTE_S_CENTER - 36.0,
        MIRANTE_S_CENTER - 24.0,
      ];
      for (let i = 0; i < kioskSList.length; i++) {
        const ks = kioskSList[i];
        sampleRioSplineInto(fMir, ks);
        const hw = getRoadHalfWidth(ks);
        const env = evalMiranteEnvelope(ks);
        const terraceInLat = -(hw + Math.max(2.8, 17.1 * env));
        const lat = terraceInLat - 2.4;
        const kwx = fMir.posX + fMir.rightX * lat;
        const kwz = fMir.posZ + fMir.rightZ * lat;
        this.dummy.position.set(kwx, fMir.posY + 0.10, kwz);
        this.dummy.rotation.set(0, headingYawFromFrame(fMir), 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        const kClone = kioskProto.clone();
        kClone.applyMatrix4(this.dummy.matrix);
        mirTerraceParts.push(kClone);
        registerWorldLight(kwx, kwz, 16, 0.82, 2);
      }
      kioskProto.dispose();

      const umbCount = 9;
      for (let i = 0; i < umbCount; i++) {
        const kIdx = Math.floor(i / 3);
        const localIdx = i % 3;
        const us = kioskSList[kIdx] + (localIdx - 1) * 3.8;
        sampleRioSplineInto(fMir, us);
        const hw = getRoadHalfWidth(us);
        const env = evalMiranteEnvelope(us);
        const terraceInLat = -(hw + Math.max(2.8, 17.1 * env));
        const lat = terraceInLat - (4.8 + (localIdx === 1 ? 0.9 : 0.0));
        this.dummy.position.set(
          fMir.posX + fMir.rightX * lat,
          fMir.posY + 0.10,
          fMir.posZ + fMir.rightZ * lat
        );
        this.dummy.rotation.set(0, i * 0.7, 0);
        const sc = 0.94 + (i % 3) * 0.07;
        this.dummy.scale.set(sc, sc, sc);
        this.dummy.updateMatrix();

        const uPole = new THREE.CylinderGeometry(0.05, 0.06, 2.35, 6);
        uPole.translate(0, 1.175, 0);
        uPole.applyMatrix4(this.dummy.matrix);
        mirTerraceParts.push(paintGeomSolidColor(uPole, 0xc8c4bc));

        const uTop = new THREE.CylinderGeometry(0.18, 1.55, 0.36, 10);
        uTop.translate(0, 2.32, 0);
        uTop.applyMatrix4(this.dummy.matrix);
        mirTerraceParts.push(paintGeomSolidColor(uTop, i % 2 === 0 ? 0x1d6fa5 : 0x2884bf));
      }
      const mirTerraceMat = this.trackMat(
        new THREE.MeshLambertMaterial({
          color: 0xffffff,
          vertexColors: true,
          emissive: 0x1e242c,
          emissiveIntensity: 0.28,
          side: THREE.FrontSide,
        })
      );
      const mirTerraceMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(mirTerraceParts)),
        mirTerraceMat
      );
      mirTerraceMesh.name = 'rioMiranteKiosksAndUmbrellas';
      mirTerraceMesh.frustumCulled = true;
      this.group.add(mirTerraceMesh);
      this.miranteNiemeyerNearObjects.push(mirTerraceMesh);
    }

    // ------------------------------------------------------------------------
    // 6. ELEVADO DAS BANDEIRAS (~890 m) & PONTE DA JOATINGA (~500 m)
    //    Consolidated decks (-1), rails (-1), and piers/caps/posts (-2) -> -4 draw calls!
    // ------------------------------------------------------------------------
    const elevatedSpans: { name: string; s0: number; s1: number }[] = [
      { name: 'ElevadoBandeiras', s0: RIO_ELEVADO_START_S, s1: RIO_ELEVADO_END_S },
      { name: 'PonteJoatinga', s0: RIO_PONTE_START_S, s1: RIO_PONTE_END_S },
    ];
    const mainDeckGeoms: THREE.BufferGeometry[] = [];
    const mainRailGeoms: THREE.BufferGeometry[] = [];
    const pierCols: { x: number; y: number; z: number; h: number }[] = [];
    const pierCaps: { x: number; y: number; z: number; w: number; yaw: number }[] = [];
    const railPosts: { x: number; y: number; z: number }[] = [];

    for (const sp of elevatedSpans) {
      const i0 = sToRingIdx(sp.s0);
      const i1 = sToRingIdx(sp.s1);
      const rCount = i1 - i0 + 1;
      const gSegs = rCount - 1;
      if (gSegs <= 0) continue;

      const gCols = 10;
      const gPos = new Float32Array(rCount * gCols * 3);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        const hw = f.wallHalfW + 0.45;
        const gHalf = Math.max(2.9, f.halfRoadW - 0.55);
        const lats = [
          -f.wallHalfW + 0.04, -hw, -hw, -gHalf, gHalf, hw, hw,
          f.wallHalfW - 0.04, f.wallHalfW - 0.04, -f.wallHalfW + 0.04,
        ];
        const ys = [0.96, 0.96, -0.58, -1.75, -1.75, -0.58, 0.96, 0.96, -0.05, -0.05];
        const rBase = li * gCols;
        for (let k = 0; k < gCols; k++) {
          const p = (rBase + k) * 3;
          gPos[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
          gPos[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
          gPos[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
        }
      }
      const gIdx = new Uint16Array(gSegs * (gCols - 1) * 6);
      let gp = 0;
      for (let i = 0; i < gSegs; i++) {
        const r0 = i * gCols;
        const r1 = r0 + gCols;
        for (let k = 0; k < gCols - 1; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          gIdx[gp++] = a0; gIdx[gp++] = a1; gIdx[gp++] = b0;
          gIdx[gp++] = b0; gIdx[gp++] = a1; gIdx[gp++] = b1;
        }
      }
      const girderGeom = new THREE.BufferGeometry();
      girderGeom.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
      girderGeom.setIndex(new THREE.BufferAttribute(gIdx, 1));
      girderGeom.computeVertexNormals();
      mainDeckGeoms.push(girderGeom);

      // Metallic top guardrail strip along both sides
      const railPts = 4;
      const rPos = new Float32Array(rCount * railPts * 2 * 3);
      const rIdx = new Uint16Array(gSegs * 2 * 3 * 6);
      for (let li = 0; li < rCount; li++) {
        const f = frames[i0 + li];
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const side = sIdx === 0 ? -1 : 1;
          const baseLat = side * (f.wallHalfW + 0.18);
          const dL = [-0.07, -0.07, 0.07, 0.07];
          const yL = [1.02, 1.16, 1.16, 1.02];
          const vBase = sIdx * rCount * railPts + li * railPts;
          for (let k = 0; k < railPts; k++) {
            const p = (vBase + k) * 3;
            const lt = baseLat + dL[k];
            rPos[p] = f.posX + f.rightX * lt + f.upX * yL[k];
            rPos[p + 1] = f.posY + f.rightY * lt + f.upY * yL[k];
            rPos[p + 2] = f.posZ + f.rightZ * lt + f.upZ * yL[k];
          }
        }
      }
      let rp = 0;
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const vOff = sIdx * rCount * railPts;
        for (let i = 0; i < gSegs; i++) {
          const r0 = vOff + i * railPts;
          const r1 = r0 + railPts;
          for (let k = 0; k < railPts - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            rIdx[rp++] = a0; rIdx[rp++] = b0; rIdx[rp++] = a1;
            rIdx[rp++] = b0; rIdx[rp++] = b1; rIdx[rp++] = a1;
          }
        }
      }
      const railGeom = new THREE.BufferGeometry();
      railGeom.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      railGeom.setIndex(new THREE.BufferAttribute(rIdx, 1));
      railGeom.computeVertexNormals();
      mainRailGeoms.push(railGeom);

      const fTmp = createRioSplineFrame();
      for (let s = sp.s0 + 18; s <= sp.s1 - 18; s += 26) {
        sampleRioSplineInto(fTmp, s);
        const colTopY = fTmp.posY - 1.35;
        const colBotY = OCEAN_Y - 15.0; // -16.35 m buried deep in ocean bed
        const colH = Math.max(4.0, colTopY - colBotY);
        const colY = colBotY + colH * 0.5;
        const spanHalf = fTmp.halfRoadW * 0.65;
        pierCols.push(
          { x: fTmp.posX - fTmp.rightX * spanHalf, y: colY, z: fTmp.posZ - fTmp.rightZ * spanHalf, h: colH },
          { x: fTmp.posX + fTmp.rightX * spanHalf, y: colY, z: fTmp.posZ + fTmp.rightZ * spanHalf, h: colH }
        );
        pierCaps.push({
          x: fTmp.posX,
          y: fTmp.posY - 1.70,
          z: fTmp.posZ,
          w: fTmp.wallHalfW * 1.9,
          yaw: headingYawFromFrame(fTmp),
        });
      }
      for (let s = sp.s0 + 6; s <= sp.s1 - 6; s += 10) {
        sampleRioSplineInto(fTmp, s);
        for (const side of [-1, 1] as const) {
          const lt = side * (fTmp.wallHalfW + 0.18);
          railPosts.push({
            x: fTmp.posX + fTmp.rightX * lt,
            y: fTmp.posY + 0.90,
            z: fTmp.posZ + fTmp.rightZ * lt,
          });
        }
      }
    }

    if (mainDeckGeoms.length > 0) {
      const decksMesh = new THREE.Mesh(this.trackGeo(mergeSimpleGeometriesUint16(mainDeckGeoms)), concreteMat);
      decksMesh.name = 'rioJoaMainDecks';
      decksMesh.renderOrder = 2;
      decksMesh.frustumCulled = true;
      this.group.add(decksMesh);
      this.scJoaBarraNearObjects.push(decksMesh);
    }
    if (mainRailGeoms.length > 0) {
      const railsMesh = new THREE.Mesh(this.trackGeo(mergeSimpleGeometriesUint16(mainRailGeoms)), bridgeRailMat);
      railsMesh.name = 'rioJoaMainRails';
      railsMesh.frustumCulled = true;
      this.group.add(railsMesh);
      this.scJoaBarraNearObjects.push(railsMesh);
    }

    // Consolidated viaduct piers + pier caps + guardrail posts into 1 static vertex-colored Uint16 mesh (-2 draw calls!)
    {
      const supportParts: THREE.BufferGeometry[] = [];
      const colProto = paintGeomSolidColor(new THREE.CylinderGeometry(0.75, 0.96, 1.0, 8), 0x7f8792);
      const capProto = paintGeomSolidColor(new THREE.BoxGeometry(1.0, 1.05, 2.3), 0x7f8792);
      const postProto = paintGeomSolidColor(new THREE.BoxGeometry(0.12, 0.50, 0.12), 0xa2acb8);
      for (let i = 0; i < pierCols.length; i++) {
        const c = pierCols[i];
        this.dummy.position.set(c.x, c.y, c.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, c.h, 1);
        this.dummy.updateMatrix();
        const g = colProto.clone();
        g.applyMatrix4(this.dummy.matrix);
        supportParts.push(g);
      }
      for (let i = 0; i < pierCaps.length; i++) {
        const c = pierCaps[i];
        this.dummy.position.set(c.x, c.y, c.z);
        this.dummy.rotation.set(0, c.yaw, 0);
        this.dummy.scale.set(c.w, 1, 1);
        this.dummy.updateMatrix();
        const g = capProto.clone();
        g.applyMatrix4(this.dummy.matrix);
        supportParts.push(g);
      }
      for (let i = 0; i < railPosts.length; i++) {
        const p = railPosts[i];
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        const g = postProto.clone();
        g.applyMatrix4(this.dummy.matrix);
        supportParts.push(g);
      }
      colProto.dispose();
      capProto.dispose();
      postProto.dispose();
      if (supportParts.length > 0) {
        const supportMat = this.trackMat(
          new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.FrontSide })
        );
        const supportMesh = new THREE.Mesh(this.trackGeo(mergeSimpleGeometriesUint16(supportParts)), supportMat);
        supportMesh.name = 'rioJoaViaductSupports';
        supportMesh.frustumCulled = true;
        this.group.add(supportMesh);
        this.scJoaBarraNearObjects.push(supportMesh);
      }
    }

    // ------------------------------------------------------------------------
    // 7. TWO SOLID REAL TUNNELS (joa_tunel_sc ~260 m & joa_tunel_joa ~420 m)
    //    - Inner arched concrete vault: width = 8.80 m (2*3.60 + 1.60), crown = 6.20 m
    //      #7c8086, roughness 0.82, FrontSide inward CCW, baked Rioluz bounce (ZERO black interior!)
    //    - Rioluz LED 4500K-5000K (#e8f1ff, emissiveIntensity 1.6), dense in first 30 m of each portal
    //    - Watertight solid rock massif buried to OCEAN_Y - 25 m + recessed thick granite headwall
    //      plugs around every portal -> ZERO floating arch, ZERO sky leaks!
    // ------------------------------------------------------------------------
    const TUNNEL_INNER_HALF_W = 4.40; // 2 * 3.60 + 1.60 = 8.80 m exact internal width
    const TUNNEL_CROWN_H = 6.20;      // 6.20 m exact crown height
    const TUNNEL_WALL_STRAIGHT_H = 2.50;
    const TUNNEL_ARCH_RISE = TUNNEL_CROWN_H - TUNNEL_WALL_STRAIGHT_H; // 3.70 m

    // 11-point smooth arched cross-section (k = 0..10: left floor -> left wall -> semicircular crown -> right wall -> right floor)
    const vaultProfileLat: number[] = [];
    const vaultProfileY: number[] = [];
    const vaultProfileU: number[] = [];
    vaultProfileLat.push(-TUNNEL_INNER_HALF_W, -TUNNEL_INNER_HALF_W);
    vaultProfileY.push(-0.45, TUNNEL_WALL_STRAIGHT_H);
    vaultProfileU.push(0.0, 0.9);
    const archSteps = 6; // 7 points from π down to 0
    for (let a = 1; a < archSteps; a++) {
      const theta = Math.PI * (1 - a / archSteps);
      vaultProfileLat.push(Math.cos(theta) * TUNNEL_INNER_HALF_W);
      vaultProfileY.push(TUNNEL_WALL_STRAIGHT_H + Math.sin(theta) * TUNNEL_ARCH_RISE);
      vaultProfileU.push(0.9 + (a / archSteps) * 4.0);
    }
    vaultProfileLat.push(TUNNEL_INNER_HALF_W, TUNNEL_INNER_HALF_W);
    vaultProfileY.push(TUNNEL_WALL_STRAIGHT_H, -0.45);
    vaultProfileU.push(4.9, 5.8);
    const vPts = vaultProfileLat.length; // 9 points

    const tunnelInnerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tunnelConcreteTex,
        color: 0x7c8086,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.24,
        // Coherent interior Rioluz bounce light so arched concrete walls read crisply with ZERO PointLights!
        emissive: 0x5d6774,
        emissiveIntensity: 0.36,
        side: THREE.FrontSide,
      })
    );
    const tunnelMassifMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: gnaisseDiffTex,
        bumpMap: gnaisseBumpTex,
        bumpScale: 1.45,
        roughnessMap: gnaisseRoughTex,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.24,
        emissive: 0x262930,
        emissiveIntensity: 0.38,
        flatShading: false,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    const tunnelPortalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8b929c,
        roughness: 0.80,
        metalness: 0.06,
        emissive: 0x232830,
        emissiveIntensity: 0.08,
      })
    );
    const tunnelScSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tunnelScSignTex,
        roughness: 0.45,
        metalness: 0.12,
        emissive: 0x6b3a0a,
        emissiveIntensity: 0.45,
      })
    );
    const tunnelJoaSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tunnelJoaSignTex,
        roughness: 0.45,
        metalness: 0.12,
        emissive: 0x6b3a0a,
        emissiveIntensity: 0.45,
      })
    );
    // Rioluz 4500K–5000K cool-neutral white LED luminaires (#e8f1ff, emissiveIntensity 1.6)
    this.tunnelLedMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4f8ff,
        emissive: 0xe8f1ff,
        emissiveIntensity: 1.6,
        roughness: 0.22,
        metalness: 0.05,
      })
    );

    const tLedMats: THREE.Matrix4[] = [];
    const tCatEyeMats: THREE.Matrix4[] = [];
    const tunnelPortalFrameParts: THREE.BufferGeometry[] = [];
    const tunnelMassifParts: THREE.BufferGeometry[] = [];
    const cRockDark = new THREE.Color(0x5a5650);
    const cRockLight = new THREE.Color(0x746d64);
    const cMassifForest = new THREE.Color(0x2f4d36);
    const cTmpRock = new THREE.Color();
    const fT = createRioSplineFrame();

    for (let tIdx = 0; tIdx < RIO_TUNNEL_RANGES.length; tIdx++) {
      const tun = RIO_TUNNEL_RANGES[tIdx];
      const tStartRing = sToRingIdx(tun.startS);
      const tEndRing = sToRingIdx(tun.endS);
      const tRings = tEndRing - tStartRing + 1;
      const vSegs = tRings - 1;
      if (vSegs <= 0) continue;

      // 7a. Inner Arched Concrete Vault (8.80 m x 6.20 m, FrontSide inward CCW, Uint16)
      const vPos = new Float32Array(tRings * vPts * 3);
      const vCol = new Float32Array(tRings * vPts * 3);
      const vUv = new Float32Array(tRings * vPts * 2);
      for (let li = 0; li < tRings; li++) {
        const f = frames[tStartRing + li];
        const vCoord = (f.s - tun.startS) / 10.0;
        const tExt = li === 0 ? -2.2 : li === tRings - 1 ? 2.2 : 0;
        const bx = f.posX + f.tangentX * tExt;
        const by = f.posY + f.tangentY * tExt;
        const bz = f.posZ + f.tangentZ * tExt;
        const rBase = li * vPts;
        // Subtle longitudinal LED pools every 12 m
        const ledPool = 0.88 + 0.12 * Math.cos(((f.s - tun.startS) / 12.0) * Math.PI * 2);
        for (let k = 0; k < vPts; k++) {
          const p = (rBase + k) * 3;
          const lt = vaultProfileLat[k];
          const py = vaultProfileY[k];
          vPos[p] = bx + f.rightX * lt + f.upX * py;
          vPos[p + 1] = by + f.rightY * lt + f.upY * py;
          vPos[p + 2] = bz + f.rightZ * lt + f.upZ * py;
          vUv[(rBase + k) * 2] = vaultProfileU[k];
          vUv[(rBase + k) * 2 + 1] = vCoord;

          // Brighter upper arch near the dual LED rows, gently darker near road curb
          const hFactor = clamp01(py / TUNNEL_CROWN_H);
          const lum = (0.72 + 0.34 * hFactor) * ledPool;
          vCol[p] = lum * 0.96;
          vCol[p + 1] = lum * 0.98;
          vCol[p + 2] = lum * 1.02;
        }
      }
      const vIdx = new Uint16Array(vSegs * (vPts - 1) * 6);
      let vp = 0;
      for (let i = 0; i < vSegs; i++) {
        const r0 = i * vPts;
        const r1 = r0 + vPts;
        for (let k = 0; k < vPts - 1; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          // Inward-facing FrontSide CCW:
          // (a1 - a0) = +T; (b0 - a0) = +C (up on left wall, +R on ceiling, down on right wall)
          // T × C points STRICTLY INWARD (+R on left wall, -U on ceiling, -R on right wall)!
          vIdx[vp++] = a0; vIdx[vp++] = a1; vIdx[vp++] = b0;
          vIdx[vp++] = b0; vIdx[vp++] = a1; vIdx[vp++] = b1;
        }
      }
      const vaultGeom = new THREE.BufferGeometry();
      vaultGeom.setAttribute('position', new THREE.BufferAttribute(vPos, 3));
      vaultGeom.setAttribute('color', new THREE.BufferAttribute(vCol, 3));
      vaultGeom.setAttribute('uv', new THREE.BufferAttribute(vUv, 2));
      vaultGeom.setIndex(new THREE.BufferAttribute(vIdx, 1));
      vaultGeom.computeVertexNormals();
      vaultGeom.computeBoundingSphere();
      const vaultMesh = new THREE.Mesh(this.trackGeo(vaultGeom), tunnelInnerMat);
      vaultMesh.name = `rioTunnelVault_${tun.id}`;
      vaultMesh.renderOrder = 3;
      vaultMesh.frustumCulled = true;
      this.group.add(vaultMesh);
      this.scJoaBarraNearObjects.push(vaultMesh);

      // 7b. ORGANIC SLOPED GRANITE PROMONTORY MASSIF FOR JOÁ TUNNELS (ZERO 90° BREAD-LOAF WALLS!)
      //     - Core massif spans [tun.startS + 0.5, tun.endS - 0.5] rising back at a natural 34°–40°
      //       longitudinal rock slope from a low 4–6 m rock brow over the concrete portal arch up to
      //       +56..+66 m mountain crown ~62 m inside the tunnel.
      //     - Right (+landDir) continental skirt extends +172 m (140–200 m) with irregular shoulders
      //       fusing seamlessly into the Tijuca/Joatinga cordilheira (ZERO floating isolated block!).
      //     - Left (+seaDir) coastal skirt descends at ~38° down to buried OCEAN_Y - 25 m (-26.35 m)
      //       enveloping the twin parallel Joá viaduct without slicing straight across.
      //     - 55 m longitudinal sloped approach & exit flanking rock wings ([startS - 55 .. startS + 0.5]
      //       and [endS - 0.5 .. endS + 55]) strictly OUTSIDE the free road corridor & twin portal,
      //       leaving BOTH the 8.80 x 6.20 m portal mouth and roadway 100% OPEN!
      const mStartS = tun.startS + 0.5;
      const mEndS = tun.endS - 0.5;
      const mSegs = Math.max(14, Math.ceil((mEndS - mStartS) / 9.5));
      const mRings = mSegs + 1;
      const mCols = 15;
      const buriedBaseY = OCEAN_Y - 25.0; // -26.35 m strictly buried!
      const wingLenM = 55.0;
      const wingSegs = 7;
      const wingRings = wingSegs + 1;

      // 15 asymmetric cross-section columns: sea (-56 m) -> tunnel arch -> continental fusion (+172 m)
      const outerLats: readonly number[] = [
        -56, -44, -33, -23, -15, -8.5, -4.65, 0, 5.5, 14, 30, 56, 92, 132, 172,
      ];
      // Peak heights deep inside mountain crown (modulated longitudinally by 37° slope from portal brow!)
      const outerPeakH: readonly number[] = [
        -99, 6, 18, 30, 40, 48, 54, 58, 62, 64, 60, 50, 34, 16, -99,
      ];
      // Low organic rock brow height right at the portal cut (smooth 4–6 m overburden over concrete arch!)
      const outerPortalH: readonly number[] = [
        -99, 1, 7, 13, 15, 13, 11.5, 11.0, 12.5, 18, 28, 36, 26, 12, -99,
      ];
      const outerGreen: readonly number[] = [
        0.04, 0.14, 0.28, 0.44, 0.58, 0.68, 0.74, 0.78, 0.80, 0.78, 0.72, 0.60, 0.44, 0.24, 0.06,
      ];

      // 15 inner portal cutout ring points tracing the EXACT outer arch perimeter (ZERO triangles inside hole!)
      const cutHW = TUNNEL_INNER_HALF_W + 0.25; // 4.65 m
      const cutRise = TUNNEL_ARCH_RISE + 0.25;  // 3.95 m -> crown = 6.45 m
      const innerLats: readonly number[] = [
        -56, -44, -33, -23, -15, -cutHW,
        -cutHW, 0, cutHW,
        cutHW, 30, 56, 92, 132, 172,
      ];
      const innerYsRel: readonly number[] = [
        -99, -99, -99, -99, -99, -0.45,
        TUNNEL_WALL_STRAIGHT_H + cutRise * 0.55,
        TUNNEL_WALL_STRAIGHT_H + cutRise,
        TUNNEL_WALL_STRAIGHT_H + cutRise * 0.55,
        -0.45, -99, -99, -99, -99, -99,
      ];

      // Right continental wing (+landDir, cols 9..14 = 6 cols + inner edge at cutHW+0.35 = 7 cols)
      // Left coastal spur (+seaDir, cols 0..3 = [-56, -44, -33, -23] + inner toe -19.5 = 5 cols,
      //   strictly outside BOTH the main road AND the -15 m duplicated parallel Joá portal!)
      const rWingCols = 7;
      const lWingCols = 5;
      const rWingLats: readonly number[] = [cutHW + 0.45, 14, 30, 56, 92, 132, 172];
      const rWingRefIdx: readonly number[] = [8, 9, 10, 11, 12, 13, 14];
      const lWingLats: readonly number[] = [-56, -44, -33, -23, -19.5];
      const lWingRefIdx: readonly number[] = [0, 1, 2, 3, 3];

      const shellVerts = mRings * mCols;
      const capVerts = mCols * 2;
      const rWingVerts = wingRings * rWingCols;
      const lWingVerts = wingRings * lWingCols;
      const totalMVerts = shellVerts + capVerts * 2 + rWingVerts * 2 + lWingVerts * 2;

      const shellTris = mSegs * (mCols - 1) * 2;
      const capTris = (mCols - 1) * 2;
      const rWingTris = wingSegs * (rWingCols - 1) * 2;
      const lWingTris = wingSegs * (lWingCols - 1) * 2;
      const totalMTris = shellTris + capTris * 2 + rWingTris * 2 + lWingTris * 2;

      const mPos = new Float32Array(totalMVerts * 3);
      const mCol = new Float32Array(totalMVerts * 3);
      const mUv = new Float32Array(totalMVerts * 2);
      const mIdx = new Uint16Array(totalMTris * 3);

      const mFrames: RioSplineFrame[] = new Array(mRings);
      for (let li = 0; li < mRings; li++) {
        const s = mStartS + (li / mSegs) * (mEndS - mStartS);
        const f = createRioSplineFrame();
        sampleRioSplineInto(f, s);
        mFrames[li] = f;
        const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
        const rx = -f.tangentZ / hLen;
        const rz = f.tangentX / hLen;
        const rBase = li * mCols;

        // Smooth 34°–40° longitudinal rock slope climbing from low portal brow into full mountain crest
        const distIn = Math.min(s - mStartS, mEndS - s);
        const longSlopeT = smoothstep(0, 62.0, distIn);

        for (let k = 0; k < mCols; k++) {
          const lat = outerLats[k];
          const isToe = k === 0 || k === mCols - 1;
          // Smooth multi-frequency irregular granite shoulders (ZERO flat straight roofline!)
          const organicWave =
            isToe
              ? 0
              : Math.sin(s * 0.024 + k * 0.85 + tIdx * 1.9) * 4.2 +
                Math.cos(s * 0.052 - k * 1.2 + tIdx * 3.1) * 2.4;
          const targetRelH = lerp(outerPortalH[k], outerPeakH[k], longSlopeT) + organicWave;
          const minArchClear = Math.abs(lat) <= 6.5 ? f.posY + TUNNEL_CROWN_H + 2.4 : buriedBaseY;
          const wy = isToe ? buriedBaseY : Math.max(minArchClear, f.posY + targetRelH);

          const vIdx = rBase + k;
          const p = vIdx * 3;
          mPos[p] = f.posX + rx * lat;
          mPos[p + 1] = wy;
          mPos[p + 2] = f.posZ + rz * lat;
          mUv[vIdx * 2] = (lat + 56) / 18.0;
          mUv[vIdx * 2 + 1] = (s - mStartS) / 18.0;

          const rMix = 0.5 + 0.35 * Math.sin(s * 0.038 + k * 1.1 + tIdx);
          cTmpRock.copy(cRockDark).lerp(cRockLight, clamp01(rMix));
          const gMix = outerGreen[k] * smoothstep(f.posY + 12, f.posY + 44, wy);
          cTmpRock.lerp(cMassifForest, gMix * 0.76);
          mCol[p] = cTmpRock.r;
          mCol[p + 1] = cTmpRock.g;
          mCol[p + 2] = cTmpRock.b;
        }
      }

      // Outer mountain shell triangles (FrontSide CCW outward: R × T = +Y)
      let mp = 0;
      for (let i = 0; i < mSegs; i++) {
        const r0 = i * mCols;
        const r1 = r0 + mCols;
        for (let k = 0; k < mCols - 1; k++) {
          const a0 = r0 + k;
          const b0 = a0 + 1;
          const a1 = r1 + k;
          const b1 = a1 + 1;
          mIdx[mp++] = a0; mIdx[mp++] = b0; mIdx[mp++] = a1;
          mIdx[mp++] = b0; mIdx[mp++] = b1; mIdx[mp++] = a1;
        }
      }

      // Front & Back LOW-BROW ANNULAR PORTAL SEAM CAPS — 100% open portal mouth, only ~4–6 m rock brow!
      const writeAnnularCap = (ringIdx: number, capOffsetVert: number, faceBackward: boolean): void => {
        const f = mFrames[ringIdx];
        const hLen = Math.max(1e-9, Math.hypot(f.tangentX, f.tangentZ));
        const rx = -f.tangentZ / hLen;
        const rz = f.tangentX / hLen;
        const outerRingBase = ringIdx * mCols;

        for (let k = 0; k < mCols; k++) {
          const srcV = outerRingBase + k;
          const srcP = srcV * 3;
          const dstOuterV = capOffsetVert + mCols + k;
          const dstOuter = dstOuterV * 3;
          mPos[dstOuter] = mPos[srcP];
          mPos[dstOuter + 1] = mPos[srcP + 1];
          mPos[dstOuter + 2] = mPos[srcP + 2];
          mCol[dstOuter] = mCol[srcP];
          mCol[dstOuter + 1] = mCol[srcP + 1];
          mCol[dstOuter + 2] = mCol[srcP + 2];
          mUv[dstOuterV * 2] = (outerLats[k] + 56) / 16.0;
          mUv[dstOuterV * 2 + 1] = (mPos[srcP + 1] - f.posY) / 14.0;

          const iLat = innerLats[k];
          const iY = innerYsRel[k] < -50 ? buriedBaseY : f.posY + innerYsRel[k];
          const dstInnerV = capOffsetVert + k;
          const dstInner = dstInnerV * 3;
          mPos[dstInner] = f.posX + rx * iLat;
          mPos[dstInner + 1] = iY;
          mPos[dstInner + 2] = f.posZ + rz * iLat;
          mUv[dstInnerV * 2] = (iLat + 56) / 16.0;
          mUv[dstInnerV * 2 + 1] = (iY - f.posY) / 14.0;

          cTmpRock.copy(cRockDark).lerp(cRockLight, 0.58);
          mCol[dstInner] = cTmpRock.r;
          mCol[dstInner + 1] = cTmpRock.g;
          mCol[dstInner + 2] = cTmpRock.b;
        }

        for (let k = 0; k < mCols - 1; k++) {
          const i0 = capOffsetVert + k;
          const i1 = i0 + 1;
          const o0 = capOffsetVert + mCols + k;
          const o1 = o0 + 1;
          if (faceBackward) {
            mIdx[mp++] = i0; mIdx[mp++] = i1; mIdx[mp++] = o0;
            mIdx[mp++] = i1; mIdx[mp++] = o1; mIdx[mp++] = o0;
          } else {
            mIdx[mp++] = i0; mIdx[mp++] = o0; mIdx[mp++] = i1;
            mIdx[mp++] = i1; mIdx[mp++] = o0; mIdx[mp++] = o1;
          }
        }
      };

      writeAnnularCap(0, shellVerts, true);
      writeAnnularCap(mRings - 1, shellVerts + capVerts, false);

      // Helper: build 55 m sloped longitudinal approach/exit flanking wings strictly outside road corridor!
      const writeSlopedFlankWing = (
        sFrom: number,
        sTo: number,
        isApproach: boolean,
        wingLats: readonly number[],
        refCols: readonly number[],
        baseVertOffset: number
      ): void => {
        const wCols = wingLats.length;
        const seamRingIdx = isApproach ? 0 : mRings - 1;
        const seamRingBase = seamRingIdx * mCols;
        const fW = createRioSplineFrame();

        for (let li = 0; li < wingRings; li++) {
          const u = li / wingSegs; // 0 = sFrom -> 1 = sTo
          const s = sFrom + u * (sTo - sFrom);
          // distRatio: 0 at outer tip (55 m away), 1 at portal seam!
          const seamT = isApproach ? u : 1 - u;
          // Smooth 32°–38° natural mountain shoulder slope from portal seam down into ground
          const slopeEnv = Math.pow(smoothstep(0, 1, seamT), 1.15);
          sampleRioSplineInto(fW, s);
          const hLen = Math.max(1e-9, Math.hypot(fW.tangentX, fW.tangentZ));
          const rx = -fW.tangentZ / hLen;
          const rz = fW.tangentX / hLen;

          for (let k = 0; k < wCols; k++) {
            const lat = wingLats[k];
            const isOuterToe =
              (wingLats[0] < 0 && (k === 0 || k === wCols - 1)) ||
              (wingLats[0] > 0 && (k === 0 || k === wCols - 1));
            const wx = fW.posX + rx * lat;
            const wz = fW.posZ + rz * lat;

            let wy: number;
            if (isOuterToe && ((wingLats[0] < 0 && k === 0) || (wingLats[0] > 0 && k === wCols - 1))) {
              wy = buriedBaseY;
            } else if (wingLats[0] > 0 && k === 0) {
              // Inner right road-side skirt hugs just outside the curb & tapers cleanly below roadY
              const seamInnerY = mPos[(seamRingBase + refCols[0]) * 3 + 1];
              wy = lerp(fW.posY - 2.6, Math.min(seamInnerY, fW.posY + 7.5), slopeEnv);
            } else if (wingLats[0] < 0 && k === wCols - 1) {
              // Inner left coastal spur toe strictly outside the -15 m twin parallel Joá viaduct
              wy = buriedBaseY;
            } else {
              const seamY = mPos[(seamRingBase + refCols[k]) * 3 + 1];
              const baseGroundY = wingLats[0] < 0 ? buriedBaseY : Math.max(buriedBaseY, fW.posY - 3.5);
              const shoulderWave =
                Math.sin(s * 0.032 + k * 1.1 + tIdx) * 2.8 * slopeEnv * (1 - slopeEnv * 0.6);
              wy = lerp(baseGroundY, seamY, slopeEnv) + shoulderWave;
            }

            // Strictly obey global anti-clipping rule so 55 m wings NEVER intrude on road or portals!
            wy = clampOutsideRoadCorridor(wx, wy, wz, s);

            const vIdx = baseVertOffset + li * wCols + k;
            const p = vIdx * 3;
            mPos[p] = wx;
            mPos[p + 1] = wy;
            mPos[p + 2] = wz;
            mUv[vIdx * 2] = (lat + 56) / 18.0;
            mUv[vIdx * 2 + 1] = (s - mStartS) / 18.0;

            const rMix = 0.5 + 0.30 * Math.sin(s * 0.04 + k * 0.9);
            cTmpRock.copy(cRockDark).lerp(cRockLight, clamp01(rMix));
            const gMix = smoothstep(fW.posY + 8, fW.posY + 34, wy) * 0.72;
            cTmpRock.lerp(cMassifForest, gMix);
            mCol[p] = cTmpRock.r;
            mCol[p + 1] = cTmpRock.g;
            mCol[p + 2] = cTmpRock.b;
          }
        }

        // FrontSide CCW upward: (+R) × (+T) = +Y
        for (let i = 0; i < wingSegs; i++) {
          const r0 = baseVertOffset + i * wCols;
          const r1 = r0 + wCols;
          for (let k = 0; k < wCols - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            mIdx[mp++] = a0; mIdx[mp++] = b0; mIdx[mp++] = a1;
            mIdx[mp++] = b0; mIdx[mp++] = b1; mIdx[mp++] = a1;
          }
        }
      };

      const wingBase0 = shellVerts + capVerts * 2;
      // Entrance 55 m sloped wings (right continental + left coastal spur)
      writeSlopedFlankWing(mStartS - wingLenM, mStartS, true, rWingLats, rWingRefIdx, wingBase0);
      writeSlopedFlankWing(mStartS - wingLenM, mStartS, true, lWingLats, lWingRefIdx, wingBase0 + rWingVerts);
      // Exit 55 m sloped wings (right continental + left coastal spur)
      writeSlopedFlankWing(mEndS, mEndS + wingLenM, false, rWingLats, rWingRefIdx, wingBase0 + rWingVerts + lWingVerts);
      writeSlopedFlankWing(mEndS, mEndS + wingLenM, false, lWingLats, lWingRefIdx, wingBase0 + rWingVerts * 2 + lWingVerts);

      const massifGeom = new THREE.BufferGeometry();
      massifGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
      massifGeom.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
      massifGeom.setAttribute('uv', new THREE.BufferAttribute(mUv, 2));
      massifGeom.setIndex(new THREE.BufferAttribute(mIdx, 1));
      massifGeom.computeVertexNormals();
      tunnelMassifParts.push(massifGeom);

      // 7c. CLEAN ARCHITECTURAL CONCRETE PORTAL COLLARS (OPEN ARCH ONLY — ZERO SOLID PLUGS!)
      const portalDefs: { s: number; isEntry: boolean }[] = [
        { s: tun.startS, isEntry: true },
        { s: tun.endS, isEntry: false },
      ];
      for (const pd of portalDefs) {
        const fP = createRioSplineFrame();
        sampleRioSplineInto(fP, pd.s);
        const pGroup = new THREE.Group();
        pGroup.name = `rioTunnelPortal_${tun.id}_${pd.isEntry ? 'in' : 'out'}`;
        orientToFrame(pGroup, fP);

        const archHole = new THREE.Path();
        const holeHW = TUNNEL_INNER_HALF_W + 0.08;
        archHole.moveTo(-holeHW, -0.5);
        archHole.lineTo(-holeHW, TUNNEL_WALL_STRAIGHT_H);
        for (let a = 1; a < archSteps; a++) {
          const theta = Math.PI * (1 - a / archSteps);
          archHole.lineTo(
            Math.cos(theta) * holeHW,
            TUNNEL_WALL_STRAIGHT_H + Math.sin(theta) * (TUNNEL_ARCH_RISE + 0.08)
          );
        }
        archHole.lineTo(holeHW, TUNNEL_WALL_STRAIGHT_H);
        archHole.lineTo(holeHW, -0.5);
        archHole.closePath();

        // Thin U-shaped concrete portal arch collar strictly outside the open 8.80 m x 6.20 m mouth
        const frameOuterW = TUNNEL_INNER_HALF_W + 2.4;
        const frameTopY = TUNNEL_CROWN_H + 2.6;
        const frameShape = new THREE.Shape();
        frameShape.moveTo(-frameOuterW, -2.5);
        frameShape.lineTo(-holeHW, -2.5);
        frameShape.lineTo(-holeHW, TUNNEL_WALL_STRAIGHT_H);
        for (let a = 1; a < archSteps; a++) {
          const theta = Math.PI * (1 - a / archSteps);
          frameShape.lineTo(
            Math.cos(theta) * holeHW,
            TUNNEL_WALL_STRAIGHT_H + Math.sin(theta) * (TUNNEL_ARCH_RISE + 0.08)
          );
        }
        frameShape.lineTo(holeHW, TUNNEL_WALL_STRAIGHT_H);
        frameShape.lineTo(holeHW, -2.5);
        frameShape.lineTo(frameOuterW, -2.5);
        frameShape.lineTo(frameOuterW, frameTopY);
        frameShape.lineTo(-frameOuterW, frameTopY);
        frameShape.closePath();

        const frameGeom = new THREE.ExtrudeGeometry(frameShape, {
          depth: 2.6,
          bevelEnabled: false,
          curveSegments: 1,
        });
        frameGeom.translate(0, 0, pd.isEntry ? -1.8 : -0.8);
        pGroup.updateMatrix();
        frameGeom.applyMatrix4(pGroup.matrix);
        tunnelPortalFrameParts.push(frameGeom);

        if (pd.isEntry) {
          const plaque = new THREE.Mesh(
            this.trackGeo(new THREE.PlaneGeometry(7.6, 1.55)),
            tIdx === 0 ? tunnelScSignMat : tunnelJoaSignMat
          );
          plaque.position.set(0, TUNNEL_CROWN_H + 1.45, 0.88);
          pGroup.add(plaque);
          this.group.add(pGroup);
          this.scJoaBarraNearObjects.push(pGroup);
        }
      }

      // 7d. Rioluz 4500K-5000K LED Luminaires (2 longitudinal rows, dense in first 30 m of each portal!)
      //     + Reflective cat's-eyes along curbs & centerline
      let sCursor = tun.startS + 4.0;
      while (sCursor <= tun.endS - 4.0) {
        sampleRioSplineInto(fT, sCursor);
        basisX.set(fT.rightX, fT.rightY, fT.rightZ).normalize();
        basisY.set(fT.upX, fT.upY, fT.upZ).normalize();
        basisZ.set(-fT.tangentX, -fT.tangentY, -fT.tangentZ).normalize();
        orientMatrix.makeBasis(basisX, basisY, basisZ);

        // 2 continuous rows along the upper arch shoulders (lat = ±2.15 m, y = 5.65 m)
        for (const lx of [-2.15, 2.15]) {
          const m = orientMatrix.clone();
          m.setPosition(
            fT.posX + fT.rightX * lx + fT.upX * 5.65,
            fT.posY + fT.rightY * lx + fT.upY * 5.65,
            fT.posZ + fT.rightZ * lx + fT.upZ * 5.65
          );
          tLedMats.push(m);
        }

        // Roadway reflective cat's-eyes along both borders & center
        for (const cx of [-fT.halfRoadW + 0.12, 0, fT.halfRoadW - 0.12]) {
          const m = orientMatrix.clone();
          m.setPosition(
            fT.posX + fT.rightX * cx + fT.upX * 0.05,
            fT.posY + fT.rightY * cx + fT.upY * 0.05,
            fT.posZ + fT.rightZ * cx + fT.upZ * 0.05
          );
          tCatEyeMats.push(m);
        }

        // Dense adaptation spacing (5.0 m) in the first & last 30 m of each tunnel, 11.5 m in core!
        const distFromIn = sCursor - tun.startS;
        const distFromOut = tun.endS - sCursor;
        const nearPortal = distFromIn <= 30.0 || distFromOut <= 30.0;
        sCursor += nearPortal ? 5.0 : 11.5;
      }
    }
    if (tunnelMassifParts.length > 0) {
      const massifsMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(tunnelMassifParts)),
        tunnelMassifMat
      );
      massifsMesh.name = 'rioTunnelMassifs';
      massifsMesh.frustumCulled = true;
      this.group.add(massifsMesh);
    }
    if (tunnelPortalFrameParts.length > 0) {
      const portalsMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(tunnelPortalFrameParts)),
        tunnelPortalMat
      );
      portalsMesh.name = 'rioTunnelPortalsFrames';
      portalsMesh.frustumCulled = true;
      this.group.add(portalsMesh);
      this.scJoaBarraNearObjects.push(portalsMesh);
    }

    const tLedInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.BoxGeometry(0.28, 0.10, 2.8)),
      this.tunnelLedMat,
      Math.max(1, tLedMats.length)
    );
    tLedInst.name = 'rioJoaTunnelsLed4500K';
    for (let i = 0; i < tLedMats.length; i++) tLedInst.setMatrixAt(i, tLedMats[i]);
    tLedInst.instanceMatrix.needsUpdate = true;
    tLedInst.computeBoundingSphere();
    tLedInst.frustumCulled = true;
    this.group.add(tLedInst);
    this.scJoaBarraNearObjects.push(tLedInst);

    const catEyeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xdbeafe,
        emissiveIntensity: 1.5,
        roughness: 0.25,
        metalness: 0.1,
      })
    );
    const tCatEyeInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.BoxGeometry(0.14, 0.06, 0.22)),
      catEyeMat,
      Math.max(1, tCatEyeMats.length)
    );
    tCatEyeInst.name = 'rioJoaTunnelsCatEyes';
    for (let i = 0; i < tCatEyeMats.length; i++) tCatEyeInst.setMatrixAt(i, tCatEyeMats[i]);
    tCatEyeInst.instanceMatrix.needsUpdate = true;
    tCatEyeInst.computeBoundingSphere();
    tCatEyeInst.frustumCulled = true;
    this.group.add(tCatEyeInst);
    this.scJoaBarraNearObjects.push(tCatEyeInst);

    // ------------------------------------------------------------------------
    // 7e. DUPLICATED COMPLEXO DO JOÁ — CONSOLIDATED PARALLEL BRIDGE + TWIN PORTALS (-3 draw calls!)
    // ------------------------------------------------------------------------
    {
      const PARALLEL_LAT = -15.0; // +15.0 m in +seaDir (-R)
      const pHalfW = 4.3;

      const buildExtrudedDeckAtOffset = (
        sStart: number,
        sEnd: number,
        latCenter: number,
        yOffset: number,
        deckDepth: number
      ): THREE.BufferGeometry => {
        const i0 = sToRingIdx(sStart);
        const i1 = sToRingIdx(sEnd);
        const rCount = Math.max(2, i1 - i0 + 1);
        const segs = rCount - 1;
        const dCols = 8;
        const dPos = new Float32Array(rCount * dCols * 3);
        const lats = [
          latCenter - pHalfW + 0.15, latCenter - pHalfW, latCenter - pHalfW,
          latCenter - pHalfW + 0.85, latCenter + pHalfW - 0.85,
          latCenter + pHalfW, latCenter + pHalfW, latCenter + pHalfW - 0.15,
        ];
        const ys = [
          yOffset + 0.92, yOffset + 0.92, yOffset - 0.45,
          yOffset - deckDepth, yOffset - deckDepth,
          yOffset - 0.45, yOffset + 0.92, yOffset + 0.92,
        ];
        for (let li = 0; li < rCount; li++) {
          const f = frames[i0 + li];
          const rBase = li * dCols;
          for (let k = 0; k < dCols; k++) {
            const p = (rBase + k) * 3;
            dPos[p] = f.posX + f.rightX * lats[k] + f.upX * ys[k];
            dPos[p + 1] = f.posY + f.rightY * lats[k] + f.upY * ys[k];
            dPos[p + 2] = f.posZ + f.rightZ * lats[k] + f.upZ * ys[k];
          }
        }
        const dIdx = new Uint16Array(segs * (dCols - 1) * 6);
        let dp = 0;
        for (let i = 0; i < segs; i++) {
          const r0 = i * dCols;
          const r1 = r0 + dCols;
          for (let k = 0; k < dCols - 1; k++) {
            const a0 = r0 + k;
            const b0 = a0 + 1;
            const a1 = r1 + k;
            const b1 = a1 + 1;
            dIdx[dp++] = a0; dIdx[dp++] = a1; dIdx[dp++] = b0;
            dIdx[dp++] = b0; dIdx[dp++] = a1; dIdx[dp++] = b1;
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
        g.setIndex(new THREE.BufferAttribute(dIdx, 1));
        g.computeVertexNormals();
        g.computeBoundingSphere();
        return g;
      };

      // 1+2+5. Consolidated 1971 Double-Deck Elevado + Parallel Ponte + Parallel Piers (1 mesh, -2 draw calls!)
      const parBridgeParts: THREE.BufferGeometry[] = [
        buildExtrudedDeckAtOffset(RIO_ELEVADO_START_S, RIO_ELEVADO_END_S, PARALLEL_LAT, 0.35, 1.45),
        buildExtrudedDeckAtOffset(RIO_ELEVADO_START_S, RIO_ELEVADO_END_S, PARALLEL_LAT, -5.05, 1.55),
        buildExtrudedDeckAtOffset(RIO_PONTE_START_S, RIO_PONTE_END_S, PARALLEL_LAT, 0.15, 1.55),
      ];

      // 3 & 4. Twin Tunnel Portals consolidated into 1 vertex-colored Uint16 mesh (-1 draw call!)
      const twinPortalParts: THREE.BufferGeometry[] = [];
      const pFrameTmp = createRioSplineFrame();
      const tMat = new THREE.Matrix4();
      const tBX = new THREE.Vector3();
      const tBY = new THREE.Vector3();
      const tBZ = new THREE.Vector3();

      for (const tun of RIO_TUNNEL_RANGES) {
        for (const isEntry of [true, false]) {
          sampleRioSplineInto(pFrameTmp, isEntry ? tun.startS : tun.endS);
          tBX.set(pFrameTmp.rightX, pFrameTmp.rightY, pFrameTmp.rightZ).normalize();
          tBY.set(pFrameTmp.upX, pFrameTmp.upY, pFrameTmp.upZ).normalize();
          tBZ.set(-pFrameTmp.tangentX, -pFrameTmp.tangentY, -pFrameTmp.tangentZ).normalize();
          tMat.makeBasis(tBX, tBY, tBZ);
          tMat.setPosition(
            pFrameTmp.posX + pFrameTmp.rightX * PARALLEL_LAT,
            pFrameTmp.posY,
            pFrameTmp.posZ + pFrameTmp.rightZ * PARALLEL_LAT
          );

          const jL = new THREE.BoxGeometry(1.6, 8.2, 3.2);
          jL.translate(-4.7, 3.4, 0);
          jL.applyMatrix4(tMat);
          const jR = new THREE.BoxGeometry(1.6, 8.2, 3.2);
          jR.translate(4.7, 3.4, 0);
          jR.applyMatrix4(tMat);
          const lintel = new THREE.BoxGeometry(11.0, 2.2, 3.2);
          lintel.translate(0, 6.8, 0);
          lintel.applyMatrix4(tMat);
          twinPortalParts.push(
            paintGeomSolidColor(jL, 0x868c94),
            paintGeomSolidColor(jR, 0x868c94),
            paintGeomSolidColor(lintel, 0x868c94)
          );

          const backPlane = new THREE.BoxGeometry(7.8, 5.8, 0.4);
          backPlane.translate(0, 2.9, isEntry ? -1.1 : 1.1);
          backPlane.applyMatrix4(tMat);
          twinPortalParts.push(paintGeomSolidColor(backPlane, 0x1e2532));
        }
      }
      const twinPortalMat = this.trackMat(
        new THREE.MeshLambertMaterial({
          color: 0xffffff,
          vertexColors: true,
          emissive: 0x1c222c,
          emissiveIntensity: 0.22,
          side: THREE.FrontSide,
        })
      );
      const twinPortalMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(twinPortalParts)),
        twinPortalMat
      );
      twinPortalMesh.name = 'rioJoaTwinPortals';
      twinPortalMesh.frustumCulled = true;
      this.group.add(twinPortalMesh);
      this.scJoaBarraNearObjects.push(twinPortalMesh);

      // Parallel Piers baked into parBridgeParts + deck lights (1 InstancedMesh)
      const parPierProto = new THREE.CylinderGeometry(0.78, 1.0, 1.0, 8);
      const parLightData: { x: number; y: number; z: number; yaw: number }[] = [];
      const parSpans: readonly [number, number][] = [
        [RIO_ELEVADO_START_S + 16, RIO_ELEVADO_END_S - 16],
        [RIO_PONTE_START_S + 16, RIO_PONTE_END_S - 16],
      ];
      for (const [s0, s1] of parSpans) {
        for (let s = s0; s <= s1; s += 28) {
          sampleRioSplineInto(pFrameTmp, s);
          const topY = pFrameTmp.posY - 0.5;
          const botY = OCEAN_Y - 15.0;
          const h = Math.max(4.0, topY - botY);
          const cy = botY + h * 0.5;
          for (const dOff of [-2.8, 2.8]) {
            const lt = PARALLEL_LAT + dOff;
            this.dummy.position.set(
              pFrameTmp.posX + pFrameTmp.rightX * lt,
              cy,
              pFrameTmp.posZ + pFrameTmp.rightZ * lt
            );
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1, h, 1);
            this.dummy.updateMatrix();
            const gP = parPierProto.clone();
            gP.applyMatrix4(this.dummy.matrix);
            parBridgeParts.push(gP);
          }
          parLightData.push({
            x: pFrameTmp.posX + pFrameTmp.rightX * (PARALLEL_LAT + 3.9),
            y: pFrameTmp.posY + 2.4,
            z: pFrameTmp.posZ + pFrameTmp.rightZ * (PARALLEL_LAT + 3.9),
            yaw: headingYawFromFrame(pFrameTmp),
          });
        }
      }
      parPierProto.dispose();

      const parBridgeMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(parBridgeParts)),
        concreteMat
      );
      parBridgeMesh.name = 'rioJoaParallelBridge';
      parBridgeMesh.frustumCulled = true;
      this.group.add(parBridgeMesh);
      this.scJoaBarraNearObjects.push(parBridgeMesh);

      const parLightInst = new THREE.InstancedMesh(
        this.trackGeo(new THREE.BoxGeometry(0.28, 0.22, 0.75)),
        this.lampGlowMat,
        Math.max(1, parLightData.length)
      );
      parLightInst.name = 'rioJoaParallelLights';
      for (let i = 0; i < parLightData.length; i++) {
        const l = parLightData[i];
        this.dummy.position.set(l.x, l.y, l.z);
        this.dummy.rotation.set(0, l.yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        parLightInst.setMatrixAt(i, this.dummy.matrix);
      }
      parLightInst.instanceMatrix.needsUpdate = true;
      parLightInst.computeBoundingSphere();
      parLightInst.frustumCulled = true;
      this.group.add(parLightInst);
      this.scJoaBarraNearObjects.push(parLightInst);
    }

    // ------------------------------------------------------------------------
    // 8. EXPANDED ATLANTIC OCEAN (20,000 x 12,000 m, 1 DRAW CALL, UINT16)
    //    Centered at (-500, -1.35, +3500): covers X ∈ [-10500, +9500], Z ∈ [-2500, +9500]
    // ------------------------------------------------------------------------
    const oceanGeom = this.trackGeo(new THREE.PlaneGeometry(20000, 12000, 48, 32));
    oceanGeom.rotateX(-Math.PI / 2);
    oceanGeom.computeBoundingSphere();

    // S3-V5.1: 256×1 RGBA coastline distance LUT (1 KB VRAM, +0 DC, zero FBO) matching rioOrlaSandBeach exact y === oceanY waterline!
    const SHORE_LUT_W = 256;
    const SHORE_X_MIN = 2360.0;
    const SHORE_X_MAX = 4780.0;
    const SHORE_Z_MIN = -1200.0;
    const SHORE_Z_SPAN = 500.0;
    const shoreLutData = new Uint8Array(SHORE_LUT_W * 4);
    {
      const sWater0 = 1039.07 - 11.0;
      const sWater1 = 1039.07 + 11.0;
      const sBeachMin = -290.0;
      const sBeachMax = sOrlaEnd - 95.0;
      const sampleCount = 512;
      const lutS: number[] = new Array(sampleCount);
      const lutX: number[] = new Array(sampleCount);
      const lutZ: number[] = new Array(sampleCount);
      const lutCos: number[] = new Array(sampleCount);
      const fSh = createRioSplineFrame();
      for (let k = 0; k < sampleCount; k++) {
        const sVal = sBeachMin + (k / (sampleCount - 1)) * (sBeachMax - sBeachMin);
        sampleOrlaExtendedFrameInto(fSh, sVal);
        const tArpSc = 1.0 - smoothstep(-290.0, -220.0, sVal);
        const sc = 1.0 + (0.24 - 1.0) * tArpSc;
        const tArpSh = 1.0 - smoothstep(-290.0, -235.0, sVal);
        const shiftSea = -14.0 * tArpSh * tArpSh;
        // Exact waterline where yAtBeachBand crosses oceanY (off = 48.29 * sc from edge = -25.80 + shiftSea)
        const dWater = -25.80 + shiftSea - 48.29 * sc;
        lutS[k] = sVal;
        lutX[k] = fSh.posX + fSh.rightX * dWater;
        lutZ[k] = fSh.posZ + fSh.rightZ * dWater;
        lutCos[k] = Math.min(1.0, Math.max(0.5, Math.abs(fSh.rightZ)));
      }
      for (let i = 0; i < SHORE_LUT_W; i++) {
        const xTarget = SHORE_X_MIN + (i / (SHORE_LUT_W - 1)) * (SHORE_X_MAX - SHORE_X_MIN);
        // lutX decreases monotonically as k increases (East Arpoador ~4750 -> West Leblon ~2420)
        let bestK = 0;
        let bestDist = 1e9;
        for (let k = 0; k < sampleCount; k++) {
          const dx = Math.abs(lutX[k] - xTarget);
          if (dx < bestDist) {
            bestDist = dx;
            bestK = k;
          }
        }
        // Linear interpolation with immediate neighbor bracketing xTarget
        let zVal = lutZ[bestK];
        let sVal = lutS[bestK];
        let cosVal = lutCos[bestK];
        const nb =
          bestK + 1 < sampleCount && (lutX[bestK] - xTarget) * (lutX[bestK + 1] - xTarget) <= 0
            ? bestK + 1
            : bestK > 0 && (lutX[bestK] - xTarget) * (lutX[bestK - 1] - xTarget) <= 0
              ? bestK - 1
              : bestK;
        if (nb !== bestK) {
          const denom = lutX[nb] - lutX[bestK];
          const t = Math.abs(denom) > 1e-5 ? Math.max(0, Math.min(1, (xTarget - lutX[bestK]) / denom)) : 0;
          zVal = lutZ[bestK] + (lutZ[nb] - lutZ[bestK]) * t;
          sVal = lutS[bestK] + (lutS[nb] - lutS[bestK]) * t;
          cosVal = lutCos[bestK] + (lutCos[nb] - lutCos[bestK]) * t;
        }
        // Smooth beach mask: 1.0 along Ipanema/Leblon, 0.0 inside Canal mouth [sWater0..sWater1] & beyond beach ends
        let mask = 1.0;
        if (bestDist > 22.0) {
          mask = 0.0;
        } else {
          const endFade = smoothstep(sBeachMin, sBeachMin + 35.0, sVal) * (1.0 - smoothstep(sBeachMax - 35.0, sBeachMax, sVal));
          const canalDist = Math.abs(sVal - 0.5 * (sWater0 + sWater1));
          const canalCut = smoothstep(10.5, 16.5, canalDist);
          mask = endFade * canalCut;
        }
        const zNorm = Math.max(0, Math.min(0.9999, (zVal - SHORE_Z_MIN) / SHORE_Z_SPAN));
        const z16 = zNorm * 255.0;
        const hi = Math.floor(z16);
        const lo = Math.floor((z16 - hi) * 255.0);
        shoreLutData[i * 4] = hi;
        shoreLutData[i * 4 + 1] = lo;
        shoreLutData[i * 4 + 2] = Math.round(cosVal * 255.0);
        shoreLutData[i * 4 + 3] = Math.round(mask * 255.0);
      }
    }
    const orlaShoreLutTex = this.trackTex(
      new THREE.DataTexture(shoreLutData, SHORE_LUT_W, 1, THREE.RGBAFormat, THREE.UnsignedByteType)
    );
    orlaShoreLutTex.wrapS = THREE.ClampToEdgeWrapping;
    orlaShoreLutTex.wrapT = THREE.ClampToEdgeWrapping;
    orlaShoreLutTex.minFilter = THREE.NearestFilter;
    orlaShoreLutTex.magFilter = THREE.NearestFilter;
    orlaShoreLutTex.generateMipmaps = false;
    orlaShoreLutTex.needsUpdate = true;

    this.oceanMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x020916,
        emissive: 0x020814,
        emissiveIntensity: 0.02,
        roughness: 0.098,
        metalness: 0.04,
        envMapIntensity: 0.22,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    this.oceanMat.customProgramCacheKey = () => 'rio_ocean_night_v10_s3v8b';
    this.oceanMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = rioLiveShaderUniforms.uTime;
      shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;
      shader.uniforms.uHeightFogColor = rioLiveShaderUniforms.uHorizonNightColor;
      shader.uniforms.uHeightFogDensity = rioGlobalLightUniforms.uHeightFogDensity;
      shader.uniforms.uHeightFogFalloff = rioGlobalLightUniforms.uHeightFogFalloff;
      shader.uniforms.uOceanY = rioGlobalLightUniforms.uOceanY;
      shader.uniforms.uShoreLut = { value: orlaShoreLutTex };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying highp vec3 vRioWorldPos;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          {
            highp vec4 rioWPos = modelMatrix * vec4(transformed, 1.0);
            vRioWorldPos = rioWPos.xyz;
          }`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform highp float uTime;
          uniform mediump vec3 uMoonDir;
          uniform sampler2D uShoreLut;
          varying highp vec3 vRioWorldPos;
          ${getHeightFogGLSL()}

          // Lightweight 2-octave coastal value noise (no Voronoi, mobile TBDR safe)
          mediump float rioOceanHash(highp vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.23);
            return fract(float(p.x * p.y));
          }
          mediump float rioOceanNoise2(highp vec2 p) {
            highp vec2 i = floor(p);
            mediump vec2 f = vec2(fract(p));
            f = f * f * (3.0 - 2.0 * f);
            mediump float a = rioOceanHash(i);
            mediump float b = rioOceanHash(i + vec2(1.0, 0.0));
            mediump float c = rioOceanHash(i + vec2(0.0, 1.0));
            mediump float d = rioOceanHash(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          // S3-V8B Standardized coastal swash wave (exact match to sandMat rioEvalSwashWave)
          highp float rioEvalSwashWave(highp float wpX, highp float timeS) {
            return sin(wpX * 0.015 + timeS * 0.45) * 0.50
              + sin(wpX * 0.043 - timeS * 0.72) * 0.32
              + sin(wpX * 0.110 + timeS * 1.15) * 0.18;
          }

          void rioEvalOceanShoreInfo(highp vec2 wp, out mediump float outBeachMask, out highp float outShoreDist) {
            outBeachMask = 0.0;
            outShoreDist = 999.0;
            if (wp.x < 2360.0 || wp.x > 4780.0 || wp.y < -1150.0 || wp.y > -680.0) {
              return;
            }
            highp float uLut = clamp((wp.x - 2360.0) / 2420.0, 0.0, 1.0) * 255.0;
            highp float idx0 = floor(uLut);
            highp float idx1 = min(idx0 + 1.0, 255.0);
            highp float fracU = uLut - idx0;
            highp vec4 t0 = texture2D(uShoreLut, vec2((idx0 + 0.5) / 256.0, 0.5));
            highp vec4 t1 = texture2D(uShoreLut, vec2((idx1 + 0.5) / 256.0, 0.5));
            outBeachMask = float(mix(t0.a, t1.a, fracU));
            if (outBeachMask < 0.01) return;

            highp float z0 = -1200.0 + (t0.r + t0.g / 255.0) * 500.0;
            highp float z1 = -1200.0 + (t1.r + t1.g / 255.0) * 500.0;
            highp float zShore = mix(z0, z1, fracU);
            highp float cosSlope = mix(t0.b, t1.b, fracU);
            outShoreDist = (wp.y - zShore) * cosSlope;
          }

          // S3-V8B Bloco C: 3-Zone Synchronized Coastal Surf along Ipanema & Leblon (+0 DC!)
          mediump float rioEvalShoreSurfFoam(highp vec2 wp, highp float timeS, mediump float beachMask, highp float shoreDist) {
            if (beachMask < 0.01 || shoreDist < -2.4 || shoreDist > 23.0) return 0.0;

            highp float swashWave = rioEvalSwashWave(wp.x, timeS);
            // Cheap 2-octave bilinear noise (0.32 & 0.95) advected by uTime * 0.35
            mediump float nCoarse = rioOceanNoise2(wp * 0.32 + vec2(0.0, -timeS * 0.35));
            mediump float nFine = rioOceanNoise2(wp * 0.95 + vec2(timeS * 0.14, timeS * 0.35));
            mediump float lacyNoise = nCoarse * 0.62 + nFine * 0.38;

            // Zona 1 (-1.4 .. +3.8 m): Espraiamento sincronizado com a areia molhada + espuma rendilhada (0.36..0.52)
            highp float dZ1 = shoreDist - swashWave * 1.4;
            mediump float z1Env = smoothstep(-1.4, -0.2, float(dZ1)) * (1.0 - smoothstep(2.4, 3.8, float(dZ1)));
            mediump float z1Foam = z1Env * smoothstep(0.28, 0.76, lacyNoise) * mix(0.36, 0.52, nFine);

            // Zona 2 (2.2 .. 10.5 m): Rastro espumoso raso fragmentado com fade suave até 10.5 m (0.14..0.28)
            highp float dZ2 = shoreDist - swashWave * 0.9;
            mediump float z2Env = smoothstep(2.2, 3.8, float(dZ2)) * (1.0 - smoothstep(7.2, 10.5, float(dZ2)));
            mediump float z2Foam = z2Env * smoothstep(0.46, 0.84, lacyNoise) * mix(0.14, 0.28, nCoarse);

            // Zona 3 (11.0 .. 21.5 m): Sets intermitentes de quebra externa em trechos alternados (0.24..0.38)
            highp float dZ3 = shoreDist - swashWave * 1.8;
            mediump float setEnv = smoothstep(0.50, 0.92, sin(float(wp.x) * 0.019 - float(timeS) * 0.36) * 0.5 + 0.5);
            mediump float z3Env = smoothstep(11.0, 13.6, float(dZ3)) * (1.0 - smoothstep(17.8, 21.5, float(dZ3)));
            mediump float z3Foam = z3Env * setEnv * smoothstep(0.32, 0.78, lacyNoise) * mix(0.24, 0.38, nCoarse);

            return clamp((z1Foam + z2Foam + z3Foam) * beachMask, 0.0, 0.58);
          }

          // 100% highp per-fragment 5-wave analytical normal with domain warp + 2*PI*100 modulo:
          // Eliminates FP16 coordinate quantization and 2x2 quad checkerboarding in the Moon Path!
          highp vec3 rioEvalOceanWorldNormal(highp vec2 wp, highp float timeS, highp float distCam) {
            highp float fade = exp(-distCam * 0.0028);
            highp vec2 wpM = mod(wp, 628.3185307);
            highp float wx = wpM.x + sin(wpM.y * 0.041 + timeS * 0.14) * 2.4;
            highp float wz = wpM.y + cos(wpM.x * 0.037 - timeS * 0.11) * 2.4;
            highp float f1 = wx * 0.097 + wz * 0.313 - timeS * 1.12;
            highp float f2 = -wx * 0.241 + wz * 0.267 + timeS * 1.48;
            highp float f3 = wx * 0.359 - wz * 0.149 - timeS * 1.83;
            highp float f4 = -wx * 0.433 + wz * 0.527 + timeS * 2.31;
            highp float f5 = wx * 0.619 + wz * 0.389 - timeS * 2.87;
            highp float c1 = cos(f1);
            highp float c2 = cos(f2);
            highp float c3 = cos(f3);
            highp float c4 = cos(f4);
            highp float c5 = cos(f5);
            highp float dhx = (0.018*0.097*c1 - 0.015*0.241*c2 + 0.011*0.359*c3 - 0.008*0.433*c4 + 0.006*0.619*c5) * 4.2 * fade;
            highp float dhz = (0.018*0.313*c1 + 0.015*0.267*c2 - 0.011*0.149*c3 + 0.008*0.527*c4 + 0.006*0.389*c5) * 4.2 * fade;
            return normalize(vec3(-dhx, 1.0, -dhz));
          }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            highp float distCamO = length(cameraPosition - vRioWorldPos);
            highp vec3 oceanN_WS = rioEvalOceanWorldNormal(vRioWorldPos.xz, uTime, distCamO);
            normal = normalize((viewMatrix * vec4(oceanN_WS, 0.0)).xyz);
            mediump float shoreMaskR;
            highp float shoreDistR;
            rioEvalOceanShoreInfo(vRioWorldPos.xz, shoreMaskR, shoreDistR);
            mediump float surfFoamR = rioEvalShoreSurfFoam(vRioWorldPos.xz, uTime, shoreMaskR, shoreDistR);
            // Smooth analytical distance roughness (safe floor >= 0.089 for FP16 GGX, aerated foam slightly rougher)
            mediump float baseSeaR = mix(0.098, 0.24, smoothstep(80.0, 1200.0, float(distCamO)));
            roughnessFactor = clamp(mix(baseSeaR, 0.52, surfFoamR * 0.85), 0.089, 0.96);
          }`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          {
            highp vec2 wp = vRioWorldPos.xz;
            highp float distCamO = length(cameraPosition - vRioWorldPos);
            mediump float horizonFade = 1.0 - smoothstep(1100.0, 4100.0, float(distCamO));
            highp vec3 oceanN_WS = rioEvalOceanWorldNormal(wp, uTime, distCamO);
            highp vec3 oceanMoonN_WS = normalize(vec3(oceanN_WS.x * 1.85, oceanN_WS.y, oceanN_WS.z * 1.85));
            highp vec3 viewW = normalize(cameraPosition - vRioWorldPos);
            highp vec3 moonDirW = normalize(vec3(uMoonDir));
            highp vec3 halfVec = normalize(viewW + moonDirW);

            // Lagrange D_GGX_FP16 silvery lunar shimmer path ("Caminho da Lua") — 100% per-fragment highp, ZERO uWorldLightMap grid leak!
            highp float aSea = max(float(roughnessFactor) * float(roughnessFactor), 0.012);
            highp float NoH = max(dot(oceanMoonN_WS, halfVec), 0.0);
            highp vec3 NxH = cross(oceanMoonN_WS, halfVec);
            highp float kSea = NoH * aSea;
            highp float fSea = aSea / max(dot(NxH, NxH) + kSea * kSea, 1e-4);
            highp float D_moonSea = (fSea * fSea) * 0.318309886;
            highp float shimmerSpread = pow(NoH, 20.0);
            mediump float glitterPath = float(D_moonSea) * horizonFade * 0.36 + float(shimmerSpread) * horizonFade * 0.50;
            mediump float fresnelSea = 0.03 + 0.97 * pow(1.0 - clamp(float(max(dot(oceanN_WS, viewW), 0.0)), 0.0, 1.0), 4.0);

            mediump float shoreMask;
            highp float shoreDist;
            rioEvalOceanShoreInfo(wp, shoreMask, shoreDist);
            mediump float surfFoam = rioEvalShoreSurfFoam(wp, uTime, shoreMask, shoreDist);
            reflectedLight.indirectSpecular += vec3(0.78, 0.89, 1.0) * glitterPath * fresnelSea * (1.0 - surfFoam * 0.72);
            reflectedLight.indirectDiffuse += vec3(0.032, 0.078, 0.165) * fresnelSea * (0.40 + 0.60 * horizonFade) * 0.55;
            // S3-V8B Controlled pre-AgX breaking foam (3 synchronized zones)
            reflectedLight.directDiffuse += vec3(0.62, 0.69, 0.77) * surfFoam * 0.54;

            // S3-V8B Reflexo da Orla Iluminada (4300K + âmbar dos quiosques) nas ondas rasas (shoreDist ∈ [0.0, 44.0 m])
            if (shoreMask > 0.01 && shoreDist >= 0.0 && shoreDist <= 44.0) {
              mediump float coastDistFade = (1.0 - smoothstep(4.0, 44.0, float(shoreDist))) * smoothstep(-0.5, 1.8, float(shoreDist));
              mediump vec3 shoreDirWS = normalize(vec3(0.0, 0.62, -0.78));
              mediump float shoreWaveGlint = pow(clamp(dot(vec3(oceanN_WS), shoreDirWS), 0.0, 1.0), 2.4);
              mediump float coastGlowFactor = coastDistFade * shoreMask * (0.45 + 0.55 * shoreWaveGlint) * (1.0 - surfFoam * 0.60);
              reflectedLight.indirectSpecular +=
                (vec3(0.84, 0.82, 0.74) * 0.14 + vec3(0.95, 0.62, 0.28) * 0.10) * coastGlowFactor * (0.55 + 0.45 * fresnelSea);
            }
          }`
        )
        .replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
          {
            mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
            // Smoothly fuse far ocean into exact HORIZON_NIGHT_COLOR (#122642) matching skydome dir.y=0 -> ZERO razor horizon line!
            mediump float farHorizonFuse = smoothstep(1350.0, 3800.0, float(length(cameraPosition - vRioWorldPos)));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uHeightFogColor, clamp(max(hFog, farHorizonFuse), 0.0, 1.0));
          }`
        );
    };
    const oceanMesh = new THREE.Mesh(oceanGeom, this.oceanMat);
    oceanMesh.name = 'rioAtlanticOceanGeodesic';
    oceanMesh.position.set(-500, OCEAN_Y, 3500);
    oceanMesh.renderOrder = 0;
    oceanMesh.frustumCulled = false;
    this.group.add(oceanMesh);

    // ------------------------------------------------------------------------
    // 9. GEODETIC HERO LANDMARKS (BASE <= OCEAN_Y - 20 m, ZERO #000000!)
    //    - Morro Dois Irmãos twin-peak at (1281, -21.35, -775), summit 465 m
    //    - Pedra da Gávea monumental tabletop at (-3535, -21.35, +188), summit 655 m
    //    - North Continental Mountain Ridge behind -Z (South +Z open Atlantic clean)
    // ------------------------------------------------------------------------
    const monolithMat = this.trackMat(
      applyRioNightHillShader(
        new THREE.MeshStandardMaterial({
          map: gnaisseDiffTex,
          bumpMap: gnaisseBumpTex,
          bumpScale: 1.05,
          roughnessMap: gnaisseRoughTex,
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.96,
          metalness: 0.0,
          envMapIntensity: 0.06,
          emissive: 0x05080b,
          emissiveIntensity: 0.06,
          flatShading: false,
          side: THREE.FrontSide,
          fog: true,
        }),
        'monolith_gavea'
      )
    );
    monolithMat.bumpScale = 1.35;

    // 9a + 9b + 9c. Morro Dois Irmãos (sculpted Carioca granite gneiss ribs) + Pedra da Gávea + North Ridge merged into 1 monolithMesh
    {
      const doisIrmaosBaseY = OCEAN_Y - 20.0; // -21.35 m
      const doisIrmaosSpecs: readonly {
        baseX: number;
        baseY: number;
        baseZ: number;
        radX: number;
        radZ: number;
        summitY: number;
        seed: number;
      }[] = [
        { baseX: 1160, baseY: doisIrmaosBaseY, baseZ: -885, radX: 340, radZ: 285, summitY: 445.0, seed: 1.3 },
        { baseX: 1430, baseY: doisIrmaosBaseY, baseZ: -935, radX: 260, radZ: 220, summitY: 365.0, seed: 4.7 },
        { baseX: 1690, baseY: doisIrmaosBaseY, baseZ: -1045, radX: 215, radZ: 185, summitY: 178.0, seed: 8.2 },
      ];
      const irmaoMaior = buildOrganicGraniteDomeGeometry(
        1160, doisIrmaosBaseY, -885, 340, 285, 445.0, 0, 1.3, 0x6e6a62, 0x827d74, 28, 14, false, true
      );
      const irmaoMenor = buildOrganicGraniteDomeGeometry(
        1430, doisIrmaosBaseY, -935, 260, 220, 365.0, 0, 4.7, 0x6e6a62, 0x7c7870, 26, 13, false, true
      );
      const penhascoShoulder = buildOrganicGraniteDomeGeometry(
        1690, doisIrmaosBaseY, -1045, 215, 185, 178.0, 0, 8.2, 0x5c645a, 0x3b4b3e, 22, 11, false, true
      );

      const gaveaBaseY = OCEAN_Y - 20.0; // -21.35 m
      const gaveaMain = buildOrganicGraniteDomeGeometry(
        -3535, gaveaBaseY, 188, 640, 560, 655.0, 1, 7.1, 0x746f68, 0x898278, 28, 12
      );
      const gaveaShoulder = buildOrganicGraniteDomeGeometry(
        -3080, gaveaBaseY, -90, 460, 400, 420.0, 0, 2.9, 0x6a655e, 0x7d766d, 22, 10
      );

      const ridgeCols = 64;
      const ridgeRows = 10;
      const rPos = new Float32Array(ridgeCols * ridgeRows * 3);
      const rCol = new Float32Array(ridgeCols * ridgeRows * 3);
      const rUv = new Float32Array(ridgeCols * ridgeRows * 2);
      const cRidgeRock = new THREE.Color(0x5b616b);
      const cRidgeForest = new THREE.Color(0x2f4d38);
      const cRidgeTmp = new THREE.Color();

      for (let r = 0; r < ridgeRows; r++) {
        const vr = r / (ridgeRows - 1);
        const zProfile = Math.pow(Math.sin(vr * Math.PI), 0.85);
        for (let ci = 0; ci < ridgeCols; ci++) {
          const u = ci / (ridgeCols - 1);
          const wx = -9500 + u * 19000;
          const wz = -2720 - vr * 1500 + Math.sin(u * Math.PI * 4.0) * 140;
          let wy = -26.35;
          if (r > 0 && r < ridgeRows - 1) {
            const ridgeEnvelope =
              0.68 +
              0.20 * Math.sin(u * Math.PI * 7.0 + 0.6) +
              0.12 * Math.cos(u * Math.PI * 13.0 - 0.9) +
              0.07 * Math.sin(u * Math.PI * 19.0 + vr * 1.4);
            wy = -26.35 + (315.0 * ridgeEnvelope) * zProfile;
          }
          const vIndex = r * ridgeCols + ci;
          const p = vIndex * 3;
          rPos[p] = wx;
          rPos[p + 1] = wy;
          rPos[p + 2] = wz;
          rUv[vIndex * 2] = u * 24.0;
          rUv[vIndex * 2 + 1] = vr * 4.0;

          cRidgeTmp.copy(cRidgeForest).lerp(cRidgeRock, smoothstep(130, 310, wy));
          rCol[p] = cRidgeTmp.r;
          rCol[p + 1] = cRidgeTmp.g;
          rCol[p + 2] = cRidgeTmp.b;
        }
      }
      const rIdx = new Uint16Array((ridgeRows - 1) * (ridgeCols - 1) * 6);
      let rp = 0;
      for (let r = 0; r < ridgeRows - 1; r++) {
        const r0 = r * ridgeCols;
        const r1 = r0 + ridgeCols;
        for (let ci = 0; ci < ridgeCols - 1; ci++) {
          const a0 = r0 + ci;
          const b0 = a0 + 1;
          const a1 = r1 + ci;
          const b1 = a1 + 1;
          rIdx[rp++] = a0; rIdx[rp++] = b0; rIdx[rp++] = a1;
          rIdx[rp++] = b0; rIdx[rp++] = b1; rIdx[rp++] = a1;
        }
      }
      const ridgeGeom = new THREE.BufferGeometry();
      ridgeGeom.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      ridgeGeom.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
      ridgeGeom.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
      ridgeGeom.setIndex(new THREE.BufferAttribute(rIdx, 1));
      ridgeGeom.computeVertexNormals();

      const coastMountainsMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16([irmaoMaior, irmaoMenor, penhascoShoulder, gaveaMain, gaveaShoulder, ridgeGeom])),
        monolithMat
      );
      coastMountainsMesh.name = 'rioCoastMountainsAndGavea';
      coastMountainsMesh.frustumCulled = true;
      this.group.add(coastMountainsMesh);

      // 9d. S3-V1 VIDIGAL HILLSIDE LIGHTS ON DOIS IRMÃOS (+1 DC THREE.Points, 420 deterministic points across 8 organic bands)
      //     Projected exact +3.0 m along outward sculpted dome normal, strictly within x ∈ [1240..1850], z ∈ [-880..-620], y ∈ [16..190 m]
      const VIDIGAL_COUNT = 420;
      const vPos = new Float32Array(VIDIGAL_COUNT * 3);
      const vCol = new Float32Array(VIDIGAL_COUNT * 3);
      const vSize = new Float32Array(VIDIGAL_COUNT);
      const vPhase = new Float32Array(VIDIGAL_COUNT);

      const isInsideNeighborDome = (px: number, py: number, pz: number, skipIdx: number): boolean => {
        for (let dj = 0; dj < doisIrmaosSpecs.length; dj++) {
          if (dj === skipIdx) continue;
          const dm = doisIrmaosSpecs[dj];
          const totalH = dm.summitY - dm.baseY;
          if (py >= dm.summitY + 2.0) continue;
          const yFrac = Math.max(0.0001, Math.min(0.9999, (py - dm.baseY) / totalH));
          const tFromC = (2.0 / Math.PI) * Math.acos(Math.pow(yFrac, 1.0 / 0.86));
          const tEst = Math.max(0.0, Math.min(1.0, 1.0 - tFromC));
          const dxN = (px - dm.baseX) / dm.radX;
          const dzN = (pz - dm.baseZ) / dm.radZ;
          const angJ = Math.atan2(dzN, dxN);
          const radLimit = evalDoisIrmaosRadiusFactor(dm.summitY, dm.seed, tEst, angJ);
          if (Math.hypot(dxN, dzN) < radLimit + 0.015) return true;
        }
        return false;
      };

      const vidBands: readonly { yBase: number; ySlope: number; yJitter: number; count: number; sizeBase: number }[] = [
        { yBase: 26, ySlope: 18, yJitter: 6.5, count: 64, sizeBase: 7.4 },
        { yBase: 44, ySlope: 18, yJitter: 7.0, count: 72, sizeBase: 7.0 },
        { yBase: 62, ySlope: 17, yJitter: 7.5, count: 72, sizeBase: 6.8 },
        { yBase: 82, ySlope: 16, yJitter: 8.0, count: 68, sizeBase: 6.4 },
        { yBase: 102, ySlope: 15, yJitter: 8.0, count: 56, sizeBase: 6.0 },
        { yBase: 122, ySlope: 14, yJitter: 8.5, count: 42, sizeBase: 5.7 },
        { yBase: 144, ySlope: 12, yJitter: 8.0, count: 28, sizeBase: 5.3 },
        { yBase: 166, ySlope: 10, yJitter: 7.0, count: 18, sizeBase: 4.9 },
      ];

      const pC = new THREE.Vector3();
      const pT = new THREE.Vector3();
      const pA = new THREE.Vector3();
      const dT = new THREE.Vector3();
      const dA = new THREE.Vector3();
      const nOut = new THREE.Vector3();
      const cSodiumA = new THREE.Color(0xffab40);
      const cSodiumB = new THREE.Color(0xffc96e);
      const cWarmWhite = new THREE.Color(0xffe8be);
      const cCyanCool = new THREE.Color(0x9fd6ff);
      const cLightTmp = new THREE.Color();

      let placed = 0;
      for (let bi = 0; bi < vidBands.length; bi++) {
        const band = vidBands[bi];
        let bandPlaced = 0;
        for (let attempt = 0; attempt < band.count * 24 && bandPlaced < band.count; attempt++) {
          const seed = bi * 197.31 + attempt * 13.73 + 5.19;
          const uAlong = (bandPlaced + hash01(seed * 1.13)) / band.count;
          // Choose dome along the Leblon/Vidigal flank (0 = Maior SE flank, 1 = Menor S/SE flank, 2 = Penhasco S flank)
          const rDome = hash01(seed * 2.41);
          const domeIdx = band.yBase >= 140 ? (rDome < 0.55 ? 0 : 1) : rDome < 0.34 ? 0 : rDome < 0.78 ? 1 : 2;
          const dm = doisIrmaosSpecs[domeIdx];
          const angMin = domeIdx === 0 ? -0.15 : domeIdx === 1 ? -0.05 : 0.65;
          const angMax = domeIdx === 0 ? 1.12 : domeIdx === 1 ? 1.62 : 2.15;
          const ang = angMin + hash01(seed * 3.17 + uAlong * 4.3) * (angMax - angMin);

          const yTarget =
            band.yBase +
            band.ySlope * (0.5 + 0.5 * Math.sin(uAlong * Math.PI * 1.4 + bi * 0.7)) +
            (hash01(seed * 4.61) - 0.5) * 2.0 * band.yJitter;
          if (yTarget < 18.0 || yTarget > Math.min(187.0, dm.summitY - 12.0)) continue;

          const totalH = dm.summitY - dm.baseY;
          const yFrac = Math.max(0.01, Math.min(0.985, (yTarget - dm.baseY) / totalH));
          const tFromC = (2.0 / Math.PI) * Math.acos(Math.pow(yFrac, 1.0 / 0.86));
          const t = Math.max(0.04, Math.min(0.94, 1.0 - tFromC));

          evalDoisIrmaosDomePoint(dm.baseX, dm.baseY, dm.baseZ, dm.radX, dm.radZ, dm.summitY, dm.seed, t, ang, pC);
          evalDoisIrmaosDomePoint(dm.baseX, dm.baseY, dm.baseZ, dm.radX, dm.radZ, dm.summitY, dm.seed, Math.min(0.99, t + 0.004), ang, pT);
          evalDoisIrmaosDomePoint(dm.baseX, dm.baseY, dm.baseZ, dm.radX, dm.radZ, dm.summitY, dm.seed, t, ang + 0.006, pA);

          dT.subVectors(pT, pC);
          dA.subVectors(pA, pC);
          nOut.crossVectors(dT, dA).normalize();
          // Ensure strictly visible outward flank facing Leblon/sea (+Z/+X)
          if (nOut.x * 0.35 + nOut.z * 0.85 < 0.08) continue;

          const px = pC.x + nOut.x * 3.0;
          const py = pC.y + nOut.y * 3.0;
          const pz = pC.z + nOut.z * 3.0;

          if (px < 1240 || px > 1850 || pz < -880 || pz > -620 || py < 16 || py > 190) continue;
          if (isInsideNeighborDome(px, py, pz, domeIdx)) continue;

          const i3 = placed * 3;
          vPos[i3] = px;
          vPos[i3 + 1] = py;
          vPos[i3 + 2] = pz;

          const rCol = hash01(seed * 7.19);
          if (rCol < 0.68) {
            cLightTmp.copy(cSodiumA).lerp(cSodiumB, hash01(seed * 8.43));
          } else if (rCol < 0.90) {
            cLightTmp.copy(cWarmWhite);
          } else {
            cLightTmp.copy(cCyanCool);
          }
          vCol[i3] = cLightTmp.r;
          vCol[i3 + 1] = cLightTmp.g;
          vCol[i3 + 2] = cLightTmp.b;

          const sizeJitter = (hash01(seed * 5.83) - 0.35) * 3.4;
          vSize[placed] = Math.max(4.5, Math.min(9.5, band.sizeBase + sizeJitter));
          vPhase[placed] = hash01(seed * 9.71);

          placed++;
          bandPlaced++;
        }
      }

      const vidigalGeom = this.trackGeo(new THREE.BufferGeometry());
      vidigalGeom.setAttribute('position', new THREE.BufferAttribute(vPos.subarray(0, placed * 3), 3));
      vidigalGeom.setAttribute('aColor', new THREE.BufferAttribute(vCol.subarray(0, placed * 3), 3));
      vidigalGeom.setAttribute('aSize', new THREE.BufferAttribute(vSize.subarray(0, placed), 1));
      vidigalGeom.setAttribute('aPhase', new THREE.BufferAttribute(vPhase.subarray(0, placed), 1));
      vidigalGeom.computeBoundingSphere();

      const vidigalMat = this.trackMat(
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: rioGlobalLightUniforms.uTime,
            uHeightFogColor: rioLiveShaderUniforms.uHorizonNightColor,
            uHeightFogDensity: rioGlobalLightUniforms.uHeightFogDensity,
            uHeightFogFalloff: rioGlobalLightUniforms.uHeightFogFalloff,
            uOceanY: rioGlobalLightUniforms.uOceanY,
          },
          transparent: true,
          depthWrite: false,
          depthTest: true,
          blending: THREE.AdditiveBlending,
          toneMapped: true,
          fog: false,
          vertexShader: `
            attribute vec3 aColor;
            attribute float aSize;
            attribute float aPhase;
            uniform highp float uTime;
            varying vec3 vColor;
            varying float vTwinkle;
            varying highp vec3 vRioWorldPos;
            void main() {
              vec4 wPos = modelMatrix * vec4(position, 1.0);
              vRioWorldPos = wPos.xyz;
              vec4 mvPos = viewMatrix * wPos;
              float dist = max(-mvPos.z, 120.0);
              float tw = 0.84 + 0.16 * sin(float(uTime) * (1.35 + aPhase * 2.10) + aPhase * 6.2831853);
              vColor = aColor;
              vTwinkle = tw;
              gl_PointSize = clamp(aSize * (880.0 / dist), 1.6, 10.5);
              gl_Position = projectionMatrix * mvPos;
            }
          `,
          fragmentShader: `
            varying vec3 vColor;
            varying float vTwinkle;
            varying highp vec3 vRioWorldPos;
            ${getHeightFogGLSL()}
            void main() {
              float d = length(gl_PointCoord - vec2(0.5));
              float alpha = smoothstep(0.50, 0.05, d);
              if (alpha < 0.01) discard;
              float core = smoothstep(0.24, 0.02, d);
              mediump float hFog = rioEvalHeightFogFactor(vRioWorldPos);
              vec3 col = vColor * (0.85 + 0.75 * core) * vTwinkle * (1.0 - hFog * 0.58);
              gl_FragColor = vec4(col * alpha, alpha);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }
          `,
        })
      );
      vidigalMat.customProgramCacheKey = () => 'rio_vidigal_hillside_lights_v1';

      const vidigalPoints = new THREE.Points(vidigalGeom, vidigalMat);
      vidigalPoints.name = 'rioVidigalLights';
      vidigalPoints.frustumCulled = true;
      vidigalPoints.updateMatrix();
      vidigalPoints.matrixAutoUpdate = false;
      this.group.add(vidigalPoints);
      this.orlaNearObjects.push(vidigalPoints);
    }

    // ------------------------------------------------------------------------
    // 10. HOTEL NACIONAL — ICONIC 34-STORY CYLINDRICAL TOWER BESIDE C9 (-691, 6.0, +176)
    //     Radius 18 m, Height 108 m, cleanly offset 44 m on São Conrado beachfront side
    // ------------------------------------------------------------------------
    {
      const fH = createRioSplineFrame();
      sampleRioSplineInto(fH, B.hotelNacionalS);
      // Offset 44 m to the São Conrado seafront/orla side so the 18 m cylinder has 26 m road clearance!
      const hx = fH.posX - fH.rightX * 44.0;
      const hz = fH.posZ - fH.rightZ * 44.0;
      const hy = Math.max(OCEAN_Y + 3.5, fH.posY - 0.5);

      const hotelGlassMat = this.trackMat(
        applyRioHeightFogShader(
          new THREE.MeshStandardMaterial({
            map: hotelDiffTex,
            emissiveMap: hotelEmTex,
            emissive: 0xffe4b8,
            emissiveIntensity: 1.05,
            roughness: 0.34,
            metalness: 0.22,
          }),
          'hotel_glass'
        )
      );
      const hotelConcreteMat = this.trackMat(
        applyRioHeightFogShader(
          new THREE.MeshStandardMaterial({
            color: 0xa2aab4,
            roughness: 0.72,
            metalness: 0.08,
            emissive: 0x222832,
            emissiveIntensity: 0.14,
          }),
          'hotel_concrete'
        )
      );

      const hotelGroup = new THREE.Group();
      hotelGroup.name = 'rioHotelNacionalTower';
      hotelGroup.position.set(hx, hy, hz);

      // Cylindrical 34-story glazed curtain tower (R = 18 m, H = 108 m)
      const cylTower = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(18.0, 18.0, 108.0, 28, 1, false)),
        hotelGlassMat
      );
      cylTower.position.y = 54.0;
      hotelGroup.add(cylTower);

      // Niemeyer architectural podium, structural horizontal rings & rooftop crown (merged 1 draw call)
      const trimParts: THREE.BufferGeometry[] = [];
      const podium = new THREE.BoxGeometry(58, 9.5, 42);
      podium.translate(0, 4.75, 0);
      trimParts.push(podium);
      const baseCollar = new THREE.CylinderGeometry(20.5, 21.5, 4.0, 24);
      baseCollar.translate(0, 11.0, 0);
      trimParts.push(baseCollar);
      for (const ry of [32, 64, 96, 108.5]) {
        const ring = new THREE.CylinderGeometry(18.7, 18.7, 1.35, 24);
        ring.translate(0, ry, 0);
        trimParts.push(ring);
      }
      const penthouse = new THREE.CylinderGeometry(11.5, 13.0, 6.5, 20);
      penthouse.translate(0, 112.0, 0);
      trimParts.push(penthouse);

      const trimMesh = new THREE.Mesh(
        this.trackGeo(mergeSimpleGeometriesUint16(trimParts)),
        hotelConcreteMat
      );
      hotelGroup.add(trimMesh);
      this.group.add(hotelGroup);
      this.scJoaBarraNearObjects.push(hotelGroup);
    }

    // ------------------------------------------------------------------------
    // 11. S2-A.13d OPAQUE CAMERA-CENTERED STUDIO NIGHT SKY DOME ('rio_sky_night_studio_v6_a13d')
    //     - Exact HORIZON_NIGHT_COLOR (#122642) at dir.y ≈ 0 matching ocean Height Fog 1:1 (ZERO razor line!)
    //     - Clean circular Moon with -15% bounded halo + 3-octave FBM clouds with AgX contrast (#040914 core + #31527d/#84addb rims)
    //     - Pinpoint stars strictly for dir.y > 0.16 masked cleanly by cloud cover
    // ------------------------------------------------------------------------
    this.skyCloudMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uMoonDir: rioGlobalLightUniforms.uMoonDir,
          uTime: rioLiveShaderUniforms.uTime,
          uHorizonColor: rioLiveShaderUniforms.uHorizonNightColor,
          uMoonTex: { value: this.trackTex(createProceduralMoonTexture()) },
        },
        transparent: false,
        depthWrite: false,
        depthTest: true,
        side: THREE.BackSide,
        toneMapped: true,
        fog: false,
        vertexShader: `
          varying highp vec3 vSkyDir;
          void main() {
            vSkyDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform mediump vec3 uMoonDir;
          uniform highp float uTime;
          uniform mediump vec3 uHorizonColor;
          uniform sampler2D uMoonTex;
          varying highp vec3 vSkyDir;

          mediump float skyHash(mediump vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          mediump float skyNoise(mediump vec2 p) {
            mediump vec2 i = floor(p);
            mediump vec2 f = fract(p);
            mediump vec2 u = f * f * (3.0 - 2.0 * f);
            mediump float a = skyHash(i);
            mediump float b = skyHash(i + vec2(1.0, 0.0));
            mediump float c = skyHash(i + vec2(0.0, 1.0));
            mediump float d = skyHash(i + vec2(1.0, 1.0));
            return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
          }
          mediump float skyFbm3(mediump vec2 p) {
            mediump float v = 0.0;
            v += 0.54 * skyNoise(p);
            v += 0.30 * skyNoise(p * 2.13 + vec2(3.7, 1.9));
            v += 0.16 * skyNoise(p * 4.41 - vec2(2.3, 5.1));
            return v;
          }

          void main() {
            highp vec3 dirH = normalize(vSkyDir);
            mediump vec3 dir = vec3(dirH);
            highp vec3 moonW = normalize(vec3(uMoonDir));
            highp float sunCos = clamp(dot(dirH, moonW), -1.0, 1.0);
            mediump float h = clamp(dir.y, -0.25, 1.0);

            // 1. Deep Nocturnal Sky Gradient + Warm Continental Urban Glow (opposite Moon/sea azimuth)
            mediump vec3 zenithCol = vec3(0.0020, 0.0052, 0.0155);
            mediump vec3 midSkyCol = vec3(0.0052, 0.0132, 0.0365);
            mediump vec3 horizCol = uHorizonColor;
            mediump vec3 skyCol = mix(horizCol, midSkyCol, smoothstep(0.015, 0.28, h));
            skyCol = mix(skyCol, zenithCol, smoothstep(0.24, 0.80, h));

            mediump vec2 dirXZ = normalize(dir.xz + vec2(1e-5, 0.0));
            mediump vec2 moonXZ = normalize(vec2(moonW.x, moonW.z) + vec2(1e-5, 0.0));
            mediump float landMask = smoothstep(-0.15, 0.65, -dot(dirXZ, moonXZ));
            mediump float horBand = pow(1.0 - clamp(max(dir.y, 0.0) * 2.6, 0.0, 1.0), 2.4);
            mediump vec3 urbanGlow = vec3(0.24, 0.12, 0.06) * landMask * horBand * 0.65;
            skyCol += urbanGlow;

            // 2. S3-V1 3-Octave FBM Coastal Night Clouds (deeper underside + stronger moonlit rim)
            mediump float cloudAlpha = 0.0;
            mediump vec3 cloudFinalCol = vec3(0.0);
            if (h > 0.01) {
              mediump vec2 cloudUv = dir.xz / (max(dir.y, 0.02) + 0.28) * 1.15
                + vec2(float(uTime) * 0.0025, -float(uTime) * 0.0012);
              mediump vec2 warp = vec2(
                skyFbm3(cloudUv * 0.62 + vec2(1.7, 9.2)),
                skyFbm3(cloudUv * 0.62 + vec2(8.3, 2.8))
              ) - 0.5;
              mediump float fBase = skyFbm3(cloudUv * 1.05 + warp * 0.68);
              mediump float fDetail = skyFbm3(cloudUv * 2.25 + warp * 0.32);
              mediump float fVal = fBase * 0.72 + fDetail * 0.28;

              mediump float elevEnv = smoothstep(0.022, 0.15, dir.y) * smoothstep(0.98, 0.52, dir.y);
              mediump float cCoverage = smoothstep(0.43, 0.68, fVal) * elevEnv;
              mediump float cCore = smoothstep(0.49, 0.77, fVal);
              mediump float cRim = smoothstep(0.40, 0.56, fVal) * (1.0 - smoothstep(0.56, 0.72, fVal));

              mediump float moonNear = pow(max(float(sunCos), 0.0), 6.0);
              mediump float moonRim = pow(max(float(sunCos), 0.0), 12.0) * (0.42 + 0.58 * cRim);

              mediump vec3 colDarkCore = vec3(0.0015, 0.0038, 0.0105);
              mediump vec3 colRimMid = vec3(0.032, 0.085, 0.210);
              mediump vec3 colRimMoon = vec3(0.28, 0.49, 0.80);

              cloudFinalCol = mix(colRimMid, colDarkCore, clamp(cCore * 0.92, 0.0, 1.0));
              cloudFinalCol = mix(cloudFinalCol, colRimMid * 1.38, clamp(cRim * 0.74, 0.0, 1.0));
              cloudFinalCol = mix(cloudFinalCol, colRimMoon, clamp(moonNear * 0.60 + moonRim * 0.92, 0.0, 1.0));
              cloudFinalCol += vec3(0.08, 0.045, 0.022) * landMask * (1.0 - cCore * 0.5) * smoothstep(0.35, 0.04, dir.y);

              mediump float moonClear = 1.0 - smoothstep(0.9968, 0.9991, float(sunCos)) * 0.86;
              cloudAlpha = cCoverage * 0.90 * moonClear;
            }

            // 3. Crisp Pinpoint Stars down to dir.y > 0.09 with subtle twinkle & 2 magnitude classes
            if (h > 0.09) {
              mediump vec2 starCoord = vec2(atan(dir.x, -dir.z) * 90.0, asin(clamp(dir.y, -1.0, 1.0)) * 90.0);
              mediump vec2 starGrid = floor(starCoord);
              mediump vec2 starLocal = fract(starCoord) - 0.5;
              mediump float starHash = skyHash(starGrid);
              mediump float starPhase = skyHash(starGrid + vec2(17.3, 41.9));
              mediump float isBrightClass = step(0.992, starHash);
              mediump float dotRad = mix(0.095, 0.135, isBrightClass);
              mediump float starDot = 1.0 - smoothstep(0.020, dotRad, length(starLocal));
              mediump float starVis = smoothstep(0.974, 0.995, starHash) * starDot * smoothstep(0.09, 0.28, h);
              mediump float starMask = 1.0 - clamp(cloudAlpha * 0.92, 0.0, 1.0);
              mediump float twinkle = 0.78 + 0.22 * sin(float(uTime) * (1.5 + starPhase * 2.8) + starPhase * 6.2831853);
              mediump float magGain = mix(0.95, 1.75, isBrightClass);
              mediump float starBright = starVis * starMask * twinkle * magGain * (0.55 + 0.45 * fract(starHash * 53.7));
              mediump vec3 starTint = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.95, 0.86), step(0.68, starPhase));
              skyCol += starTint * starBright;
            }

            // 4. S3-V5 Realistic Procedural Lunar Disk (512x512 uMoonTex maria/craters + spherical limb darkening + anti-AgX peak <= 0.85)
            highp vec3 moonRefUp = abs(moonW.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
            highp vec3 moonRight = normalize(cross(moonRefUp, moonW));
            highp vec3 moonUp = cross(moonW, moonRight);
            highp vec2 moonUv = vec2(dot(dirH, moonRight), dot(dirH, moonUp)) / 0.0429;
            highp float moonR2 = dot(moonUv, moonUv);
            highp float moonR = sqrt(moonR2);
            mediump float moonDisk = (1.0 - smoothstep(0.935, 1.00, float(moonR))) * step(0.95, float(sunCos));
            mediump float limb = pow(clamp(1.0 - float(moonR2), 0.0, 1.0), 0.28);
            mediump vec2 moonTexUv = clamp(vec2(moonUv) * 0.5 + 0.5, 0.0, 1.0);
            mediump vec3 moonTexCol = texture2D(uMoonTex, moonTexUv).rgb;
            mediump float haloTight = pow(max(float(sunCos), 0.0), 92.0) * 0.20;
            mediump float haloWide = pow(max(float(sunCos), 0.0), 12.0) * 0.075;
            skyCol += vec3(0.76, 0.85, 1.0) * haloTight + vec3(0.68, 0.78, 0.95) * haloWide;
            mediump vec3 moonSurface = moonTexCol * vec3(0.97, 0.95, 0.90) * (0.42 + 0.46 * limb);
            skyCol = mix(skyCol, moonSurface, moonDisk);

            // Composite FBM clouds over sky & stars
            skyCol = mix(skyCol, cloudFinalCol, cloudAlpha);

            // 5. Exact seamless lock at horizon & below horizon (preserving warm continental sky glow over land)
            mediump float horizLock = smoothstep(0.045, -0.005, h);
            mediump vec3 horizTarget = uHorizonColor + vec3(0.14, 0.072, 0.036) * landMask * 0.55;
            skyCol = mix(skyCol, horizTarget, horizLock);

            gl_FragColor = vec4(skyCol, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            // Screen-space 8-bit dither (±1.5/255) kills dark-navy banding
            mediump float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            gl_FragColor.rgb = clamp(gl_FragColor.rgb + vec3((dither - 0.5) * (3.0 / 255.0)), 0.0, 1.0);
          }
        `,
      })
    );
    (this.skyCloudMat as THREE.ShaderMaterial).customProgramCacheKey = () => 'rio_sky_night_studio_v8_s3v5';
    // Radius 3200 m (< camera.far * 0.80 = 3520 m), full sphere -> ZERO far-plane slice or cap edge!
    const cloudDomeGeom = this.trackGeo(new THREE.SphereGeometry(3200, 32, 20));
    this.skyCloudDome = new THREE.Mesh(cloudDomeGeom, this.skyCloudMat);
    this.skyCloudDome.name = 'rioSkyCloudDome';
    this.skyCloudDome.position.set(frames[0].posX, frames[0].posY, frames[0].posZ);
    this.skyCloudDome.renderOrder = -8;
    this.skyCloudDome.frustumCulled = false;
    this.group.add(this.skyCloudDome);

    // ------------------------------------------------------------------------
    // 12. OFFSHORE COASTAL ISLANDS (ILHAS CAGARRAS & TIJUCAS — VARIED GRANITE SILHOUETTES + HORIZON HEIGHT FOG)
    // ------------------------------------------------------------------------
    const islandMat = this.trackMat(
      applyRioHorizonFogShader(
        new THREE.MeshStandardMaterial({
          map: gnaisseDiffTex,
          bumpMap: gnaisseBumpTex,
          bumpScale: 1.05,
          roughnessMap: gnaisseRoughTex,
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.90,
          metalness: 0.0,
          envMapIntensity: 0.18,
          emissive: 0x0c141c,
          emissiveIntensity: 0.18,
          flatShading: false,
          side: THREE.FrontSide,
          fog: true,
        }),
        'offshore_islands',
        2100.0,
        4500.0
      )
    );
    const islandRockParts: THREE.BufferGeometry[] = [];
    const islandFoamParts: THREE.BufferGeometry[] = [];
    const islandSpecs: { x: number; z: number; rx: number; rz: number; h: number; shoulder?: [number, number, number, number] }[] = [
      { x: 4300, z: 2250, rx: 205, rz: 130, h: 78, shoulder: [145, 35, 110, 44] }, // Ilha Cagarra + eastern crag (off Ipanema)
      { x: 3820, z: 2450, rx: 140, rz: 110, h: 52, shoulder: [-110, -25, 88, 34] }, // Ilha de Palmas asymmetric twin dome
      { x: 2560, z: 1680, rx: 185, rz: 115, h: 64, shoulder: [130, 40, 95, 36] }, // Ilha Comprida (elongated ridge off Mirante)
      { x: 2050, z: 1980, rx: 120, rz: 92, h: 38 }, // Ilhote Cagarra Oeste (low granitic islet)
      { x: -4950, z: 3350, rx: 195, rz: 125, h: 58, shoulder: [-135, -35, 100, 38] }, // Ilhas Tijucas (off Barra/Joá)
    ];
    for (let i = 0; i < islandSpecs.length; i++) {
      const sp = islandSpecs[i];
      const seed = 12.3 + i * 3.1;
      const baseY = OCEAN_Y - 18.0;
      const summitY = OCEAN_Y + sp.h;
      islandRockParts.push(
        buildOrganicGraniteDomeGeometry(
          sp.x, baseY, sp.z, sp.rx, sp.rz, summitY, i === 0 ? 1 : 0, seed, 0x6d685f, 0x4f554c, 24, 10, true
        )
      );
      if (sp.shoulder) {
        const [ox, oz, sRad, sH] = sp.shoulder;
        islandRockParts.push(
          buildOrganicGraniteDomeGeometry(
            sp.x + ox, baseY, sp.z + oz, sRad, sRad * 0.78, OCEAN_Y + sH, 0, seed + 5.7, 0x635f58, 0x4a5047, 18, 8, true
          )
        );
      }

      // Compute exact dome waterline radius multiplier at y = OCEAN_Y for white surf foam collar (y = OCEAN_Y + 0.06 m)
      const yWaterNorm = (OCEAN_Y - baseY) / (summitY - baseY);
      const tWater = (2.0 / Math.PI) * Math.acos(Math.min(1, Math.pow(Math.max(0, yWaterNorm), 1 / 0.65)));
      const waterRadMult = Math.sin(tWater * Math.PI * 0.5);
      const fSegs = 24;
      const fPos = new Float32Array((fSegs + 1) * 2 * 3);
      const fNorm = new Float32Array((fSegs + 1) * 2 * 3);
      const fIdx = new Uint16Array(fSegs * 6);
      const foamY = OCEAN_Y + 0.06;
      for (let ci = 0; ci <= fSegs; ci++) {
        const ang = (ci / fSegs) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rib = 1.0 + 0.16 * Math.sin(2.0 * ang + seed) + 0.09 * Math.cos(3.0 * ang - seed);
        const rInX = sp.rx * waterRadMult * rib * 0.96;
        const rInZ = sp.rz * waterRadMult * rib * 0.96;
        const rOutX = rInX + 12.0;
        const rOutZ = rInZ + 12.0;
        const pIn = (ci * 2) * 3;
        const pOut = (ci * 2 + 1) * 3;
        fPos[pIn] = sp.x + ca * rInX;
        fPos[pIn + 1] = foamY;
        fPos[pIn + 2] = sp.z + sa * rInZ;
        fPos[pOut] = sp.x + ca * rOutX;
        fPos[pOut + 1] = foamY;
        fPos[pOut + 2] = sp.z + sa * rOutZ;
        fNorm[pIn + 1] = 1;
        fNorm[pOut + 1] = 1;
      }
      let fp = 0;
      for (let ci = 0; ci < fSegs; ci++) {
        const i0 = ci * 2;
        const o0 = i0 + 1;
        const i1 = i0 + 2;
        const o1 = i0 + 3;
        fIdx[fp++] = i0; fIdx[fp++] = i1; fIdx[fp++] = o0;
        fIdx[fp++] = o0; fIdx[fp++] = i1; fIdx[fp++] = o1;
      }
      const fGeom = new THREE.BufferGeometry();
      fGeom.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
      fGeom.setAttribute('normal', new THREE.BufferAttribute(fNorm, 3));
      fGeom.setIndex(new THREE.BufferAttribute(fIdx, 1));
      islandFoamParts.push(fGeom);
    }
    const islandMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16(islandRockParts)),
      islandMat
    );
    islandMesh.name = 'rioOffshoreIslands';
    islandMesh.frustumCulled = true;
    this.group.add(islandMesh);

    const islandFoamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdce6ec,
        emissive: 0x4d5a63,
        emissiveIntensity: 0.42,
        roughness: 0.48,
        metalness: 0.02,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.FrontSide,
        fog: true,
      })
    );
    const islandFoamMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16(islandFoamParts)),
      islandFoamMat
    );
    islandFoamMesh.name = 'rioOffshoreIslandsFoam';
    islandFoamMesh.renderOrder = 2;
    islandFoamMesh.frustumCulled = true;
    this.group.add(islandFoamMesh);

    // ------------------------------------------------------------------------
    // 13. START (s = 0) & FINISH (s = SPRINT_LENGTH_M) GANTRIES + CHECKERED LINES (merged steel/lines -> -2 draw calls)
    // ------------------------------------------------------------------------
    const gantrySteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.42, metalness: 0.65 })
    );
    const gantrySteelParts: THREE.BufferGeometry[] = [];
    const gantryLineParts: THREE.BufferGeometry[] = [];
    const buildGantryAt = (s: number, bannerTex: THREE.CanvasTexture, name: string): void => {
      const fG = createRioSplineFrame();
      sampleRioSplineInto(fG, s);
      const bG: RioRoadLateralBounds = {
        left: -5.25,
        right: 5.25,
        hasMedian: false,
        medianLeft: 0,
        medianRight: 0,
      };
      getRoadLateralBoundsInto(bG, s);
      const gGroup = new THREE.Group();
      gGroup.name = name;
      orientToFrame(gGroup, fG);
      gGroup.updateMatrix();

      const leftPillarD = bG.left - 0.35;
      const rightPillarD = bG.right + 0.40;
      const h = 7.4;
      const parts: THREE.BufferGeometry[] = [];
      const pL = new THREE.BoxGeometry(0.42, h, 0.42);
      pL.translate(leftPillarD, h * 0.5, 0);
      const pR = new THREE.BoxGeometry(0.42, h, 0.42);
      pR.translate(rightPillarD, h * 0.5, 0);
      parts.push(pL, pR);
      if (bG.hasMedian && !isInOrlaIntersectionOrCanal(s, 0.5)) {
        const pM = new THREE.BoxGeometry(0.36, h, 0.36);
        pM.translate(-6.55, h * 0.5, 0);
        parts.push(pM);
      }
      const beamSpan = rightPillarD - leftPillarD + 0.6;
      const beamCenter = 0.5 * (leftPillarD + rightPillarD);
      const beam = new THREE.BoxGeometry(beamSpan, 0.56, 0.56);
      beam.translate(beamCenter, h, 0);
      parts.push(beam);
      const steelGeo = mergeSimpleGeometriesUint16(parts);
      steelGeo.applyMatrix4(gGroup.matrix);
      gantrySteelParts.push(steelGeo);

      const bMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: bannerTex,
          emissiveMap: bannerTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.62,
          roughness: 0.4,
          metalness: 0.1,
        })
      );
      const board = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(9.2, 1.75, 0.24)),
        bMat
      );
      board.position.set(0, h - 0.88, 0);
      gGroup.add(board);

      const lineGeom = new THREE.PlaneGeometry(fG.halfRoadW * 2, 2.8);
      lineGeom.rotateX(-Math.PI / 2);
      lineGeom.translate(0, 0.04, 0);
      lineGeom.applyMatrix4(gGroup.matrix);
      gantryLineParts.push(lineGeom);

      this.group.add(gGroup);
      if (s === RIO_SPRINT_FINISH_S) {
        this.scJoaBarraNearObjects.push(gGroup);
      }
    };

    buildGantryAt(0, startBannerTex, 'rioSprintStartGantry');
    buildGantryAt(RIO_SPRINT_FINISH_S, finishBannerTex, 'rioSprintFinishGantry');
    const gantrySteelMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16(gantrySteelParts)),
      gantrySteelMat
    );
    gantrySteelMesh.name = 'rioSprintGantriesSteel';
    gantrySteelMesh.frustumCulled = false;
    this.group.add(gantrySteelMesh);
    const gantryLinesMesh = new THREE.Mesh(
      this.trackGeo(mergeSimpleGeometriesUint16(gantryLineParts)),
      lineWhiteMat
    );
    gantryLinesMesh.name = 'rioSprintGantriesLines';
    gantryLinesMesh.frustumCulled = false;
    this.group.add(gantryLinesMesh);

    // ------------------------------------------------------------------------
    // 14. ORGANIC CUTOUT FOLIAGE CORRIDOR IN SÃO CONRADO (sao_conrado_miolo)
    //     ZERO spheres, ZERO half-spheres, ZERO cones, ZERO hexagonal prisms!
    //     6 curved/crossed organic foliage cards per tree (512x512 leaf cluster CanvasTexture)
    //     InstancedMesh with alphaTest: 0.5, transparent: false, side: THREE.DoubleSide, castShadow: false
    // ------------------------------------------------------------------------
    const canopyTrunkMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        color: 0x524031,
        emissive: 0x1a1510,
        emissiveIntensity: 0.08,
      })
    );
    const canopyLeafMat = this.trackMat(
      new THREE.MeshLambertMaterial({
        map: canopyAlphaTex,
        color: 0xffffff,
        alphaTest: 0.55,
        transparent: false,
        emissive: 0x18301e,
        emissiveIntensity: 0.16,
        side: THREE.DoubleSide,
      })
    );

    // Helper: builds a gently cambered (curved) organic foliage card quad (3x2 grid, zero geometric blocks!)
    const makeCurvedFoliageCard = (
      w: number,
      h: number,
      camber: number,
      rx: number,
      ry: number,
      rz: number,
      tx: number,
      ty: number,
      tz: number
    ): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(w, h, 2, 2);
      const p = g.getAttribute('position');
      for (let vi = 0; vi < p.count; vi++) {
        const px = p.getX(vi) / (w * 0.5);
        const py = p.getY(vi) / (h * 0.5);
        const bendZ = -(px * px + py * py * 0.65) * camber;
        p.setZ(vi, bendZ);
      }
      g.rotateX(rx);
      g.rotateZ(rz);
      g.rotateY(ry);
      g.translate(tx, ty, tz);
      g.computeVertexNormals();
      return g;
    };

    // 8 dense cambered/tilted foliage cards (width 7.8–10.4 m, height 5.0–6.6 m, centered y = 7.75–9.5 m)
    // arching over São Conrado Miolo to form a real continuous green figueira tunnel while guaranteeing
    // vertical clearance >= 4.8 m above the driving corridor!
    const canopyCardParts: THREE.BufferGeometry[] = [
      makeCurvedFoliageCard(9.6, 5.8, 0.95, 0.24, 0.0, 0.06, 0.0, 8.3, 0.0),
      makeCurvedFoliageCard(9.2, 5.6, 0.90, -0.22, Math.PI / 4, -0.05, 0.5, 8.1, 0.4),
      makeCurvedFoliageCard(9.4, 5.6, 0.90, 0.20, Math.PI / 2, 0.05, -0.4, 8.4, -0.5),
      makeCurvedFoliageCard(8.8, 5.4, 0.88, -0.24, (3 * Math.PI) / 4, -0.04, 0.3, 8.2, -0.4),
      makeCurvedFoliageCard(8.2, 5.0, 0.95, 0.62, 0.35, 0.10, 1.8, 7.85, 1.0),
      makeCurvedFoliageCard(7.8, 5.0, 0.95, -0.58, 2.35, -0.09, -1.8, 7.75, -0.9),
      makeCurvedFoliageCard(10.4, 6.6, 1.15, 1.24, 0.85, 0.04, 0.0, 9.1, 0.0),
      makeCurvedFoliageCard(9.8, 6.2, 1.10, -1.20, 2.42, -0.04, 0.4, 9.5, -0.3),
    ];
    const canopyCrownGeom = this.trackGeo(mergeSimpleGeometriesUint16(canopyCardParts));

    // Lower, fuller branching figueira trunk (4.5 m main trunk + 4 wide arching boughs) — ZERO bare tall stick!
    const trunkParts: THREE.BufferGeometry[] = [];
    const mainTrunk = new THREE.CylinderGeometry(0.32, 0.54, 4.5, 8);
    mainTrunk.translate(0, 2.25, 0);
    trunkParts.push(mainTrunk);
    for (let b = 0; b < 4; b++) {
      const ang = (b / 4) * Math.PI * 2 + 0.35;
      const bough = new THREE.CylinderGeometry(0.13, 0.25, 3.6, 6);
      bough.rotateZ(0.68);
      bough.translate(1.35, 5.0, 0);
      bough.rotateY(ang);
      trunkParts.push(bough);
    }
    const canopyTrunkGeom = this.trackGeo(mergeSimpleGeometriesUint16(trunkParts));

    const mioloTrees: { x: number; y: number; z: number; yaw: number; s: number; leanX: number; leanZ: number }[] = [];
    const fTree = createRioSplineFrame();
    for (let s = B.saoConradoMioloStart + 14; s <= B.saoConradoOrlaStart - 14; s += 11.5) {
      sampleRioSplineInto(fTree, s);
      for (const side of [-1, 1] as const) {
        const lat = side * (fTree.curbOuterW + 2.1 + hash01(s * 0.7 + side * 9) * 1.1);
        const wx = fTree.posX + fTree.rightX * lat;
        const wz = fTree.posZ + fTree.rightZ * lat;
        const wy = fTree.posY - 0.15;
        // Lean foliage canopy 2.15 m inward over road shoulders to interlock overhead into a real green tunnel
        const leanX = -side * fTree.rightX * 2.15;
        const leanZ = -side * fTree.rightZ * 2.15;
        mioloTrees.push({
          x: wx,
          y: wy,
          z: wz,
          yaw: hash01(s * 1.3 + side * 17) * Math.PI * 2,
          s: 0.94 + hash01(s * 2.1 + side * 31) * 0.24,
          leanX,
          leanZ,
        });
      }
    }

    const mioloTrunkInst = new THREE.InstancedMesh(
      canopyTrunkGeom,
      canopyTrunkMat,
      Math.max(1, mioloTrees.length)
    );
    mioloTrunkInst.name = 'rioSaoConradoCanopyTrunks';
    const mioloLeafInst = new THREE.InstancedMesh(
      canopyCrownGeom,
      canopyLeafMat,
      Math.max(1, mioloTrees.length)
    );
    mioloLeafInst.name = 'rioSaoConradoCanopyFoliage';
    mioloLeafInst.castShadow = false;
    this.scJoaBarraNearObjects.push(mioloTrunkInst, mioloLeafInst);

    const cLeafA = new THREE.Color(0xcce6cf);
    const cLeafB = new THREE.Color(0xedf9e4);
    const cLeafTmp = new THREE.Color();

    for (let i = 0; i < mioloTrees.length; i++) {
      const t = mioloTrees[i];
      this.dummy.position.set(t.x, t.y, t.z);
      this.dummy.rotation.set(0, t.yaw, 0);
      this.dummy.scale.set(t.s, t.s, t.s);
      this.dummy.updateMatrix();
      mioloTrunkInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(t.x + t.leanX, t.y, t.z + t.leanZ);
      this.dummy.scale.set(t.s * 1.14, t.s, t.s * 1.14);
      this.dummy.updateMatrix();
      mioloLeafInst.setMatrixAt(i, this.dummy.matrix);

      cLeafTmp.copy(cLeafA).lerp(cLeafB, hash01(i * 6.31));
      mioloLeafInst.setColorAt(i, cLeafTmp);
    }
    mioloTrunkInst.instanceMatrix.needsUpdate = true;
    mioloLeafInst.instanceMatrix.needsUpdate = true;
    if (mioloLeafInst.instanceColor) mioloLeafInst.instanceColor.needsUpdate = true;
    mioloTrunkInst.computeBoundingSphere();
    mioloLeafInst.computeBoundingSphere();
    mioloTrunkInst.frustumCulled = true;
    mioloLeafInst.frustumCulled = true;
    this.group.add(mioloTrunkInst, mioloLeafInst);

    // 14b. PARQUE DO PENHASCO DOIS IRMÃOS GREEN HILLSIDE FOREST (niemeyer_mirante right slope)
    //      + LEBLON BEACH-POINT TROPICAL GROVE (Mirante entrance)
    //      Reuses organic alphaTest=0.5 curved canopy cards (ZERO spheres/cones, d_leaf >= hw + 2.2 m!)
    {
      const slopeTrees: { x: number; y: number; z: number; yaw: number; s: number }[] = [];

      // (a) Leblon beach-point tropical grove framing the kiosk terrace & granite headland transition
      for (let i = 0; i < 16; i++) {
        const sT = MIRANTE_S_CENTER - 64.0 + (i / 15) * 44.0;
        sampleRioSplineInto(fTree, sT);
        const hw = getRoadHalfWidth(sT);
        const row = i % 2;
        const lat = -(hw + 22.8 + row * 4.2 + hash01(sT * 1.7 + i) * 2.2);
        const wx = fTree.posX + fTree.rightX * lat;
        const wz = fTree.posZ + fTree.rightZ * lat;
        const wy = Math.max(OCEAN_Y + 2.5, fTree.posY - 1.2 - row * 1.1);
        slopeTrees.push({
          x: wx,
          y: wy,
          z: wz,
          yaw: hash01(sT * 2.3 + i * 5.1) * Math.PI * 2,
          s: 0.72 + hash01(sT * 3.1 + i * 2.7) * 0.28,
        });
      }

      // (b) Dense Atlantic forest scaling Parque Natural Municipal Penhasco Dois Irmãos (+landDir)
      //     across niemeyer_mirante (sC1Exit + 14 .. niemeyerVidigalStart)
      //     Strict clearance: trunk at d >= hw + 10.6 m so 6.51 m max crown radius strictly clears d >= hw + 2.2 m!
      const sPenhascoStart = B.niemeyerMiranteStart + 28.0;
      const sPenhascoEnd = B.niemeyerVidigalStart;
      for (let sT = sPenhascoStart; sT <= sPenhascoEnd; sT += 16.5) {
        sampleRioSplineInto(fTree, sT);
        const hw = getRoadHalfWidth(sT);
        for (let tier = 0; tier < 3; tier++) {
          const lat = hw + 10.6 + tier * 9.5 + hash01(sT * 0.9 + tier * 17) * 3.4;
          const wx = fTree.posX + fTree.rightX * lat;
          const wz = fTree.posZ + fTree.rightZ * lat;
          const sampledY = this.terrain.sampleHeight(wx, wz);
          const wy = Math.max(fTree.posY + 2.5 + tier * 6.5, sampledY - 1.2);
          slopeTrees.push({
            x: wx,
            y: wy,
            z: wz,
            yaw: hash01(sT * 1.4 + tier * 29) * Math.PI * 2,
            s: 0.85 + tier * 0.14 + hash01(sT * 2.9 + tier * 11) * 0.28,
          });
        }
      }

      const penTrunkInst = new THREE.InstancedMesh(canopyTrunkGeom, canopyTrunkMat, slopeTrees.length);
      penTrunkInst.name = 'rioPenhascoHillsideTrunks';
      const penLeafInst = new THREE.InstancedMesh(canopyCrownGeom, canopyLeafMat, slopeTrees.length);
      penLeafInst.name = 'rioPenhascoHillsideFoliage';
      penLeafInst.castShadow = false;
      for (let i = 0; i < slopeTrees.length; i++) {
        const t = slopeTrees[i];
        this.dummy.position.set(t.x, t.y, t.z);
        this.dummy.rotation.set(0, t.yaw, 0);
        this.dummy.scale.set(t.s, t.s, t.s);
        this.dummy.updateMatrix();
        penTrunkInst.setMatrixAt(i, this.dummy.matrix);
        penLeafInst.setMatrixAt(i, this.dummy.matrix);
        cLeafTmp.copy(cLeafA).lerp(cLeafB, hash01(i * 4.73));
        penLeafInst.setColorAt(i, cLeafTmp);
      }
      penTrunkInst.instanceMatrix.needsUpdate = true;
      penLeafInst.instanceMatrix.needsUpdate = true;
      if (penLeafInst.instanceColor) penLeafInst.instanceColor.needsUpdate = true;
      penTrunkInst.computeBoundingSphere();
      penLeafInst.computeBoundingSphere();
      penTrunkInst.frustumCulled = true;
      penLeafInst.frustumCulled = true;
      this.group.add(penTrunkInst, penLeafInst);
      this.miranteNiemeyerNearObjects.push(penTrunkInst, penLeafInst);
    }

    // ------------------------------------------------------------------------
    // 15. ORLA IPANEMA/LEBLON RECONSTRUCTION (S2-A.2):
    //     - 4-row deep light Carioca skyline (Ipanema 34–50 m, Leblon 22–32 m, rear ext -340 m,
    //       ZERO buildings inside Canal do Jardim de Alah [sCanal ± 37.5 m] across d ∈ [0, +280 m]!)
    //     - Canal do Jardim de Alah iconic white-and-blue-wave beach portal walls + park amendoeiras
    //     - 8 illuminated beach kiosks on promenade (d = -22.2 m, every ~220 m)
    //     - Mixed central median vegetation (palms + amendoeiras with lowest foliage edge >= 4.6 m)
    //     - Parked cars along central median (d = -4.25 m / -9.05 m, >= 24 m from intersections)
    //     - Real intersection cantilever traffic lights (d = +6.2 m, clearance 5.2 m) + blue corner signs
    //     - Unchanged São Conrado & Barra buildings
    // ------------------------------------------------------------------------
    const bldgMat = this.trackMat(
      applyRioHeightFogShader(
        new THREE.MeshLambertMaterial({
          map: bldgDiffTex,
          emissiveMap: bldgEmTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.75,
          side: THREE.FrontSide,
        }),
        'non_orla_buildings'
      )
    );
    // 4 real 3D Carioca building typologies (S3-V6: 1K facades + aBldgStyle + 3D interior mapping + uWorldLightMap bldgHFade)
    const orlaBldgMat1 = this.trackMat(
      applyOrlaInteriorMappingShader(
        new THREE.MeshLambertMaterial({
          map: orlaBldgDiff1,
          emissiveMap: orlaBldgEm1,
          emissive: 0xffffff,
          emissiveIntensity: 0.45,
          vertexColors: true,
          side: THREE.FrontSide,
        }),
        8,
        10
      )
    );
    const orlaBldgMat2 = this.trackMat(
      applyOrlaInteriorMappingShader(
        new THREE.MeshLambertMaterial({
          map: orlaBldgDiff2,
          emissiveMap: orlaBldgEm2,
          emissive: 0xffffff,
          emissiveIntensity: 0.48,
          vertexColors: true,
          side: THREE.FrontSide,
        }),
        6,
        11
      )
    );
    const orlaBldgMat3 = this.trackMat(
      applyOrlaInteriorMappingShader(
        new THREE.MeshLambertMaterial({
          map: orlaBldgDiff3,
          emissiveMap: orlaBldgEm3,
          emissive: 0xffffff,
          emissiveIntensity: 0.42,
          vertexColors: true,
          side: THREE.FrontSide,
        }),
        8,
        10
      )
    );
    const orlaBldgMat4 = this.trackMat(
      applyOrlaInteriorMappingShader(
        new THREE.MeshLambertMaterial({
          map: orlaBldgDiff4,
          emissiveMap: orlaBldgEm4,
          emissive: 0xffffff,
          emissiveIntensity: 0.44,
          vertexColors: true,
          side: THREE.FrontSide,
        }),
        8,
        8
      )
    );
    const orlaBldgGeom1 = this.trackGeo(createCariocaT1ResidencialVarandasGeomUint16());
    const orlaBldgGeom2 = this.trackGeo(createCariocaT2HotelOrlaGeomUint16());
    const orlaBldgGeom3 = this.trackGeo(createCariocaT3ModernistaEscalonadoGeomUint16());
    const orlaBldgGeom4 = this.trackGeo(createCariocaT4ClassicoCharmeGeomUint16());
    const orlaBackClassicGeom = this.trackGeo(createCariocaBackClassicGeomUint16());
    const orlaBackContemporaryGeom = this.trackGeo(createCariocaBackContemporaryGeomUint16());
    const orlaRooftopPoolGeom = this.trackGeo(createOrlaRooftopPoolDeckGeomUint16());
    const orlaCornerAwningGeom = this.trackGeo(createOrlaCornerAwningGeomUint16());
    const bldgBoxGeom = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    bldgBoxGeom.translate(0, 0.5, 0);

    // S2-A.8 Single Source of Truth: consume orlaGrid.blocks & orlaGrid.crossStreets EXCLUSIVELY!
    const sCanal = orlaGrid.canalCenterS;
    const sOrlaMedianEnd = sOrlaEnd - 165.0; // 1999.72 m
    const fB = createRioSplineFrame();

    // S3-V4 Shared Orla Beach Station Single Source of Truth + Exact Sand Ramp Sampler (matches rioTerrain3d yAtBeachBand)
    const orlaPostoStationsS: readonly number[] = [110, 505, 920, 1340, 1790];
    // 15 Quiosques-Lounge (7 em Ipanema, 8 mais densos no Leblon; folga >= 45 m dos Postos e fora do Canal [1001.57, 1076.57])
    const orlaKioskStationsS: readonly number[] = [
      185, 310, 435, 585, 705, 835, 965,
      1125, 1215, 1295, 1405, 1500, 1595, 1695, 1875,
    ];
    const orlaGmarStationsS: readonly number[] = [345, 760, 1545];
    const orlaFloodTowerStationsS: number[] = [];
    for (let sFlood = -190.0; sFlood <= 1930.0; sFlood += 58.0) {
      if (Math.abs(sFlood - sCanal) < 34.0) continue;
      orlaFloodTowerStationsS.push(sFlood);
    }
    const sampleOrlaSandY = (roadPosY: number, dLat: number): number => {
      const off = Math.max(0.0, -25.80 - dLat);
      const y0 = roadPosY + 0.04;
      const y1 = roadPosY - 0.20;
      const yWater = OCEAN_Y + 0.04;
      const y2 = y1 + (yWater - y1) * 0.28;
      const y3 = y1 + (yWater - y1) * 0.68;
      const y4 = yWater;
      const y5 = OCEAN_Y - 1.65;
      if (off <= 12.0) return y0 + (y1 - y0) * (off / 12.0);
      if (off <= 24.0) return y1 + (y2 - y1) * ((off - 12.0) / 12.0);
      if (off <= 36.0) return y2 + (y3 - y2) * ((off - 24.0) / 12.0);
      if (off <= 48.0) return y3 + (y4 - y3) * ((off - 36.0) / 12.0);
      const t = Math.min(1.0, (off - 48.0) / 12.2);
      return y4 + (y5 - y4) * t;
    };

    // S2-A.10/11e/S3-V4 shared accumulators across Orla sections 15a..15g:
    // - courtyardLeafMats: Row-0 courtyard canopies appended to rioOrlaAmendoeiraFoliage (0 extra draw calls!)
    // - orlaWarmGlowParts: consolidated warm emissive fixtures (kiosks, Postos 8-12, portarias, traffic lenses, street lamps -> 1 draw call!)
    // - contactShadowMats: soft pure-black contact shadows using an ISOLATED shadowDummy so this.dummy is NEVER mutated!
    // - iconicSignageEntries: unified 1-DC InstancedMesh atlas (5 Postos 8..12 + 12 MUPIs + 10 Placas Verdes Aéreas)
    const courtyardLeafMats: THREE.Matrix4[] = [];
    const orlaWarmGlowParts: THREE.BufferGeometry[] = [];
    const contactShadowMats: THREE.Matrix4[] = [];
    const iconicSignageEntries: Array<{ mat: THREE.Matrix4; rect: readonly [number, number, number, number] }> = [];
    const orlaMupiStationsS: number[] = [];
    const medianLampStationsShared = getOrlaMedianLampStationsS();
    const shadowDummy = new THREE.Object3D();
    const pushContactShadow = (wx: number, yBase: number, wz: number, yaw: number, sx: number, sz: number) => {
      shadowDummy.position.set(wx, yBase + 0.018, wz);
      shadowDummy.rotation.set(0, yaw, 0);
      shadowDummy.scale.set(sx, 1, sz);
      shadowDummy.updateMatrix();
      contactShadowMats.push(shadowDummy.matrix.clone());
    };

    // S3-V5 Shared 1024×1024 Architectural Orla Trim Sheet (map + bumpMap, LinearMipmapNearestFilter, aniso <= 2)
    const { map: orlaTrimMapRaw, bumpMap: orlaTrimBumpRaw } = createOrlaTrimSheetTextures(aniso);
    const orlaTrimMap = this.trackTex(orlaTrimMapRaw);
    const orlaTrimBump = this.trackTex(orlaTrimBumpRaw);

    // 15a. CHAMFERED CITY-BLOCK PRISMS (rioOrlaCityBlocks, 1 InstancedMesh, 22 tris/block, 256x256 perimeter sidewalk/courtyard texture!) +
    //      DENSE PERIMETER 3D CARIOCA BUILDINGS across ALL 4 rows (T1..T4 beachfront + BackRows LOD, ZERO street/Canal invasion!) +
    //      OPAQUE GRANITE PLINTHS/PLANTERS/CONES (rioOrlaPlinthsAndPlanters) + WROUGHT-IRON FENCES + FRONT GARDENS
    {
      const blockSlabMat = this.trackMat(
        applyRioHeightFogShader(
          new THREE.MeshLambertMaterial({
            map: orlaCityBlockTopTex,
            color: 0xffffff,
            vertexColors: true,
            emissive: 0x121519,
            emissiveIntensity: 0.16,
            side: THREE.FrontSide,
          }),
          'orla_city_blocks'
        )
      );
      const plinthAndPlanterMat = this.trackMat(
        applyGlobalSurfaceLightShader(
          new THREE.MeshStandardMaterial({
            map: orlaTrimMap,
            bumpMap: orlaTrimBump,
            bumpScale: 0.032,
            roughness: 0.86,
            metalness: 0.0,
            envMapIntensity: 0.22,
            color: 0xffffff,
            vertexColors: true,
            emissive: 0x10141c,
            emissiveIntensity: 0.025,
            side: THREE.FrontSide,
          }),
          'orla_plinths_s3v51',
          { lightGain: 0.58, reinhardK: 0.86 }
        )
      );

      // S3-V7 Bloco E: Clean Light & Neutral Carioca Masonry Palette (all channels >= 0.84 sRGB, ZERO dark blue/saturated double-darkening!)
      const cariocaPaletteHex: readonly number[] = [
        0xf5efe6, // 0: Off-white carioca luminoso
        0xefe7da, // 1: Creme suave Ipanema
        0xe8dfd0, // 2: Travertino claro Leblon
        0xe2e6eb, // 3: Cinza-claro arquitetônico
        0xf2ece2, // 4: Reboco marfim claro
        0xece4d8, // 5: Areia mineral neutra
        0xe6e8ec, // 6: Concreto claro polido
        0xeae5dc, // 7: Pedra calcária clara
      ];
      // Archetype-curated palette index subsets ensuring clean tonal diversity + 0 adjacent duplicates!
      const palByArch: Record<'historic' | 'modernist' | 'contemporary' | 'hotel', readonly number[]> = {
        historic: [1, 2, 4, 5, 0, 7],
        modernist: [0, 2, 3, 6, 4, 7],
        contemporary: [3, 6, 0, 7],
        hotel: [0, 1, 2],
      };
      // S2-A.11c Subtle stone/facade multipliers so 4-quadrant commercial atlas renders crisply without tint distortion
      const cornerAwningPaletteHex: readonly number[] = [
        0xf5f2eb,
        0xeee9df,
        0xe8e2d7,
        0xf2ece3,
        0xe6e0d6,
      ];

      const slabMats: THREE.Matrix4[] = [];
      const matsByType: [THREE.Matrix4[], THREE.Matrix4[], THREE.Matrix4[], THREE.Matrix4[]] = [
        [],
        [],
        [],
        [],
      ];
      const tintsByType: [THREE.Color[], THREE.Color[], THREE.Color[], THREE.Color[]] = [
        [],
        [],
        [],
        [],
      ];
      const stylesByType: [number[], number[], number[], number[]] = [[], [], [], []];
      const backClassicMats: THREE.Matrix4[] = [];
      const backClassicTints: THREE.Color[] = [];
      const backClassicStyles: number[] = [];
      const backContempMats: THREE.Matrix4[] = [];
      const backContempTints: THREE.Color[] = [];
      const backContempStyles: number[] = [];
      const rooftopPoolMats: THREE.Matrix4[] = [];
      const cornerAwningMats: THREE.Matrix4[] = [];
      const cornerAwningCols: THREE.Color[] = [];
      const cornerAwningQuads: number[] = [];
      const furnitureMats: THREE.Matrix4[] = [];
      const fenceMats: THREE.Matrix4[] = [];
      const fenceFinishIndices: number[] = [];
      // S3-O.2: 5 varied Carioca residential lot wall/pillar finishes paired with 4 wrought-iron/metal fence tones
      // (zero adjacent lots share the same finish; 0 extra draw calls!)
      const fenceLotPalettes: readonly {
        wallSide: number;
        wallTop: number;
        pilSide: number;
        pilTop: number;
        fenceHex: number;
      }[] = [
        { wallSide: 0x6c7178, wallTop: 0x868c94, pilSide: 0x62676e, pilTop: 0x888d96, fenceHex: 0x282d35 }, // Granito carioca cinza + gradil preto fosco
        { wallSide: 0xb7aa96, wallTop: 0xcbc0ae, pilSide: 0xa69884, pilTop: 0xc4b8a6, fenceHex: 0x594b3d }, // Travertino / reboco creme + gradil bronze escuro
        { wallSide: 0x434850, wallTop: 0x5e646e, pilSide: 0x3b4048, pilTop: 0x585e68, fenceHex: 0x8e96a0 }, // Granito escuro / basalto + gradil alumínio escovado
        { wallSide: 0x87837b, wallTop: 0x9e9a92, pilSide: 0x7b776f, pilTop: 0x98948c, fenceHex: 0x4c535e }, // Concreto aparente quente + gradil grafite
        { wallSide: 0xa68e7c, wallTop: 0xbca594, pilSide: 0x967e6d, pilTop: 0xb49c8b, fenceHex: 0x282d35 }, // Pedra bege-rosada + gradil preto fosco
      ];
      let prevLotFenceFinish = -1;
      const garageGateMats: THREE.Matrix4[] = [];
      const planterMats: THREE.Matrix4[] = [];
      const gardenMats: THREE.Matrix4[] = [];
      const gardenCols: THREE.Color[] = [];
      const bTint = new THREE.Color();
      const gTint = new THREE.Color();

      // Strict perimeter margin inside chamfered block corners so ZERO building ever invades any cross-street, avenue or Canal!
      const BLOCK_MARGIN_S = 2.6;
      const BLOCK_MARGIN_D = 2.0;

      for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
        const blk = orlaGrid.blocks[bi];
        sampleOrlaExtendedFrameInto(fB, blk.sMid);
        const yaw = headingYawFromFrame(fB);
        const hF = Math.max(1e-9, Math.hypot(fB.tangentX, fB.tangentZ));
        const tx = fB.tangentX / hF;
        const tz = fB.tangentZ / hF;
        const rx = -tz;
        const rz = tx;
        const slabBaseY = fB.posY;
        const bldgBaseY = fB.posY + 0.14; // exact flush top of +0.14 m chamfered city-block slab (0.000 m seating error!)

        // Collect Row-0 lobby entrance local-S positions so front gardens open gracefully at building entries!
        const row0LobbyLocalS: number[] = [];

        for (let ri = 0; ri < ORLA_BLOCK_ROWS.length; ri++) {
          const rowDef = ORLA_BLOCK_ROWS[ri];
          const bLen = blk.length;
          // Row 0 lot ground slab meets the granite fence line cleanly at d = +10.5 m (d ∈ [+10.5, +51.0 m])
          const slabD0 = ri === 0 ? 10.5 : rowDef.dCenter - rowDef.blockDepth * 0.5;
          const slabD1 = rowDef.dCenter + rowDef.blockDepth * 0.5;
          const slabDCenter = 0.5 * (slabD0 + slabD1);
          const slabDepth = slabD1 - slabD0;

          // 1. Emit 45° chamfered physical city-block prism (y ∈ [fB.posY, fB.posY + 0.14 m])
          const slabWx = fB.posX + rx * slabDCenter;
          const slabWz = fB.posZ + rz * slabDCenter;
          this.dummy.position.set(slabWx, slabBaseY, slabWz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(slabDepth, 0.14, bLen);
          this.dummy.updateMatrix();
          slabMats.push(this.dummy.matrix.clone());

          // 2. S2-A.10 REAL CARIOCA "MIX DE VELHO E NOVO" PERIMETER OCCUPATION across ALL 4 rows:
          //    Every single block mixes 4 real height/mass archetypes:
          //    - Historic / Charm (40s–60s): 11–18 m (3–5 floors) creating real skyline breathing gaps!
          //    - Modernist Classic (70s–90s): 22–34 m (7–10 floors)
          //    - Contemporary Glass Towers (2000–2026): 36–54 m Ipanema / 28–40 m Leblon (slimmer footprint!)
          //    - Beachfront Hotels & Corner Landmarks: 38–54 m Ipanema / 28–38 m Leblon
          //    Plus 0 adjacent lots sharing the same palette color!
          const innerLen = bLen - BLOCK_MARGIN_S * 2;
          const slotCountS = Math.max(2, Math.min(5, Math.floor((innerLen + 2.5) / 21.0)));
          const slotStrideS = innerLen / slotCountS;

          // Track previous lot palette index per perimeter strip (di=0 south, di=1 north) to guarantee 0 adjacent duplicates!
          const prevPalByStrip: [number, number] = [-1, -1];

          for (let si = 0; si < slotCountS; si++) {
            const slotCenterS = -innerLen * 0.5 + (si + 0.5) * slotStrideS;
            const seed = bi * 97.3 + ri * 31.7 + si * 13.1;
            const isCornerSlot = si === 0 || si === slotCountS - 1;

            // Define both perimeter strips (south/front & north/rear) for EVERY block & row!
            // S2-A.11c: Enforce >= 2.50 m sidewalk setback along BOTH sides of Parallel Ave 2 (d ∈ [+107, +121 m])!
            const strips: readonly { isFrontRow0: boolean; stripDMin: number; stripDMax: number; rotDir: number; subSeed: number }[] =
              ri === 0
                ? [
                    { isFrontRow0: true, stripDMin: 15.2, stripDMax: 34.4, rotDir: 0, subSeed: seed + 1.1 },
                    { isFrontRow0: false, stripDMin: 37.2, stripDMax: slabD1 - BLOCK_MARGIN_D, rotDir: 2, subSeed: seed + 7.7 },
                  ]
                : [
                    {
                      isFrontRow0: false,
                      stripDMin: ri === 2 ? slabD0 + 2.5 : slabD0 + BLOCK_MARGIN_D,
                      stripDMax: slabDCenter - 5.2,
                      rotDir: 0,
                      subSeed: seed + 1.3,
                    },
                    {
                      isFrontRow0: false,
                      stripDMin: slabDCenter + 5.2,
                      stripDMax: ri === 1 ? slabD1 - 2.5 : slabD1 - BLOCK_MARGIN_D,
                      rotDir: 2,
                      subSeed: seed + 8.9,
                    },
                  ];

            for (let di = 0; di < strips.length; di++) {
              const st = strips[di];
              const sHash = st.subSeed;
              const availD = st.stripDMax - st.stripDMin;
              if (availD < 10.0) continue;

              // Deterministic Carioca "old + new" archetype distribution inside EVERY block!
              let arch: 'historic' | 'modernist' | 'contemporary' | 'hotel';
              let tIdx: 0 | 1 | 2 | 3 = 0;
              const hotelSpot =
                st.isFrontRow0 &&
                blk.sMid > -160 &&
                blk.sMid < 1680 &&
                ((blk.isIpanema &&
                  ((bi === 2 && si === 1) ||
                    (bi === 4 && si === 1) ||
                    (bi === 5 && si === 2) ||
                    (bi === 7 && si === 1) ||
                    (bi === 8 && si === 2) ||
                    (bi === 9 && si === 1))) ||
                  (!blk.isIpanema &&
                    ((bi === 11 && si === 1) ||
                      (bi === 12 && si === 2) ||
                      (bi === 14 && si === 1))));

              if (hotelSpot) {
                arch = 'hotel';
                tIdx = 1; // T2 Hotel da Orla
              } else {
                // Mix old & new inside every strip: ~25% historic (11-18 m), ~45% modernist (22-34 m), ~30% contemporary (36-54 m)!
                const rMix = hash01(sHash * 9.37 + di * 3.13 + bi * 0.71);
                if (rMix < 0.25) {
                  arch = 'historic';
                  tIdx = 3; // T4 Classic/Charm (Row 0) / BackClassic (BackRows)
                } else if (rMix < 0.70) {
                  arch = 'modernist';
                  tIdx = 0; // T1 Modernist Verandas (Row 0) / BackClassic (BackRows)
                } else {
                  arch = 'contemporary';
                  tIdx = 2; // T3 Contemporary Glass Tower (Row 0) / BackContemporary (BackRows)
                }
              }

              // Lateral gap strictly 1.8 - 4.0 m; contemporary towers are slightly slimmer so taller glass volumes stand out!
              const latGap = 1.8 + hash01(sHash * 2.71) * 2.2;
              const widthFactor = arch === 'contemporary' ? 0.87 : arch === 'historic' ? 0.96 : 1.0;
              const extS = Math.max(11.0, Math.min(28.0, (slotStrideS - latGap) * widthFactor));
              const rawD = st.isFrontRow0
                ? arch === 'hotel'
                  ? 16.0 + hash01(sHash * 2.19) * 2.4
                  : arch === 'contemporary'
                    ? 13.4 + hash01(sHash * 2.19) * 2.6
                    : 14.5 + hash01(sHash * 2.19) * 3.2
                : arch === 'contemporary'
                  ? 10.6 + hash01(sHash * 2.19) * 2.2
                  : 11.4 + hash01(sHash * 2.19) * 2.6;
              const extD = Math.min(rawD, availD - 0.4);
              if (extS < 10.5 || extD < 10.0) continue;

              // Subtle lateral jitter strictly inside [blk.sStart + BLOCK_MARGIN_S, blk.sEnd - BLOCK_MARGIN_S]
              const halfMaxS = bLen * 0.5 - BLOCK_MARGIN_S - extS * 0.5;
              const maxJitS = Math.max(0, Math.min(0.9, (slotStrideS - latGap - extS) * 0.5));
              const localS = slotCenterS + (hash01(sHash * 4.51) - 0.5) * 2.0 * maxJitS;
              const clampedLocalS = Math.max(-halfMaxS, Math.min(halfMaxS, localS));

              // Individual setback jitter ±1.2 m strictly inside perimeter band [stripDMin, stripDMax]!
              const setbackVar = (hash01(sHash * 6.13) - 0.5) * 2.4; // ±1.2 m!
              let worldD: number;
              if (st.isFrontRow0) {
                const minFrontD = arch === 'hotel' ? 15.6 : 15.2;
                const maxFrontD = Math.max(minFrontD, st.stripDMax - extD);
                const frontD = Math.max(minFrontD, Math.min(maxFrontD, 16.4 + setbackVar));
                worldD = frontD + extD * 0.5;
                row0LobbyLocalS.push(clampedLocalS);
              } else if (st.rotDir === 0) {
                const minFrontD = st.stripDMin;
                const maxFrontD = Math.max(minFrontD, st.stripDMax - extD);
                const frontD = Math.max(minFrontD, Math.min(maxFrontD, minFrontD + 0.9 + setbackVar * 0.55));
                worldD = frontD + extD * 0.5;
              } else {
                const maxRearD = st.stripDMax;
                const minRearD = Math.min(maxRearD, st.stripDMin + extD);
                const rearD = Math.max(minRearD, Math.min(maxRearD, maxRearD - 0.9 + setbackVar * 0.55));
                worldD = rearD - extD * 0.5;
              }

              // S2-A.13b Reserve rear Leblon Block 11 (behind Ave 2, beside Av. Borges de Medeiros / Canal) for Shopping Leblon + Praça
              if (!st.isFrontRow0 && blk.id === 11 && worldD >= 125.0) continue;

              const rotQuarter = st.rotDir;
              const scaleX = extD;
              const scaleZ = extS;

              // Real Carioca broken-skyline heights across ALL 4 rows:
              // - Historic (40s–60s): 11.0–18.0 m (3–5 floors, real breathing gaps!)
              // - Modernist Classic (70s–90s): 22.0–34.0 m Ipanema / 20.0–30.0 m Leblon
              // - Contemporary Glass Towers (2000–2026): 36.0–54.0 m Ipanema / 28.0–40.0 m Leblon
              // - Hotels: 38.0–54.0 m Ipanema / 28.0–38.0 m Leblon
              const hRand = hash01(sHash * 5.71 + bi * 0.37);
              let h: number;
              if (arch === 'historic') {
                h = 11.0 + hRand * 7.0; // 11.0–18.0 m!
              } else if (arch === 'modernist') {
                h = blk.isIpanema ? 22.0 + hRand * 12.0 : 20.0 + hRand * 10.0; // 22–34 m / 20–30 m
              } else if (arch === 'contemporary') {
                h = blk.isIpanema ? 36.0 + hRand * 18.0 : 28.0 + hRand * 12.0; // 36–54 m / 28–40 m
              } else {
                h = blk.isIpanema ? 38.0 + hRand * 16.0 : 28.0 + hRand * 10.0; // 38–54 m / 28–38 m
              }

              const wx = fB.posX + tx * clampedLocalS + rx * worldD;
              const wz = fB.posZ + tz * clampedLocalS + rz * worldD;

              this.dummy.position.set(wx, bldgBaseY, wz);
              this.dummy.rotation.set(0, yaw + rotQuarter * (Math.PI * 0.5), 0);
              this.dummy.scale.set(scaleX, h, scaleZ);
              this.dummy.updateMatrix();

              // 8-tone Brazilian palette with GUARANTEED 0 identical adjacent lots (prevPalByStrip[di])!
              const palPool = palByArch[arch];
              let poolIdx = Math.floor(hash01(sHash * 6.91 + ri * 2.1) * palPool.length);
              let palIdx = palPool[poolIdx];
              if (palIdx === prevPalByStrip[di]) {
                palIdx = palPool[(poolIdx + 1) % palPool.length];
              }
              prevPalByStrip[di] = palIdx;

              bTint.setHex(cariocaPaletteHex[palIdx]);
              const subtleScale = arch === 'hotel' ? 1.02 : 0.98 + hash01(sHash * 8.13) * 0.04;
              bTint.multiplyScalar(subtleScale);
              bTint.r = Math.min(1.0, Math.max(0.675, bTint.r));
              bTint.g = Math.min(1.0, Math.max(0.675, bTint.g));
              bTint.b = Math.min(1.0, Math.max(0.675, bTint.b));

              const bldgFloors = Math.max(3, Math.min(18, Math.round(h / 3.15)));
              const bldgCols = Math.max(3, Math.min(14, Math.round(Math.max(extD, extS) / 3.60)));
              const bldgSeed = Math.floor(hash01(sHash * 17.31 + bi * 5.13 + ri * 2.71 + si * 0.97) * 255) / 255;
              const lobbyGlow = st.isFrontRow0
                ? isCornerSlot
                  ? 0.90 + hash01(sHash * 9.3 + bi) * 0.10
                  : 0.75 + hash01(sHash * 9.3 + bi) * 0.20
                : 0.35 + hash01(sHash * 9.3 + bi) * 0.25;

              if (st.isFrontRow0) {
                matsByType[tIdx].push(this.dummy.matrix.clone());
                tintsByType[tIdx].push(bTint.clone());
                stylesByType[tIdx].push(bldgFloors, bldgCols, bldgSeed, lobbyGlow);
              } else if (arch === 'contemporary') {
                backContempMats.push(this.dummy.matrix.clone());
                backContempTints.push(bTint.clone());
                backContempStyles.push(bldgFloors, bldgCols, bldgSeed, lobbyGlow);
                // ~28% of contemporary towers feature a turquoise rooftop pool + light timber deck + rooftop garden!
                if (hash01(sHash * 11.73 + bi * 3.1) < 0.28) {
                  this.dummy.position.set(wx, bldgBaseY + h * 0.88, wz);
                  this.dummy.rotation.set(0, yaw + rotQuarter * (Math.PI * 0.5), 0);
                  this.dummy.scale.set(scaleX, 1.0, scaleZ);
                  this.dummy.updateMatrix();
                  rooftopPoolMats.push(this.dummy.matrix.clone());
                }
              } else {
                backClassicMats.push(this.dummy.matrix.clone());
                backClassicTints.push(bTint.clone());
                backClassicStyles.push(bldgFloors, bldgCols, bldgSeed, lobbyGlow);
              }

              // S2-A.11c Row-0 cross-street corner commercial modules (scaled 0.62 in Z -> 6.2 m wide, ZERO street invasion!)
              if (isCornerSlot && di === 0 && ri === 0) {
                const faceSign = si === 0 ? -1 : 1; // -1 = faces -T (blk.sStart), +1 = faces +T (blk.sEnd)
                const wallLocalS = clampedLocalS + faceSign * (extS * 0.5);
                const distToBlockEdge = bLen * 0.5 - Math.abs(wallLocalS);
                if (distToBlockEdge >= 3.25 && hash01(sHash * 14.3 + 7.1) < 0.72) {
                  const awnWx = fB.posX + tx * wallLocalS + rx * worldD;
                  const awnWz = fB.posZ + tz * wallLocalS + rz * worldD;
                  const awnYaw = yaw + (faceSign < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
                  this.dummy.position.set(awnWx, bldgBaseY, awnWz);
                  this.dummy.rotation.set(0, awnYaw, 0);
                  this.dummy.scale.set(0.62, 0.88, 0.62);
                  this.dummy.updateMatrix();
                  cornerAwningMats.push(this.dummy.matrix.clone());
                  const awnHex =
                    cornerAwningPaletteHex[Math.floor(hash01(sHash * 17.9 + bi) * cornerAwningPaletteHex.length)];
                  cornerAwningCols.push(new THREE.Color(awnHex));
                  // Corner modules favor Bar/Restaurante (1) or Loja (0) deterministically
                  const cornerQuad = Math.floor(hash01(sHash * 19.7 + bi) * 2) as 0 | 1;
                  cornerAwningQuads.push(cornerQuad);
                }
              }
            }
          }

          // 2b. S2-A.11e Shaded Row-0 Courtyard Canopies (1 tree per beachfront block, 0 extra draw calls!)
          if (ri === 0) {
            const cSeed = bi * 53.1 + 7.3;
            const cLocalS = (hash01(cSeed * 2.3) - 0.5) * (innerLen * 0.45);
            const cLocalD = 35.6 + (hash01(cSeed * 3.7) - 0.5) * 1.4;
            const scXZ = 1.05 + hash01(cSeed * 5.1) * 0.35;
            const scY = 0.85 + hash01(cSeed * 6.7) * 0.25;
            const cwx = fB.posX + tx * cLocalS + rx * cLocalD;
            const cwz = fB.posZ + tz * cLocalS + rz * cLocalD;
            this.dummy.position.set(cwx, bldgBaseY - 1.2, cwz);
            this.dummy.rotation.set(0, hash01(cSeed * 8.3) * Math.PI * 2, 0);
            this.dummy.scale.set(scXZ, scY, scXZ);
            this.dummy.updateMatrix();
            courtyardLeafMats.push(this.dummy.matrix.clone());
          }
        }

        // S2-A.11c RECESSED 4-TYPOLOGY COMMERCIAL AXIS ON PARALLEL AVE 2 (Visconde de Pirajá / Ataulfo de Paiva, d ∈ [+107.0, +121.0 m]):
        // Emitted along BOTH sides with >= 2.50 m free sidewalk setback (d = dAve2Min - 2.5 = +104.5 m facing +R, and d = dAve2Max + 2.5 = +123.5 m facing -R)
        // across [blk.sStart + 3.5, blk.sEnd - 3.5] with deterministic 4-quadrant facade cycling (0 adjacent repeats!) + BRS bus shelter stops!
        {
          const dAve2Min = 107.0;
          const dAve2Max = 121.0;
          const sShopStart = blk.sStart + 8.5;
          const sShopEnd = blk.sEnd - 8.5;
          if (sShopEnd >= sShopStart) {
            for (const sideCfg of [
              { dAnchor: dAve2Min - 2.5, yawOff: Math.PI, seedSide: 1.7, sideId: 0 },
              { dAnchor: dAve2Max + 2.5, yawOff: 0, seedSide: 4.9, sideId: 1 },
            ] as const) {
              let prevQuad = -1;
              let slotNum = 0;
              for (let sShop = sShopStart; sShop <= sShopEnd + 0.05; sShop += 11.5) {
                const slotHash = hash01(bi * 31.3 + sShop * 0.71 + sideCfg.seedSide);
                // ~82% occupancy -> ~72% continuous commercial frontage along every block!
                if (slotHash > 0.82) {
                  slotNum++;
                  continue;
                }
                const isEdgeSlot = sShop - sShopStart < 10.0 || sShopEnd - sShop < 10.0;
                // Deterministic 4-facade selection (0=Loja, 1=Bar esquina, 2=Galeria, 3=Portaria) guaranteeing 0 adjacent duplicates!
                let qIdx = isEdgeSlot
                  ? ((bi + sideCfg.sideId + slotNum) % 2 === 0 ? 1 : 0)
                  : Math.floor(hash01(sShop * 1.93 + bi * 11.7 + sideCfg.seedSide) * 4) % 4;
                if (qIdx === prevQuad) qIdx = (qIdx + 1) % 4;
                prevQuad = qIdx;
                slotNum++;

                sampleOrlaExtendedFrameInto(fB, sShop);
                const shWx = fB.posX + fB.rightX * sideCfg.dAnchor;
                const shWz = fB.posZ + fB.rightZ * sideCfg.dAnchor;
                const shYaw = headingYawFromFrame(fB) + sideCfg.yawOff;
                this.dummy.position.set(shWx, fB.posY + 0.14, shWz);
                this.dummy.rotation.set(0, shYaw, 0);
                this.dummy.scale.set(1.0, 1.0, 1.0);
                this.dummy.updateMatrix();
                cornerAwningMats.push(this.dummy.matrix.clone());
                cornerAwningQuads.push(qIdx);
                const awnHex =
                  cornerAwningPaletteHex[Math.floor(hash01(sShop * 3.17 + sideCfg.seedSide + bi) * cornerAwningPaletteHex.length)];
                cornerAwningCols.push(new THREE.Color(awnHex));
              }
            }
          }

          // S2-A.11c BRS Bus Shelter + Transit Totem (rioOrlaStreetFurniture) along south BRS sidewalk (d = +106.65 m, 0.35 m inside curb!)
          // Placed every block >= 45 m outside cross-streets & tree spots -> 0 roadway or sidewalk obstruction!
          if (blk.length >= 45.0) {
            const stopOffsets = blk.length >= 98.0 ? [blk.sMid - 22.0, blk.sMid + 22.0] : [blk.sMid];
            for (let si = 0; si < stopOffsets.length; si++) {
              const sStop = stopOffsets[si];
              sampleOrlaExtendedFrameInto(fB, sStop);
              const fwX = fB.posX + fB.rightX * 106.65;
              const fwZ = fB.posZ + fB.rightZ * 106.65;
              this.dummy.position.set(fwX, fB.posY + 0.14, fwZ);
              this.dummy.rotation.set(0, headingYawFromFrame(fB) + Math.PI, 0);
              this.dummy.scale.set(1.0, 1.0, 1.0);
              this.dummy.updateMatrix();
              furnitureMats.push(this.dummy.matrix.clone());
            }
          }
        }

        // 3. GRANITE PLINTHS & WROUGHT-IRON FENCES (rioOrlaFencesAndPlinths) on Row-0 beachfront lots:
        //    STRICTLY segmented around real orlaGrid.garageGates ([g.sCenter - g.width*0.5, g.sCenter + g.width*0.5])
        //    + recessed metallic garage gates emitted directly into rioOrlaPlinthsAndPlanters (0 extra draw calls!)
        //    ZERO fence/plinth inside any cross-street [c.sMin, c.sMax] or across any garage gate opening!
        const fCurv = createRioSplineFrame();
        const bLen = blk.length;
        const blkGates = orlaGrid.garageGates
          .filter((g) => g.blockId === blk.id)
          .sort((a, b) => a.sCenter - b.sCenter);

        const fenceSegments: Array<{ s0: number; s1: number }> = [];
        let cursorS = blk.sStart + 0.6;
        const fenceEndS = blk.sEnd - 0.6;
        for (let gi = 0; gi < blkGates.length; gi++) {
          const g = blkGates[gi];
          const g0 = Math.max(cursorS, g.sCenter - g.width * 0.5);
          const g1 = Math.min(fenceEndS, g.sCenter + g.width * 0.5);
          if (g0 - cursorS >= 0.8) {
            fenceSegments.push({ s0: cursorS, s1: g0 });
          }
          // Emit recessed residential garage gate at exact SSoT g.sCenter (d = +11.8 m, recessed 1.2 m behind fence line!)
          sampleOrlaExtendedFrameInto(fCurv, g.sCenter);
          const hG = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxG = -fCurv.tangentZ / hG;
          const rzG = fCurv.tangentX / hG;
          this.dummy.position.set(fCurv.posX + rxG * 11.8, fCurv.posY + 0.14, fCurv.posZ + rzG * 11.8);
          this.dummy.rotation.set(0, headingYawFromFrame(fCurv), 0);
          this.dummy.scale.set(1.0, 1.0, 1.0);
          this.dummy.updateMatrix();
          garageGateMats.push(this.dummy.matrix.clone());
          cursorS = Math.max(cursorS, g1);
        }
        if (fenceEndS - cursorS >= 0.8) {
          fenceSegments.push({ s0: cursorS, s1: fenceEndS });
        }

        // S3-O.2 Per-lot finish assignment matching Row-0 building slots (guaranteed 0 adjacent identical lot walls/fences!)
        const row0FenceSlotCount = Math.max(2, Math.min(5, Math.floor((bLen - BLOCK_MARGIN_S * 2 + 2.5) / 21.0)));
        const row0SlotFinishes: number[] = [];
        for (let lsi = 0; lsi < row0FenceSlotCount; lsi++) {
          let finIdx = Math.floor(hash01(bi * 43.7 + lsi * 17.3 + 5.1) * fenceLotPalettes.length) % fenceLotPalettes.length;
          if (finIdx === prevLotFenceFinish) {
            finIdx = (finIdx + 1 + (lsi % 2)) % fenceLotPalettes.length;
          }
          prevLotFenceFinish = finIdx;
          row0SlotFinishes.push(finIdx);
        }
        const pickLotFenceFinish = (sVal: number): number => {
          const frac = (sVal - blk.sStart) / Math.max(1.0, bLen);
          const idx = Math.max(0, Math.min(row0SlotFinishes.length - 1, Math.floor(frac * row0SlotFinishes.length)));
          return row0SlotFinishes[idx];
        };

        for (let si = 0; si < fenceSegments.length; si++) {
          const seg = fenceSegments[si];
          const segLen = seg.s1 - seg.s0;
          const frontBayCount = Math.max(1, Math.round(segLen / 5.5));
          const frontBayScale = segLen / (frontBayCount * 5.5);
          const frontBayStep = segLen / frontBayCount;
          for (let fi = 0; fi < frontBayCount; fi++) {
            const sBay = seg.s0 + (fi + 0.5) * frontBayStep;
            sampleOrlaExtendedFrameInto(fCurv, sBay);
            const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
            const rxC = -fCurv.tangentZ / hC;
            const rzC = fCurv.tangentX / hC;
            const fx = fCurv.posX + rxC * 10.6;
            const fz = fCurv.posZ + rzC * 10.6;
            this.dummy.position.set(fx, fCurv.posY + 0.14, fz);
            this.dummy.rotation.set(0, headingYawFromFrame(fCurv), 0);
            this.dummy.scale.set(1.0, 1.0, frontBayScale);
            this.dummy.updateMatrix();
            fenceMats.push(this.dummy.matrix.clone());
            fenceFinishIndices.push(pickLotFenceFinish(sBay));
          }
        }

        // Cross-street corner return fences strictly at blk.sStart + 0.4 and blk.sEnd - 0.4 (d ∈ [+10.8, +48.0 m])
        const cornerSpanD = 37.2; // 48.0 - 10.8
        const cornerBayCount = Math.max(1, Math.round(cornerSpanD / 5.5));
        const cornerBayScale = cornerSpanD / (cornerBayCount * 5.5);
        const cornerBayStep = cornerSpanD / cornerBayCount;
        for (const endSign of [-1, 1] as const) {
          const sCornerEdge = endSign < 0 ? blk.sStart + 0.4 : blk.sEnd - 0.4;
          const cornerFinish = endSign < 0 ? row0SlotFinishes[0] : row0SlotFinishes[row0SlotFinishes.length - 1];
          sampleOrlaExtendedFrameInto(fCurv, sCornerEdge);
          const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxC = -fCurv.tangentZ / hC;
          const rzC = fCurv.tangentX / hC;
          const cornerYaw = headingYawFromFrame(fCurv) + (endSign < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
          for (let ci = 0; ci < cornerBayCount; ci++) {
            const dPos = 10.8 + (ci + 0.5) * cornerBayStep;
            const fx = fCurv.posX + rxC * dPos;
            const fz = fCurv.posZ + rzC * dPos;
            this.dummy.position.set(fx, fCurv.posY + 0.14, fz);
            this.dummy.rotation.set(0, cornerYaw, 0);
            this.dummy.scale.set(1.0, 1.0, cornerBayScale);
            this.dummy.updateMatrix();
            fenceMats.push(this.dummy.matrix.clone());
            fenceFinishIndices.push(cornerFinish);
          }
        }

        // 4. TROPICAL FRONT GARDENS + OPAQUE STONE PLANTERS strictly inside [blk.sStart + 2.2, blk.sEnd - 2.2]
        //    and curved setback d ∈ [+11.2, +14.6 m] + corner garden strips, opening cleanly around lobbies AND garageGates!
        const gardenPaletteHex: readonly number[] = [
          0x7d997f, // natural night Atlantic Forest leaf
          0x8aa388, // soft coastal emerald
          0x708a73, // deep philodendron green
          0x92a88c, // muted tropical foliage
          0x829980, // olive-palm accent
          0x96a48b, // subtle botanical highlight
        ];
        for (let ls = -bLen * 0.5 + 2.2; ls <= bLen * 0.5 - 2.2; ls += 3.9) {
          // Leave clean pedestrian entrance walkway gaps aligned with Row-0 portarias!
          let blockedGap = false;
          for (let li = 0; li < row0LobbyLocalS.length; li++) {
            if (Math.abs(ls - row0LobbyLocalS[li]) < 2.2) {
              blockedGap = true;
              break;
            }
          }
          if (blockedGap) continue;

          const gSeed = bi * 131.7 + ls * 3.13;
          // Center dGard ∈ [11.90, 13.90] -> 1.40 m wide stone planter spans strictly [11.20, 14.60] ⊂ [+11.2, +14.6 m]!
          const dGard = 11.90 + hash01(gSeed * 1.9) * 2.00;
          const sJit = (hash01(gSeed * 2.7) - 0.5) * 0.9;
          const clS = Math.max(-bLen * 0.5 + 2.2, Math.min(bLen * 0.5 - 2.2, ls + sJit));
          const worldGardS = blk.sMid + clS;
          for (let gi = 0; gi < blkGates.length; gi++) {
            if (Math.abs(worldGardS - blkGates[gi].sCenter) < blkGates[gi].width * 0.5 + 1.2) {
              blockedGap = true;
              break;
            }
          }
          if (blockedGap) continue;

          sampleOrlaExtendedFrameInto(fCurv, worldGardS);
          const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxC = -fCurv.tangentZ / hC;
          const rzC = fCurv.tangentX / hC;
          const gx = fCurv.posX + rxC * dGard;
          const gz = fCurv.posZ + rzC * dGard;

          // Emit opaque granite stone planter (1.40 m wide x 0.42 m high x 2.35 m long) flush on city-block slab!
          this.dummy.position.set(gx, fCurv.posY + 0.14, gz);
          this.dummy.rotation.set(0, headingYawFromFrame(fCurv), 0);
          this.dummy.scale.set(1.0, 1.0, 1.0);
          this.dummy.updateMatrix();
          planterMats.push(this.dummy.matrix.clone());

          // Two distinct tropical shrub height tiers (1.00–1.35 m low hedge vs 1.55–2.10 m tall foliage)
          const isTallShrub = hash01(gSeed * 4.9) > 0.46;
          const scXZ = 0.82 + hash01(gSeed * 3.7) * 0.36;
          const scY = isTallShrub
            ? 1.55 + hash01(gSeed * 5.3) * 0.55
            : 1.00 + hash01(gSeed * 5.3) * 0.35;

          this.dummy.position.set(gx, fCurv.posY + 0.50, gz); // rooted 6 cm inside 0.42 m planter soil!
          this.dummy.rotation.set(0, hash01(gSeed * 7.1) * Math.PI * 2, 0);
          this.dummy.scale.set(scXZ, scY, scXZ);
          this.dummy.updateMatrix();
          gardenMats.push(this.dummy.matrix.clone());

          const palHex = gardenPaletteHex[Math.floor(hash01(gSeed * 9.3) * gardenPaletteHex.length)];
          gTint.setHex(palHex);
          gardenCols.push(gTint.clone());
        }

        // Cross-street corner garden clusters + planters strictly inside [blk.sStart + 2.6, blk.sEnd - 2.6]
        for (const endSign of [-1, 1] as const) {
          const sCornerGard = endSign < 0 ? blk.sStart + 2.6 : blk.sEnd - 2.6;
          sampleOrlaExtendedFrameInto(fCurv, sCornerGard);
          const hC = Math.max(1e-9, Math.hypot(fCurv.tangentX, fCurv.tangentZ));
          const rxC = -fCurv.tangentZ / hC;
          const rzC = fCurv.tangentX / hC;
          const cornerYaw = headingYawFromFrame(fCurv) + Math.PI * 0.5;
          for (let dC = 14.5; dC <= 46.5; dC += 6.4) {
            const gSeed = bi * 73.1 + dC * 4.7 + endSign * 19.3;
            const gx = fCurv.posX + rxC * dC;
            const gz = fCurv.posZ + rzC * dC;

            this.dummy.position.set(gx, fCurv.posY + 0.14, gz);
            this.dummy.rotation.set(0, cornerYaw, 0);
            this.dummy.scale.set(0.95, 1.0, 0.95);
            this.dummy.updateMatrix();
            planterMats.push(this.dummy.matrix.clone());

            const isTallShrub = hash01(gSeed * 3.3) > 0.50;
            const scXZ = 0.80 + hash01(gSeed * 2.3) * 0.34;
            const scY = isTallShrub
              ? 1.50 + hash01(gSeed * 4.1) * 0.55
              : 1.00 + hash01(gSeed * 4.1) * 0.35;
            this.dummy.position.set(gx, fCurv.posY + 0.50, gz);
            this.dummy.rotation.set(0, hash01(gSeed * 6.7) * Math.PI * 2, 0);
            this.dummy.scale.set(scXZ, scY, scXZ);
            this.dummy.updateMatrix();
            gardenMats.push(this.dummy.matrix.clone());

            const palHex = gardenPaletteHex[Math.floor(hash01(gSeed * 8.9) * gardenPaletteHex.length)];
            gTint.setHex(palHex);
            gardenCols.push(gTint.clone());
          }
        }
      }

      // 5. S2-A.11b SAN FRANCISCO RUSH DIRECTIONAL CHEVRON BARRIERS:
      //    - Mouth barriers strictly at d = +9.85 m (>= 1.05 m clear behind Faixa 3 d ∈ [+6.0, +8.8 m]!),
      //      covering [c.sMin + 0.2, c.sMax - 0.2] with 4 secret 5.4 m Rush exploration gaps (32° panel at d = +11.65 m + 3 cones).
      //    - Rear exit closure ONLY at d = +234.0 m (rear cross-street mouth behind Row 4 [+177, +219 m] & Lagoa marginal [+219, +235 m],
      //      leaving 100% of internal parallel avenues & intersections UNOBSTRUCTED, reusing rioOrlaCrossStreetBarriers -> 0 extra draw calls!).
      const barrierMats: THREE.Matrix4[] = [];
      const coneMats: THREE.Matrix4[] = [];
      const fBar = createRioSplineFrame();
      const BARRIER_D = 9.85;
      const CLOSED_BARRIER_D = 17.80; // S3-O.2: pull back non-secret blockades ~8 m into cross-street so corners breathe naturally!
      const BACK_CLOSURE_D = 234.0;

      const barrierBeaconProto = paintGeomSolidColor(new THREE.BoxGeometry(0.14, 0.14, 0.10), 0xff9a1f);
      const pushWorksiteBeacon = (sPos: number, dPos: number, yLocalTop: number, yawOffset: number, phase: number) => {
        sampleOrlaExtendedFrameInto(fBar, sPos);
        const hBk = Math.max(1e-9, Math.hypot(fBar.tangentX, fBar.tangentZ));
        const rxBk = -fBar.tangentZ / hBk;
        const rzBk = fBar.tangentX / hBk;
        this.dummy.position.set(fBar.posX + rxBk * dPos, fBar.posY + yLocalTop, fBar.posZ + rzBk * dPos);
        this.dummy.rotation.set(0, headingYawFromFrame(fBar) + yawOffset, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        const bGeom = tagGeomAnim(barrierBeaconProto.clone(), 4.0, phase);
        bGeom.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(bGeom);
      };

      for (let ci = 0; ci < orlaGrid.crossStreets.length; ci++) {
        const c = orlaGrid.crossStreets[ci];
        const sCenter = c.sCenter;
        const beaconPhase0 = ((ci * 0.23) % 1 + 1) % 1;
        const beaconPhase1 = (beaconPhase0 + 0.5) % 1;
        if (c.isSecretRushGap) {
          // 2 edge modules closing flanks [-7.70, -4.30] and [+4.30, +7.70] strictly inside [c.sMin + 0.2, c.sMax - 0.2]
          for (const sOff of [-6.00, 6.00]) {
            sampleOrlaExtendedFrameInto(fBar, sCenter + sOff);
            const hB = Math.max(1e-9, Math.hypot(fBar.tangentX, fBar.tangentZ));
            const rxB = -fBar.tangentZ / hB;
            const rzB = fBar.tangentX / hB;
            const bwx = fBar.posX + rxB * BARRIER_D;
            const bwz = fBar.posZ + rzB * BARRIER_D;
            const byaw = headingYawFromFrame(fBar);
            this.dummy.position.set(bwx, fBar.posY, bwz);
            this.dummy.rotation.set(0, byaw, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            barrierMats.push(this.dummy.matrix.clone());
            pushContactShadow(bwx, fBar.posY, bwz, byaw, 1.10, 3.60);
          }
          // 1 angled module swung 32° inward at d = +11.65 m, leaving a clean >= 5.40 m clear entrance [-4.30, +1.21]!
          sampleOrlaExtendedFrameInto(fBar, sCenter + 2.65);
          const hB = Math.max(1e-9, Math.hypot(fBar.tangentX, fBar.tangentZ));
          const rxB = -fBar.tangentZ / hB;
          const rzB = fBar.tangentX / hB;
          const awx = fBar.posX + rxB * 11.65;
          const awz = fBar.posZ + rzB * 11.65;
          const ayaw = headingYawFromFrame(fBar) + (32 * Math.PI) / 180;
          this.dummy.position.set(awx, fBar.posY, awz);
          this.dummy.rotation.set(0, ayaw, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          barrierMats.push(this.dummy.matrix.clone());
          pushContactShadow(awx, fBar.posY, awz, ayaw, 1.10, 3.60);

          // S3-V1: 2 alternating amber worksite beacons on top of Rush gap flanking & angled barriers (0 extra DCs)
          pushWorksiteBeacon(sCenter - 4.55, BARRIER_D, 1.42, 0, beaconPhase0);
          pushWorksiteBeacon(sCenter + 2.65, 11.65, 1.42, (32 * Math.PI) / 180, beaconPhase1);

          // 3 larger reflective orange cones (h = 0.85 m, r = 0.24 m) framing the exact 5.40 m exploration gap!
          const coneSpots: readonly [number, number][] = [
            [-4.15, BARRIER_D], // left mouth edge of 5.40 m gap
            [1.25, BARRIER_D], // right mouth edge of 5.40 m gap (1.25 - (-4.15) = 5.40 m!)
            [1.65, 12.00], // inner guide cone beside angled 32° barrier
          ];
          for (let ki = 0; ki < coneSpots.length; ki++) {
            const [cSOff, cD] = coneSpots[ki];
            sampleOrlaExtendedFrameInto(fBar, sCenter + cSOff);
            const hC = Math.max(1e-9, Math.hypot(fBar.tangentX, fBar.tangentZ));
            const rxC = -fBar.tangentZ / hC;
            const rzC = fBar.tangentX / hC;
            this.dummy.position.set(fBar.posX + rxC * cD, fBar.posY, fBar.posZ + rzC * cD);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            coneMats.push(this.dummy.matrix.clone());
          }
        } else {
          // S3-O.2 Standard closed cross-street: recessed to CLOSED_BARRIER_D (+17.80 m) at 0.84 vertical scale
          // + 2 warning cones at d = +15.80 m so street corners show authentic depth & sidewalks!
          for (const sOff of [-5.90, -1.97, 1.97, 5.90]) {
            sampleOrlaExtendedFrameInto(fBar, sCenter + sOff);
            const hB = Math.max(1e-9, Math.hypot(fBar.tangentX, fBar.tangentZ));
            const rxB = -fBar.tangentZ / hB;
            const rzB = fBar.tangentX / hB;
            const bwx = fBar.posX + rxB * CLOSED_BARRIER_D;
            const bwz = fBar.posZ + rzB * CLOSED_BARRIER_D;
            const byaw = headingYawFromFrame(fBar);
            this.dummy.position.set(bwx, fBar.posY, bwz);
            this.dummy.rotation.set(0, byaw, 0);
            this.dummy.scale.set(1, 0.84, 1);
            this.dummy.updateMatrix();
            barrierMats.push(this.dummy.matrix.clone());
            pushContactShadow(bwx, fBar.posY, bwz, byaw, 1.10, 3.60);
          }
          // S3-V1: 2 alternating amber worksite beacons on top of recessed cross-street barriers (y = 1.35 * 0.84 + 0.07 = 1.204 m)
          pushWorksiteBeacon(sCenter - 5.90, CLOSED_BARRIER_D, 1.204, 0, beaconPhase0);
          pushWorksiteBeacon(sCenter + 5.90, CLOSED_BARRIER_D, 1.204, 0, beaconPhase1);

          for (const cSOff of [-3.10, 3.10] as const) {
            sampleOrlaExtendedFrameInto(fBar, sCenter + cSOff);
            const hC = Math.max(1e-9, Math.hypot(fBar.tangentX, fBar.tangentZ));
            const rxC = -fBar.tangentZ / hC;
            const rzC = fBar.tangentX / hC;
            this.dummy.position.set(fBar.posX + rxC * 15.80, fBar.posY, fBar.posZ + rzC * 15.80);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            coneMats.push(this.dummy.matrix.clone());
          }
        }

        // S2-A.11b Rear exit closure ONLY at d = +234.0 m (facing -R, 1.0 m before Lagoa margin park at +235.0 m -> 0 barriers inside internal avenues!)
        for (const sOff of [-4.95, 0.0, 4.95]) {
          sampleOrlaExtendedFrameInto(fBar, sCenter + sOff);
          const hB = Math.max(1e-9, Math.hypot(fBar.tangentX, fBar.tangentZ));
          const rxB = -fBar.tangentZ / hB;
          const rzB = fBar.tangentX / hB;
          const bwx = fBar.posX + rxB * BACK_CLOSURE_D;
          const bwz = fBar.posZ + rzB * BACK_CLOSURE_D;
          const byaw = headingYawFromFrame(fBar);
          this.dummy.position.set(bwx, fBar.posY, bwz);
          this.dummy.rotation.set(0, byaw, 0);
          this.dummy.scale.set(1, 1, 1.42); // 3 x 4.83 m = 14.5 m cleanly spanning [-7.36, +7.36] inside 16 m street!
          this.dummy.updateMatrix();
          barrierMats.push(this.dummy.matrix.clone());
        }
      }
      barrierBeaconProto.dispose();

      // Helper: build an opaque FrontSide box WITHOUT bottom face (5 faces = 10 tris, 20 verts) with crisp side/top vertex colors & Trim Sheet UVs
      const makeOpaqueBoxNoBottom = (
        x0: number, x1: number,
        y0: number, y1: number,
        z0: number, z1: number,
        sideHex: number,
        topHex: number,
        uvOpts?: {
          side?: UvRect;
          top?: UvRect;
          px?: UvRect;
          nx?: UvRect;
          pz?: UvRect;
          nz?: UvRect;
          aoBase?: number;
        }
      ): THREE.BufferGeometry => {
        const pos: number[] = [];
        const norm: number[] = [];
        const col: number[] = [];
        const uv: number[] = [];
        const idx: number[] = [];
        const cS = new THREE.Color(sideHex);
        const cT = new THREE.Color(topHex);
        const aoB = uvOpts?.aoBase ?? 1.0;
        const rSide = uvOpts?.side ?? ORLA_TRIM_UV.CONCRETE;
        const rTop = uvOpts?.top ?? ORLA_TRIM_UV.NEUTRAL_CONCRETE;
        const addQ = (
          ax: number, ay: number, az: number,
          bx: number, by: number, bz: number,
          cx: number, cy: number, cz: number,
          dx: number, dy: number, dz: number,
          nx: number, ny: number, nz: number,
          c: THREE.Color,
          rect: UvRect,
          botScale: number
        ) => {
          const [u0, v0, u1, v1] = rect;
          const base = pos.length / 3;
          pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
          norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
          col.push(
            c.r * botScale, c.g * botScale, c.b * botScale,
            c.r * botScale, c.g * botScale, c.b * botScale,
            c.r, c.g, c.b,
            c.r, c.g, c.b
          );
          uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
          idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        };
        addQ(x0, y1, z0, x0, y1, z1, x1, y1, z0, x1, y1, z1, 0, 1, 0, cT, rTop, 1.0); // +Y top
        addQ(x0, y0, z1, x1, y0, z1, x0, y1, z1, x1, y1, z1, 0, 0, 1, cS, uvOpts?.pz ?? rSide, aoB); // +Z
        addQ(x1, y0, z0, x0, y0, z0, x1, y1, z0, x0, y1, z0, 0, 0, -1, cS, uvOpts?.nz ?? rSide, aoB); // -Z
        addQ(x1, y0, z1, x1, y0, z0, x1, y1, z1, x1, y1, z0, 1, 0, 0, cS, uvOpts?.px ?? rSide, aoB); // +X
        addQ(x0, y0, z0, x0, y0, z1, x0, y1, z0, x0, y1, z1, -1, 0, 0, cS, uvOpts?.nx ?? rSide, aoB); // -X
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
        return g;
      };

      // S2-A.9 Emit 45° chamfered city-block slabs as 1 dedicated InstancedMesh (rioOrlaCityBlocks, 22 tris/block <= 32!)
      // with 256x256 perimeter Portuguese-stone sidewalk & dark shaded courtyard texture!
      if (slabMats.length > 0) {
        const chamferBlockGeom = this.trackGeo(createChamferedCityBlockGeomUint16());
        const blockInst = new THREE.InstancedMesh(chamferBlockGeom, blockSlabMat, slabMats.length);
        blockInst.name = 'rioOrlaCityBlocks';
        for (let i = 0; i < slabMats.length; i++) {
          blockInst.setMatrixAt(i, slabMats[i]);
        }
        blockInst.instanceMatrix.needsUpdate = true;
        blockInst.computeBoundingSphere();
        blockInst.frustumCulled = true;
        this.group.add(blockInst);
      }

      // Emit 100% OPAQUE granite plinths/pillars (#6e7176) + recessed metallic garage gates +
      // granite planters (#6e6c67 / soil #2c241d) + 12 traffic cones (#e85d1a) merged into 1 static Uint16 mesh (< 65,535 verts!)
      if (fenceMats.length > 0 || planterMats.length > 0 || coneMats.length > 0 || garageGateMats.length > 0) {
        const plinthAndPlanterParts: THREE.BufferGeometry[] = [];

        // S3-O.2: 5 varied Carioca residential lot base walls & pillars (zero extra vertices or draw calls!)
        const granWallProtos = fenceLotPalettes.map((p) =>
          makeOpaqueBoxNoBottom(-0.14, 0.14, 0.0, 0.78, -2.75, 2.75, p.wallSide, p.wallTop)
        );
        const granPillarProtos = fenceLotPalettes.map((p) =>
          makeOpaqueBoxNoBottom(-0.19, 0.19, 0.0, 2.15, -2.75, -2.37, p.pilSide, p.pilTop)
        );
        for (let i = 0; i < fenceMats.length; i++) {
          const finIdx = fenceFinishIndices[i] ?? 0;
          const wG = granWallProtos[finIdx].clone();
          wG.applyMatrix4(fenceMats[i]);
          plinthAndPlanterParts.push(wG);
          const pG = granPillarProtos[finIdx].clone();
          pG.applyMatrix4(fenceMats[i]);
          plinthAndPlanterParts.push(pG);
        }
        for (let p = 0; p < granWallProtos.length; p++) {
          granWallProtos[p].dispose();
          granPillarProtos[p].dispose();
        }

        // S2-A.11d Recessed metallic residential garage gates (width 4.4 m, 0 extra draw calls!)
        if (garageGateMats.length > 0) {
          const gateJambL = makeOpaqueBoxNoBottom(-0.22, 0.22, 0.0, 2.40, -2.42, -2.18, 0x666a70, 0x858990);
          const gateJambR = makeOpaqueBoxNoBottom(-0.22, 0.22, 0.0, 2.40, 2.18, 2.42, 0x666a70, 0x858990);
          const gateLeaf = makeOpaqueBoxNoBottom(-0.08, 0.08, 0.02, 2.34, -2.18, 2.18, 0x323842, 0x6c7480);
          const gateProto = mergeSimpleGeometriesUint16([gateJambL, gateJambR, gateLeaf]);
          for (let i = 0; i < garageGateMats.length; i++) {
            const gG = gateProto.clone();
            gG.applyMatrix4(garageGateMats[i]);
            plinthAndPlanterParts.push(gG);
          }
          gateProto.dispose();
        }

        // S2-A.7 Opaque stone-granite planters beneath EVERY front garden (width 1.40 m, height 0.42 m, #6e6c67 stone / #2c241d soil)
        const planterProto = makeOpaqueBoxNoBottom(-0.70, 0.70, 0.0, 0.42, -1.18, 1.18, 0x6e6c67, 0x2c241d);
        for (let i = 0; i < planterMats.length; i++) {
          const plG = planterProto.clone();
          plG.applyMatrix4(planterMats[i]);
          plinthAndPlanterParts.push(plG);
        }
        planterProto.dispose();

        // 12 reflective orange traffic cones marking the 4 secret Rush-style cross-street exploration gaps!
        if (coneMats.length > 0) {
          const coneProto = makeTrafficConeGeomUint16();
          for (let i = 0; i < coneMats.length; i++) {
            const cG = coneProto.clone();
            cG.applyMatrix4(coneMats[i]);
            plinthAndPlanterParts.push(cG);
          }
          coneProto.dispose();
        }

        // S3-V5.1 Official Prefeitura do Rio Postos 8–12 with 5 Exclusive Carioca Graffiti Murals (Band 5 base walls ONLY)
        // + Clean Architectural Light Concrete Monolith Shaft (~#cfc8bc, ZERO duplicate stretched numerals; signage strictly in rioOrlaIconicSignage!)
        // + 3 Bombeiros / GMar Lifeguard Cabins on sand (256×256 aspect-matched 1:1 facade on all 4 lateral faces, 0 extra DCs!)
        const buildPostoProtoForIndex = (pi: number): THREE.BufferGeometry => {
          const postoBaseParts: THREE.BufferGeometry[] = [];
          const muralRect = ORLA_TRIM_UV.POSTO_MURALS[pi % ORLA_TRIM_UV.POSTO_MURALS.length];

          // 1) Base serviços/duchas com grafite carioca exclusivo por Posto (Band 5) nas 4 faces laterais + concreto na laje
          postoBaseParts.push(
            makeOpaqueBoxNoBottom(-2.10, 2.10, -0.65, 2.55, -3.70, 3.70, 0xf2f4f6, 0xd8dad6, {
              side: muralRect,
              top: ORLA_TRIM_UV.CONCRETE,
            })
          );
          // Recessed dark cobogó panel opening on boardwalk (+X) side + 5 stylized vertical cobogó concrete slats
          postoBaseParts.push(
            makeOpaqueBoxNoBottom(1.96, 2.14, 0.35, 2.25, -3.15, -1.25, 0x48505a, 0x48505a, {
              side: ORLA_TRIM_UV.DARK_STONE,
              top: ORLA_TRIM_UV.DARK_STONE,
            })
          );
          for (let ci = 0; ci < 5; ci++) {
            const cz = -2.95 + ci * 0.38;
            postoBaseParts.push(
              makeOpaqueBoxNoBottom(2.04, 2.17, 0.35, 2.25, cz - 0.055, cz + 0.055, 0xdcdad4, 0xdcdad4, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              })
            );
          }

          // 2) Monólito/torre frontal curva em concreto arquitetônico liso (~#cfc8bc, ZERO número duplicado no fuste):
          {
            const segs = 8;
            const cxM = 1.15;
            const rxM = 1.75;
            const rzM = 1.175;
            const yBotM = -0.65;
            const yCrownBack = 7.40;
            const yCrownFront = 6.98;
            const mPos: number[] = [];
            const mNorm: number[] = [];
            const mCol: number[] = [];
            const mUv: number[] = [];
            const mIdx: number[] = [];
            // Neutral near-white multiplier preserving exact #cfc8bc smooth architectural concrete albedo from POSTO_SHAFT_CONCRETE
            const cMon = new THREE.Color(0xf7f5f1);
            const cCrown = new THREE.Color(0xf0ede8);
            const [shU0, shV0, shU1, shV1] = ORLA_TRIM_UV.POSTO_SHAFT_CONCRETE;
            const [topU0, topV0, topU1, topV1] = ORLA_TRIM_UV.NEUTRAL_CONCRETE;
            const topUm = 0.5 * (topU0 + topU1);
            const topVm = 0.5 * (topV0 + topV1);
            const addMQuad = (
              ax: number, ay: number, az: number,
              bx: number, by: number, bz: number,
              cxQ: number, cyQ: number, czQ: number,
              dx: number, dy: number, dz: number,
              nx: number, ny: number, nz: number,
              col: THREE.Color,
              uA: number, vA: number, uB: number, vB: number
            ) => {
              const base = mPos.length / 3;
              mPos.push(ax, ay, az, bx, by, bz, cxQ, cyQ, czQ, dx, dy, dz);
              mNorm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
              mCol.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b);
              mUv.push(uA, vA, uB, vA, uA, vB, uB, vB);
              mIdx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
            };
            for (let s = 0; s < segs; s++) {
              const a0 = -Math.PI * 0.5 + (s / segs) * Math.PI;
              const a1 = -Math.PI * 0.5 + ((s + 1) / segs) * Math.PI;
              const c0 = Math.cos(a0), s0 = Math.sin(a0);
              const c1 = Math.cos(a1), s1 = Math.sin(a1);
              const x0 = cxM + c0 * rxM, z0 = s0 * rzM;
              const x1 = cxM + c1 * rxM, z1 = s1 * rzM;
              const yTop0 = yCrownBack - c0 * (yCrownBack - yCrownFront);
              const yTop1 = yCrownBack - c1 * (yCrownBack - yCrownFront);
              const am = 0.5 * (a0 + a1);
              const nx = Math.cos(am), nz = Math.sin(am);
              // S3-V5.1: ALL curved monolith shaft segments map cleanly to smooth architectural concrete (ZERO Band-6 numeral!)
              const uLeft = shU0 + (s / segs) * (shU1 - shU0);
              const uRight = shU0 + ((s + 1) / segs) * (shU1 - shU0);
              // Curved outer shell (+X outward CCW: (x1,yBot) -> (x0,yBot) x (x1,yTop) = outward!)
              addMQuad(
                x1, yBotM, z1, x0, yBotM, z0, x1, yTop1, z1, x0, yTop0, z0,
                nx, 0, nz, cMon, uLeft, shV0, uRight, shV1
              );
              // Chamfered sloped crown triangle from back center (cxM, yCrownBack, 0) to arc edge
              const baseT = mPos.length / 3;
              mPos.push(cxM, yCrownBack, 0, x1, yTop1, z1, x0, yTop0, z0);
              mNorm.push(0.22, 0.975, 0, 0.22, 0.975, 0, 0.22, 0.975, 0);
              mCol.push(cCrown.r, cCrown.g, cCrown.b, cCrown.r, cCrown.g, cCrown.b, cCrown.r, cCrown.g, cCrown.b);
              mUv.push(topUm, topVm, topU1, topV0, topU0, topV1);
              mIdx.push(baseT, baseT + 1, baseT + 2);
            }
            // Back closure face (-X) at x = cxM
            addMQuad(
              cxM, yBotM, -rzM, cxM, yBotM, rzM, cxM, yCrownBack, -rzM, cxM, yCrownBack, rzM,
              -1, 0, 0, cMon, shU0, shV0, shU1, shV1
            );
            const monGeo = new THREE.BufferGeometry();
            monGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
            monGeo.setAttribute('normal', new THREE.Float32BufferAttribute(mNorm, 3));
            monGeo.setAttribute('color', new THREE.Float32BufferAttribute(mCol, 3));
            monGeo.setAttribute('uv', new THREE.Float32BufferAttribute(mUv, 2));
            monGeo.setIndex(new THREE.Uint16BufferAttribute(mIdx, 1));
            postoBaseParts.push(monGeo);

            // Thin 1.2 m stainless antenna atop monolith crown (y = 7.35..8.55 m)
            const ant = remapGeomUvRect(new THREE.CylinderGeometry(0.025, 0.035, 1.20, 4, 1, true), ORLA_TRIM_UV.NEUTRAL_CONCRETE);
            ant.translate(cxM + 0.25, 7.95, 0.0);
            postoBaseParts.push(paintGeomSolidColor(ant, 0xb8c2ce));
          }

          // 3) Gradil branco perimetral (#e6e9ec) ao redor do deck/calçadão
          const whiteRailHex = 0xe6e9ec;
          const railUv = { side: ORLA_TRIM_UV.NEUTRAL_CONCRETE, top: ORLA_TRIM_UV.NEUTRAL_CONCRETE };
          const railPostCoords: readonly [number, number][] = [
            [-2.02, -3.60], [-2.02, 0.0], [-2.02, 3.60],
            [2.02, -3.60], [2.02, 3.60],
            [0.0, -3.60], [-0.45, 3.60],
          ];
          for (let rpi = 0; rpi < railPostCoords.length; rpi++) {
            const [rxP, rzP] = railPostCoords[rpi];
            postoBaseParts.push(
              makeOpaqueBoxNoBottom(rxP - 0.04, rxP + 0.04, 2.55, 4.50, rzP - 0.04, rzP + 0.04, whiteRailHex, whiteRailHex, railUv)
            );
          }
          for (const barY of [3.55, 4.46]) {
            postoBaseParts.push(makeOpaqueBoxNoBottom(-2.05, -1.99, barY - 0.03, barY + 0.03, -3.62, 3.62, whiteRailHex, whiteRailHex, railUv));
            postoBaseParts.push(makeOpaqueBoxNoBottom(-2.02, 2.02, barY - 0.03, barY + 0.03, -3.63, -3.57, whiteRailHex, whiteRailHex, railUv));
            postoBaseParts.push(makeOpaqueBoxNoBottom(-2.02, 0.45, barY - 0.03, barY + 0.03, 3.57, 3.63, whiteRailHex, whiteRailHex, railUv));
          }

          // 4) Escada lateral aberta (+Z side)
          const stairLen = 3.55;
          const stairTiltX = 0.84;
          const stairStringer = remapGeomUvRect(new THREE.BoxGeometry(1.10, 0.14, stairLen), ORLA_TRIM_UV.CONCRETE);
          stairStringer.rotateX(stairTiltX);
          stairStringer.translate(1.25, 1.18, 4.78);
          postoBaseParts.push(paintGeomSolidColor(stairStringer, 0xc8c6c0));
          for (let si = 0; si < 4; si++) {
            const stT = (si + 0.5) / 4;
            postoBaseParts.push(
              makeOpaqueBoxNoBottom(
                0.70, 1.80,
                0.18 + stT * 2.25, 0.26 + stT * 2.25,
                5.62 - stT * 1.90, 5.96 - stT * 1.90,
                0xd8d6d0, 0xd8d6d0,
                { side: ORLA_TRIM_UV.CONCRETE, top: ORLA_TRIM_UV.CONCRETE }
              )
            );
          }
          const stairHandrail = remapGeomUvRect(new THREE.BoxGeometry(0.06, 0.06, stairLen), ORLA_TRIM_UV.NEUTRAL_CONCRETE);
          stairHandrail.rotateX(stairTiltX);
          stairHandrail.translate(1.78, 2.12, 4.78);
          postoBaseParts.push(paintGeomSolidColor(stairHandrail, whiteRailHex));

          // 5) Toldo/vela tensionada clara em lona náutica (Band 4) + 2 tubos inclinados
          const sailTop = remapGeomUvRect(new THREE.BoxGeometry(4.25, 0.10, 6.90), ORLA_TRIM_UV.CANVAS);
          sailTop.rotateZ(0.13);
          sailTop.translate(-0.15, 4.38, 0.0);
          postoBaseParts.push(paintGeomSolidColor(sailTop, 0xe4e8ee));
          for (const tz of [-2.85, 2.85]) {
            const tube = remapGeomUvRect(new THREE.CylinderGeometry(0.045, 0.055, 2.35, 4, 1, true), ORLA_TRIM_UV.NEUTRAL_CONCRETE);
            tube.rotateZ(0.18);
            tube.translate(-1.82, 3.42, tz);
            postoBaseParts.push(paintGeomSolidColor(tube, 0xcad0d8));
          }

          const proto = mergeSimpleGeometriesUint16(postoBaseParts);
          // S3-V5 Grounded base AO gradient (0.68 -> 0.96 across first 0.45 m above sand/boardwalk, neutral 0.96 above)
          const pPos = proto.attributes.position as THREE.BufferAttribute;
          const pCol = proto.attributes.color as THREE.BufferAttribute;
          for (let vi = 0; vi < pPos.count; vi++) {
            const hAbove = Math.max(0, pPos.getY(vi));
            const ao = hAbove < 0.45 ? 0.68 + 0.28 * (hAbove / 0.45) : 0.96;
            pCol.setXYZ(vi, Math.min(1, pCol.getX(vi) * ao), Math.min(1, pCol.getY(vi) * ao), Math.min(1, pCol.getZ(vi) * ao));
          }
          pCol.needsUpdate = true;
          return proto;
        };

        // S3-V4.1 Warm nocturnal glow cleanly proud of base (+25 mm outside x=2.10) & monolith (+50 mm outside x=2.90)
        const pGlowMarquise = new THREE.BoxGeometry(0.05, 0.12, 5.40);
        pGlowMarquise.translate(2.15, 2.42, 0);
        const pGlowNumberUplight = new THREE.BoxGeometry(0.06, 0.18, 1.50);
        pGlowNumberUplight.translate(2.98, 4.78, 0);
        const postoGlowProto = mergeSimpleGeometriesUint16([
          paintGeomSolidColor(pGlowMarquise, 0xffdf9e),
          paintGeomSolidColor(pGlowNumberUplight, 0xffeed0),
        ]);

        const postoSignDummy = new THREE.Object3D();
        for (let pi = 0; pi < orlaPostoStationsS.length; pi++) {
          sampleOrlaExtendedFrameInto(fB, orlaPostoStationsS[pi]);
          const yaw = headingYawFromFrame(fB);
          const wx = fB.posX + fB.rightX * -26.5;
          const wz = fB.posZ + fB.rightZ * -26.5;
          const postoSandY = sampleOrlaSandY(fB.posY, -26.50);
          const postoY = Math.max(fB.posY + 0.05, postoSandY + 0.06);
          this.dummy.position.set(wx, postoY, wz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          const pg = buildPostoProtoForIndex(pi);
          pg.applyMatrix4(this.dummy.matrix);
          plinthAndPlanterParts.push(pg);

          const pgg = postoGlowProto.clone();
          pgg.applyMatrix4(this.dummy.matrix);
          orlaWarmGlowParts.push(pgg);
          registerWorldLight(wx, wz, 15.5, 0.76, 2);
          // S3-V7 Bloco B2: Soft warm Posto spill reaching dry/mid beach sand (baked into uWorldLightMap, +0 DC!)
          registerWorldLight(fB.posX + fB.rightX * -35.0, fB.posZ + fB.rightZ * -35.0, 24.0, 0.30, 2);

          // S3-V4.1 Official numbered plaque "8".."12" (1.55 x 2.05 m) flush with monolith frontal normal (rotY=PI/2, x=2.99 -> xMin=2.96 >= +60 mm outside xMax=2.90)
          postoSignDummy.position.set(2.99, 5.95, 0.0);
          postoSignDummy.rotation.set(0, Math.PI * 0.5, 0);
          postoSignDummy.scale.set(1.55, 2.05, 1.0);
          postoSignDummy.updateMatrix();
          const worldSignMat = this.dummy.matrix.clone().multiply(postoSignDummy.matrix);
          iconicSignageEntries.push({
            mat: worldSignMat,
            rect: [(pi * 102 + 2) / 512, 0.506, 98 / 512, 0.488],
          });
        }
        postoGlowProto.dispose();

        // S3-V5 3 Bombeiros / GMar Lifeguard Cabins on beach sand (Band 7A 3-pane window + red "GMAR • SALVA-VIDAS" on all 4 sides, roof #9e231e!)
        {
          const gmarParts: THREE.BufferGeometry[] = [];
          // 4 timber stilts in Band 2 naval wood buried -0.60 m up to y_deck = +1.85 m
          for (const sx of [-0.95, 0.95]) {
            for (const sz of [-0.88, 0.88]) {
              const stilt = remapGeomUvRect(new THREE.CylinderGeometry(0.085, 0.095, 2.45, 4, 1, true), ORLA_TRIM_UV.WOOD);
              stilt.translate(sx, 0.625, sz);
              gmarParts.push(paintGeomSolidColor(stilt, 0xb89c80));
            }
          }
          // Timber platform deck (2.40 x 0.14 x 2.20 m, y = 1.85 m)
          gmarParts.push(
            makeOpaqueBoxNoBottom(-1.20, 1.20, 1.78, 1.92, -1.10, 1.10, 0xb4987c, 0xc8ac8c, {
              side: ORLA_TRIM_UV.WOOD,
              top: ORLA_TRIM_UV.WOOD,
            })
          );
          // Official GMar cabin box (2.20 x 2.15 x 2.00 m): Band 7A (3-pane window + red "GMAR • SALVA-VIDAS") on ALL 4 lateral faces!
          gmarParts.push(
            makeOpaqueBoxNoBottom(-1.10, 1.10, 1.92, 4.07, -1.00, 1.00, 0xf4f6f8, 0xd8dce2, {
              side: ORLA_TRIM_UV.GMAR_WALL,
              top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
            })
          );
          // Sloped firefighter-red roof (#9e231e) projecting +0.45 m seaward (-X) + dark stone eaves fascia
          const gRoof = remapGeomUvRect(new THREE.BoxGeometry(2.75, 0.12, 2.34), ORLA_TRIM_UV.NEUTRAL_CONCRETE);
          gRoof.rotateZ(0.11);
          gRoof.translate(-0.22, 4.18, 0);
          gmarParts.push(paintGeomSolidColor(gRoof, 0x9e231e));
          const gRoofTrim = remapGeomUvRect(new THREE.BoxGeometry(2.78, 0.06, 2.37), ORLA_TRIM_UV.DARK_STONE);
          gRoofTrim.rotateZ(0.11);
          gRoofTrim.translate(-0.22, 4.10, 0);
          gmarParts.push(paintGeomSolidColor(gRoofTrim, 0x7a828c));
          // Rear access ladder (+X side) in timber
          const gLadder = remapGeomUvRect(new THREE.BoxGeometry(0.12, 2.25, 0.68), ORLA_TRIM_UV.WOOD);
          gLadder.rotateZ(-0.28);
          gLadder.translate(1.42, 0.90, 0);
          gmarParts.push(paintGeomSolidColor(gLadder, 0xb89c80));
          // Slim flagpole (h = 3.2 m) beside cabin on sand + red sea flag (#b82420)
          const gPole = remapGeomUvRect(new THREE.CylinderGeometry(0.03, 0.038, 3.20, 4, 1, true), ORLA_TRIM_UV.NEUTRAL_CONCRETE);
          gPole.translate(-0.35, 1.40, 1.85);
          gmarParts.push(paintGeomSolidColor(gPole, 0xc4ccd4));
          gmarParts.push(
            makeOpaqueBoxNoBottom(-0.38, -0.32, 2.48, 2.94, 1.87, 2.60, 0xb82420, 0xb82420, {
              side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
            })
          );

          const gmarProto = mergeSimpleGeometriesUint16(gmarParts);
          {
            const gPos = gmarProto.attributes.position as THREE.BufferAttribute;
            const gCol = gmarProto.attributes.color as THREE.BufferAttribute;
            for (let vi = 0; vi < gPos.count; vi++) {
              const ao = 0.80 + 0.18 * Math.max(0, Math.min(1, gPos.getY(vi) / 4.0));
              gCol.setXYZ(vi, Math.min(1, gCol.getX(vi) * ao), Math.min(1, gCol.getY(vi) * ao), Math.min(1, gCol.getZ(vi) * ao));
            }
            gCol.needsUpdate = true;
          }
          for (let gi = 0; gi < orlaGmarStationsS.length; gi++) {
            sampleOrlaExtendedFrameInto(fB, orlaGmarStationsS[gi]);
            const yaw = headingYawFromFrame(fB);
            const wx = fB.posX + fB.rightX * -32.20;
            const wz = fB.posZ + fB.rightZ * -32.20;
            const gSandY = sampleOrlaSandY(fB.posY, -32.20);
            this.dummy.position.set(wx, gSandY, wz);
            this.dummy.rotation.set(0, yaw, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            const gg = gmarProto.clone();
            gg.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(gg);
            pushContactShadow(wx, gSandY + 0.007, wz, yaw, 2.90, 2.60);
            registerWorldLight(wx, wz, 10.0, 0.54, 2);
          }
          gmarProto.dispose();
        }

        // S3-V1 Warm welcoming recessed portarias behind Vieira Souto/Delfim Moreira fences (+35% ch B spill)
        const portariaGlowProto = paintGeomSolidColor(
          new THREE.BoxGeometry(0.28, 2.10, 2.60),
          0xffcb74
        );
        for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
          const blk = orlaGrid.blocks[bi];
          const bSpan = blk.sEnd - blk.sStart;
          if (bSpan < 44.0) continue;
          const slots = bSpan >= 88.0 ? [0.32, 0.68] : [0.5];
          const blkGates = orlaGrid.garageGates.filter((g) => g.blockId === blk.id);
          for (let si = 0; si < slots.length; si++) {
            const sP = blk.sStart + bSpan * slots[si];
            let nearGate = false;
            for (let gi = 0; gi < blkGates.length; gi++) {
              if (Math.abs(sP - blkGates[gi].sCenter) < 4.5) {
                nearGate = true;
                break;
              }
            }
            if (nearGate) continue;
            sampleOrlaExtendedFrameInto(fB, sP);
            const pwx = fB.posX + fB.rightX * 12.2;
            const pwz = fB.posZ + fB.rightZ * 12.2;
            this.dummy.position.set(pwx, fB.posY + 1.40, pwz);
            this.dummy.rotation.set(0, headingYawFromFrame(fB), 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            const lG = portariaGlowProto.clone();
            lG.applyMatrix4(this.dummy.matrix);
            orlaWarmGlowParts.push(lG);
            registerWorldLight(fB.posX + fB.rightX * 9.0, fB.posZ + fB.rightZ * 9.0, 14.0, 0.84, 2);
          }
        }
        portariaGlowProto.dispose();

        // S2-A.13b PARQUE JARDIM DE ALAH (pedestrian promenades + stone planters on BOTH banks) + PRAÇA & MARCO ARQUITETÔNICO DO SHOPPING LEBLON (+0 draw calls!)
        {
          // 1. Parque Jardim de Alah stone walkways & low curb planters flanking Av. Epitácio Pessoa (-s) & Av. Borges de Medeiros (+s)
          for (const bankSign of [-1, 1] as const) {
            sampleOrlaExtendedFrameInto(fB, sCanal + bankSign * 16.5);
            const bankYaw = headingYawFromFrame(fB);
            // Continuous stone pedestrian path along Canal bank (d ∈ [20, 232] -> center d = 126, length 212 m)
            this.dummy.position.set(
              fB.posX + fB.rightX * 126.0,
              fB.posY + 0.16,
              fB.posZ + fB.rightZ * 126.0
            );
            this.dummy.rotation.set(0, bankYaw, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            const walkG = paintGeomSolidColor(
              remapGeomUvRect(new THREE.BoxGeometry(212.0, 0.14, 3.6), ORLA_TRIM_UV.CONCRETE),
              0x969288
            );
            walkG.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(walkG);

            // Low architectural stone benches/planters along park path
            for (let dBench = 36.0; dBench <= 216.0; dBench += 36.0) {
              this.dummy.position.set(
                fB.posX + fB.rightX * dBench,
                fB.posY + 0.44,
                fB.posZ + fB.rightZ * dBench
              );
              this.dummy.updateMatrix();
              const benchG = paintGeomSolidColor(
                remapGeomUvRect(new THREE.BoxGeometry(4.6, 0.52, 1.3), ORLA_TRIM_UV.DARK_STONE),
                0x9a9ea4
              );
              benchG.applyMatrix4(this.dummy.matrix);
              plinthAndPlanterParts.push(benchG);
            }
          }

          // 2. Praça & Shopping Leblon architectural landmark on reserved Block 11 (s ∈ [1085..1183], d ∈ [129..219])
          const shopS = 1144.0;
          const shopD = 174.0;
          sampleOrlaExtendedFrameInto(fB, shopS);
          const shopYaw = headingYawFromFrame(fB);
          const shopBaseY = fB.posY + 0.12;
          const shopOriginX = fB.posX + fB.rightX * shopD;
          const shopOriginZ = fB.posZ + fB.rightZ * shopD;

          const pushShopBox = (
            target: THREE.BufferGeometry[],
            cx: number, cy: number, cz: number,
            sx: number, sy: number, sz: number,
            hex: number
          ) => {
            const g = paintGeomSolidColor(
              remapGeomUvRect(new THREE.BoxGeometry(sx, sy, sz), ORLA_TRIM_UV.NEUTRAL_CONCRETE),
              hex
            );
            g.translate(cx, cy, cz);
            this.dummy.position.set(shopOriginX, shopBaseY, shopOriginZ);
            this.dummy.rotation.set(0, shopYaw, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            g.applyMatrix4(this.dummy.matrix);
            target.push(g);
          };

          // Stone entry plaza spanning east forecourt (cz ∈ [+32..+56]) & mall apron with clean clearance from neighbors
          pushShopBox(plinthAndPlanterParts, 0.0, 0.10, 11.0, 76.0, 0.20, 92.0, 0x8a847b);
          // Landscaped granite planter islands in east Praça do Shopping Leblon
          pushShopBox(plinthAndPlanterParts, -20.0, 0.48, 44.5, 14.5, 0.65, 12.5, 0x3f5338);
          pushShopBox(plinthAndPlanterParts, 20.0, 0.48, 44.5, 14.5, 0.65, 12.5, 0x3f5338);
          pushShopBox(plinthAndPlanterParts, 0.0, 0.34, 44.5, 11.0, 0.38, 9.0, 0x3a5264); // nocturnal reflecting basin

          // Main 4-story architectural mass (66 m × 62 m × 19.6 m -> clean >= 8 m clearance from adjacent lots & Ave 2!)
          pushShopBox(plinthAndPlanterParts, 0.0, 2.5, 0.0, 66.0, 5.0, 62.0, 0x4b4a48);
          pushShopBox(plinthAndPlanterParts, 0.0, 12.2, 0.0, 64.4, 14.6, 60.4, 0x767067);
          // Dark nocturnal architectural roof deck & stepped parapet (NO white roof square!)
          pushShopBox(plinthAndPlanterParts, 0.0, 19.85, 0.0, 66.0, 0.9, 62.0, 0x4e4c49);
          pushShopBox(plinthAndPlanterParts, 0.0, 20.15, 0.0, 61.5, 0.35, 57.5, 0x262b33);
          // Low smoked-glass linear skylight spine with dark steel ribs (subtle, dark, architectural)
          pushShopBox(plinthAndPlanterParts, 0.0, 21.15, 0.0, 26.0, 1.65, 22.0, 0x1b2938);
          for (let ri = -2; ri <= 2; ri++) {
            pushShopBox(plinthAndPlanterParts, ri * 5.6, 22.02, 0.0, 0.55, 0.32, 22.4, 0x454c56);
          }

          // Wide cantilevered dark-steel porte-cochère canopy facing East Praça (+Z) & Av. Ataulfo de Paiva (-X)
          pushShopBox(plinthAndPlanterParts, 0.0, 5.8, 33.4, 28.0, 0.78, 5.2, 0x3d434c);
          pushShopBox(plinthAndPlanterParts, -35.2, 5.6, 0.0, 4.8, 0.78, 26.0, 0x3d434c);

          // Recessed dark-teal architectural glass curtain walls (replacing flat blown-out white bands!)
          pushShopBox(plinthAndPlanterParts, 0.0, 12.4, 30.35, 54.0, 12.2, 0.35, 0x1c2f42); // East Praça glass curtain
          pushShopBox(plinthAndPlanterParts, -32.35, 12.4, 0.0, 0.35, 12.2, 50.0, 0x1c2f42); // South Ataulfo glass curtain
          pushShopBox(plinthAndPlanterParts, 32.35, 12.4, 0.0, 0.35, 11.4, 48.0, 0x1a2c3d); // North Lagoa glass curtain

          // Crisp vertical architectural mullions (caixilhos verticais) & horizontal floor spandrels framing glazed bays
          for (let mx = -24; mx <= 24; mx += 6) {
            pushShopBox(plinthAndPlanterParts, mx, 12.4, 30.62, 0.72, 12.8, 0.58, 0x8c867c);
          }
          for (let mz = -22; mz <= 22; mz += 6.2) {
            pushShopBox(plinthAndPlanterParts, -32.62, 12.4, mz, 0.58, 12.8, 0.72, 0x8c867c);
            pushShopBox(plinthAndPlanterParts, 32.62, 12.4, mz, 0.58, 11.8, 0.72, 0x827c73);
          }
          // Subtle horizontal dark-bronze floor spandrel bands dividing the glass into 3 architectural stories
          for (const sy of [9.8, 14.8]) {
            pushShopBox(plinthAndPlanterParts, 0.0, sy, 30.56, 54.4, 0.55, 0.45, 0x494b50);
            pushShopBox(plinthAndPlanterParts, -32.56, sy, 0.0, 0.45, 0.55, 50.4, 0x494b50);
          }

          // Tasteful muted warm interior storefront & mullioned atrium bays (NEVER 3 solid white stripes!)
          for (const bx of [-15.0, -3.0, 9.0, 21.0]) {
            pushShopBox(orlaWarmGlowParts, bx - 3.0, 2.7, 31.12, 4.2, 3.2, 0.18, 0xc89552);
          }
          for (const bz of [-15.5, -3.1, 9.3, 18.6]) {
            pushShopBox(orlaWarmGlowParts, -33.12, 2.7, bz, 0.18, 3.2, 4.2, 0xc28f4e);
          }
          // Soft warm interior glow inside selected glazed bays between vertical mullions (architectural depth!)
          for (const bx of [-15.0, 3.0, 15.0]) {
            pushShopBox(orlaWarmGlowParts, bx, 12.3, 30.48, 4.4, 3.6, 0.16, 0x9e7a4c);
          }
          for (const bz of [-12.4, 6.2]) {
            pushShopBox(orlaWarmGlowParts, -32.48, 12.3, bz, 0.16, 3.6, 4.4, 0x9a7648);
          }

          // Register subtle warm plaza, Shopping Leblon & Canal bridge lights in global 2D lightmap (0 PointLight)
          for (const lp of [
            { s: 1098.0, d: 152.0, r: 38.0, i: 0.68 },
            { s: 1098.0, d: 196.0, r: 38.0, i: 0.68 },
            { s: 1144.0, d: 132.0, r: 36.0, i: 0.64 },
            { s: 1144.0, d: 215.0, r: 36.0, i: 0.64 },
            { s: sCanal, d: -6.0, r: 32.0, i: 0.52 },
          ]) {
            sampleOrlaExtendedFrameInto(fB, lp.s);
            registerWorldLight(fB.posX + fB.rightX * lp.d, fB.posZ + fB.rightZ * lp.d, lp.r, lp.i, 2);
          }
        }

        for (let pi = 0; pi < rooftopPoolMats.length; pi++) {
          const poolG = orlaRooftopPoolGeom.clone();
          poolG.applyMatrix4(rooftopPoolMats[pi]);
          plinthAndPlanterParts.push(poolG);
        }

        // S3-V4 Helper: check clearance against all Postos, Kiosks, and Canal [1001.57, 1076.57]
        const isBeachStationClear = (sVal: number, margin: number): boolean => {
          if (Math.abs(sVal - sCanal) < 38.0) return false;
          for (let i = 0; i < orlaPostoStationsS.length; i++) {
            if (Math.abs(sVal - orlaPostoStationsS[i]) < margin) return false;
          }
          for (let i = 0; i < orlaKioskStationsS.length; i++) {
            if (Math.abs(sVal - orlaKioskStationsS[i]) < margin) return false;
          }
          return true;
        };

        // S3-V4 (C2) 4 Wide Concrete Beach Steps in Leblon (s ∈ [1100, 1920], 22 m stretches between kiosks/Postos, <= 480 verts total!)
        {
          const leblonStepCentersS: readonly number[] = [1170, 1255, 1452, 1645];
          const stepProtoParts: THREE.BufferGeometry[] = [];
          const stepUv = { side: ORLA_TRIM_UV.CONCRETE, top: ORLA_TRIM_UV.CONCRETE };
          stepProtoParts.push(makeOpaqueBoxNoBottom(-0.50, 0.00, -0.18, 0.14, -11.0, 11.0, 0xc2beb4, 0xccc8be, stepUv));
          stepProtoParts.push(makeOpaqueBoxNoBottom(-1.00, -0.50, -0.22, 0.04, -11.0, 11.0, 0xbcb8ae, 0xc6c2b8, stepUv));
          stepProtoParts.push(makeOpaqueBoxNoBottom(-1.50, -1.00, -0.28, -0.06, -11.0, 11.0, 0xb6b2a8, 0xc0bcb2, stepUv));
          const stepProto = mergeSimpleGeometriesUint16(stepProtoParts);
          for (let si = 0; si < leblonStepCentersS.length; si++) {
            sampleOrlaExtendedFrameInto(fB, leblonStepCentersS[si]);
            const wx = fB.posX + fB.rightX * -25.80;
            const wz = fB.posZ + fB.rightZ * -25.80;
            this.dummy.position.set(wx, fB.posY, wz);
            this.dummy.rotation.set(0, headingYawFromFrame(fB), 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            const sg = stepProto.clone();
            sg.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(sg);
          }
          stepProto.dispose();
        }

        // S3-V5 (C3) Trio Comlurb: 16 Large Orange Ribbed Dumpsters (Band 7C + Dark Stone lids) + 20 Orange Sand Drums in 10 Pairs
        {
          const dumpsterParts: THREE.BufferGeometry[] = [
            makeOpaqueBoxNoBottom(-0.425, 0.425, 0.12, 0.96, -0.625, 0.625, 0xf5f5f5, 0xa8aeb6, {
              side: ORLA_TRIM_UV.COMLURB,
              top: ORLA_TRIM_UV.DARK_STONE,
            }),
            makeOpaqueBoxNoBottom(-0.44, 0.44, 0.96, 1.08, -0.64, 0.64, 0x9aa0a8, 0xa8aeb6, {
              side: ORLA_TRIM_UV.DARK_STONE,
              top: ORLA_TRIM_UV.DARK_STONE,
            }),
            makeOpaqueBoxNoBottom(-0.36, 0.36, 0.0, 0.12, -0.52, 0.52, 0x585e68, 0x585e68, {
              side: ORLA_TRIM_UV.DARK_STONE,
              top: ORLA_TRIM_UV.DARK_STONE,
            }),
          ];
          const dumpsterProto = mergeSimpleGeometriesUint16(dumpsterParts);
          const dumpsterCandidatesS: number[] = [];
          for (let sD = 55; sD <= 1945 && dumpsterCandidatesS.length < 16; sD += 116) {
            let sTry = sD;
            if (!isBeachStationClear(sTry, 14.0)) sTry += 22;
            if (!isBeachStationClear(sTry, 14.0)) sTry -= 44;
            if (sTry > 30 && sTry < 1965 && isBeachStationClear(sTry, 12.0)) {
              dumpsterCandidatesS.push(sTry);
            }
          }
          for (let di = 0; di < dumpsterCandidatesS.length; di++) {
            sampleOrlaExtendedFrameInto(fB, dumpsterCandidatesS[di]);
            const wx = fB.posX + fB.rightX * -24.95;
            const wz = fB.posZ + fB.rightZ * -24.95;
            this.dummy.position.set(wx, fB.posY + 0.14, wz);
            this.dummy.rotation.set(0, headingYawFromFrame(fB), 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            const dg = dumpsterProto.clone();
            dg.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(dg);
          }
          dumpsterProto.dispose();

          // 20 cylindrical orange Comlurb sand drums (Band 7C body + Band 8 dark stone lid) in 10 pairs
          const drumOpen = remapGeomUvRect(new THREE.CylinderGeometry(0.28, 0.26, 0.86, 6, 1, true), ORLA_TRIM_UV.COMLURB);
          drumOpen.translate(0, 0.43, 0);
          const drumCap = remapGeomUvRect(new THREE.CircleGeometry(0.28, 6), ORLA_TRIM_UV.DARK_STONE);
          drumCap.rotateX(-Math.PI * 0.5);
          drumCap.translate(0, 0.86, 0);
          const drumProto = mergeSimpleGeometriesUint16([
            paintGeomSolidColor(drumOpen, 0xf5f5f5),
            paintGeomSolidColor(drumCap, 0x989ea6),
          ]);
          const drumPairStationsS: readonly number[] = [148, 265, 470, 650, 790, 900, 1165, 1370, 1555, 1745];
          for (let pi = 0; pi < drumPairStationsS.length; pi++) {
            const sBase = drumPairStationsS[pi];
            const dBase = -34.2 - (pi % 3) * 2.1; // strictly inside [-33.5, -39.0 m]
            for (const dzOff of [-0.46, 0.46]) {
              sampleOrlaExtendedFrameInto(fB, sBase + dzOff);
              const wx = fB.posX + fB.rightX * dBase;
              const wz = fB.posZ + fB.rightZ * dBase;
              const sandY = sampleOrlaSandY(fB.posY, dBase);
              this.dummy.position.set(wx, sandY - 0.06, wz);
              this.dummy.rotation.set(0, hash01(sBase + dzOff) * Math.PI * 2, 0);
              this.dummy.scale.set(1, 1, 1);
              this.dummy.updateMatrix();
              const drG = drumProto.clone();
              drG.applyMatrix4(this.dummy.matrix);
              plinthAndPlanterParts.push(drG);
            }
          }
          drumProto.dispose();
        }

        // S3-V4 (D) 12 Carioca Digital Clocks / MUPIs on central median (d = -6.65 m, >= 6.0 m from every lamp & palm!)
        {
          // Precompute deterministic median palm stations (exact same rule as Section 15e) so MUPIs stay >= 6.0 m clear of BOTH lamps & palms!
          const expectedMedianPalmS: number[] = [];
          let pVegIdx = 0;
          for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
            const blk = orlaGrid.blocks[bi];
            const s0 = blk.sStart + 7.0;
            const s1 = Math.min(blk.sEnd, sOrlaMedianEnd) - 7.0;
            if (s1 - s0 < 4.0) continue;
            const count = Math.max(1, Math.floor((s1 - s0) / 18.0) + 1);
            const step = count > 1 ? (s1 - s0) / (count - 1) : 0;
            for (let k = 0; k < count; k++) {
              const s = count > 1 ? s0 + k * step : 0.5 * (s0 + s1);
              if (
                Math.abs(s) < 10.0 ||
                Math.abs(s - orlaGrid.cetRioGantriesS[0]) < 10.0 ||
                Math.abs(s - orlaGrid.cetRioGantriesS[1]) < 10.0 ||
                Math.abs(s - orlaGrid.cetRioGantriesS[2]) < 10.0
              ) continue;
              let nearLamp = false;
              for (let li = 0; li < medianLampStationsShared.length; li++) {
                if (Math.abs(s - medianLampStationsShared[li]) < 5.5) { nearLamp = true; break; }
              }
              if (nearLamp) continue;
              if (pVegIdx % 2 === 0) expectedMedianPalmS.push(s);
              pVegIdx++;
            }
          }

          const isMupiClearOnMedian = (sCand: number): boolean => {
            if (Math.abs(sCand) < 14.0 || Math.abs(sCand - sCanal) < 42.0) return false;
            for (let gi = 0; gi < orlaGrid.cetRioGantriesS.length; gi++) {
              if (Math.abs(sCand - orlaGrid.cetRioGantriesS[gi]) < 12.0) return false;
            }
            // Must sit strictly inside a central median block (>= 5.5 m inside block ends)
            let insideBlock = false;
            for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
              const blk = orlaGrid.blocks[bi];
              if (sCand >= blk.sStart + 5.5 && sCand <= Math.min(blk.sEnd, sOrlaMedianEnd) - 5.5) {
                insideBlock = true;
                break;
              }
            }
            if (!insideBlock) return false;
            for (let li = 0; li < medianLampStationsShared.length; li++) {
              if (Math.abs(sCand - medianLampStationsShared[li]) < 6.2) return false;
            }
            for (let pi = 0; pi < expectedMedianPalmS.length; pi++) {
              if (Math.abs(sCand - expectedMedianPalmS[pi]) < 6.2) return false;
            }
            for (let mi = 0; mi < orlaMupiStationsS.length; mi++) {
              if (Math.abs(sCand - orlaMupiStationsS[mi]) < 110.0) return false;
            }
            return true;
          };

          // Graphite metallic MUPI frame (Band 8 dark stone/graphite)
          const mupiUv = { side: ORLA_TRIM_UV.DARK_STONE, top: ORLA_TRIM_UV.DARK_STONE };
          const mupiFrameProto = mergeSimpleGeometriesUint16([
            makeOpaqueBoxNoBottom(-0.22, 0.22, 0.0, 0.88, -0.14, 0.14, 0x6e7682, 0x7e8894, mupiUv),
            makeOpaqueBoxNoBottom(-0.66, -0.59, 0.86, 3.08, -0.09, 0.09, 0x6e7682, 0x7e8894, mupiUv),
            makeOpaqueBoxNoBottom(0.59, 0.66, 0.86, 3.08, -0.09, 0.09, 0x6e7682, 0x7e8894, mupiUv),
            makeOpaqueBoxNoBottom(-0.66, 0.66, 3.04, 3.16, -0.10, 0.10, 0x6e7682, 0x828c98, mupiUv),
          ]);

          const mupiTargetsS: readonly number[] = [75, 230, 385, 540, 695, 850, 1135, 1290, 1445, 1600, 1755, 1905];
          const mupiPanelDummy = new THREE.Object3D();
          for (let ti = 0; ti < mupiTargetsS.length && orlaMupiStationsS.length < 12; ti++) {
            const baseS = mupiTargetsS[ti];
            let chosenS = -9999;
            for (let off = 0; off <= 45; off += 2.5) {
              if (isMupiClearOnMedian(baseS + off)) { chosenS = baseS + off; break; }
              if (off > 0 && isMupiClearOnMedian(baseS - off)) { chosenS = baseS - off; break; }
            }
            if (chosenS < -9000) continue;
            orlaMupiStationsS.push(chosenS);

            sampleOrlaExtendedFrameInto(fB, chosenS);
            const yaw = headingYawFromFrame(fB);
            const wx = fB.posX + fB.rightX * -6.65;
            const wz = fB.posZ + fB.rightZ * -6.65;
            this.dummy.position.set(wx, fB.posY + 0.14, wz);
            this.dummy.rotation.set(0, yaw, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();

            const mfG = mupiFrameProto.clone();
            mfG.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(mfG);

            // Illuminated double-sided panel (1.18 x 2.15 m) centered at y = posY + 1.95 m
            mupiPanelDummy.position.set(wx, fB.posY + 1.95, wz);
            mupiPanelDummy.rotation.set(0, yaw, 0);
            mupiPanelDummy.scale.set(1.18, 2.15, 1.0);
            mupiPanelDummy.updateMatrix();
            const cellIdx = (orlaMupiStationsS.length - 1) % 2;
            iconicSignageEntries.push({
              mat: mupiPanelDummy.matrix.clone(),
              rect: [(cellIdx * 128 + 2) / 512, 0.006, 124 / 512, 0.488],
            });
          }
          mupiFrameProto.dispose();
        }

        // S3-V4 (C1) Ipanema Restinga Wooden Stakes (d = -26.08 m, s ∈ [60, 990]) with STRICT Uint16 Safety Guard (<= 62,000 verts)!
        {
          let currentPlinthVerts = 0;
          for (let i = 0; i < plinthAndPlanterParts.length; i++) {
            const pAttr = plinthAndPlanterParts[i].getAttribute('position');
            if (pAttr) currentPlinthVerts += pAttr.count;
          }
          const stakeProto = makeOpaqueBoxNoBottom(-0.045, 0.045, -0.18, 0.60, -0.045, 0.045, 0xbea48a, 0xcab094, {
            side: ORLA_TRIM_UV.WOOD,
            top: ORLA_TRIM_UV.WOOD,
          });
          const vertsPerStake = stakeProto.getAttribute('position').count; // 20 verts
          const stakeStepM = currentPlinthVerts + 115 * vertsPerStake > 61500 ? 7.5 : 5.5;
          for (let sSt = 60.0; sSt <= 990.0; sSt += stakeStepM) {
            if (!isBeachStationClear(sSt, 14.0)) continue;
            if (currentPlinthVerts + vertsPerStake > 61900) break;
            sampleOrlaExtendedFrameInto(fB, sSt);
            const wx = fB.posX + fB.rightX * -26.08;
            const wz = fB.posZ + fB.rightZ * -26.08;
            const sandY = sampleOrlaSandY(fB.posY, -26.08);
            this.dummy.position.set(wx, sandY, wz);
            this.dummy.rotation.set(0, headingYawFromFrame(fB) + (hash01(sSt * 4.3) - 0.5) * 0.14, 0);
            this.dummy.scale.set(1, 0.92 + hash01(sSt * 7.1) * 0.16, 1);
            this.dummy.updateMatrix();
            const stG = stakeProto.clone();
            stG.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(stG);
            currentPlinthVerts += vertsPerStake;
          }
          stakeProto.dispose();
        }

        // S3-V8B Bloco E: 5 Beach Futevôlei / Vôlei Courts centered under real 4300K floodlight poles (d = -43.5 m, 16 m x 8 m, 0 extra DCs!)
        {
          const courtPoleStationsS: readonly number[] = [42, 216, 564, 1260, 1666];
          const courtPostProto = remapGeomUvRect(
            new THREE.CylinderGeometry(0.042, 0.048, 2.80, 4, 1, true),
            ORLA_TRIM_UV.NEUTRAL_CONCRETE
          );
          paintGeomSolidColor(courtPostProto, 0xb8c0c8);

          for (let ci = 0; ci < courtPoleStationsS.length; ci++) {
            const sCourt = courtPoleStationsS[ci];
            sampleOrlaExtendedFrameInto(fB, sCourt);
            const yaw = headingYawFromFrame(fB);
            const yCenter = sampleOrlaSandY(fB.posY, -43.5);
            const yPostIn = sampleOrlaSandY(fB.posY, -39.1);
            const yPostOut = sampleOrlaSandY(fB.posY, -47.9);
            const tiltZ = Math.atan2(yPostIn - yPostOut, 8.8);

            const wx = fB.posX + fB.rightX * -43.5;
            const wz = fB.posZ + fB.rightZ * -43.5;
            this.dummy.position.set(wx, yCenter, wz);
            this.dummy.rotation.set(0, yaw, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();

            // 2 vertical metallic posts (d = -43.5 ± 4.4 m, buried -0.45 m to +2.35 m above local sandY)
            const pIn = courtPostProto.clone();
            pIn.translate(4.4, (yPostIn - yCenter) + 0.95, 0);
            pIn.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(pIn);

            const pOut = courtPostProto.clone();
            pOut.translate(-4.4, (yPostOut - yCenter) + 0.95, 0);
            pOut.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(pOut);

            // Net (top tape #c8ccd2 at sandY + 2.20, bottom tape at sandY + 1.35, 3 horizontal + 5 vertical bands) + 4 court tapes
            const tiltedParts: THREE.BufferGeometry[] = [
              // Top net tape
              makeOpaqueBoxNoBottom(-4.4, 4.4, 2.165, 2.235, -0.025, 0.025, 0xc2c7ce, 0xc8ccd2, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
              // Bottom net tape
              makeOpaqueBoxNoBottom(-4.4, 4.4, 1.325, 1.375, -0.02, 0.02, 0xb8bec6, 0xc2c7ce, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
              // 3 horizontal net bands
              makeOpaqueBoxNoBottom(-4.0, 4.0, 1.55, 1.572, -0.012, 0.012, 0x86909c, 0x8c96a2, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
              makeOpaqueBoxNoBottom(-4.0, 4.0, 1.76, 1.782, -0.012, 0.012, 0x86909c, 0x8c96a2, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
              makeOpaqueBoxNoBottom(-4.0, 4.0, 1.97, 1.992, -0.012, 0.012, 0x86909c, 0x8c96a2, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
            ];
            for (const xVert of [-3.0, -1.5, 0.0, 1.5, 3.0] as const) {
              tiltedParts.push(
                makeOpaqueBoxNoBottom(xVert - 0.012, xVert + 0.012, 1.375, 2.165, -0.012, 0.012, 0x86909c, 0x8c96a2, {
                  side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                  top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                })
              );
            }
            // 4 boundary tapes (8 m x 16 m, 0.08 m wide, top at sandY + 0.025 m, rich contained Carioca cobalt-blue)
            tiltedParts.push(
              makeOpaqueBoxNoBottom(3.96, 4.04, -0.04, 0.025, -8.0, 8.0, 0x2a6298, 0x3574ad, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
              makeOpaqueBoxNoBottom(-4.04, -3.96, -0.04, 0.025, -8.0, 8.0, 0x2a6298, 0x3574ad, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
              makeOpaqueBoxNoBottom(-3.96, 3.96, -0.04, 0.025, 7.96, 8.04, 0x2a6298, 0x3574ad, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              }),
              makeOpaqueBoxNoBottom(-3.96, 3.96, -0.04, 0.025, -8.04, -7.96, 0x2a6298, 0x3574ad, {
                side: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
                top: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
              })
            );
            const courtTiltedG = mergeSimpleGeometriesUint16(tiltedParts);
            courtTiltedG.rotateZ(tiltZ);
            courtTiltedG.applyMatrix4(this.dummy.matrix);
            plinthAndPlanterParts.push(courtTiltedG);
          }
          courtPostProto.dispose();
        }

        const plinthMesh = new THREE.Mesh(
          this.trackGeo(mergeSimpleGeometriesUint16(plinthAndPlanterParts)),
          plinthAndPlanterMat
        );
        plinthMesh.name = 'rioOrlaPlinthsAndPlanters';
        plinthMesh.frustumCulled = true;
        plinthMesh.updateMatrix();
        plinthMesh.matrixAutoUpdate = false;
        this.group.add(plinthMesh);
        this.orlaNearObjects.push(plinthMesh);
      }

      // Emit 4 distinct 3D Carioca building typology InstancedMeshes (Row 0 beachfront, <= 160 tris each!)
      // + 1 ultra-light BackRows LOD InstancedMesh (Rows 2–4, 28 tris/inst, reusing orlaBldgMat1!)
      const emitOrlaBldgInst = (
        name: string,
        geom: THREE.BufferGeometry,
        mats: THREE.Matrix4[],
        tints: THREE.Color[],
        styles: number[],
        mat: THREE.Material
      ) => {
        if (mats.length === 0) return;
        geom.setAttribute('aBldgStyle', new THREE.InstancedBufferAttribute(new Float32Array(styles), 4));
        const inst = new THREE.InstancedMesh(geom, mat, mats.length);
        inst.name = name;
        for (let i = 0; i < mats.length; i++) {
          inst.setMatrixAt(i, mats[i]);
          inst.setColorAt(i, tints[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        this.group.add(inst);
      };
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T1', orlaBldgGeom1, matsByType[0], tintsByType[0], stylesByType[0], orlaBldgMat1);
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T2', orlaBldgGeom2, matsByType[1], tintsByType[1], stylesByType[1], orlaBldgMat2);
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T3', orlaBldgGeom3, matsByType[2], tintsByType[2], stylesByType[2], orlaBldgMat3);
      emitOrlaBldgInst('rioBuildings_IpanemaLeblon_T4', orlaBldgGeom4, matsByType[3], tintsByType[3], stylesByType[3], orlaBldgMat4);
      // S2-A.10: 2 distinct back-row building silhouettes (Classic terracotta-roof 36 tris + Contemporary glass 38 tris!)
      emitOrlaBldgInst('rioBuildings_BackClassic', orlaBackClassicGeom, backClassicMats, backClassicTints, backClassicStyles, orlaBldgMat4);
      emitOrlaBldgInst('rioBuildings_BackContemporary', orlaBackContemporaryGeom, backContempMats, backContempTints, backContempStyles, orlaBldgMat3);

      // S2-A.11c 4-Typology Commercial Modules on Parallel Ave 2 & Row-0 Corners (1 InstancedMesh, 22 tris/inst, MeshLambertMaterial, emissiveIntensity 0.56 <= 0.65!)
      if (cornerAwningMats.length > 0) {
        const quadOffsetArray = new Float32Array(cornerAwningMats.length * 2);
        for (let i = 0; i < cornerAwningMats.length; i++) {
          const qIdx = cornerAwningQuads[i] ?? (i % 4);
          // Quadrant UV offsets matching 512x512 canvas: 0=(0,0.5) TL, 1=(0.5,0.5) TR, 2=(0,0) BL, 3=(0.5,0) BR
          quadOffsetArray[i * 2] = qIdx === 1 || qIdx === 3 ? 0.5 : 0.0;
          quadOffsetArray[i * 2 + 1] = qIdx === 0 || qIdx === 1 ? 0.5 : 0.0;
        }
        orlaCornerAwningGeom.setAttribute('aAtlasOffset', new THREE.InstancedBufferAttribute(quadOffsetArray, 2));

        const awningMat = this.trackMat(
          new THREE.MeshLambertMaterial({
            map: orlaCommercialDiffTex,
            emissiveMap: orlaCommercialEmTex,
            color: 0xffffff,
            emissive: 0xffffff,
            emissiveIntensity: 0.56,
            side: THREE.FrontSide,
          })
        );
        awningMat.customProgramCacheKey = () => 'orla-commercial-4quad-atlas-v1';
        awningMat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <uv_pars_vertex>', 'attribute vec2 aAtlasOffset;\n#include <uv_pars_vertex>')
            .replace(
              '#include <uv_vertex>',
              `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv += aAtlasOffset;
#endif
#ifdef USE_EMISSIVEMAP
  vEmissiveMapUv += aAtlasOffset;
#endif`
            );
        };

        const awningInst = new THREE.InstancedMesh(orlaCornerAwningGeom, awningMat, cornerAwningMats.length);
        awningInst.name = 'rioOrlaCornerAwnings';
        for (let i = 0; i < cornerAwningMats.length; i++) {
          awningInst.setMatrixAt(i, cornerAwningMats[i]);
          awningInst.setColorAt(i, cornerAwningCols[i]);
        }
        awningInst.instanceMatrix.needsUpdate = true;
        if (awningInst.instanceColor) awningInst.instanceColor.needsUpdate = true;
        awningInst.computeBoundingSphere();
        awningInst.frustumCulled = true;
        this.group.add(awningInst);
        this.orlaNearObjects.push(awningInst);
      }

      // S2-A.11c Lightweight BRS Bus Shelter + Transit Totem Street Furniture (1 InstancedMesh, +1 draw call, MeshLambertMaterial!)
      if (furnitureMats.length > 0) {
        const furnitureGeom = this.trackGeo(createOrlaStreetFurnitureGeomUint16());
        const furnitureMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshLambertMaterial({
              color: 0xffffff,
              vertexColors: true,
              emissive: 0x1e2836,
              emissiveIntensity: 0.24,
              side: THREE.FrontSide,
            }),
            'orla_furniture',
            { lightGain: 0.90 }
          )
        );
        const furnitureInst = new THREE.InstancedMesh(furnitureGeom, furnitureMat, furnitureMats.length);
        furnitureInst.name = 'rioOrlaStreetFurniture';
        for (let i = 0; i < furnitureMats.length; i++) {
          furnitureInst.setMatrixAt(i, furnitureMats[i]);
        }
        furnitureInst.instanceMatrix.needsUpdate = true;
        furnitureInst.computeBoundingSphere();
        furnitureInst.frustumCulled = true;
        this.group.add(furnitureInst);
        this.orlaNearObjects.push(furnitureInst);
      }

      // Emit Varied 4-Tone Wrought-Iron & Aluminum Fence Panels ONLY (2 tris/inst, MeshLambertMaterial, alphaTest: 0.55, FrontSide!)
      if (fenceMats.length > 0) {
        const fenceGeom = this.trackGeo(createOrlaFenceBayGeometryUint16());
        const fenceMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshLambertMaterial({
              map: orlaFenceAtlasTex,
              color: 0xffffff,
              alphaTest: 0.55,
              transparent: false,
              emissive: 0x161a22,
              emissiveIntensity: 0.08,
              side: THREE.FrontSide,
            }),
            'orla_fences',
            { lightGain: 0.90 }
          )
        );
        const fenceInst = new THREE.InstancedMesh(fenceGeom, fenceMat, fenceMats.length);
        fenceInst.name = 'rioOrlaFencesAndPlinths';
        const fenceColTmp = new THREE.Color();
        for (let i = 0; i < fenceMats.length; i++) {
          fenceInst.setMatrixAt(i, fenceMats[i]);
          const pal = fenceLotPalettes[fenceFinishIndices[i] ?? 0];
          fenceInst.setColorAt(i, fenceColTmp.setHex(pal.fenceHex));
        }
        fenceInst.instanceMatrix.needsUpdate = true;
        if (fenceInst.instanceColor) fenceInst.instanceColor.needsUpdate = true;
        fenceInst.computeBoundingSphere();
        fenceInst.frustumCulled = true;
        fenceInst.updateMatrix();
        fenceInst.matrixAutoUpdate = false;
        this.group.add(fenceInst);
        this.orlaNearObjects.push(fenceInst);
      }

      // S3-V4 (C1) Ipanema Restinga Low Vegetation (~85 tufts along d ∈ [-26.25, -27.45 m], s ∈ [60, 990], reusing rioOrlaFrontGardens -> 0 extra DCs!)
      {
        const restingaPalette: readonly number[] = [0x5c7c48, 0x4d6e3f, 0x6a8652, 0x45633a];
        const restingaDummy = new THREE.Object3D();
        let restIdx = 0;
        for (let sR = 64.0; sR <= 986.0; sR += 7.2) {
          let blocked = Math.abs(sR - sCanal) < 38.0;
          if (!blocked) {
            for (let i = 0; i < orlaPostoStationsS.length; i++) {
              if (Math.abs(sR - orlaPostoStationsS[i]) < 14.0) { blocked = true; break; }
            }
          }
          if (!blocked) {
            for (let i = 0; i < orlaKioskStationsS.length; i++) {
              if (Math.abs(sR - orlaKioskStationsS[i]) < 14.0) { blocked = true; break; }
            }
          }
          if (blocked) continue;
          sampleOrlaExtendedFrameInto(fB, sR);
          const dR = -26.25 - hash01(sR * 3.17 + 1.9) * 1.20;
          const wx = fB.posX + fB.rightX * dR;
          const wz = fB.posZ + fB.rightZ * dR;
          const sandY = sampleOrlaSandY(fB.posY, dR);
          const scXZ = 1.15 + hash01(sR * 5.31) * 0.50;
          const scY = 0.42 + hash01(sR * 7.83) * 0.30;
          restingaDummy.position.set(wx, sandY - 0.04, wz);
          restingaDummy.rotation.set(0, hash01(sR * 2.11) * Math.PI * 2, 0);
          restingaDummy.scale.set(scXZ, scY, scXZ);
          restingaDummy.updateMatrix();
          gardenMats.push(restingaDummy.matrix.clone());
          gardenCols.push(new THREE.Color(restingaPalette[restIdx % restingaPalette.length]));
          restIdx++;
        }
      }

      // Emit Tropical Front Gardens + Ipanema Restinga tufts (3 tilted planes = 6 tris/inst, MeshLambertMaterial, alphaTest: 0.55!)
      if (gardenMats.length > 0) {
        const gardenGeom = this.trackGeo(createOrlaFrontGardenGeometryUint16());
        const gardenMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshLambertMaterial({
              map: orlaFrontGardenTex,
              color: 0xffffff,
              alphaTest: 0.55,
              transparent: false,
              emissive: 0x061009,
              emissiveIntensity: 0.14,
              side: THREE.DoubleSide,
            }),
            'orla_gardens',
            { lightGain: 0.95 }
          )
        );
        const gardenInst = new THREE.InstancedMesh(gardenGeom, gardenMat, gardenMats.length);
        gardenInst.name = 'rioOrlaFrontGardens';
        for (let i = 0; i < gardenMats.length; i++) {
          gardenInst.setMatrixAt(i, gardenMats[i]);
          gardenInst.setColorAt(i, gardenCols[i]);
        }
        gardenInst.instanceMatrix.needsUpdate = true;
        if (gardenInst.instanceColor) gardenInst.instanceColor.needsUpdate = true;
        gardenInst.computeBoundingSphere();
        gardenInst.frustumCulled = true;
        gardenInst.updateMatrix();
        gardenInst.matrixAutoUpdate = false;
        this.group.add(gardenInst);
        this.orlaNearObjects.push(gardenInst);
      }

      // Emit San Francisco Rush Directional Chevron Cross-Street Barriers (1 InstancedMesh, +1 draw call, MeshLambertMaterial!)
      if (barrierMats.length > 0) {
        const barrierGeom = this.trackGeo(createRushChevronBarrierGeomUint16());
        const rushBarrierMat = this.trackMat(
          new THREE.MeshLambertMaterial({
            map: rushBarrierDiffTex,
            emissiveMap: rushBarrierEmTex,
            color: 0xffffff,
            emissive: 0xffffff,
            emissiveIntensity: 0.38,
            side: THREE.FrontSide,
          })
        );
        this.rushBarrierMat = rushBarrierMat;
        const barrierInst = new THREE.InstancedMesh(barrierGeom, rushBarrierMat, barrierMats.length);
        barrierInst.name = 'rioOrlaCrossStreetBarriers';
        for (let i = 0; i < barrierMats.length; i++) {
          barrierInst.setMatrixAt(i, barrierMats[i]);
        }
        barrierInst.instanceMatrix.needsUpdate = true;
        barrierInst.computeBoundingSphere();
        barrierInst.frustumCulled = true;
        this.group.add(barrierInst);
        this.orlaNearObjects.push(barrierInst);
      }
    }

    // Non-Orla urban sectors (São Conrado Miolo, São Conrado Orla, Barra — UNCHANGED!)
    const urbanSectors: {
      name: string;
      s0: number;
      s1: number;
      step: number;
      rows: number;
      minH: number;
      maxH: number;
      bothSides?: boolean;
    }[] = [
      { name: 'SaoConradoMiolo', s0: B.saoConradoMioloStart + 110, s1: B.saoConradoOrlaStart - 95, step: 48, rows: 1, minH: 22, maxH: 56, bothSides: true },
      { name: 'SaoConradoOrla', s0: B.saoConradoOrlaStart + 45, s1: B.pepinoRoundaboutS - 75, step: 42, rows: 1, minH: 28, maxH: 60 },
      { name: 'Barra', s0: B.barraChegadaStart + 55, s1: RIO_SPRINT_MAX_S - 60, step: 40, rows: 2, minH: 24, maxH: 58 },
    ];
    const facadePalette: readonly [number, number, number][] = [
      [0.84, 0.87, 0.92],
      [0.95, 0.90, 0.82],
      [0.78, 0.84, 0.92],
      [0.90, 0.88, 0.85],
    ];
    const bTint = new THREE.Color();
    for (const us of urbanSectors) {
      const matrices: THREE.Matrix4[] = [];
      const tints: THREE.Color[] = [];
      for (let s = us.s0; s <= us.s1; s += us.step) {
        sampleRioSplineInto(fB, s);
        if (Math.abs(fB.curvature) > 0.022) continue;
        const yaw = headingYawFromFrame(fB);
        const sides = us.bothSides ? [-1, 1] : [1];
        for (const side of sides) {
          for (let row = 0; row < us.rows; row++) {
            const w = 15 + hash01(s * 0.37 + row * 19 + side * 7) * 9;
            const d = 14 + hash01(s * 0.53 + row * 29 + side * 11) * 10;
            const h = us.minH + hash01(s * 0.89 + row * 43 + side * 13) * (us.maxH - us.minH);
            const frontEdge = fB.halfRoadW + 12.5;
            const lat =
              side *
              (frontEdge + d * 0.5 + row * 28.0 + hash01(s * 0.21 + row * 7) * 3.5);
            const wx = fB.posX + fB.rightX * lat;
            const wz = fB.posZ + fB.rightZ * lat;
            const gy = Math.max(OCEAN_Y + 2.5, fB.posY - 0.5);

            this.dummy.position.set(wx, gy, wz);
            this.dummy.rotation.set(0, yaw, 0);
            this.dummy.scale.set(d, h, w);
            this.dummy.updateMatrix();
            matrices.push(this.dummy.matrix.clone());

            const pal = facadePalette[Math.floor(hash01(s * 1.13 + row * 31) * facadePalette.length)];
            bTint.setRGB(pal[0], pal[1], pal[2]);
            tints.push(bTint.clone());
          }
        }
      }
      if (matrices.length > 0) {
        const inst = new THREE.InstancedMesh(bldgBoxGeom, bldgMat, matrices.length);
        inst.name = `rioBuildings_${us.name}`;
        for (let i = 0; i < matrices.length; i++) {
          inst.setMatrixAt(i, matrices[i]);
          inst.setColorAt(i, tints[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        this.group.add(inst);
        this.scJoaBarraNearObjects.push(inst);
      }
    }

    // 15b. S2-A.13c Demolished protruding blue Canal bridge walls (rioCanalBlueWaveWalls removed -> -1 draw call, clean open canal crossing!)

    // 15c. S3-O.1 8 MODERN CARIOCA BEACH KIOSKS ON DRY SAND EDGE (d = -28.40 m, <= 450 tris/kiosk, 0 extra draw calls!)
    {
      const kioskParts: THREE.BufferGeometry[] = [];

      // Helper: build crisp FrontSide CCW box with independent per-face colors & Trim Sheet UVs (100% UV-mapped!)
      const pushKioskBox = (
        cx: number, cy: number, cz: number,
        w: number, h: number, d: number,
        hex: number,
        opts?: {
          skipBottom?: boolean;
          skipTop?: boolean;
          skipPX?: boolean;
          skipNX?: boolean;
          rotZ?: number;
          topHex?: number;
          bottomHex?: number;
          sideHex?: number;
          topUv?: UvRect;
          bottomUv?: UvRect;
          sideUv?: UvRect;
          pxUv?: UvRect;
          nxUv?: UvRect;
        }
      ) => {
        const x0 = -w * 0.5, x1 = w * 0.5;
        const y0 = -h * 0.5, y1 = h * 0.5;
        const z0 = -d * 0.5, z1 = d * 0.5;
        const pos: number[] = [];
        const norm: number[] = [];
        const col: number[] = [];
        const uv: number[] = [];
        const idx: number[] = [];
        const cTop = new THREE.Color(opts?.topHex ?? hex);
        const cBot = new THREE.Color(opts?.bottomHex ?? hex);
        const cSide = new THREE.Color(opts?.sideHex ?? hex);
        const rSide = opts?.sideUv ?? ORLA_TRIM_UV.WOOD;
        const rTop = opts?.topUv ?? rSide;
        const rBot = opts?.bottomUv ?? rSide;
        const addFace = (
          ax: number, ay: number, az: number,
          bx: number, by: number, bz: number,
          cxp: number, cyp: number, czp: number,
          dx: number, dy: number, dz: number,
          nx: number, ny: number, nz: number,
          c: THREE.Color,
          rect: UvRect
        ) => {
          const [u0, v0, u1, v1] = rect;
          const b = pos.length / 3;
          pos.push(ax, ay, az, bx, by, bz, cxp, cyp, czp, dx, dy, dz);
          norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
          col.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
          uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        };
        if (!opts?.skipTop) addFace(x0, y1, z0, x0, y1, z1, x1, y1, z0, x1, y1, z1, 0, 1, 0, cTop, rTop);
        if (!opts?.skipBottom) addFace(x0, y0, z1, x0, y0, z0, x1, y0, z1, x1, y0, z0, 0, -1, 0, cBot, rBot);
        addFace(x0, y0, z1, x1, y0, z1, x0, y1, z1, x1, y1, z1, 0, 0, 1, cSide, rSide);
        addFace(x1, y0, z0, x0, y0, z0, x1, y1, z0, x0, y1, z0, 0, 0, -1, cSide, rSide);
        if (!opts?.skipPX) addFace(x1, y0, z1, x1, y0, z0, x1, y1, z1, x1, y1, z0, 1, 0, 0, cSide, opts?.pxUv ?? rSide);
        if (!opts?.skipNX) addFace(x0, y0, z0, x0, y0, z1, x0, y1, z0, x0, y1, z1, -1, 0, 0, cSide, opts?.nxUv ?? rSide);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
        if (opts?.rotZ) g.rotateZ(opts.rotZ);
        g.translate(cx, cy, cz);
        kioskParts.push(g);
      };

      // 1. Buried nocturnal foundation skirt (-0.85..0.0 m, 8 tris)
      pushKioskBox(0, -0.425, 0, 6.72, 0.85, 15.12, 0x625c56, {
        skipBottom: true, skipTop: true, sideUv: ORLA_TRIM_UV.DARK_STONE,
      });

      // 2. Wide Carioca Lounge deck (6.8 m in d x 15.2 m in s) in naval wood (Band 2) + concrete boardwalk apron (Band 1)
      pushKioskBox(-2.25, 0.09, 0, 2.30, 0.18, 15.2, 0xc8ac8c, {
        skipBottom: true, skipPX: true, sideUv: ORLA_TRIM_UV.WOOD, topUv: ORLA_TRIM_UV.WOOD,
      });
      pushKioskBox(0.00, 0.09, 0, 2.20, 0.18, 15.2, 0xb69878, {
        skipBottom: true, skipPX: true, skipNX: true, sideUv: ORLA_TRIM_UV.WOOD, topUv: ORLA_TRIM_UV.WOOD,
      });
      pushKioskBox(2.25, 0.09, 0, 2.30, 0.18, 15.2, 0xb8b2a8, {
        skipBottom: true, skipNX: true, sideUv: ORLA_TRIM_UV.CONCRETE, topUv: ORLA_TRIM_UV.CONCRETE,
      });

      // 3. Low end wood + tinted-glass lounge parapets at both 15.2 m ends
      for (const ez of [-7.48, 7.48]) {
        pushKioskBox(0, 0.40, ez, 6.50, 0.44, 0.14, 0xb49474, { skipBottom: true, sideUv: ORLA_TRIM_UV.WOOD });
        pushKioskBox(0, 0.82, ez, 6.40, 0.40, 0.06, 0x243a4e, {
          skipBottom: true, skipPX: true, skipNX: true, sideUv: ORLA_TRIM_UV.NEUTRAL_CONCRETE,
        });
      }

      // 4. Modular double cantilevered roof: dark corrugated graphite top (Band 3) + warm slatted naval wood soffit (Band 2)!
      for (const mz of [-3.48, 3.48]) {
        const tilt = mz < 0 ? 0.055 : 0.045;
        pushKioskBox(-0.12, 3.16, mz, 5.00, 0.16, 6.72, 0x8a929c, {
          rotZ: tilt,
          topHex: 0xd8dce2,
          bottomHex: 0xf0cfa0,
          sideHex: 0x7e8690,
          topUv: ORLA_TRIM_UV.ROOF_DARK,
          bottomUv: ORLA_TRIM_UV.WOOD,
          sideUv: ORLA_TRIM_UV.DARK_STONE,
        });
        pushKioskBox(-0.12, 3.14, mz, 5.08, 0.20, 6.80, 0x78808c, {
          skipBottom: true, skipTop: true, rotZ: tilt, sideUv: ORLA_TRIM_UV.DARK_STONE,
        });
      }
      for (const bz of [-6.20, -2.05, 2.05, 6.20]) {
        pushKioskBox(-0.12, 2.98, bz, 4.70, 0.10, 0.14, 0x767e8a, {
          skipTop: true, skipBottom: true, sideUv: ORLA_TRIM_UV.DARK_STONE,
        });
      }
      for (const px of [-1.85, 1.65]) {
        for (const pz of [-5.80, 0.0, 5.80]) {
          const post = remapGeomUvRect(new THREE.CylinderGeometry(0.06, 0.068, 2.86, 4, 1, true), ORLA_TRIM_UV.DARK_STONE);
          post.translate(px, 1.61, pz);
          kioskParts.push(paintGeomSolidColor(post, 0x808894));
        }
      }

      // 5. Central glazed pavilion & wood bar counter (Band 7B Menu + Smoked-Glass Drink Vitrine on +X boardwalk face + Band 8 stone top!)
      pushKioskBox(-0.15, 1.50, 0, 2.65, 2.65, 4.65, 0x3b5064, {
        skipBottom: true, sideUv: ORLA_TRIM_UV.DARK_STONE, topUv: ORLA_TRIM_UV.DARK_STONE,
      });
      for (const mx of [-1.46, 1.16]) {
        for (const mz of [-2.32, 0.0, 2.32]) {
          pushKioskBox(mx, 1.50, mz, 0.09, 2.65, 0.09, 0x7c8490, {
            skipBottom: true, skipTop: true, sideUv: ORLA_TRIM_UV.DARK_STONE,
          });
        }
      }
      pushKioskBox(1.38, 0.72, 0, 0.85, 1.08, 4.80, 0xebe8e2, {
        skipBottom: true,
        sideUv: ORLA_TRIM_UV.WOOD,
        pxUv: ORLA_TRIM_UV.KIOSK_COUNTER,
      });
      pushKioskBox(1.42, 1.30, 0, 1.15, 0.08, 5.05, 0xa8a49c, {
        topUv: ORLA_TRIM_UV.DARK_STONE,
        bottomUv: ORLA_TRIM_UV.DARK_STONE,
        sideUv: ORLA_TRIM_UV.DARK_STONE,
      });
      pushKioskBox(-1.32, 0.82, 0, 0.45, 1.24, 3.60, 0x9c826a, { skipBottom: true, sideUv: ORLA_TRIM_UV.WOOD });
      for (let si = 0; si < 6; si++) {
        const sz = -2.05 + (si / 5) * 4.10;
        const sLeg = remapGeomUvRect(new THREE.CylinderGeometry(0.032, 0.042, 0.72, 3, 1, true), ORLA_TRIM_UV.DARK_STONE);
        sLeg.translate(2.15, 0.54, sz);
        kioskParts.push(paintGeomSolidColor(sLeg, 0x707884));
        pushKioskBox(2.15, 0.935, sz, 0.34, 0.07, 0.34, 0xc2a282, { skipBottom: true, sideUv: ORLA_TRIM_UV.WOOD });
      }

      // 6. Row of 8 tall cylindrical concrete planters (Band 1) + natural multi-lobe olive foliage clusters along calçadão
      for (let vi = 0; vi < 8; vi++) {
        const vz = -6.55 + (vi / 7) * 13.10;
        const pot = remapGeomUvRect(new THREE.CylinderGeometry(0.28, 0.24, 0.95, 5, 1, true), ORLA_TRIM_UV.CONCRETE);
        pot.translate(3.12, 0.655, vz);
        kioskParts.push(paintGeomSolidColor(pot, 0xbec2c8));
        const soil = remapGeomUvRect(new THREE.CylinderGeometry(0.26, 0.26, 0.04, 5, 1, false), ORLA_TRIM_UV.DARK_STONE);
        soil.translate(3.12, 1.11, vz);
        kioskParts.push(paintGeomSolidColor(soil, 0x5c5044));
        const lobeSpecs: readonly [number, number, number, number, number, number, number][] = [
          [0.0, 1.24, 0.0, 0.32, 0.24, 0.32, 0x34542e],
          [-0.12, 1.38, 0.09, 0.25, 0.22, 0.26, vi % 2 === 0 ? 0x42683a : 0x4c7442],
          [0.11, 1.34, -0.10, 0.24, 0.20, 0.25, vi % 2 === 0 ? 0x4e7644 : 0x3e6236],
        ];
        for (const [lx, ly, lz, sx, sy, sz, lHex] of lobeSpecs) {
          const lobe = remapGeomUvRect(new THREE.IcosahedronGeometry(1.0, 0), ORLA_TRIM_UV.NEUTRAL_CONCRETE);
          lobe.scale(sx, sy, sz);
          lobe.rotateY(vi * 1.1 + lx * 4.0);
          lobe.translate(3.12 + lx, ly, vz + lz);
          kioskParts.push(paintGeomSolidColor(lobe, lHex));
        }
      }

      // 7. Extended Sand Lounge Area: 6 Table + 2 Chair Sets + 5 Alternating 8-Gore Woven Canvas Umbrellas (Band 4!)
      const makeAlternatingUmbrellaGores = (
        ux: number, uy: number, uz: number,
        r: number, h: number,
        hexA: number, hexB: number
      ): THREE.BufferGeometry => {
        const gores = 8;
        const cA = new THREE.Color(hexA);
        const cB = new THREE.Color(hexB);
        const [cu0, cv0, cu1, cv1] = ORLA_TRIM_UV.CANVAS;
        const cUm = 0.5 * (cu0 + cu1);
        const pos: number[] = [];
        const norm: number[] = [];
        const col: number[] = [];
        const uv: number[] = [];
        const idx: number[] = [];
        for (let g = 0; g < gores; g++) {
          const a0 = (g / gores) * Math.PI * 2;
          const a1 = ((g + 1) / gores) * Math.PI * 2;
          const x0 = ux + Math.cos(a0) * r;
          const z0 = uz + Math.sin(a0) * r;
          const x1 = ux + Math.cos(a1) * r;
          const z1 = uz + Math.sin(a1) * r;
          const am = 0.5 * (a0 + a1);
          const nx = Math.cos(am) * 0.45;
          const ny = 0.893;
          const nz = Math.sin(am) * 0.45;
          const c = g % 2 === 0 ? cA : cB;
          const base = pos.length / 3;
          pos.push(ux, uy + h, uz, x1, uy, z1, x0, uy, z0);
          norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
          col.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
          uv.push(cUm, cv1, cu1, cv0, cu0, cv0);
          idx.push(base, base + 1, base + 2);
        }
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geom.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
        return geom;
      };

      const loungeSets: readonly [number, number, boolean, number, number][] = [
        [-2.20, -5.65, true, 0xe4dfd4, 0x355e82],  // Areia & Azul-Marinho
        [-4.55, -3.55, true, 0xe4dfd4, 0xa85640],  // Areia & Terracota suave
        [-4.65, 0.00, true, 0xe6e1d6, 0x426e5e],   // Areia & Verde-Mar
        [-4.55, 3.55, true, 0xe4dfd4, 0x355e82],   // Areia & Azul-Marinho
        [-2.20, 5.65, true, 0xe4dfd4, 0xa85640],   // Areia & Terracota suave
        [0.85, -5.45, false, 0, 0],                // Mesa extra deck norte
      ];
      for (const [ux, uz, hasUmb, colA, colB] of loungeSets) {
        if (hasUmb) {
          const pole = remapGeomUvRect(new THREE.CylinderGeometry(0.032, 0.038, 2.38, 3, 1, true), ORLA_TRIM_UV.DARK_STONE);
          pole.translate(ux, 1.37, uz);
          kioskParts.push(paintGeomSolidColor(pole, 0x9aa2ae));
          kioskParts.push(makeAlternatingUmbrellaGores(ux, 2.34, uz, 1.42, 0.44, colA, colB));
        }
        pushKioskBox(ux, 0.88, uz, 0.88, 0.07, 0.88, 0xc2a282, { skipBottom: true, sideUv: ORLA_TRIM_UV.WOOD });
        pushKioskBox(ux - 0.68, 0.40, uz, 0.34, 0.44, 0.66, 0xa28468, { skipBottom: true, sideUv: ORLA_TRIM_UV.WOOD });
        pushKioskBox(ux + 0.68, 0.40, uz, 0.34, 0.44, 0.66, 0xa28468, { skipBottom: true, sideUv: ORLA_TRIM_UV.WOOD });
      }

      const kioskGeom = this.trackGeo(mergeSimpleGeometriesUint16(kioskParts));
      // S3-V5 Subtle vertical vertex-color AO gradient on kiosk deck/walls (0.82 -> 0.98)
      {
        const kPos = kioskGeom.attributes.position as THREE.BufferAttribute;
        const kCol = kioskGeom.attributes.color as THREE.BufferAttribute;
        for (let vi = 0; vi < kPos.count; vi++) {
          const y = kPos.getY(vi);
          const ao = 0.82 + 0.16 * Math.max(0, Math.min(1, y / 3.1));
          kCol.setXYZ(vi, Math.min(1, kCol.getX(vi) * ao), Math.min(1, kCol.getY(vi) * ao), Math.min(1, kCol.getZ(vi) * ao));
        }
        kCol.needsUpdate = true;
      }
      const kioskMat = this.trackMat(
        applyGlobalSurfaceLightShader(
          new THREE.MeshStandardMaterial({
            map: orlaTrimMap,
            bumpMap: orlaTrimBump,
            bumpScale: 0.035,
            roughness: 0.78,
            metalness: 0.0,
            envMapIntensity: 0.22,
            color: 0xffffff,
            vertexColors: true,
            emissive: 0x12151a,
            emissiveIntensity: 0.02,
            side: THREE.FrontSide,
          }),
          'orla_kiosks_s3v51',
          { lightGain: 0.60, reinhardK: 0.86 }
        )
      );

      // 15 Carioca Lounge-Kiosks (7 Ipanema + 8 Leblon), all registered in lightmap ch B + linear warm roof/bar glow in orlaWarmGlowParts (0 extra DCs)
      const kioskInst = new THREE.InstancedMesh(kioskGeom, kioskMat, orlaKioskStationsS.length);
      kioskInst.name = 'rioOrlaKiosks';

      for (let i = 0; i < orlaKioskStationsS.length; i++) {
        sampleOrlaExtendedFrameInto(fB, orlaKioskStationsS[i]);
        const yaw = headingYawFromFrame(fB);
        const wx = fB.posX + fB.rightX * -28.40;
        const wz = fB.posZ + fB.rightZ * -28.40;
        const kioskSandY = sampleOrlaSandY(fB.posY, -28.40);
        this.dummy.position.set(wx, kioskSandY + 0.06, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        kioskInst.setMatrixAt(i, this.dummy.matrix);
        // pushContactShadow adds +0.018 internally -> base kioskSandY + 0.007 lands exact contact shadow at kioskSandY + 0.025!
        pushContactShadow(wx, kioskSandY + 0.007, wz, yaw, 7.40, 15.80);
        registerWorldLight(wx, wz, 16.5, 0.72, 2);

        // S3-V4.1: Linear warm soffit light coupled at y=3.02 m (6 cm below modular roof soffit y=3.08 m)
        const fascia = paintGeomSolidColor(new THREE.BoxGeometry(0.92, 0.08, 12.40), 0xffc96e);
        fascia.translate(0.10, 3.02, 0);
        fascia.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(fascia);

        // S3-V4.1: 2 External illuminated bar-window panels cleanly proud (+20 mm) of central pavilion x ∈ [-1.475, +1.175]
        const barGlowAve = paintGeomSolidColor(new THREE.BoxGeometry(0.04, 1.05, 4.10), 0xffdd9c);
        barGlowAve.translate(1.215, 1.72, 0);
        barGlowAve.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(barGlowAve);

        const barGlowSea = paintGeomSolidColor(new THREE.BoxGeometry(0.04, 1.05, 4.10), 0xffdd9c);
        barGlowSea.translate(-1.515, 1.72, 0);
        barGlowSea.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(barGlowSea);
      }
      kioskInst.instanceMatrix.needsUpdate = true;
      kioskInst.computeBoundingSphere();
      kioskInst.frustumCulled = true;
      kioskInst.updateMatrix();
      kioskInst.matrixAutoUpdate = false;
      this.group.add(kioskInst);
      this.orlaNearObjects.push(kioskInst);
    }

    // 15c-2. S3-O.1 MOBILIÁRIO DO CALÇADÃO VIRADO PARA O MAR (+1 DC InstancedMesh: rioOrlaPromenadeFurniture, <= 180 tris/módulo)
    //        Banco carioca (1.90 m em T, 3 pés ferro fundido enterrados -0.05 m, 5 ripas madeira) + Lixeira Comlurb laranja (+1.45 m em T)
    //        Alocado em d = -25.10 m, y = posY + 0.14 m; costas para a ciclovia (+X = +R), ASSENTO/FRENTE VIRADO PARA O MAR (-X = -R)!
    {
      const furnParts: THREE.BufferGeometry[] = [];
      const addFurnBoxNoBot = (
        cx: number, cy: number, cz: number,
        w: number, h: number, d: number,
        hex: number,
        rotZ = 0
      ) => {
        const x0 = -w * 0.5, x1 = w * 0.5;
        const y0 = -h * 0.5, y1 = h * 0.5;
        const z0 = -d * 0.5, z1 = d * 0.5;
        const pos: number[] = [];
        const norm: number[] = [];
        const col: number[] = [];
        const idx: number[] = [];
        const c = new THREE.Color(hex);
        const addQ = (
          ax: number, ay: number, az: number,
          bx: number, by: number, bz: number,
          cxQ: number, cyQ: number, czQ: number,
          dx: number, dy: number, dz: number,
          nx: number, ny: number, nz: number
        ) => {
          const base = pos.length / 3;
          pos.push(ax, ay, az, bx, by, bz, cxQ, cyQ, czQ, dx, dy, dz);
          norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
          col.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
          idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        };
        addQ(x0, y1, z0, x0, y1, z1, x1, y1, z0, x1, y1, z1, 0, 1, 0);
        addQ(x0, y0, z1, x1, y0, z1, x0, y1, z1, x1, y1, z1, 0, 0, 1);
        addQ(x1, y0, z0, x0, y0, z0, x1, y1, z0, x0, y1, z0, 0, 0, -1);
        addQ(x1, y0, z1, x1, y0, z0, x1, y1, z1, x1, y1, z0, 1, 0, 0);
        addQ(x0, y0, z0, x0, y0, z1, x0, y1, z0, x0, y1, z1, -1, 0, 0);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setIndex(idx);
        if (rotZ !== 0) g.rotateZ(rotZ);
        g.translate(cx, cy, cz);
        furnParts.push(g);
      };

      // 3 curved cast-iron bench legs (#1f242c) at z = -0.82, 0.0, +0.82 (buried -0.05 m below promenade!)
      // Local +X = +R (cycleway / backrest), Local -X = -R (sea / front of seat)
      for (const lz of [-0.82, 0.0, 0.82]) {
        // Front leg (-X) + rear leg (+X) + seat cradle bar -> compact 2-part cast iron profile
        addFurnBoxNoBot(0.0, 0.20, lz, 0.54, 0.50, 0.06, 0x1f242c);
        // Reclined backrest iron bracket sloping slightly toward +X (+R cycleway) from y=0.44 to y=0.84
        addFurnBoxNoBot(0.24, 0.64, lz, 0.07, 0.42, 0.06, 0x1f242c, -0.18);
      }

      // 5 wooden slats (length 1.90 m along Z = ±T): 3 seat slats (y = 0.46 m) + 2 reclined backrest slats (+X = +R)
      addFurnBoxNoBot(-0.20, 0.46, 0.0, 0.13, 0.045, 1.90, 0x6b4d34);
      addFurnBoxNoBot(-0.03, 0.46, 0.0, 0.13, 0.045, 1.90, 0x573e29);
      addFurnBoxNoBot(0.14, 0.465, 0.0, 0.13, 0.045, 1.90, 0x6b4d34);
      addFurnBoxNoBot(0.22, 0.62, 0.0, 0.045, 0.13, 1.90, 0x573e29, -0.18);
      addFurnBoxNoBot(0.26, 0.78, 0.0, 0.045, 0.13, 1.90, 0x6b4d34, -0.18);

      // Comlurb orange cylindrical trash bin at +1.45 m along +T (local z = -1.45 m under headingYawFromFrame!)
      const binPost = new THREE.CylinderGeometry(0.035, 0.04, 0.35, 4, 1, true);
      binPost.translate(0.05, 0.125, -1.45);
      furnParts.push(paintGeomSolidColor(binPost, 0x252a32));
      const binBody = new THREE.CylinderGeometry(0.19, 0.18, 0.78, 8, 1, true);
      binBody.translate(0.05, 0.39, -1.45);
      furnParts.push(paintGeomSolidColor(binBody, 0xd95d16));
      const binRim = new THREE.CylinderGeometry(0.205, 0.205, 0.10, 8, 1, false);
      binRim.translate(0.05, 0.78, -1.45);
      furnParts.push(paintGeomSolidColor(binRim, 0x252a32));

      const promFurnGeom = this.trackGeo(mergeSimpleGeometriesUint16(furnParts));
      const promFurnMat = this.trackMat(
        applyGlobalSurfaceLightShader(
          new THREE.MeshLambertMaterial({
            color: 0xffffff,
            vertexColors: true,
            emissive: 0x16191f,
            emissiveIntensity: 0.10,
            side: THREE.FrontSide,
          }),
          'orla_promenade_furniture',
          { lightGain: 0.65, reinhardK: 0.65 }
        )
      );

      const promFurnMats: THREE.Matrix4[] = [];
      for (let sFurn = 35.0; sFurn <= 1985.0; sFurn += 38.0) {
        // Strict Canal do Jardim de Alah exclusion [800, 880 m]
        if (sFurn >= 800.0 && sFurn <= 880.0) continue;
        // Strict anti-collision against floodlight towers (4.5 m), kiosks (10.5 m), and Postos (6.0 m)
        let blocked = false;
        for (let i = 0; i < orlaFloodTowerStationsS.length; i++) {
          if (Math.abs(sFurn - orlaFloodTowerStationsS[i]) < 4.5) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          for (let i = 0; i < orlaKioskStationsS.length; i++) {
            if (Math.abs(sFurn - orlaKioskStationsS[i]) < 10.5) {
              blocked = true;
              break;
            }
          }
        }
        if (!blocked) {
          for (let i = 0; i < orlaPostoStationsS.length; i++) {
            if (Math.abs(sFurn - orlaPostoStationsS[i]) < 6.0) {
              blocked = true;
              break;
            }
          }
        }
        if (blocked) continue;

        sampleOrlaExtendedFrameInto(fB, sFurn);
        const yaw = headingYawFromFrame(fB);
        const wx = fB.posX + fB.rightX * -25.10;
        const wz = fB.posZ + fB.rightZ * -25.10;
        this.dummy.position.set(wx, fB.posY + 0.14, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        promFurnMats.push(this.dummy.matrix.clone());
      }

      if (promFurnMats.length > 0) {
        const promFurnInst = new THREE.InstancedMesh(promFurnGeom, promFurnMat, promFurnMats.length);
        promFurnInst.name = 'rioOrlaPromenadeFurniture';
        for (let i = 0; i < promFurnMats.length; i++) {
          promFurnInst.setMatrixAt(i, promFurnMats[i]);
        }
        promFurnInst.instanceMatrix.needsUpdate = true;
        promFurnInst.computeBoundingSphere();
        promFurnInst.frustumCulled = true;
        promFurnInst.matrixAutoUpdate = false;
        promFurnInst.updateMatrix();
        this.group.add(promFurnInst);
        this.orlaNearObjects.push(promFurnInst);
      }
    }

    // 15d. S3-O.1 ORGANIC CARIOCA AMENDOEIRAS (BRANCHING TRUNK + 8-LOBE 2-TIER HORIZONTAL CANOPY, 0 EXTRA DRAW CALLS!) +
    //      MEDIAN BUSHES + CENTRAL MEDIAN PALM PLACEMENT
    const medianPalmPositions: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      s: number;
      sY?: number;
      leanRad?: number;
      leanAzimuth?: number;
    }[] = [];
    {
      // 1. Organic tapered trunk (6 radial segs x 5 rings = 48 tris, y = -0.35..2.65 m, root flare r = 0.27 -> 0.165 m)
      //    + 4 asymmetric primary boughs (4 radial segs x 3 rings = 16 tris each x 4 = 64 tris -> total 112 tris!)
      const amTrunkParts: THREE.BufferGeometry[] = [];
      const amMainRings: WeldedTubeRing[] = [
        { cx: 0.00, cy: -0.35, cz: 0.00, r: 0.270, colorHex: 0x2f2923 },
        { cx: 0.03, cy: 0.22, cz: 0.01, r: 0.232, colorHex: 0x3b342c },
        { cx: 0.08, cy: 1.12, cz: 0.03, r: 0.205, colorHex: 0x4e453c },
        { cx: 0.11, cy: 2.02, cz: 0.02, r: 0.182, colorHex: 0x473f36 },
        { cx: 0.09, cy: 2.65, cz: 0.00, r: 0.165, colorHex: 0x3c352e },
      ];
      amTrunkParts.push(buildContinuousTubeUint16(amMainRings, 6));

      const boughDefs: readonly { azDeg: number; yStart: number; yEnd: number; reach: number }[] = [
        { azDeg: 0, yStart: 2.60, yEnd: 4.22, reach: 1.54 },
        { azDeg: 92, yStart: 2.48, yEnd: 4.30, reach: 1.46 },
        { azDeg: 190, yStart: 2.38, yEnd: 4.18, reach: 1.60 },
        { azDeg: 278, yStart: 2.55, yEnd: 4.46, reach: 1.32 },
      ];
      for (let bi = 0; bi < boughDefs.length; bi++) {
        const bd = boughDefs[bi];
        const az = (bd.azDeg * Math.PI) / 180;
        const ca = Math.cos(az);
        const sa = Math.sin(az);
        const boughRings: WeldedTubeRing[] = [
          { cx: 0.09, cy: bd.yStart, cz: 0.0, r: 0.105, colorHex: 0x443c34 },
          {
            cx: 0.09 + ca * bd.reach * 0.52,
            cy: bd.yStart + (bd.yEnd - bd.yStart) * 0.56,
            cz: sa * bd.reach * 0.52,
            r: 0.076,
            colorHex: 0x3c352e,
          },
          {
            cx: 0.09 + ca * bd.reach,
            cy: bd.yEnd,
            cz: sa * bd.reach,
            r: 0.048,
            colorHex: 0x332c26,
          },
        ];
        amTrunkParts.push(buildContinuousTubeUint16(boughRings, 4));
      }
      const amendoeiraTrunkGeom = this.trackGeo(mergeSimpleGeometriesUint16(amTrunkParts));

      // 2. S3-V6 Layered Umbrella Carioca Amendoeira Canopy (9 flattened horizontal sub-canopies in 3 tiers = 252 tris <= 360,
      //    FrontSide, alphaTest = 0, tileable 256x256 leaf texture, bent normals supporting directional streetlight uplighting!)
      const amLobeParts: THREE.BufferGeometry[] = [];
      const lobeDefs: readonly {
        cx: number; cy: number; cz: number;
        rx: number; ry: number; rz: number;
        tiltX: number; tiltZ: number; seed: number;
      }[] = [
        // Lower horizontal umbrella tier (5 wide flattened bough-clusters spreading authentically like Terminalia catappa)
        { cx: 1.72, cy: 4.24, cz: 0.40, rx: 1.56, ry: 0.48, rz: 1.46, tiltX: -0.10, tiltZ: 0.06, seed: 1.1 },
        { cx: 0.28, cy: 4.54, cz: 1.70, rx: 1.48, ry: 0.52, rz: 1.58, tiltX: 0.05, tiltZ: -0.12, seed: 2.3 },
        { cx: -1.68, cy: 4.34, cz: 0.56, rx: 1.60, ry: 0.50, rz: 1.42, tiltX: 0.12, tiltZ: 0.05, seed: 3.7 },
        { cx: -1.04, cy: 4.62, cz: -1.38, rx: 1.46, ry: 0.54, rz: 1.52, tiltX: 0.08, tiltZ: 0.11, seed: 4.9 },
        { cx: 1.14, cy: 4.38, cz: -1.36, rx: 1.48, ry: 0.46, rz: 1.54, tiltX: -0.09, tiltZ: 0.10, seed: 6.1 },
        // Mid horizontal terraced tier (3 broad staggered plateaus)
        { cx: 0.72, cy: 5.20, cz: 0.58, rx: 1.42, ry: 0.52, rz: 1.32, tiltX: -0.06, tiltZ: -0.05, seed: 7.4 },
        { cx: -0.82, cy: 5.42, cz: 0.24, rx: 1.34, ry: 0.54, rz: 1.26, tiltX: 0.07, tiltZ: 0.04, seed: 8.8 },
        { cx: 0.14, cy: 5.56, cz: -0.72, rx: 1.26, ry: 0.56, rz: 1.28, tiltX: -0.04, tiltZ: 0.08, seed: 10.2 },
        // Upper crown cap (soft horizontal umbrella summit)
        { cx: -0.06, cy: 6.02, cz: 0.06, rx: 1.08, ry: 0.52, rz: 1.04, tiltX: 0.03, tiltZ: -0.03, seed: 12.6 },
      ];
      const MAX_CANOPY_LOCAL_R = 3.35;
      const MIN_CANOPY_LOCAL_Y = 3.88;
      for (let li = 0; li < lobeDefs.length; li++) {
        const ld = lobeDefs[li];
        const lobe = new THREE.SphereGeometry(1.0, 7, 3);
        const lp = lobe.getAttribute('position');
        const luv = lobe.getAttribute('uv');
        const uOff = li * 0.27;
        const vOff = li * 0.19;
        for (let vi = 0; vi < lp.count; vi++) {
          const ux = lp.getX(vi);
          const uy = lp.getY(vi);
          const uz = lp.getZ(vi);
          const trigPerturb =
            1.0 +
            0.085 * Math.sin(ux * 3.9 + uy * 5.3 + ld.seed) +
            0.055 * Math.cos(uz * 4.5 - ux * 3.1 + ld.seed * 1.7);
          const lx = ux * ld.rx * trigPerturb;
          // Slightly flatten lower hemisphere of each cluster for authentic horizontal umbrella underside
          const flatY = uy < 0 ? uy * 0.78 : uy;
          const lyBase = flatY * ld.ry * trigPerturb;
          const lz = uz * ld.rz * trigPerturb;
          let vx = ld.cx + lx;
          const vy = Math.max(MIN_CANOPY_LOCAL_Y, ld.cy + lyBase + lx * ld.tiltX + lz * ld.tiltZ);
          let vz = ld.cz + lz;
          const rad = Math.hypot(vx, vz);
          if (rad > MAX_CANOPY_LOCAL_R) {
            const clampScale = MAX_CANOPY_LOCAL_R / rad;
            vx *= clampScale;
            vz *= clampScale;
          }
          lp.setXYZ(vi, vx, vy, vz);
          luv.setXY(vi, luv.getX(vi) * 2.6 + uOff, luv.getY(vi) * 1.8 + vOff);
        }
        amLobeParts.push(lobe);
      }
      const amendoeiraLeafGeomRaw = mergeSimpleGeometriesUint16(amLobeParts);
      const cPos = amendoeiraLeafGeomRaw.getAttribute('position');
      const cNorm = amendoeiraLeafGeomRaw.getAttribute('normal');
      const copaCX = 0.02;
      const copaCY = 4.78;
      const copaCZ = 0.0;
      let minCanY = Infinity;
      let maxCanY = -Infinity;
      let maxCanR = 0.01;
      for (let vi = 0; vi < cPos.count; vi++) {
        const vx = cPos.getX(vi);
        const vy = cPos.getY(vi);
        const vz = cPos.getZ(vi);
        if (vy < minCanY) minCanY = vy;
        if (vy > maxCanY) maxCanY = vy;
        const r = Math.hypot(vx - copaCX, vz - copaCZ);
        if (r > maxCanR) maxCanR = r;
      }
      // S3-V7 Bloco A2: Neutral AO & thermal multipliers (eliminates double-darkening green x green!)
      // inner core #7c827a -> warm sodium underside #d8c6a6 -> outer #cfd8cc -> moonlit top #d6e2ea
      const colCore = new THREE.Color(0x7c827a);
      const colBounce = new THREE.Color(0xd8c6a6);
      const colOuter = new THREE.Color(0xcfd8cc);
      const colMoon = new THREE.Color(0xd6e2ea);
      const colTmp = new THREE.Color();
      const cColArr = new Float32Array(cPos.count * 3);
      for (let vi = 0; vi < cPos.count; vi++) {
        const vx = cPos.getX(vi);
        const vy = cPos.getY(vi);
        const vz = cPos.getZ(vi);
        // Smooth radial bent normals allowing lower umbrella underside to dip to ny = -0.45 for directional streetlight uplighting!
        let nx = (vx - copaCX) * 0.72;
        let ny = (vy - copaCY) * 1.15 + 0.14;
        let nz = (vz - copaCZ) * 0.72;
        const nLen = Math.max(1e-6, Math.hypot(nx, ny, nz));
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
        if (ny < -0.45) {
          const minNy = -0.45;
          const horizLen = Math.hypot(nx, nz);
          const horizTarget = Math.sqrt(1.0 - minNy * minNy);
          if (horizLen > 1e-6) {
            const hScale = horizTarget / horizLen;
            nx *= hScale;
            nz *= hScale;
          } else {
            nx = horizTarget;
            nz = 0;
          }
          ny = minNy;
        }
        cNorm.setXYZ(vi, nx, ny, nz);

        const h = (vy - minCanY) / Math.max(0.01, maxCanY - minCanY);
        const rNorm = Math.hypot(vx - copaCX, vz - copaCZ) / maxCanR;
        colTmp.copy(colOuter);
        if (rNorm < 0.54) {
          colTmp.lerp(colCore, (1.0 - rNorm / 0.54) * (1.0 - h * 0.45));
        }
        if (h < 0.36) {
          const downW = 1.0 - h / 0.36;
          colTmp.lerp(rNorm > 0.44 ? colBounce : colCore, downW * 0.76);
        }
        if (h > 0.68) {
          colTmp.lerp(colMoon, (h - 0.68) / 0.32);
        }
        cColArr[vi * 3] = colTmp.r;
        cColArr[vi * 3 + 1] = colTmp.g;
        cColArr[vi * 3 + 2] = colTmp.b;
      }
      amendoeiraLeafGeomRaw.setAttribute('color', new THREE.BufferAttribute(cColArr, 3));
      amendoeiraLeafGeomRaw.computeBoundingSphere();
      const amendoeiraLeafGeom = this.trackGeo(amendoeiraLeafGeomRaw);

      const orlaAmendoeiraTrunkMat = this.trackMat(
        applyGlobalSurfaceLightShader(
          new THREE.MeshLambertMaterial({
            color: 0xffffff,
            vertexColors: true,
            emissive: 0x16120e,
            emissiveIntensity: 0.09,
            side: THREE.FrontSide,
          }),
          'orla_am_trunks',
          { lightGain: 0.78, heightFade: true, reinhardK: 0.50 }
        )
      );
      const orlaAmendoeiraLeafMat = this.trackMat(
        applyOrlaWindFoliageShader(
          new THREE.MeshLambertMaterial({
            map: amendoeiraFoliageTex,
            color: 0xffffff,
            vertexColors: true,
            alphaTest: 0,
            transparent: false,
            emissive: 0x142016,
            emissiveIntensity: 0.11,
            side: THREE.FrontSide,
          }),
          'amendoeira'
        )
      );

      const amMats: THREE.Matrix4[] = [];
      const MEDIAN_VEG_D = -6.65;

      // S2-A.11g Shared 28.0 m lattice Rioluz median lampposts strictly from getOrlaMedianLampStationsS()
      const medianLampStationsS = getOrlaMedianLampStationsS();

      // S3-O.2 GLOBAL POLE × AMENDOEIRA CLEARANCE REGISTRY (>= 6.50 m guaranteed against EVERY pole in the entire Orla!)
      // Precomputes exact world (x, z) of all 10 pole categories BEFORE placing a single Amendoeira!
      const allOrlaPoleXZ: Array<{ x: number; z: number }> = [];
      const pushOrlaPoleXZ = (sVal: number, dVal: number): void => {
        sampleOrlaExtendedFrameInto(fB, sVal);
        allOrlaPoleXZ.push({
          x: fB.posX + fB.rightX * dVal,
          z: fB.posZ + fB.rightZ * dVal,
        });
      };
      // 1. Corner traffic lights + 3. Cross-street lamps + 4. Secret Rush lamps + 9. Ave 2 corner totems
      const crossStreetPoleDShared: readonly number[] = [16.0, 42.0, 68.0, 94.0, 134.0, 160.0, 186.0, 212.0, 232.0];
      for (let ci = 0; ci < orlaGrid.crossStreets.length; ci++) {
        const c = orlaGrid.crossStreets[ci];
        pushOrlaPoleXZ(c.sMin - 1.4, 5.85);
        pushOrlaPoleXZ(c.sMax + 1.4, -19.45);
        for (let di = 0; di < crossStreetPoleDShared.length; di++) {
          const useLeftSide = (di + ci) % 2 === 0;
          pushOrlaPoleXZ(useLeftSide ? c.sMin - 1.55 : c.sMax + 1.55, crossStreetPoleDShared[di]);
        }
        if (c.isSecretRushGap) {
          pushOrlaPoleXZ(c.sMin - 1.55, 12.2);
        }
        if (Math.abs(c.sCenter - sCanal) >= 36.0) {
          pushOrlaPoleXZ(c.sMin - 1.4, 106.35);
          pushOrlaPoleXZ(c.sMax + 1.4, 121.65);
        }
      }
      // 2. Median Rioluz lamps
      for (let li = 0; li < medianLampStationsS.length; li++) {
        pushOrlaPoleXZ(medianLampStationsS[li], RIO_SCENE_CONFIG.orlaGrid.medianCenterD);
      }
      // 5. Ave 2 alternating lamps
      for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
        const blk = orlaGrid.blocks[bi];
        const p0 = blk.sStart + 10.0;
        const p1 = blk.sEnd - 10.0;
        if (p1 - p0 < 6.0) continue;
        const pCount = Math.max(2, Math.min(4, Math.floor((p1 - p0) / RIO_SCENE_CONFIG.lighting.ave2PoleSpacingM) + 1));
        const pStep = pCount > 1 ? (p1 - p0) / (pCount - 1) : 0;
        for (let pk = 0; pk < pCount; pk++) {
          const sPole = pCount > 1 ? p0 + pk * pStep : 0.5 * (p0 + p1);
          const dPole = (bi + pk) % 2 === 0
            ? RIO_SCENE_CONFIG.orlaGrid.ave2PoleSouthD
            : RIO_SCENE_CONFIG.orlaGrid.ave2PoleNorthD;
          pushOrlaPoleXZ(sPole, dPole);
        }
      }
      // 6. Lagoa marginal lamps
      for (let sLag = ORLA_ROAD_EAST_MIN_S + 22.0; sLag <= sOrlaEnd - ORLA_URBAN_MAX_S_OFFSET - 18.0; sLag += 44.0) {
        if (Math.abs(sLag - sCanal) < 28.0) continue;
        pushOrlaPoleXZ(sLag, 233.5);
      }
      // 7. Canal bridge, banks, and molhe lamps
      for (const bankSign of [-1, 1] as const) {
        for (const dBridge of [-19.5, 5.5] as const) {
          pushOrlaPoleXZ(sCanal + bankSign * 12.6, dBridge);
        }
        for (let dBank = 24.0; dBank <= 248.0; dBank += 32.0) {
          pushOrlaPoleXZ(sCanal + bankSign * 19.2, dBank);
        }
        for (const dMolhe of [-34.0, -52.0] as const) {
          pushOrlaPoleXZ(sCanal + bankSign * (ORLA_CANAL_WATER_HALF_W + 1.8), dMolhe);
        }
      }
      // 8. Beach floodlight towers
      for (let fi = 0; fi < orlaFloodTowerStationsS.length; fi++) {
        pushOrlaPoleXZ(orlaFloodTowerStationsS[fi], -25.4);
      }
      // 10. Speed radar posts
      for (let ri = 0; ri < orlaGrid.radarStationsS.length; ri++) {
        pushOrlaPoleXZ(orlaGrid.radarStationsS[ri], 5.95);
      }
      const MIN_TREE_POLE_DIST_SQ = 6.60 * 6.60; // strictly >= 6.50 m with +10 cm safety buffer!
      const isClearOfAllOrlaPoles = (wx: number, wz: number): boolean => {
        for (let pi = 0; pi < allOrlaPoleXZ.length; pi++) {
          const dx = wx - allOrlaPoleXZ[pi].x;
          const dz = wz - allOrlaPoleXZ[pi].z;
          if (dx * dx + dz * dz < MIN_TREE_POLE_DIST_SQ) return false;
        }
        return true;
      };

      // S2-A.11g Tall coastal palms + low restinga shrubs ONLY on narrow central median (ZERO large Amendoeiras inside 2.8 m median!)
      let vegIdx = 0;
      for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
        const blk = orlaGrid.blocks[bi];
        const s0 = blk.sStart + 7.0;
        const s1 = Math.min(blk.sEnd, sOrlaMedianEnd) - 7.0;
        if (s1 - s0 < 4.0) continue;
        const count = Math.max(1, Math.floor((s1 - s0) / 18.0) + 1);
        const step = count > 1 ? (s1 - s0) / (count - 1) : 0;
        for (let k = 0; k < count; k++) {
          const s = count > 1 ? s0 + k * step : 0.5 * (s0 + s1);
          if (
            Math.abs(s) < 10.0 ||
            Math.abs(s - orlaGrid.cetRioGantriesS[0]) < 10.0 ||
            Math.abs(s - orlaGrid.cetRioGantriesS[1]) < 10.0 ||
            Math.abs(s - orlaGrid.cetRioGantriesS[2]) < 10.0
          ) {
            continue;
          }
          let nearLamp = false;
          for (let li = 0; li < medianLampStationsS.length; li++) {
            if (Math.abs(s - medianLampStationsS[li]) < 5.5) {
              nearLamp = true;
              break;
            }
          }
          if (!nearLamp) {
            for (let mi = 0; mi < orlaMupiStationsS.length; mi++) {
              if (Math.abs(s - orlaMupiStationsS[mi]) < 6.0) {
                nearLamp = true;
                break;
              }
            }
          }
          if (nearLamp) continue;

          if (vegIdx % 2 === 0) {
            sampleOrlaExtendedFrameInto(fB, s);
            const wx = fB.posX + fB.rightX * MEDIAN_VEG_D;
            const wz = fB.posZ + fB.rightZ * MEDIAN_VEG_D;
            const yaw = hash01(s * 2.91) * Math.PI * 2;
            medianPalmPositions.push({
              x: wx,
              y: fB.posY + 0.14,
              z: wz,
              yaw,
              s: 0.96 + hash01(s * 5.17) * 0.18,
            });
            pushContactShadow(wx, fB.posY + 0.14, wz, yaw, 3.60, 3.60);
          }
          vegIdx++;
        }
      }

      // S2-A.11d Uniform dense right-sidewalk amendoeiras at d = +8.8 m with 16–18 m continuous rhythm!
      // Skips cross-streets & every residential garage gate by >= 4.0 m and speed radars by >= 4.5 m!
      for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
        const blk = orlaGrid.blocks[bi];
        const s0 = blk.sStart + 5.0;
        const s1 = blk.sEnd - 5.0;
        if (s1 - s0 < 6.0) continue;
        const count = Math.max(2, Math.round((s1 - s0) / 16.8) + 1);
        const step = count > 1 ? (s1 - s0) / (count - 1) : 0;
        const blkGates = orlaGrid.garageGates.filter((g) => g.blockId === blk.id);
        for (let k = 0; k < count; k++) {
          let sSw = count > 1 ? s0 + k * step : 0.5 * (s0 + s1);
          // Shift gently outside garage gate opening if within 4.0 m clear margin, or skip if crowded
          let conflict = false;
          for (let gi = 0; gi < blkGates.length; gi++) {
            const g = blkGates[gi];
            const minDist = g.width * 0.5 + 4.0;
            const delta = sSw - g.sCenter;
            if (Math.abs(delta) < minDist) {
              const shifted = g.sCenter + (delta >= 0 ? minDist : -minDist);
              if (shifted >= s0 && shifted <= s1) {
                sSw = shifted;
              } else {
                conflict = true;
                break;
              }
            }
          }
          if (!conflict) {
            for (let ri = 0; ri < orlaGrid.radarStationsS.length; ri++) {
              if (Math.abs(sSw - orlaGrid.radarStationsS[ri]) < 4.5) {
                conflict = true;
                break;
              }
            }
          }
          if (conflict) continue;

          sampleOrlaExtendedFrameInto(fB, sSw);
          let twx = fB.posX + fB.rightX * 8.80;
          let twz = fB.posZ + fB.rightZ * 8.80;
          if (!isClearOfAllOrlaPoles(twx, twz)) {
            // Try gentle ±3.5 m shift along sidewalk inside block bounds while respecting garage gates & all poles
            let rescued = false;
            for (const sOff of [3.5, -3.5, 5.5, -5.5] as const) {
              const sTry = sSw + sOff;
              if (sTry < s0 || sTry > s1) continue;
              let gateBlocked = false;
              for (let gi = 0; gi < blkGates.length; gi++) {
                if (Math.abs(sTry - blkGates[gi].sCenter) < blkGates[gi].width * 0.5 + 4.0) {
                  gateBlocked = true;
                  break;
                }
              }
              if (gateBlocked) continue;
              sampleOrlaExtendedFrameInto(fB, sTry);
              const txTry = fB.posX + fB.rightX * 8.80;
              const tzTry = fB.posZ + fB.rightZ * 8.80;
              if (isClearOfAllOrlaPoles(txTry, tzTry)) {
                sSw = sTry;
                twx = txTry;
                twz = tzTry;
                rescued = true;
                break;
              }
            }
            if (!rescued) continue;
          }
          const sc = 0.92 + hash01(sSw * 4.19) * 0.14;
          const tyaw = hash01(sSw * 2.13) * Math.PI * 2;
          this.dummy.position.set(twx, fB.posY + 0.16, twz);
          this.dummy.rotation.set(0, tyaw, 0);
          this.dummy.scale.set(sc, sc, sc);
          this.dummy.updateMatrix();
          amMats.push(this.dummy.matrix.clone());
          pushContactShadow(twx, fB.posY + 0.16, twz, tyaw, 3.60, 3.60);
        }
      }

      // S2-A.11e Low ornamental restinga shrubs along central median islands (reuses rioOrlaAmendoeiraFoliage -> 0 extra draw calls!)
      const medianBushMats: THREE.Matrix4[] = [];
      const medianBushCols: THREE.Color[] = [];
      const bushPalette: readonly number[] = [0x9eb89c, 0xaac4a4, 0xb6ccb0];
      for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
        const blk = orlaGrid.blocks[bi];
        const b0 = blk.sStart + 5.0;
        const b1 = Math.min(blk.sEnd, sOrlaMedianEnd) - 5.0;
        if (b1 - b0 < 6.0) continue;
        const bushCount = Math.max(2, Math.round((b1 - b0) / 18.0));
        const bushStep = (b1 - b0) / (bushCount + 1);
        for (let k = 1; k <= bushCount; k++) {
          const sShrub = b0 + k * bushStep;
          sampleOrlaExtendedFrameInto(fB, sShrub);
          const scX = 0.32 + hash01(sShrub * 1.37) * 0.06;
          const scY = 0.22 + hash01(sShrub * 2.91) * 0.05;
          const scZ = 0.44 + hash01(sShrub * 4.11) * 0.09;
          const swx = fB.posX + fB.rightX * MEDIAN_VEG_D;
          const swz = fB.posZ + fB.rightZ * MEDIAN_VEG_D;
          // Subtract exact dynamic canopy min local Y (minCanY * scY) so shrubs sit flush on median soil at yCanteiro + 0.08 m!
          this.dummy.position.set(swx, fB.posY + 0.16 + 0.08 - minCanY * scY, swz);
          this.dummy.rotation.set(0, headingYawFromFrame(fB) + (hash01(sShrub * 3.3) - 0.5) * 0.6, 0);
          this.dummy.scale.set(scX, scY, scZ);
          this.dummy.updateMatrix();
          medianBushMats.push(this.dummy.matrix.clone());
          medianBushCols.push(new THREE.Color(bushPalette[(bi + k) % bushPalette.length]));
        }
      }

      // Jardim de Alah park tree canopy flanking BOTH canal banks (lush scaled canopies within Orla triangle budget)
      for (const parkLine of [
        { sOff: -14.8, dMax: 268.0, step: 22.0 },
        { sOff: 14.8, dMax: 268.0, step: 22.0 },
        { sOff: -34.5, dMax: 228.0, step: 28.0 },
        { sOff: 34.5, dMax: 228.0, step: 28.0 },
      ]) {
        sampleOrlaExtendedFrameInto(fB, sCanal + parkLine.sOff);
        for (let dPark = 14.0; dPark <= parkLine.dMax; dPark += parkLine.step) {
          const jitterS = (hash01(dPark * 2.3 + parkLine.sOff * 7.1) - 0.5) * 2.4;
          const px = fB.posX + fB.rightX * dPark + fB.tangentX * jitterS;
          const pz = fB.posZ + fB.rightZ * dPark + fB.tangentZ * jitterS;
          if (!isClearOfAllOrlaPoles(px, pz)) continue;
          const sc = 1.15 + hash01(dPark * 1.7 + parkLine.sOff) * 0.35;
          this.dummy.position.set(px, fB.posY + 0.15, pz);
          this.dummy.rotation.set(0, hash01(dPark * 3.1 + parkLine.sOff) * Math.PI * 2, 0);
          this.dummy.scale.set(sc, sc * 0.96, sc);
          this.dummy.updateMatrix();
          amMats.push(this.dummy.matrix.clone());
        }
      }

      // S2-A.13d Lagoa Rodrigo de Freitas South & Curving West Margin Park Tree Strip (16-24 m lush dark canopy behind Row 4 + marginal walkway lighting, +0 draw calls!)
      for (let sLag = ORLA_ROAD_EAST_MIN_S + 8.0; sLag <= sOrlaEnd - ORLA_URBAN_MAX_S_OFFSET - 8.0; sLag += 18.0) {
        if (Math.abs(sLag - sCanal) < 22.0) continue;
        sampleOrlaExtendedFrameInto(fB, sLag);
        const shoreD = getOrlaLagoaSouthShoreD(sLag);
        // 2 staggered rows spanning the 16-24 m green strip along Av. Epitácio Pessoa / Borges de Medeiros
        for (let rowIdx = 0; rowIdx < 2; rowIdx++) {
          const dMin = rowIdx === 0 ? Math.max(237.0, shoreD - 28.0) : Math.max(248.0, shoreD - 16.0);
          const dMax = rowIdx === 0 ? Math.max(dMin + 2.0, shoreD - 17.0) : Math.max(dMin + 2.0, shoreD - 6.5);
          const dTree = dMin + hash01(sLag * 0.83 + rowIdx * 11.7) * (dMax - dMin);
          const sJit = (hash01(sLag * 1.47 + rowIdx * 5.3) - 0.5) * 4.5;
          const lwx = fB.posX + fB.rightX * dTree + fB.tangentX * sJit;
          const lwz = fB.posZ + fB.rightZ * dTree + fB.tangentZ * sJit;
          if (!isClearOfAllOrlaPoles(lwx, lwz)) continue;
          const sc = (rowIdx === 0 ? 1.15 : 1.02) + hash01(sLag * 1.91 + rowIdx * 3.1) * 0.30;
          this.dummy.position.set(lwx, fB.posY - 0.15, lwz);
          this.dummy.rotation.set(0, hash01(sLag * 4.37 + rowIdx * 9.1) * Math.PI * 2, 0);
          this.dummy.scale.set(sc, sc * 0.94, sc);
          this.dummy.updateMatrix();
          amMats.push(this.dummy.matrix.clone());
        }
        // Subtle marginal promenade streetlamp spill along Lagoa south shore walkway
        if (Math.floor((sLag - ORLA_ROAD_EAST_MIN_S) / 18.0) % 2 === 0) {
          const pWx = fB.posX + fB.rightX * (shoreD - 2.5);
          const pWz = fB.posZ + fB.rightZ * (shoreD - 2.5);
          registerWorldLight(pWx, pWz, 22.0, 0.36, 0);
        }
      }

      // S2-A.11 Lush Parque do Jardim de Alah palm avenues & mid-lawn trees (reusing medianPalmPositions + amMats -> 0 draw calls!)
      for (const sOff of [-19.5, 19.5] as const) {
        sampleOrlaExtendedFrameInto(fB, sCanal + sOff);
        for (let dP = 20.0; dP <= 188.0; dP += 26.0) {
          const jitterS = (hash01(dP * 1.9 + sOff * 5.3) - 0.5) * 1.8;
          medianPalmPositions.push({
            x: fB.posX + fB.rightX * dP + fB.tangentX * jitterS,
            y: fB.posY + 0.15,
            z: fB.posZ + fB.rightZ * dP + fB.tangentZ * jitterS,
            yaw: hash01(dP * 3.7 + sOff) * Math.PI * 2,
            s: 0.96 + hash01(dP * 4.9 + sOff) * 0.20,
          });
        }
      }

      // S3-O.1: 22–28 Tilted Beachfront Coconut Palms in natural 2–3 palm clusters on DRY SAND (d ∈ [-27.2, -32.0 m])
      //         Placed BEFORE rioOrlaContactShadows finalization so every beach coconut palm receives a ground contact shadow!
      //         Strictly ZERO palms on Calçadão [-25.80, -19.30], filtered against Kiosks (9.5 m), Postos (6.5 m), Towers (4.5 m) & Canal [800, 880].
      {
        const beachPalmCandidates: readonly { s: number; d: number }[] = [
          // Near Posto 8 / Kiosk 1 (s ≈ 110..150)
          { s: 82, d: -28.0 }, { s: 89, d: -30.6 },
          { s: 174, d: -29.4 }, { s: 181, d: -31.5 },
          // Near Kiosk 2 (s ≈ 380)
          { s: 356, d: -27.8 }, { s: 363, d: -30.4 },
          { s: 404, d: -28.8 }, { s: 411, d: -31.4 },
          // Near Posto 9 (s ≈ 505) & Kiosk 3 (s ≈ 610)
          { s: 486, d: -27.6 }, { s: 493, d: -30.2 },
          { s: 586, d: -28.4 }, { s: 593, d: -31.2 },
          { s: 633, d: -29.0 },
          // Posto 10 (s ≈ 920, west of Canal do Jardim de Alah)
          { s: 898, d: -27.8 }, { s: 905, d: -30.6 },
          { s: 942, d: -29.2 },
          // Near Kiosk 5 (s ≈ 1180)
          { s: 1156, d: -28.0 }, { s: 1163, d: -30.8 },
          { s: 1212, d: -29.6 },
          // Near Posto 11 (s ≈ 1340) & Kiosk 6 (s ≈ 1410)
          { s: 1308, d: -27.5 }, { s: 1327, d: -30.5 },
          { s: 1445, d: -28.6 }, { s: 1452, d: -31.4 },
          // Near Kiosk 7 (s ≈ 1640)
          { s: 1618, d: -27.8 }, { s: 1625, d: -30.4 },
          // Near Posto 12 (s ≈ 1790) & Kiosk 8 (s ≈ 1870)
          { s: 1770, d: -28.2 }, { s: 1776, d: -31.0 },
          { s: 1908, d: -28.8 },
        ];
        for (let ci = 0; ci < beachPalmCandidates.length; ci++) {
          const cand = beachPalmCandidates[ci];
          if (cand.s < 60.0 || cand.s > 1960.0) continue;
          if (cand.s >= 800.0 && cand.s <= 880.0) continue; // Canal do Jardim de Alah
          if (cand.d > -27.2 || cand.d < -32.0) continue;   // Strictly dry sand outside Calçadão!
          let conflict = false;
          for (let k = 0; k < orlaKioskStationsS.length; k++) {
            if (Math.abs(cand.s - orlaKioskStationsS[k]) < 9.5) {
              conflict = true;
              break;
            }
          }
          if (!conflict) {
            for (let p = 0; p < orlaPostoStationsS.length; p++) {
              if (Math.abs(cand.s - orlaPostoStationsS[p]) < 6.5) {
                conflict = true;
                break;
              }
            }
          }
          if (!conflict) {
            for (let f = 0; f < orlaFloodTowerStationsS.length; f++) {
              if (Math.abs(cand.s - orlaFloodTowerStationsS[f]) < 4.5) {
                conflict = true;
                break;
              }
            }
          }
          if (conflict) continue;

          sampleOrlaExtendedFrameInto(fB, cand.s);
          const roadYaw = headingYawFromFrame(fB);
          const wx = fB.posX + fB.rightX * cand.d;
          const wz = fB.posZ + fB.rightZ * cand.d;
          const trueSandY = sampleOrlaSandY(fB.posY, cand.d);
          const sandY = trueSandY - 0.05; // total trunk burial = -0.55 m!
          const sY = 0.82 + hash01(cand.s * 3.17 + ci * 1.9) * 0.33; // [0.82, 1.15]
          const sXZ = 0.88 + hash01(cand.s * 5.23 + ci * 2.3) * 0.20;
          const leanDeg = 7.0 + hash01(cand.s * 7.11 + ci * 4.1) * 9.0; // [7°, 16°]
          const diagOff = (hash01(cand.s * 2.71 + ci * 6.3) - 0.5) * 0.78; // ±22° diagonal toward Atlantic Ocean (-R)
          medianPalmPositions.push({
            x: wx,
            y: sandY,
            z: wz,
            yaw: hash01(cand.s * 4.31 + ci * 3.7) * Math.PI * 2,
            s: sXZ,
            sY,
            leanRad: (leanDeg * Math.PI) / 180,
            leanAzimuth: roadYaw + diagOff,
          });
          // pushContactShadow adds +0.018 internally -> base trueSandY + 0.012 lands exact shadow at trueSandY + 0.030!
          pushContactShadow(wx, trueSandY + 0.012, wz, roadYaw, 3.20, 3.20);
        }
      }

      for (const sOff of [-24.5, 24.5] as const) {
        sampleOrlaExtendedFrameInto(fB, sCanal + sOff);
        for (let dA = 26.0; dA <= 176.0; dA += 38.0) {
          const ax = fB.posX + fB.rightX * dA;
          const az = fB.posZ + fB.rightZ * dA;
          if (!isClearOfAllOrlaPoles(ax, az)) continue;
          const sc = 1.08 + hash01(dA * 2.1 + sOff) * 0.28;
          this.dummy.position.set(ax, fB.posY + 0.15, az);
          this.dummy.rotation.set(0, hash01(dA * 4.3 + sOff) * Math.PI * 2, 0);
          this.dummy.scale.set(sc, sc * 0.96, sc);
          this.dummy.updateMatrix();
          amMats.push(this.dummy.matrix.clone());
        }
      }
      // S2-A.13b Lush amendoeiras framing Praça do Shopping Leblon (east forecourt s ∈ [1089..1106], d ∈ [138..210], +0 draw calls!)
      for (const treePt of [
        { s: 1090.0, d: 142.0 }, { s: 1090.0, d: 158.0 }, { s: 1090.0, d: 190.0 }, { s: 1090.0, d: 206.0 },
        { s: 1104.0, d: 142.0 }, { s: 1104.0, d: 158.0 }, { s: 1104.0, d: 190.0 }, { s: 1104.0, d: 206.0 },
        { s: 1097.0, d: 134.0 }, { s: 1097.0, d: 214.0 },
      ]) {
        sampleOrlaExtendedFrameInto(fB, treePt.s);
        const tx = fB.posX + fB.rightX * treePt.d;
        const tz = fB.posZ + fB.rightZ * treePt.d;
        if (!isClearOfAllOrlaPoles(tx, tz)) continue;
        const sc = 1.05 + hash01(treePt.s * 0.73 + treePt.d * 1.19) * 0.26;
        this.dummy.position.set(tx, fB.posY + 0.22, tz);
        this.dummy.rotation.set(0, hash01(treePt.s + treePt.d) * Math.PI * 2, 0);
        this.dummy.scale.set(sc, sc * 0.94, sc);
        this.dummy.updateMatrix();
        amMats.push(this.dummy.matrix.clone());
      }

      // S3-O.2 Wooded Cross-Street Outer Sidewalks STRICTLY at midpoint d = 29.0 m (13.0 m clear of poles at d = 16 & 42 m!)
      for (let ci = 0; ci < orlaGrid.crossStreets.length; ci++) {
        const c = orlaGrid.crossStreets[ci];
        const crossStreetTreeD: readonly number[] = [29.0];
        for (const sSide of [c.sMin - 1.6, c.sMax + 1.6] as const) {
          sampleOrlaExtendedFrameInto(fB, sSide);
          for (let di = 0; di < crossStreetTreeD.length; di++) {
            const dT = crossStreetTreeD[di];
            const ctwx = fB.posX + fB.rightX * dT;
            const ctwz = fB.posZ + fB.rightZ * dT;
            if (!isClearOfAllOrlaPoles(ctwx, ctwz)) continue;
            const sc = 0.96 + hash01(c.sCenter * 1.7 + dT * 3.1 + sSide * 0.5) * 0.14;
            const ctyaw = hash01(c.sCenter * 2.9 + dT * 5.3 + sSide) * Math.PI * 2;
            this.dummy.position.set(ctwx, fB.posY + 0.15, ctwz);
            this.dummy.rotation.set(0, ctyaw, 0);
            this.dummy.scale.set(sc, sc, sc);
            this.dummy.updateMatrix();
            amMats.push(this.dummy.matrix.clone());
            pushContactShadow(ctwx, fB.posY + 0.15, ctwz, ctyaw, 3.60, 3.60);
          }
        }
      }

      // S3-O.2 Controlled green tunnel on Parallel Ave 2 (inverted curb parity & midpoint s-stations -> >= 6.50 m clear of ALL Ave 2 poles!)
      for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
        const blk = orlaGrid.blocks[bi];
        const s0 = blk.sStart + 16.0;
        const s1 = blk.sEnd - 16.0;
        if (s1 - s0 < 8.0) continue;
        const count = Math.max(2, Math.min(3, Math.floor((s1 - s0) / 30.0) + 1));
        const step = count > 1 ? (s1 - s0) / (count - 1) : 0;
        for (let k = 0; k < count; k++) {
          const sAv2 = count > 1 ? s0 + k * step : 0.5 * (s0 + s1);
          sampleOrlaExtendedFrameInto(fB, sAv2);
          // Opposite curb parity vs Ave 2 lampposts (lamps use (bi+pk)%2===0 ? south : north)
          const dAv2 = (bi + k) % 2 === 0 ? 122.2 : 105.8;
          const twx = fB.posX + fB.rightX * dAv2;
          const twz = fB.posZ + fB.rightZ * dAv2;
          if (!isClearOfAllOrlaPoles(twx, twz)) continue;
          const sc = 0.94 + hash01(sAv2 * 3.1 + dAv2 * 1.7) * 0.14;
          const tyaw = hash01(sAv2 * 5.3 + dAv2) * Math.PI * 2;
          this.dummy.position.set(twx, fB.posY + 0.14, twz);
          this.dummy.rotation.set(0, tyaw, 0);
          this.dummy.scale.set(sc, sc, sc);
          this.dummy.updateMatrix();
          amMats.push(this.dummy.matrix.clone());
        }
      }

      if (amMats.length > 0) {
        const amTrunks = new THREE.InstancedMesh(amendoeiraTrunkGeom, orlaAmendoeiraTrunkMat, amMats.length);
        amTrunks.name = 'rioOrlaAmendoeiraTrunks';
        // S2-A.11e: Append Row-0 courtyard canopies + low median restinga bushes into rioOrlaAmendoeiraFoliage (0 extra draw calls!)
        const totalLeafCount = amMats.length + courtyardLeafMats.length + medianBushMats.length;
        const amLeaves = new THREE.InstancedMesh(amendoeiraLeafGeom, orlaAmendoeiraLeafMat, totalLeafCount);
        amLeaves.name = 'rioOrlaAmendoeiraFoliage';
        const colStreetLeaf = new THREE.Color(0xffffff);
        const colCourtyardLeaf = new THREE.Color(0x6d876f);
        for (let i = 0; i < amMats.length; i++) {
          amTrunks.setMatrixAt(i, amMats[i]);
          amLeaves.setMatrixAt(i, amMats[i]);
          amLeaves.setColorAt(i, colStreetLeaf);
        }
        for (let i = 0; i < courtyardLeafMats.length; i++) {
          const idx = amMats.length + i;
          amLeaves.setMatrixAt(idx, courtyardLeafMats[i]);
          amLeaves.setColorAt(idx, colCourtyardLeaf);
        }
        for (let i = 0; i < medianBushMats.length; i++) {
          const idx = amMats.length + courtyardLeafMats.length + i;
          amLeaves.setMatrixAt(idx, medianBushMats[i]);
          amLeaves.setColorAt(idx, medianBushCols[i]);
        }
        amTrunks.instanceMatrix.needsUpdate = true;
        amLeaves.instanceMatrix.needsUpdate = true;
        if (amLeaves.instanceColor) amLeaves.instanceColor.needsUpdate = true;
        amTrunks.computeBoundingSphere();
        amLeaves.computeBoundingSphere();
        amTrunks.frustumCulled = true;
        amLeaves.frustumCulled = true;
        amTrunks.updateMatrix();
        amTrunks.matrixAutoUpdate = false;
        amLeaves.updateMatrix();
        amLeaves.matrixAutoUpdate = false;
        this.group.add(amTrunks, amLeaves);
      }

      // 15e. PARKED CARS STRICTLY ALONG DEDICATED PARKING BAY & AVE 2 (ZERO cars on pistaPredios right lane d = +4.25 m!)
      //      - pistaPraia beach-side parking lane: d = -15.35 m (facing -T, inside dedicated [-16.35, -14.45 m] curb band!)
      //      - Parallel Ave 2 north curb: d = +119.9 m (facing -T, leaving BRS lane 100% unobstructed!)
      {
        const parkedCarGeom = this.trackGeo(createParkedCarSilhouetteGeomUint16());
        const { map: carAtlasMapRaw, roughnessMap: carAtlasRoughRaw } = createParkedCarMicroAtlasTextures(aniso);
        const carAtlasMap = this.trackTex(carAtlasMapRaw);
        const carAtlasRough = this.trackTex(carAtlasRoughRaw);
        const parkedCarMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshStandardMaterial({
              map: carAtlasMap,
              roughnessMap: carAtlasRough,
              roughness: 1.0,
              metalness: 0.24,
              envMapIntensity: 0.52,
              color: 0xffffff,
              vertexColors: false,
              emissive: 0x000000,
              emissiveIntensity: 0.0,
              side: THREE.FrontSide,
            }),
            'orla_parked_cars_s3v5',
            { lightGain: 0.50, carUniforms: rioLiveShaderUniforms, reinhardK: 0.80 }
          )
        );
        // S3-V7 Bloco D: Anti-Mipmap-Bleeding UV Paint Mask + Ultra-Matte Contact AO Plate Override (roughness 0.98, metalness 0.0!)
        // Explicitly chained after applyGlobalSurfaceLightShader (prevCarCompile runs first, then paint mask & AO override).
        const prevCarCompile = parkedCarMat.onBeforeCompile;
        parkedCarMat.onBeforeCompile = (shader, renderer) => {
          prevCarCompile(shader, renderer);
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vCarUv;')
            .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCarUv = uv;');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vCarUv;')
            .replace(
              '#include <color_fragment>',
              `#if defined( USE_COLOR_ALPHA )
                float carPaintMask = step(vCarUv.x, 0.492) * step(0.508, vCarUv.y);
                diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, carPaintMask);
                diffuseColor.a *= mix(1.0, vColor.a, carPaintMask);
              #elif defined( USE_COLOR )
                float carPaintMask = step(vCarUv.x, 0.492) * step(0.508, vCarUv.y);
                diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, carPaintMask);
              #endif
              float carAoPlateMask = step(0.245, vCarUv.x) * step(vCarUv.x, 0.505) * step(vCarUv.y, 0.095);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004, 0.005, 0.007), carAoPlateMask);`
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
              float carAoRoughMask = step(0.245, vCarUv.x) * step(vCarUv.x, 0.505) * step(vCarUv.y, 0.095);
              roughnessFactor = mix(roughnessFactor, 0.98, carAoRoughMask);`
            )
            .replace(
              '#include <metalnessmap_fragment>',
              `#include <metalnessmap_fragment>
              float carAoMetalMask = step(0.245, vCarUv.x) * step(vCarUv.x, 0.505) * step(vCarUv.y, 0.095);
              metalnessFactor *= (1.0 - carAoMetalMask);`
            );
        };
        parkedCarMat.customProgramCacheKey = () => 'orla_parked_cars_s3v7_paintmask_ao';

        // S3-V5: 8 balanced Rio fleet finishes (black <= 15%: 1/8 = 12.5%, realistic clearcoat metallic tones!)
        const carPaintHex: readonly number[] = [
          0xaeb6c0, // prata metálico carioca
          0xc6cad0, // branco gelo noturno
          0x565e69, // cinza grafite metálico
          0x273b59, // azul-marinho clássico
          0x7a2229, // vinho bordô
          0x9e9584, // bege champanhe
          0x3b414a, // chumbo escuro
          0x23272e, // preto ônix (12.5% <= 15%)
        ];

        const carMats: THREE.Matrix4[] = [];
        const carCols: THREE.Color[] = [];
        const sMaxParkedCar = sOrlaEnd - 185.0; // strictly ZERO cars in final 185 m C1 funnel!
        const MIN_PARKED_CAR_SPACING_M = 6.2;
        const BEACH_PARKING_D = -15.42; // S3-V7 Bloco D: strictly inside [-16.35, -14.45] bay (wheels [-16.305, -14.535], ZERO travel-lane intrusion!)
        let lastBeachCarS = -Infinity;
        let lastAv2CarS = -Infinity;

        for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
          const blk = orlaGrid.blocks[bi];
          const safeStart = blk.sStart + 14.0;
          const safeEnd = Math.min(blk.sEnd, sMaxParkedCar) - 14.0;
          if (safeEnd - safeStart >= 4.0) {
            for (let s = safeStart + 2.0; s <= safeEnd - 2.0; s += 11.5) {
              if (s - lastBeachCarS < MIN_PARKED_CAR_SPACING_M) continue;
              if (hash01(s * 0.73 + -15.20 * 3.1) > 0.56) continue;
              lastBeachCarS = s;
              sampleOrlaExtendedFrameInto(fB, s);
              const yaw = headingYawFromFrame(fB) + Math.PI;
              const wx = fB.posX + fB.rightX * BEACH_PARKING_D;
              const wz = fB.posZ + fB.rightZ * BEACH_PARKING_D;

              this.dummy.position.set(wx, fB.posY, wz);
              this.dummy.rotation.set(0, yaw, 0);
              this.dummy.scale.set(1, 1, 1);
              this.dummy.updateMatrix();
              carMats.push(this.dummy.matrix.clone());
              pushContactShadow(wx, fB.posY, wz, yaw, 2.05, 4.55);

              const hex = carPaintHex[Math.floor(hash01(s * 1.91 + -15.20 * 7.7) * carPaintHex.length)];
              carCols.push(new THREE.Color(hex));
            }
          }

          // S2-A.11c Parked cars along ONLY NORTH curb of Parallel Ave 2 (d = +119.9 m facing -T), leaving exclusive BRS lane (+107..+110.45 m) 100% clear!
          const pAv2Safe0 = blk.sStart + 14.0;
          const pAv2Safe1 = blk.sEnd - 14.0;
          if (pAv2Safe1 - pAv2Safe0 >= 12.0) {
            const carsPerBlock = pAv2Safe1 - pAv2Safe0 >= 76.0 ? 3 : 2;
            const carSpan = pAv2Safe1 - pAv2Safe0;
            for (let ci = 0; ci < carsPerBlock; ci++) {
              const frac = (ci + 0.5) / carsPerBlock;
              const sCar = pAv2Safe0 + frac * carSpan;
              if (sCar - lastAv2CarS < MIN_PARKED_CAR_SPACING_M) continue;
              lastAv2CarS = sCar;
              const dCar = 119.9; // north/left curb opposite the south/right BRS bus lane
              sampleOrlaExtendedFrameInto(fB, sCar);
              const yawC = headingYawFromFrame(fB) + Math.PI;
              const cwx = fB.posX + fB.rightX * dCar;
              const cwz = fB.posZ + fB.rightZ * dCar;
              this.dummy.position.set(cwx, fB.posY - 0.012, cwz);
              this.dummy.rotation.set(0, yawC, 0);
              this.dummy.scale.set(1, 1, 1);
              this.dummy.updateMatrix();
              carMats.push(this.dummy.matrix.clone());
              // S3-V3: Grounded contact shadow on Av. 2 (pushContactShadow adds +0.018 -> exact y = posY - 0.006 m over Av. 2 at -0.012 m!)
              pushContactShadow(cwx, fB.posY - 0.024, cwz, yawC, 2.05, 4.55);
              const hex = carPaintHex[Math.floor(hash01(sCar * 2.31 + dCar * 5.7) * carPaintHex.length)];
              carCols.push(new THREE.Color(hex));
            }
          }
        }

        if (carMats.length > 0) {
          const carInst = new THREE.InstancedMesh(parkedCarGeom, parkedCarMat, carMats.length);
          carInst.name = 'rioOrlaParkedCars';
          for (let i = 0; i < carMats.length; i++) {
            carInst.setMatrixAt(i, carMats[i]);
            carInst.setColorAt(i, carCols[i]);
          }
          carInst.instanceMatrix.needsUpdate = true;
          if (carInst.instanceColor) carInst.instanceColor.needsUpdate = true;
          carInst.computeBoundingSphere();
          carInst.frustumCulled = true;
          carInst.updateMatrix();
          carInst.matrixAutoUpdate = false;
          this.group.add(carInst);
          this.orlaNearObjects.push(carInst);
        }
      }

      // 15e-2. S2-A.10 SOFT PURE-BLACK CONTACT SHADOWS (1 single InstancedMesh, +1 draw call, NormalBlending, depthWrite: false!)
      //        Grounds EVERY parked car (2.15x4.70), kiosk (5.20x14.80), tree/palm (3.60x3.60) & Rush barrier (1.10x3.60)!
      if (contactShadowMats.length > 0) {
        const shadowGeom = this.trackGeo(new THREE.PlaneGeometry(1, 1));
        shadowGeom.rotateX(-Math.PI * 0.5);
        const shadowMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            map: orlaContactShadowTex,
            color: 0xffffff,
            transparent: true,
            opacity: 1.0,
            blending: THREE.NormalBlending,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            side: THREE.FrontSide,
            fog: true,
          })
        );
        const shadowInst = new THREE.InstancedMesh(shadowGeom, shadowMat, contactShadowMats.length);
        shadowInst.name = 'rioOrlaContactShadows';
        shadowInst.renderOrder = 2;
        for (let i = 0; i < contactShadowMats.length; i++) {
          shadowInst.setMatrixAt(i, contactShadowMats[i]);
        }
        shadowInst.instanceMatrix.needsUpdate = true;
        shadowInst.computeBoundingSphere();
        shadowInst.frustumCulled = true;
        this.group.add(shadowInst);
        this.orlaNearObjects.push(shadowInst);
      }

      // 15f & 15g. CANTILEVER TRAFFIC LIGHTS ON BOTH CARRIAGEWAYS + GLOBAL LIGHTMAP EMITTERS (ORLA + AV.2 + CROSS-STREETS + SECRET STREETS + 18 BEACH FLOODLIGHT TOWERS -> +0 DRAW CALLS!)
      //            100% driven by Single Source of Truth getOrlaUrbanGrid()! ZERO rioOrlaLampPools / ZERO 1D lookup!
      const orlaStreetPoleParts: THREE.BufferGeometry[] = [];
      // kind: 0 = street sodium amber, 1 = beach floodlight warm-white, 2 = secret street entrance pole, 3 = Lagoa opposite shoreline necklace
      const orlaBulbHalos: Array<{ pos: THREE.Vector3; kind: 0 | 1 | 2 | 3 }> = [];
      const orlaLampConeMats: THREE.Matrix4[] = [];
      const haloPosTmp = new THREE.Vector3();

      // 15f. Traffic lights EXCLUSIVELY at EVERY c of orlaGrid.crossStreets on BOTH carriageways:
      //      - pistaPredios: pole at s = c.sMin - 1.4, d = +5.85 m, yaw = headingYawFromFrame(fB)
      //      - pistaPraia:   pole at s = c.sMax + 1.4, d = -19.45 m, yaw = headingYawFromFrame(fB) + Math.PI
      //      Double-sided (+Z & -Z) enlarged vivid lenses (0.26x0.26) so both carriageways read crisply from all camera angles!
      const buildCantileverTrafficProto = (armLen: number, headXs: readonly [number, number]) => {
        const parts: THREE.BufferGeometry[] = [];
        const vPole = new THREE.CylinderGeometry(0.10, 0.13, 6.20, 6, 1, true);
        vPole.translate(0, 3.10, 0);
        parts.push(paintGeomSolidColor(vPole, 0x525a66));

        const hArm = new THREE.BoxGeometry(armLen, 0.18, 0.18);
        hArm.translate(-armLen * 0.5, 5.65, 0);
        parts.push(paintGeomSolidColor(hArm, 0x5c6572));

        for (const hx of headXs) {
          const housing = new THREE.BoxGeometry(0.38, 0.98, 0.30);
          housing.translate(hx, 5.88, 0.04);
          parts.push(paintGeomSolidColor(housing, 0x222832));
          for (const ly of [6.15, 5.88, 5.61]) {
            const bezelF = new THREE.PlaneGeometry(0.28, 0.28);
            bezelF.translate(hx, ly, 0.193);
            parts.push(paintGeomSolidColor(bezelF, 0x0b0e13));

            const bezelB = new THREE.PlaneGeometry(0.28, 0.28);
            bezelB.rotateY(Math.PI);
            bezelB.translate(hx, ly, -0.113);
            parts.push(paintGeomSolidColor(bezelB, 0x0b0e13));
          }
        }

        // S3-O.2: Empty blue signBoard/signTrim removed from rioOrlaStreetPoles -> replaced by readable rioOrlaStreetSigns InstancedMesh (+1 DC)!

        const makeLensBandProto = (yCenter: number): THREE.BufferGeometry => {
          const lensParts: THREE.BufferGeometry[] = [];
          for (const hx of headXs) {
            const lensF = new THREE.PlaneGeometry(0.26, 0.26);
            lensF.translate(hx, yCenter, 0.199);
            lensParts.push(lensF);

            const lensB = new THREE.PlaneGeometry(0.26, 0.26);
            lensB.rotateY(Math.PI);
            lensB.translate(hx, yCenter, -0.119);
            lensParts.push(lensB);
          }
          return mergeSimpleGeometriesUint16(lensParts);
        };
        return {
          poleProto: mergeSimpleGeometriesUint16(parts),
          lensGreenProto: makeLensBandProto(5.61),
          lensYellowProto: makeLensBandProto(5.88),
          lensRedProto: makeLensBandProto(6.15),
        };
      };

      const tlPredios = buildCantileverTrafficProto(3.60, [-1.55, -3.25]);
      const tlPraia = buildCantileverTrafficProto(5.60, [-3.45, -5.25]);
      const streetSignMats: THREE.Matrix4[] = [];
      const streetSignVOffsets: number[] = [];

      for (let i = 0; i < orlaGrid.crossStreets.length; i++) {
        const c = orlaGrid.crossStreets[i];
        const isLeblon = c.sCenter >= sCanal;
        // S3-V1: Deterministic Carioca green-wave progression phase per cross-street (14 s cycle)
        const baseWavePhase = ((c.sCenter * 0.0042) % 1 + 1) % 1;
        const sideConfigs: readonly {
          s: number;
          d: number;
          yawOff: number;
          phase: number;
          vOff: number;
          proto: {
            poleProto: THREE.BufferGeometry;
            lensGreenProto: THREE.BufferGeometry;
            lensYellowProto: THREE.BufferGeometry;
            lensRedProto: THREE.BufferGeometry;
          };
        }[] = [
          {
            s: c.sMin - 1.4,
            d: 5.85,
            yawOff: 0,
            phase: baseWavePhase,
            // Atlas flipY=true: 0.75="AV. VIEIRA SOUTO", 0.50="R. GARCIA D'ÁVILA", 0.25="R. FARME DE AMOEDO", 0.00="AV. DELFIM MOREIRA"
            vOff: isLeblon ? 0.0 : [0.75, 0.50, 0.25][i % 3],
            proto: tlPredios,
          },
          {
            s: c.sMax + 1.4,
            d: -19.45,
            yawOff: Math.PI,
            phase: (baseWavePhase + 0.04) % 1,
            vOff: isLeblon ? 0.0 : [0.75, 0.25, 0.50][i % 3],
            proto: tlPraia,
          },
        ];
        // Select 5 key intersections across Ipanema & Leblon to host 10 overhead green highway signs (5 pistaPredios + 5 pistaPraia = 10 total)
        const nCross = orlaGrid.crossStreets.length;
        const greenCrossIndices = new Set<number>();
        const targetGreenPairs = Math.min(5, nCross);
        for (let gk = 0; gk < targetGreenPairs; gk++) {
          greenCrossIndices.add(Math.min(nCross - 1, Math.floor(((gk + 0.5) * nCross) / targetGreenPairs)));
        }
        const greenSignDummy = new THREE.Object3D();
        for (let si = 0; si < sideConfigs.length; si++) {
          const sc = sideConfigs[si];
          sampleOrlaExtendedFrameInto(fB, sc.s);
          const yaw = headingYawFromFrame(fB) + sc.yawOff;
          const wx = fB.posX + fB.rightX * sc.d;
          const wz = fB.posZ + fB.rightZ * sc.d;
          this.dummy.position.set(wx, fB.posY + 0.16, wz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          const poleClone = sc.proto.poleProto.clone();
          poleClone.applyMatrix4(this.dummy.matrix);
          orlaStreetPoleParts.push(poleClone);

          streetSignMats.push(this.dummy.matrix.clone());
          streetSignVOffsets.push(sc.vOff);

          // S3-V4 Overhead Green Carioca Highway Sign (2.45 x 0.88 m at world y = posY + 5.45 m, facing -T, clear of signal heads & street signs)
          if (greenCrossIndices.has(i)) {
            if (si === 0) {
              // pistaPredios arm (z = +0.34 clears signal housing z <= 0.19 by 15 cm, y_local = 5.29 -> world posY + 5.45 m)
              greenSignDummy.position.set(-2.35, 5.29, 0.34);
            } else {
              // pistaPraia wide 5.6 m arm (x = -1.70 clears signal head at -3.45 by 33 cm, y_local = 5.29 -> world posY + 5.45 m)
              greenSignDummy.position.set(-1.70, 5.29, 0.0);
            }
            greenSignDummy.rotation.set(0, 0, 0);
            greenSignDummy.scale.set(2.45, 0.88, 1.0);
            greenSignDummy.updateMatrix();
            const gMat = this.dummy.matrix.clone().multiply(greenSignDummy.matrix);
            // Ipanema: "← LAGOA · COPACABANA ↑" (v ∈ [0.256, 0.494]); Leblon / approach: "LEBLON · SÃO CONRADO ↑" (v ∈ [0.006, 0.244])
            const useLeblonSign = isLeblon || i >= Math.floor(nCross * 0.45);
            iconicSignageEntries.push({
              mat: gMat,
              rect: useLeblonSign ? [0.504, 0.006, 0.492, 0.238] : [0.504, 0.256, 0.492, 0.238],
            });
          }

          // S3-V1: Emit all 3 traffic light lenses (Green=1.0, Yellow=2.0, Red=3.0) animated via aAnimTag (0 extra DCs)
          const gLens = tagGeomAnim(paintGeomSolidColor(sc.proto.lensGreenProto.clone(), 0x3cff7a), 1.0, sc.phase);
          gLens.applyMatrix4(this.dummy.matrix);
          orlaWarmGlowParts.push(gLens);

          const yLens = tagGeomAnim(paintGeomSolidColor(sc.proto.lensYellowProto.clone(), 0xffb81c), 2.0, sc.phase);
          yLens.applyMatrix4(this.dummy.matrix);
          orlaWarmGlowParts.push(yLens);

          const rLens = tagGeomAnim(paintGeomSolidColor(sc.proto.lensRedProto.clone(), 0xff3b2f), 3.0, sc.phase);
          rLens.applyMatrix4(this.dummy.matrix);
          orlaWarmGlowParts.push(rLens);
        }
        // Illuminate Orla intersection mouth continuously where central median pauses
        sampleOrlaExtendedFrameInto(fB, c.sCenter);
        registerWorldLight(fB.posX + fB.rightX * -3.0, fB.posZ + fB.rightZ * -3.0, 26.5, 0.62, 0);
        registerWorldLight(fB.posX + fB.rightX * -10.5, fB.posZ + fB.rightZ * -10.5, 26.5, 0.62, 0);
      }
      tlPredios.poleProto.dispose();
      tlPredios.lensGreenProto.dispose();
      tlPredios.lensYellowProto.dispose();
      tlPredios.lensRedProto.dispose();
      tlPraia.poleProto.dispose();
      tlPraia.lensGreenProto.dispose();
      tlPraia.lensYellowProto.dispose();
      tlPraia.lensRedProto.dispose();

      // S3-O.2/S3-V3/S3-V4.2 Official Prefeitura do Rio Street Signs (1K diffuse + 512x256 differential emissiveMap, 0 AgX washout!)
      if (streetSignMats.length > 0) {
        const { map: streetSignMap, emissiveMap: streetSignEm } = createOrlaStreetSignTextures(aniso);
        this.trackTex(streetSignMap);
        this.trackTex(streetSignEm);
        const streetSignGeom = this.trackGeo(createOrlaStreetSignGeomUint16());
        streetSignGeom.setAttribute(
          'aSignVOffset',
          new THREE.InstancedBufferAttribute(new Float32Array(streetSignVOffsets), 1)
        );
        const streetSignMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshLambertMaterial({
              map: streetSignMap,
              emissiveMap: streetSignEm,
              color: 0xffffff,
              emissive: 0x7aa8e8,
              emissiveIntensity: 0.22,
              side: THREE.FrontSide,
            }),
            'orla_street_signs',
            { lightGain: 0.34, reinhardK: 0.92 }
          )
        );
        const prevSignCompile = streetSignMat.onBeforeCompile;
        streetSignMat.customProgramCacheKey = () => 'rio_orla_street_signs_atlas_v3';
        streetSignMat.onBeforeCompile = (shader, renderer) => {
          prevSignCompile.call(streetSignMat, shader, renderer);
          shader.vertexShader = shader.vertexShader
            .replace('#include <uv_pars_vertex>', 'attribute float aSignVOffset;\n#include <uv_pars_vertex>')
            .replace(
              '#include <uv_vertex>',
              `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv.y += aSignVOffset;
#endif
#ifdef USE_EMISSIVEMAP
  vEmissiveMapUv.y += aSignVOffset;
#endif`
            );
        };
        const streetSignInst = new THREE.InstancedMesh(streetSignGeom, streetSignMat, streetSignMats.length);
        streetSignInst.name = 'rioOrlaStreetSigns';
        for (let i = 0; i < streetSignMats.length; i++) {
          streetSignInst.setMatrixAt(i, streetSignMats[i]);
        }
        streetSignInst.instanceMatrix.needsUpdate = true;
        streetSignInst.computeBoundingSphere();
        streetSignInst.frustumCulled = true;
        streetSignInst.updateMatrix();
        streetSignInst.matrixAutoUpdate = false;
        this.group.add(streetSignInst);
        this.orlaNearObjects.push(streetSignInst);
      }

      // S3-V4.2 Unified Carioca Iconic Signage Atlas (1K diffuse + 512x512 differential emissiveMap, +0 extra DCs!)
      // Renders 5 Official Postos 8–12 plaques + 12 Digital Clock MUPIs + 10 Overhead Green Highway Signs via vec4 aAtlasRect!
      if (iconicSignageEntries.length > 0) {
        const { map: iconicAtlasTex, emissiveMap: iconicEmissiveTex } = createOrlaIconicSignageTexture(aniso);
        this.trackTex(iconicAtlasTex);
        this.trackTex(iconicEmissiveTex);
        const iconicGeom = this.trackGeo(createOrlaIconicSignageGeomUint16());
        const rectArr = new Float32Array(iconicSignageEntries.length * 4);
        for (let i = 0; i < iconicSignageEntries.length; i++) {
          const r = iconicSignageEntries[i].rect;
          rectArr[i * 4] = r[0];
          rectArr[i * 4 + 1] = r[1];
          rectArr[i * 4 + 2] = r[2];
          rectArr[i * 4 + 3] = r[3];
        }
        iconicGeom.setAttribute('aAtlasRect', new THREE.InstancedBufferAttribute(rectArr, 4));

        const iconicMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshLambertMaterial({
              map: iconicAtlasTex,
              emissiveMap: iconicEmissiveTex,
              color: 0xffffff,
              emissive: 0xffffff,
              emissiveIntensity: 0.78,
              side: THREE.FrontSide,
            }),
            'orla_iconic_signage',
            { lightGain: 0.36, reinhardK: 0.88 }
          )
        );
        const prevIconicCompile = iconicMat.onBeforeCompile;
        iconicMat.customProgramCacheKey = () => 'rio_orla_iconic_signage_atlas_v1';
        iconicMat.onBeforeCompile = (shader, renderer) => {
          prevIconicCompile.call(iconicMat, shader, renderer);
          shader.vertexShader = shader.vertexShader
            .replace('#include <uv_pars_vertex>', 'attribute vec4 aAtlasRect;\n#include <uv_pars_vertex>')
            .replace(
              '#include <uv_vertex>',
              `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv = aAtlasRect.xy + vMapUv * aAtlasRect.zw;
#endif
#ifdef USE_EMISSIVEMAP
  vEmissiveMapUv = aAtlasRect.xy + vEmissiveMapUv * aAtlasRect.zw;
#endif`
            );
        };

        const iconicInst = new THREE.InstancedMesh(iconicGeom, iconicMat, iconicSignageEntries.length);
        iconicInst.name = 'rioOrlaIconicSignage';
        for (let i = 0; i < iconicSignageEntries.length; i++) {
          iconicInst.setMatrixAt(i, iconicSignageEntries[i].mat);
        }
        iconicInst.instanceMatrix.needsUpdate = true;
        iconicInst.computeBoundingSphere();
        iconicInst.frustumCulled = true;
        iconicInst.updateMatrix();
        iconicInst.matrixAutoUpdate = false;
        this.group.add(iconicInst);
        this.orlaNearObjects.push(iconicInst);
      }

      // 15f-2. S3-V3 Sunken Carioca Cast-Iron Manhole Covers (rioOrlaManholes, +1 DC InstancedMesh, 44 × 16 = 704 tris, Uint16Array)
      if (RIO_ORLA_MANHOLES.length > 0) {
        const {
          map: manholeMap,
          bumpMap: manholeBumpMap,
          roughnessMap: manholeRoughMap,
        } = createOrlaManholeTextures(aniso);
        this.trackTex(manholeMap);
        this.trackTex(manholeBumpMap);
        this.trackTex(manholeRoughMap);

        const manholeGeom = this.trackGeo(new THREE.CircleGeometry(0.54, 16));
        manholeGeom.rotateX(-Math.PI * 0.5); // normal = (0, +1, 0)

        const manholeMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshStandardMaterial({
              map: manholeMap,
              bumpMap: manholeBumpMap,
              bumpScale: 0.028,
              roughnessMap: manholeRoughMap,
              roughness: 1.0,
              metalness: 0.55,
              transparent: true,
              depthWrite: false,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -2,
              side: THREE.FrontSide,
            }),
            'orla_manholes',
            { lightGain: 0.72, carUniforms: rioLiveShaderUniforms }
          )
        );

        const manholeInst = new THREE.InstancedMesh(manholeGeom, manholeMat, RIO_ORLA_MANHOLES.length);
        manholeInst.name = 'rioOrlaManholes';
        manholeInst.renderOrder = 1;

        const mBasis = new THREE.Matrix4();
        const mRotY = new THREE.Matrix4();
        const mRight = new THREE.Vector3();
        const mUp = new THREE.Vector3();
        const mBack = new THREE.Vector3();

        for (let i = 0; i < RIO_ORLA_MANHOLES.length; i++) {
          const mh = RIO_ORLA_MANHOLES[i];
          sampleOrlaExtendedFrameInto(fB, mh.s);
          const wx = fB.posX + fB.rightX * mh.d;
          const wy = fB.posY + fB.rightY * mh.d + 0.009;
          const wz = fB.posZ + fB.rightZ * mh.d;

          mRight.set(fB.rightX, fB.rightY, fB.rightZ).normalize();
          mUp.set(fB.upX, fB.upY, fB.upZ).normalize();
          mBack.set(-fB.tangentX, -fB.tangentY, -fB.tangentZ).normalize();
          mBasis.makeBasis(mRight, mUp, mBack);
          mRotY.makeRotationY(hash01(mh.s * 3.17 + mh.d * 7.3) * Math.PI * 2);
          mBasis.multiply(mRotY);
          mBasis.setPosition(wx, wy, wz);
          manholeInst.setMatrixAt(i, mBasis);
        }
        manholeInst.instanceMatrix.needsUpdate = true;
        manholeInst.computeBoundingSphere();
        manholeInst.frustumCulled = true;
        manholeInst.updateMatrix();
        manholeInst.matrixAutoUpdate = false;
        this.group.add(manholeInst);
        this.orlaNearObjects.push(manholeInst);
      }

      // 15g. Vertical double-arm Rioluz median lampposts strictly at center d = -6.65 m (h = 7.8 m, arm y = 7.6 m ±1.55 m)
      const medPoleParts: THREE.BufferGeometry[] = [];
      const mShaft = new THREE.CylinderGeometry(0.06, 0.09, 7.80, 5, 1, true);
      mShaft.translate(0, 3.90, 0);
      const mArmL = new THREE.BoxGeometry(1.62, 0.08, 0.08);
      mArmL.translate(-0.81, 7.60, 0);
      const mArmR = new THREE.BoxGeometry(1.62, 0.08, 0.08);
      mArmR.translate(0.81, 7.60, 0);
      medPoleParts.push(
        paintGeomSolidColor(mShaft, 0x4b5563),
        paintGeomSolidColor(mArmL, 0x4b5563),
        paintGeomSolidColor(mArmR, 0x4b5563)
      );
      const medPoleProto = mergeSimpleGeometriesUint16(medPoleParts);

      const makeLuminaireBoxNoTop = (
        x0: number, x1: number,
        y0: number, y1: number,
        z0: number, z1: number,
        hex: number
      ): THREE.BufferGeometry => {
        const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
        g.rotateX(Math.PI * 0.5);
        g.translate((x0 + x1) * 0.5, y0, (z0 + z1) * 0.5);
        const sideFront = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
        sideFront.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, z1);
        const sideBack = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
        sideBack.rotateY(Math.PI);
        sideBack.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, z0);
        return paintGeomSolidColor(mergeSimpleGeometriesUint16([g, sideFront, sideBack]), hex);
      };

      const medBulbParts: THREE.BufferGeometry[] = [];
      medBulbParts.push(
        makeLuminaireBoxNoTop(-1.78, -1.32, 7.45, 7.56, -0.10, 0.10, RIO_SCENE_CONFIG.lighting.lampBulbHex),
        makeLuminaireBoxNoTop(1.32, 1.78, 7.45, 7.56, -0.10, 0.10, RIO_SCENE_CONFIG.lighting.lampBulbHex)
      );
      const medBulbProto = mergeSimpleGeometriesUint16(medBulbParts);

      const MEDIAN_CENTER_D = RIO_SCENE_CONFIG.orlaGrid.medianCenterD;
      const CONE_HEIGHT_M = 6.95; // y = 7.55 m luminaire head -> y = 0.60 m ground rim
      const coneTopPos = new THREE.Vector3();
      const coneBotPos = new THREE.Vector3();
      const coneAxisY = new THREE.Vector3();
      const coneAxisX = new THREE.Vector3();
      const coneAxisZ = new THREE.Vector3();
      const coneMat4 = new THREE.Matrix4();

      for (let li = 0; li < medianLampStationsS.length; li++) {
        const s = medianLampStationsS[li];
        sampleOrlaExtendedFrameInto(fB, s);
        const yaw = headingYawFromFrame(fB);
        const hF = Math.max(1e-9, Math.hypot(fB.tangentX, fB.tangentZ));
        const tx = fB.tangentX / hF;
        const tz = fB.tangentZ / hF;
        const rx = -tz;
        const rz = tx;
        const wx = fB.posX + fB.rightX * MEDIAN_CENTER_D;
        const wz = fB.posZ + fB.rightZ * MEDIAN_CENTER_D;
        this.dummy.position.set(wx, fB.posY + 0.14, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();

        const mpClone = medPoleProto.clone();
        mpClone.applyMatrix4(this.dummy.matrix);
        orlaStreetPoleParts.push(mpClone);

        const mbClone = medBulbProto.clone();
        mbClone.applyMatrix4(this.dummy.matrix);
        orlaWarmGlowParts.push(mbClone);

        // S2-A.13b 1:1 Luminaire-locked halos & Fresnel cones (exact matrix transform of medBulbProto center (±1.55, 7.505, 0) -> 0.000 m error!)
        for (const armDir of [-1, 1] as const) {
          haloPosTmp.set(armDir * RIO_SCENE_CONFIG.lighting.medianLampArmOffsetM, 7.505, 0).applyMatrix4(this.dummy.matrix);
          orlaBulbHalos.push({ pos: haloPosTmp.clone(), kind: 0 });
          registerWorldLight(haloPosTmp.x, haloPosTmp.z, 25.5, 0.72, 0);

          coneTopPos.copy(haloPosTmp);
          coneBotPos.set(haloPosTmp.x, fB.posY + 0.60, haloPosTmp.z);
          coneAxisX.set(rx, 0, rz);
          coneAxisZ.set(tx, 0, tz);
          coneAxisY.subVectors(coneTopPos, coneBotPos).divideScalar(CONE_HEIGHT_M);
          coneMat4.makeBasis(coneAxisX, coneAxisY, coneAxisZ);
          coneMat4.setPosition(coneTopPos);
          orlaLampConeMats.push(coneMat4.clone());
        }
      }
      // Guarantee seamless continuity across s = 0 start gantry (where median poles skip |s| < 10 m)
      sampleOrlaExtendedFrameInto(fB, 0.0);
      registerWorldLight(fB.posX + fB.rightX * -3.0, fB.posZ + fB.rightZ * -3.0, 26.0, 0.68, 0);
      registerWorldLight(fB.posX + fB.rightX * -10.5, fB.posZ + fB.rightZ * -10.5, 26.0, 0.68, 0);
      medPoleProto.dispose();
      medBulbProto.dispose();

      // S2-A.13b Warm-lit single-arm lampposts on ALL cross-streets (d = 16..232 m), Ave 2, 3rd Parallel / Lagoa marginal, Canal bridge/banks/molhes (+0 draw calls!)
      {
        const csShaft = new THREE.CylinderGeometry(0.055, 0.08, 7.2, 5, 1, true);
        csShaft.translate(0, 3.6, 0);
        const csArm = new THREE.BoxGeometry(0.08, 0.08, 1.45);
        csArm.translate(0, 7.15, 0.72);
        const csPoleProto = mergeSimpleGeometriesUint16([
          paintGeomSolidColor(csShaft, 0x4b5563),
          paintGeomSolidColor(csArm, 0x4b5563),
        ]);
        const csBulbProto = makeLuminaireBoxNoTop(-0.11, 0.11, 7.01, 7.11, 1.16, 1.60, RIO_SCENE_CONFIG.lighting.lampBulbHex);

        const emitSingleArmPole = (
          wx: number, wy: number, wz: number, yaw: number,
          haloKind: 0 | 2, lightRadius: number, lightIntensity: number, lightType: 0 | 2
        ) => {
          this.dummy.position.set(wx, wy, wz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();

          const pClone = csPoleProto.clone();
          pClone.applyMatrix4(this.dummy.matrix);
          orlaStreetPoleParts.push(pClone);

          const bClone = csBulbProto.clone();
          bClone.applyMatrix4(this.dummy.matrix);
          orlaWarmGlowParts.push(bClone);

          haloPosTmp.set(0, 7.06, 1.38).applyMatrix4(this.dummy.matrix);
          orlaBulbHalos.push({ pos: haloPosTmp.clone(), kind: haloKind });
          registerWorldLight(haloPosTmp.x, haloPosTmp.z, lightRadius, lightIntensity, lightType);
        };

        // 1. Full cross-street lighting strictly on sidewalks (d = 16..232 m up to Lagoa marginal)
        const crossStreetPoleD: readonly number[] = [16.0, 42.0, 68.0, 94.0, 134.0, 160.0, 186.0, 212.0, 232.0];
        for (let ci = 0; ci < orlaGrid.crossStreets.length; ci++) {
          const c = orlaGrid.crossStreets[ci];
          sampleOrlaExtendedFrameInto(fB, c.sCenter);
          const csYawBase = headingYawFromFrame(fB);
          for (let di = 0; di < crossStreetPoleD.length; di++) {
            const dP = crossStreetPoleD[di];
            const useLeftSide = (di + ci) % 2 === 0;
            const sP = useLeftSide ? c.sMin - 1.55 : c.sMax + 1.55;
            const csYaw = csYawBase + (useLeftSide ? Math.PI : 0);
            sampleOrlaExtendedFrameInto(fB, sP);
            emitSingleArmPole(
              fB.posX + fB.rightX * dP,
              fB.posY + 0.15,
              fB.posZ + fB.rightZ * dP,
              csYaw,
              0,
              25.5,
              0.70,
              0
            );
          }

          // Secret Rush street warm entrance lamppost strictly on sidewalk curb (replaces floating mid-air orb!)
          if (c.isSecretRushGap) {
            sampleOrlaExtendedFrameInto(fB, c.sMin - 1.55);
            emitSingleArmPole(
              fB.posX + fB.rightX * 12.2,
              fB.posY + 0.15,
              fB.posZ + fB.rightZ * 12.2,
              csYawBase + Math.PI,
              2,
              26.0,
              0.76,
              2
            );
          }
        }

        // 2. Parallel Ave 2 (Visconde de Pirajá / Ataulfo de Paiva) alternating lampposts along 100% of blocks
        for (let bi = 0; bi < orlaGrid.blocks.length; bi++) {
          const blk = orlaGrid.blocks[bi];
          const p0 = blk.sStart + 10.0;
          const p1 = blk.sEnd - 10.0;
          if (p1 - p0 < 6.0) continue;
          const pCount = Math.max(2, Math.min(4, Math.floor((p1 - p0) / RIO_SCENE_CONFIG.lighting.ave2PoleSpacingM) + 1));
          const pStep = pCount > 1 ? (p1 - p0) / (pCount - 1) : 0;
          for (let pk = 0; pk < pCount; pk++) {
            const sPole = pCount > 1 ? p0 + pk * pStep : 0.5 * (p0 + p1);
            sampleOrlaExtendedFrameInto(fB, sPole);
            const baseYaw = headingYawFromFrame(fB);
            const av2Pole = (bi + pk) % 2 === 0
              ? { d: RIO_SCENE_CONFIG.orlaGrid.ave2PoleSouthD, yawOff: Math.PI * 0.5 }
              : { d: RIO_SCENE_CONFIG.orlaGrid.ave2PoleNorthD, yawOff: -Math.PI * 0.5 };
            emitSingleArmPole(
              fB.posX + fB.rightX * av2Pole.d,
              fB.posY + 0.14,
              fB.posZ + fB.rightZ * av2Pole.d,
              baseYaw + av2Pole.yawOff,
              0,
              25.5,
              0.72,
              0
            );
          }
        }

        // 3. 3rd Parallel / Lagoa Marginal (Av. Epitácio Pessoa / Borges de Medeiros south margin d = 233.5 m)
        for (let sLag = ORLA_ROAD_EAST_MIN_S + 22.0; sLag <= sOrlaEnd - ORLA_URBAN_MAX_S_OFFSET - 18.0; sLag += 44.0) {
          if (Math.abs(sLag - sCanal) < 28.0) continue;
          sampleOrlaExtendedFrameInto(fB, sLag);
          emitSingleArmPole(
            fB.posX + fB.rightX * 233.5,
            fB.posY + 0.14,
            fB.posZ + fB.rightZ * 233.5,
            headingYawFromFrame(fB) - Math.PI * 0.5,
            0,
            28.0,
            0.70,
            0
          );
        }

        // 4. Canal do Jardim de Alah Bridge + Both Park Banks (Av. Epitácio Pessoa & Av. Borges de Medeiros) + Both Beach Molhes
        for (const bankSign of [-1, 1] as const) {
          // Bridge parapets (d = -19.5 m seaward & d = +5.5 m landward)
          for (const dBridge of [-19.5, 5.5] as const) {
            sampleOrlaExtendedFrameInto(fB, sCanal + bankSign * 12.6);
            emitSingleArmPole(
              fB.posX + fB.rightX * dBridge,
              fB.posY + 0.24,
              fB.posZ + fB.rightZ * dBridge,
              headingYawFromFrame(fB) + (bankSign < 0 ? Math.PI : 0),
              0,
              26.0,
              0.74,
              0
            );
          }
          // Both Canal park banks from Orla inland to Lagoa mouth (d = 24..248 m)
          for (let dBank = 24.0; dBank <= 248.0; dBank += 32.0) {
            sampleOrlaExtendedFrameInto(fB, sCanal + bankSign * 19.2);
            emitSingleArmPole(
              fB.posX + fB.rightX * dBank,
              fB.posY + 0.16,
              fB.posZ + fB.rightZ * dBank,
              headingYawFromFrame(fB) + (bankSign < 0 ? Math.PI : 0),
              0,
              27.5,
              0.68,
              0
            );
          }
          // Sculpted stone/concrete beach molhes projecting seaward (d = -34 m & -52 m)
          for (const dMolhe of [-34.0, -52.0] as const) {
            sampleOrlaExtendedFrameInto(fB, sCanal + bankSign * (ORLA_CANAL_WATER_HALF_W + 1.8));
            emitSingleArmPole(
              fB.posX + fB.rightX * dMolhe,
              OCEAN_Y + 2.32,
              fB.posZ + fB.rightZ * dMolhe,
              headingYawFromFrame(fB) + (bankSign < 0 ? Math.PI : 0),
              0,
              24.0,
              0.64,
              0
            );
          }
        }

        // S2-A.12 18 Real Beach Floodlight Towers (y = 11.5 m, every ~108 m along outer promenade edge d = -25.4 m, skipping Canal)
        // Merged directly into existing rioOrlaStreetPoles + rioOrlaWarmEmissiveFixtures + rioOrlaLampHalos (+0 draw calls!)
        {
          const floodMastShaft = new THREE.CylinderGeometry(0.08, 0.14, 11.5, 5, 1, true);
          floodMastShaft.translate(0, 5.75, 0);
          const floodMastCollar = new THREE.CylinderGeometry(0.22, 0.26, 0.55, 6);
          floodMastCollar.translate(0, 0.28, 0);
          const floodCrossBar = new THREE.BoxGeometry(0.14, 0.14, 1.65);
          floodCrossBar.translate(-0.18, 11.45, 0);
          const floodHoodL = new THREE.BoxGeometry(0.36, 0.28, 0.54);
          floodHoodL.rotateZ(-0.42);
          floodHoodL.translate(-0.34, 11.48, -0.52);
          const floodHoodR = new THREE.BoxGeometry(0.36, 0.28, 0.54);
          floodHoodR.rotateZ(-0.42);
          floodHoodR.translate(-0.34, 11.48, 0.52);
          const floodMastProto = mergeSimpleGeometriesUint16([
            paintGeomSolidColor(floodMastShaft, 0x56606e),
            paintGeomSolidColor(floodMastCollar, 0x727a84),
            paintGeomSolidColor(floodCrossBar, 0x4b5563),
            paintGeomSolidColor(floodHoodL, 0x222832),
            paintGeomSolidColor(floodHoodR, 0x222832),
          ]);

          const floodLensL = new THREE.BoxGeometry(0.10, 0.22, 0.44);
          floodLensL.rotateZ(-0.42);
          floodLensL.translate(-0.50, 11.40, -0.52);
          const floodLensR = new THREE.BoxGeometry(0.10, 0.22, 0.44);
          floodLensR.rotateZ(-0.42);
          floodLensR.translate(-0.50, 11.40, 0.52);
          const floodGlowProto = mergeSimpleGeometriesUint16([
            paintGeomSolidColor(floodLensL, RIO_LIGHT_CONFIG.floodlightColorHex),
            paintGeomSolidColor(floodLensR, RIO_LIGHT_CONFIG.floodlightColorHex),
          ]);

          // S3-V8B Bloco B: Volumetric Fresnel Beach Floodlight Cones (4300K LED mist, 1 InstancedMesh, 36 poles, Uint16Array)
          const beachConeGeom = this.trackGeo(new THREE.ConeGeometry(6.0, 14.5, 16, 1, true));
          beachConeGeom.translate(0, -7.25, 0);
          beachConeGeom.rotateZ(-0.56); // ~32 deg seaward tilt pointing from luminaire into dTarget ~18-22 m beach sand pool
          beachConeGeom.translate(-0.48, 11.40, 0.0); // Apex anchored strictly between floodLensL & floodLensR at head y = posY + 11.48 m
          const beachConeMat = this.trackMat(
            new THREE.ShaderMaterial({
              transparent: true,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              side: THREE.FrontSide,
              toneMapped: false,
              vertexShader: `
                varying vec2 vUv;
                varying highp vec3 vWorldPos;
                varying mediump vec3 vNormalW;
                void main() {
                  vUv = uv;
                  highp vec4 localPos = vec4(position, 1.0);
                  mediump vec3 localNormal = normal;
                  #ifdef USE_INSTANCING
                    localPos = instanceMatrix * localPos;
                    localNormal = mat3(instanceMatrix) * localNormal;
                  #endif
                  highp vec4 worldPos = modelMatrix * localPos;
                  vWorldPos = worldPos.xyz;
                  vNormalW = normalize(mat3(modelMatrix) * localNormal);
                  gl_Position = projectionMatrix * viewMatrix * worldPos;
                }
              `,
              fragmentShader: `
                varying vec2 vUv;
                varying highp vec3 vWorldPos;
                varying mediump vec3 vNormalW;
                void main() {
                  mediump float fres = pow(abs(dot(normalize(vNormalW), normalize(vec3(cameraPosition - vWorldPos)))), 2.1);
                  mediump float vFade = pow(clamp(vUv.y, 0.0, 1.0), 1.65) * smoothstep(0.0, 0.18, vUv.y);
                  mediump float camFade = smoothstep(3.5, 14.0, float(length(cameraPosition - vWorldPos)));
                  gl_FragColor = vec4(vec3(1.00, 0.94, 0.82) * fres * vFade * camFade * 0.19, 1.0);
                }
              `,
            })
          );
          const beachFloodCones = new THREE.InstancedMesh(beachConeGeom, beachConeMat, orlaFloodTowerStationsS.length);
          beachFloodCones.name = 'rioOrlaBeachFloodCones';
          beachFloodCones.renderOrder = 3;

          for (let fi = 0; fi < orlaFloodTowerStationsS.length; fi++) {
            const sFlood = orlaFloodTowerStationsS[fi];
            sampleOrlaExtendedFrameInto(fB, sFlood);
            const wx = fB.posX + fB.rightX * -25.4;
            const wz = fB.posZ + fB.rightZ * -25.4;
            this.dummy.position.set(wx, fB.posY + 0.08, wz);
            this.dummy.rotation.set(0, headingYawFromFrame(fB), 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            beachFloodCones.setMatrixAt(fi, this.dummy.matrix);

            const fmClone = floodMastProto.clone();
            fmClone.applyMatrix4(this.dummy.matrix);
            orlaStreetPoleParts.push(fmClone);

            const fgClone = floodGlowProto.clone();
            fgClone.applyMatrix4(this.dummy.matrix);
            orlaWarmGlowParts.push(fgClone);

            haloPosTmp.set(-0.52, 11.40, -0.52).applyMatrix4(this.dummy.matrix);
            orlaBulbHalos.push({ pos: haloPosTmp.clone(), kind: 1 });
            haloPosTmp.set(-0.52, 11.40, 0.52).applyMatrix4(this.dummy.matrix);
            orlaBulbHalos.push({ pos: haloPosTmp.clone(), kind: 1 });

            // S3-V7 Bloco B2: Overlapping warm-white beach floodlight pools reaching inner & mid sand (d = -39.4 m & -52.5 m, baked into uWorldLightMap, +0 DC!)
            const poolX = fB.posX + fB.rightX * -39.4;
            const poolZ = fB.posZ + fB.rightZ * -39.4;
            registerWorldLight(poolX, poolZ, 46.0, 0.38, 1);
            registerWorldLight(fB.posX + fB.rightX * -52.5, fB.posZ + fB.rightZ * -52.5, 38.0, 0.24, 1);
          }

          beachFloodCones.instanceMatrix.needsUpdate = true;
          beachFloodCones.computeBoundingSphere();
          beachFloodCones.frustumCulled = true;
          this.group.add(beachFloodCones);
          this.orlaNearObjects.push(beachFloodCones);

          floodMastProto.dispose();
          floodGlowProto.dispose();
        }

        // S3-O.1 10 Stainless-Steel Beach Showers (Chuveirões) at promenade/sand edge (d = -26.05 m, base -0.35 m buried, 0 extra draw calls!)
        {
          const shShaft = new THREE.CylinderGeometry(0.032, 0.038, 2.70, 5, 1, true);
          shShaft.translate(0, 1.00, 0); // -0.35 .. +2.35 m
          const shArm1 = new THREE.BoxGeometry(0.28, 0.055, 0.055);
          shArm1.rotateZ(0.24);
          shArm1.translate(-0.14, 2.38, 0);
          const shArm2 = new THREE.BoxGeometry(0.22, 0.055, 0.055);
          shArm2.rotateZ(-0.36);
          shArm2.translate(-0.34, 2.37, 0);
          const shHead = new THREE.CylinderGeometry(0.03, 0.095, 0.09, 6);
          shHead.translate(-0.44, 2.28, 0);
          const shTap = new THREE.BoxGeometry(0.14, 0.04, 0.04);
          shTap.translate(-0.07, 1.15, 0);
          const showerProto = mergeSimpleGeometriesUint16([
            paintGeomSolidColor(shShaft, 0x8c96a4),
            paintGeomSolidColor(shArm1, 0x8c96a4),
            paintGeomSolidColor(shArm2, 0x8c96a4),
            paintGeomSolidColor(shHead, 0xb8c2cf),
            paintGeomSolidColor(shTap, 0x747e8c),
          ]);

          const showerStationsS: readonly number[] = [
            92, 265, 455, 675, 768, 995, 1135, 1300, 1525, 1735,
          ];
          for (let shi = 0; shi < showerStationsS.length; shi++) {
            const sSh = showerStationsS[shi];
            if (sSh >= 800.0 && sSh <= 880.0) continue;
            let shConflict = false;
            for (let k = 0; k < orlaKioskStationsS.length; k++) {
              if (Math.abs(sSh - orlaKioskStationsS[k]) < 10.0) { shConflict = true; break; }
            }
            if (!shConflict) {
              for (let p = 0; p < orlaPostoStationsS.length; p++) {
                if (Math.abs(sSh - orlaPostoStationsS[p]) < 6.5) { shConflict = true; break; }
              }
            }
            if (!shConflict) {
              for (let f = 0; f < orlaFloodTowerStationsS.length; f++) {
                if (Math.abs(sSh - orlaFloodTowerStationsS[f]) < 4.5) { shConflict = true; break; }
              }
            }
            if (shConflict) continue;
            sampleOrlaExtendedFrameInto(fB, sSh);
            const wx = fB.posX + fB.rightX * -26.05;
            const wz = fB.posZ + fB.rightZ * -26.05;
            this.dummy.position.set(wx, sampleOrlaSandY(fB.posY, -26.05), wz);
            this.dummy.rotation.set(0, headingYawFromFrame(fB), 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            const shClone = showerProto.clone();
            shClone.applyMatrix4(this.dummy.matrix);
            orlaStreetPoleParts.push(shClone);
          }
          showerProto.dispose();
        }

        // S2-A.11c Compact street-name signs / corner totems at Parallel Ave 2 cross-street corners
        {
          const totPost = new THREE.BoxGeometry(0.14, 2.75, 0.14);
          totPost.translate(0, 1.375, 0);
          const totCap = new THREE.BoxGeometry(0.42, 0.42, 0.16);
          totCap.translate(0, 2.65, 0);
          const totSignProto = mergeSimpleGeometriesUint16([
            paintGeomSolidColor(totPost, 0x2d333c),
            paintGeomSolidColor(totCap, 0x173f7a),
          ]);
          const totPlate = new THREE.BoxGeometry(0.36, 0.56, 0.18);
          totPlate.translate(0, 2.10, 0);
          const totGlowProto = paintGeomSolidColor(totPlate, 0xd8cdb8);

          for (let ci = 0; ci < orlaGrid.crossStreets.length; ci++) {
            const c = orlaGrid.crossStreets[ci];
            if (Math.abs(c.sCenter - sCanal) < 36.0) continue;
            for (const cPos of [
              { s: c.sMin - 1.4, d: 106.35 },
              { s: c.sMax + 1.4, d: 121.65 },
            ] as const) {
              sampleOrlaExtendedFrameInto(fB, cPos.s);
              this.dummy.position.set(
                fB.posX + fB.rightX * cPos.d,
                fB.posY + 0.14,
                fB.posZ + fB.rightZ * cPos.d
              );
              this.dummy.rotation.set(0, headingYawFromFrame(fB), 0);
              this.dummy.scale.set(1, 1, 1);
              this.dummy.updateMatrix();

              const tpClone = totSignProto.clone();
              tpClone.applyMatrix4(this.dummy.matrix);
              orlaStreetPoleParts.push(tpClone);

              const tgClone = totGlowProto.clone();
              tgClone.applyMatrix4(this.dummy.matrix);
              orlaWarmGlowParts.push(tgClone);
            }
          }
          totSignProto.dispose();
          totGlowProto.dispose();
        }

        csPoleProto.dispose();
        csBulbProto.dispose();
      }

      if (orlaStreetPoleParts.length > 0) {
        const streetPoleMat = this.trackMat(
          applyGlobalSurfaceLightShader(
            new THREE.MeshLambertMaterial({
              color: 0xffffff,
              vertexColors: true,
              emissive: 0x161c26,
              emissiveIntensity: 0.18,
              side: THREE.FrontSide,
            }),
            'orla_street_poles',
            { lightGain: 0.85 }
          )
        );
        const spMesh = new THREE.Mesh(
          this.trackGeo(mergeSimpleGeometriesUint16(orlaStreetPoleParts)),
          streetPoleMat
        );
        spMesh.name = 'rioOrlaStreetPoles';
        spMesh.frustumCulled = true;
        this.group.add(spMesh);
        this.orlaNearObjects.push(spMesh);
      }

      if (orlaWarmGlowParts.length > 0) {
        const orlaEmissiveMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            vertexColors: true,
            fog: true,
            side: THREE.FrontSide,
          })
        );
        orlaEmissiveMat.customProgramCacheKey = () => 'rio_orla_warm_emissive_anim_v1';
        orlaEmissiveMat.onBeforeCompile = (shader) => {
          shader.uniforms.uTime = rioGlobalLightUniforms.uTime;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
              attribute vec2 aAnimTag;
              varying vec2 vAnimTag;`
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              vAnimTag = aAnimTag;`
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
              uniform highp float uTime;
              varying vec2 vAnimTag;`
            )
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
              {
                float aType = vAnimTag.x;
                float aPhase = vAnimTag.y;
                float gain = 1.0;
                if (aType > 0.5) {
                  if (aType < 3.5) {
                    float cyc = fract(float(uTime) / 14.0 + aPhase);
                    if (aType < 1.5) {
                      gain = cyc < 0.46 ? 1.28 : 0.10;
                    } else if (aType < 2.5) {
                      gain = (cyc >= 0.46 && cyc < 0.56) ? 1.32 : 0.08;
                    } else {
                      gain = cyc >= 0.56 ? 1.28 : 0.10;
                    }
                  } else {
                    float pulse = smoothstep(0.35, 0.65, sin(float(uTime) * 8.8 + aPhase * 6.2831853));
                    gain = 0.18 + 1.22 * pulse;
                  }
                }
                diffuseColor.rgb *= gain;
              }`
            );
        };
        const wgMesh = new THREE.Mesh(
          this.trackGeo(mergeSimpleGeometriesUint16(orlaWarmGlowParts)),
          orlaEmissiveMat
        );
        wgMesh.name = 'rioOrlaWarmEmissiveFixtures';
        wgMesh.frustumCulled = true;
        this.group.add(wgMesh);
        this.orlaNearObjects.push(wgMesh);
      }

      // S2-A.13d HOISTED ZONA SUL MOUNTAIN RANGE HEIGHTFIELD (built BEFORE Lagoa opposite shore so EVERY building & halo queries REAL mountain height -> 0 collisions!)
      const colsS = 72;
      const rowsD = 28;
      const vCount = colsS * rowsD; // 2,016 verts (< 65,535 -> Uint16Array!)
      const mPos = new Float32Array(vCount * 3);
      const mCol = new Float32Array(vCount * 3);
      const mIdx = new Uint16Array((colsS - 1) * (rowsD - 1) * 6);

      const sRangeMin = -650.0;
      const sRangeMax = sOrlaEnd + 180.0; // ≈ 2344.7 m
      const dRangeMin = 550.0;
      const dRangeMax = 2450.0;
      const sRef = 750.0;

      const fRef = createRioSplineFrame();
      sampleOrlaExtendedFrameInto(fRef, sRef);
      const hR = Math.max(1e-9, Math.hypot(fRef.tangentX, fRef.tangentZ));
      const txR = fRef.tangentX / hR;
      const tzR = fRef.tangentZ / hR;
      const rxR = -tzR;
      const rzR = txR;

      const rangeToWorldXZ = (sVal: number, dVal: number): [number, number] => {
        const ds = sVal - sRef;
        return [
          fRef.posX + txR * ds + rxR * dVal,
          fRef.posZ + tzR * ds + rzR * dVal,
        ];
      };

      const evalRangeFbm3 = (wx: number, wz: number): number => {
        const x1 = wx * 0.0022 + wz * 0.0011;
        const z1 = -wx * 0.0011 + wz * 0.0022;
        const o1 = Math.sin(x1 + 0.7) * Math.cos(z1 - 0.4);
        const x2 = wx * 0.0049 - wz * 0.0031;
        const z2 = wx * 0.0031 + wz * 0.0049;
        const o2 = Math.sin(x2 - 1.3) * Math.cos(z2 + 0.9);
        const x3 = wx * 0.0108 + wz * 0.0067;
        const z3 = -wx * 0.0067 + wz * 0.0108;
        const o3 = Math.sin(x3 + 2.1) * Math.cos(z3 - 1.7);
        return o1 * 0.54 + o2 * 0.30 + o3 * 0.16;
      };

      const gRidge = (
        sVal: number, dVal: number,
        sc: number, dc: number,
        sigS: number, sigD: number,
        rotRad: number,
        amp: number,
        sharpness = 1.0
      ): number => {
        const cs = Math.cos(rotRad);
        const sn = Math.sin(rotRad);
        const ds = sVal - sc;
        const dd = dVal - dc;
        const uLoc = (ds * cs - dd * sn) / sigS;
        const vLoc = (ds * sn + dd * cs) / sigD;
        const r2 = uLoc * uLoc + vLoc * vLoc;
        return amp * Math.exp(-0.5 * Math.pow(r2, sharpness));
      };

      // S3-V4 Corcovado aligned to Canal do Jardim de Alah sightline (s = 1039.07, +R ≈ (-0.189, 0, -0.982))
      const CORCOVADO_S = 1022.0;
      const CORCOVADO_D = 1690.0;

      const evalZonaSulMountainY = (sVal: number, dVal: number, u: number, v: number): number => {
        if (u <= 0.001 || u >= 0.999 || v <= 0.001 || v >= 0.999) {
          return OCEAN_Y - 20.0;
        }
        const [wx, wz] = rangeToWorldXZ(sVal, dVal);
        const fbm = evalRangeFbm3(wx, wz);

        const hCantagaloMain = gRidge(sVal, dVal, -150, 880, 210, 175, 0.22, 198.0, 0.95);
        const hCantagaloWest = gRidge(sVal, dVal, 115, 1020, 170, 160, -0.18, 178.0, 0.95);
        const hCantagaloEast = gRidge(sVal, dVal, -390, 810, 190, 185, 0.12, 162.0, 0.92);
        const hCantagaloChain = Math.max(hCantagaloMain, hCantagaloWest, hCantagaloEast)
          + 0.16 * Math.min(hCantagaloMain, hCantagaloWest);

        const hDonaMarta = gRidge(sVal, dVal, 290, 1710, 320, 250, 0.18, 315.0, 0.92);
        const hTijucaCenter = gRidge(sVal, dVal, 840, 1880, 460, 285, -0.08, 355.0, 0.90);
        const hSumare = gRidge(sVal, dVal, 1360, 1950, 390, 265, 0.15, 405.0, 0.92);
        const hTijucaWest = gRidge(sVal, dVal, 1810, 1860, 340, 275, -0.22, 365.0, 0.92);
        const hBackSpine = gRidge(sVal, dVal, 960, 2210, 880, 240, 0.04, 340.0, 0.95);
        const hEastFlank = gRidge(sVal, dVal, -240, 1660, 360, 280, -0.14, 285.0, 0.95);
        const hGaveaFoothills = gRidge(sVal, dVal, 2110, 1180, 240, 420, -0.24, 218.0, 0.92);

        const hTijucaChain = Math.max(
          hDonaMarta,
          hTijucaCenter,
          hSumare,
          hTijucaWest,
          hBackSpine,
          hEastFlank,
          hGaveaFoothills
        ) + 0.12 * Math.min(hTijucaCenter, hSumare);

        const hCorcovadoPeak = gRidge(sVal, dVal, CORCOVADO_S, CORCOVADO_D, 150, 134, -0.08, 358.0, 1.08);

        let rawH = Math.max(hCantagaloChain, hTijucaChain) + hCorcovadoPeak;
        const distCorc = Math.hypot((sVal - CORCOVADO_S) / 140, (dVal - CORCOVADO_D) / 140);
        const fbmScale = lerp(0.03, 0.18, smoothstep(0.0, 1.4, distCorc));
        rawH *= 1.0 + fbm * fbmScale;

        // S3-V4 Smooth Canal -> Corcovado sightline saddle on Sumaré front ridge (s ∈ [940, 1130], d ∈ [1120, 1540] <= 290 m)
        const saddleS = smoothstep(900.0, 950.0, sVal) * (1.0 - smoothstep(1120.0, 1170.0, sVal));
        const saddleD = smoothstep(1080.0, 1130.0, dVal) * (1.0 - smoothstep(1520.0, 1565.0, dVal));
        const saddleMask = saddleS * saddleD;
        if (saddleMask > 0.001 && rawH > 282.0) {
          rawH = lerp(rawH, 282.0, saddleMask);
        }

        const lagoaMaskS = smoothstep(-280.0, -80.0, sVal) * (1.0 - smoothstep(1960.0, 2180.0, sVal));
        const lagoaMaskD = 1.0 - smoothstep(1545.0, 1665.0, dVal);
        const lagoaCut = lagoaMaskS * lagoaMaskD;

        const envS = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.92, 1.0, u));
        const envD = smoothstep(0.0, 0.07, v) * (1.0 - smoothstep(0.90, 1.0, v));
        const perimEnv = envS * envD * (1.0 - lagoaCut);

        return lerp(OCEAN_Y - 20.0, OCEAN_Y + rawH, smoothstep(0.0, 0.22, perimEnv))
          + rawH * (perimEnv - smoothstep(0.0, 0.22, perimEnv)) * 0.45;
      };

      let corcovadoBestY = -Infinity;
      let corcovadoWx = 0;
      let corcovadoWz = 0;

      for (let iv = 0; iv < rowsD; iv++) {
        const v = iv / (rowsD - 1);
        const dVal = dRangeMin + v * (dRangeMax - dRangeMin);
        for (let iu = 0; iu < colsS; iu++) {
          const u = iu / (colsS - 1);
          const sVal = sRangeMin + u * (sRangeMax - sRangeMin);
          const [wx, wz] = rangeToWorldXZ(sVal, dVal);
          const wy = evalZonaSulMountainY(sVal, dVal, u, v);

          const p3 = (iv * colsS + iu) * 3;
          mPos[p3] = wx;
          mPos[p3 + 1] = wy;
          mPos[p3 + 2] = wz;

          if (Math.abs(sVal - CORCOVADO_S) < 110 && Math.abs(dVal - CORCOVADO_D) < 110 && wy > corcovadoBestY) {
            corcovadoBestY = wy;
            corcovadoWx = wx;
            corcovadoWz = wz;
          }
        }
      }

      // Exact conservative mountain elevation query at ANY world (wx, wz) against BOTH mPos triangle grid & coastal domes!
      const sampleMountainElevationAtXZ = (wx: number, wz: number): number => {
        let maxY = OCEAN_Y - 20.0;
        const dx = wx - fRef.posX;
        const dz = wz - fRef.posZ;
        const sVal = sRef + dx * txR + dz * tzR;
        const dVal = dx * rxR + dz * rzR;
        const u = (sVal - sRangeMin) / (sRangeMax - sRangeMin);
        const v = (dVal - dRangeMin) / (dRangeMax - dRangeMin);
        if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0) {
          const contY = evalZonaSulMountainY(sVal, dVal, u, v);
          if (contY > maxY) maxY = contY;
          // Conservative max over the enclosing triangle cell vertices (guarantees 0 facet-piercing!)
          const fu = u * (colsS - 1);
          const fv = v * (rowsD - 1);
          const iu0 = Math.max(0, Math.min(colsS - 2, Math.floor(fu)));
          const iv0 = Math.max(0, Math.min(rowsD - 2, Math.floor(fv)));
          for (let dv = 0; dv <= 1; dv++) {
            for (let du = 0; du <= 1; du++) {
              const vy = mPos[((iv0 + dv) * colsS + (iu0 + du)) * 3 + 1];
              if (vy > maxY) maxY = vy;
            }
          }
        }
        // Also guard against Dois Irmãos / Penhasco / North Ridge footprints in rioCoastMountainsAndGavea
        const coastDomes: readonly [number, number, number, number, number][] = [
          [1160, -885, 360, 305, 445],
          [1430, -935, 280, 240, 365],
          [1690, -1045, 235, 205, 178],
        ];
        for (let di = 0; di < coastDomes.length; di++) {
          const [cx, cz, rx, rz, topY] = coastDomes[di];
          const nx = (wx - cx) / rx;
          const nz = (wz - cz) / rz;
          const r2 = nx * nx + nz * nz;
          if (r2 < 1.0) {
            const domeY = (OCEAN_Y - 20.0) + (topY - (OCEAN_Y - 20.0)) * Math.sqrt(1.0 - r2);
            if (domeY > maxY) maxY = domeY;
          }
        }
        if (wz < -2560.0) {
          maxY = Math.max(maxY, 120.0);
        }
        return maxY;
      };

      // S2-A.13d CONTINENTAL LAGOA OPPOSITE SHORE + STEPPED URBAN ROWS (0 HILL COLLISIONS, 1 unified HLOD mesh!)
      // - Fuses continuous dark continental shore apron (#10171f, width 46-68 m, yAgua-3.5 -> yAgua+2.5 m) underneath buildings
      // - STRICT anti-piercing rule: EVERY building footprint (center + 4 corners) & EVERY halo MUST satisfy mountainY <= yAgua + 5.0 m!
      // - 2-3 stepped rows with gaps (9-24 m tall), dark facades #101722, 18-24% windows at <= 0.30 emissive, Height Fog up to 0.70!
      {
        const yAgua = OCEAN_Y + 0.28; // -1.07 m (exact rioLagoaECanalWater height)
        const MAX_ALLOWED_HILL_Y = yAgua + 5.0; // +3.93 m STRICT ceiling
        const lagoaSMin = -210.0;
        const lagoaSMax = sOrlaEnd - 60.0;
        const lagoaSCenter = 0.5 * (lagoaSMin + lagoaSMax);
        const fLagRef = createRioSplineFrame();
        sampleOrlaExtendedFrameInto(fLagRef, lagoaSCenter);
        const lagYaw = headingYawFromFrame(fLagRef);
        const hLag = Math.max(1e-9, Math.hypot(fLagRef.tangentX, fLagRef.tangentZ));
        const lTx = fLagRef.tangentX / hLag;
        const lTz = fLagRef.tangentZ / hLag;
        const lRx = -lTz;
        const lRz = lTx;

        const evalNorthShoreD = (u: number): number =>
          1390.0
          + Math.sin(u * Math.PI) * 110.0
          + Math.sin(u * Math.PI * 3.0 + 0.5) * 45.0
          - Math.pow(Math.max(0, (0.24 - u) / 0.24), 2) * 160.0
          - Math.pow(Math.max(0, (u - 0.80) / 0.20), 2) * 140.0;

        const hlodParts: THREE.BufferGeometry[] = [];
        const yBaseBuried = yAgua - 3.6;
        // Dark nocturnal urban facades (#101722 family)
        const shorePalette = [0x101722, 0x131b26, 0x0e151f, 0x151e2a, 0x111924, 0x141b25];

        const isFootprintClearOfMountains = (
          wx: number, wz: number, wS: number, wD: number, yaw: number
        ): boolean => {
          if (sampleMountainElevationAtXZ(wx, wz) > MAX_ALLOWED_HILL_Y) return false;
          const cs = Math.cos(yaw);
          const sn = Math.sin(yaw);
          const hx = wD * 0.56;
          const hz = wS * 0.56;
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              const cx = wx + (sx * hx * cs + sz * hz * sn);
              const cz = wz + (-sx * hx * sn + sz * hz * cs);
              if (sampleMountainElevationAtXZ(cx, cz) > MAX_ALLOWED_HILL_Y) return false;
            }
          }
          return true;
        };

        const pushSkylineBldgIfClear = (
          wx: number, wz: number,
          wS: number, wD: number, hAboveGround: number,
          yaw: number, colorHex: number
        ): boolean => {
          if (!isFootprintClearOfMountains(wx, wz, wS, wD, yaw)) return false;
          const yGround = yAgua + 2.2;
          const hTop = yGround + hAboveGround;
          const totalH = hTop - yBaseBuried;
          const g = paintGeomSolidColor(new THREE.BoxGeometry(wD, totalH, wS), colorHex);
          g.translate(0, yBaseBuried + totalH * 0.5, 0);
          this.dummy.position.set(wx, 0, wz);
          this.dummy.rotation.set(0, yaw, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          g.applyMatrix4(this.dummy.matrix);
          hlodParts.push(g);
          return true;
        };

        // 0. Continuous Dark Continental Shoreline Apron (#10171f, width 46-68 m, yAgua-3.5 -> yAgua+2.5 m)
        //    Slopes cleanly out of the Lagoa water, carries the urban rows, and tucks behind into the mountain foot!
        const pushContinentalRibbon = (
          pts: readonly { x: number; z: number; nx: number; nz: number; wFront: number; wBack: number }[]
        ) => {
          const nPts = pts.length;
          if (nPts < 2) return;
          const cols = 4; // 0: submerged bank (-3.5), 1: quay edge (+1.4), 2: mid apron (+2.3), 3: back edge (+2.5)
          const rPos = new Float32Array(nPts * cols * 3);
          const rCol = new Float32Array(nPts * cols * 3);
          const rIdx = new Uint16Array((nPts - 1) * (cols - 1) * 6);
          const cShore = new THREE.Color(0x10171f);
          const cBank = new THREE.Color(0x0c1219);
          for (let i = 0; i < nPts; i++) {
            const p = pts[i];
            const offs = [-p.wFront - 8.0, -p.wFront, p.wBack * 0.45, p.wBack];
            const ys = [yAgua - 3.5, yAgua + 1.4, yAgua + 2.3, yAgua + 2.5];
            for (let c = 0; c < cols; c++) {
              const vi = i * cols + c;
              const wx = p.x + p.nx * offs[c];
              const wz = p.z + p.nz * offs[c];
              rPos[vi * 3] = wx;
              rPos[vi * 3 + 1] = ys[c];
              rPos[vi * 3 + 2] = wz;
              const cc = c === 0 ? cBank : cShore;
              rCol[vi * 3] = cc.r;
              rCol[vi * 3 + 1] = cc.g;
              rCol[vi * 3 + 2] = cc.b;
            }
          }
          // Check winding on first quad so normals point strictly +Y CCW
          const ax = rPos[0], az = rPos[2];
          const bx = rPos[3], bz = rPos[5];
          const cx = rPos[cols * 3], cz = rPos[cols * 3 + 2];
          const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
          const flip = crossY < 0;
          let ptrR = 0;
          for (let i = 0; i < nPts - 1; i++) {
            const r0 = i * cols;
            const r1 = r0 + cols;
            for (let c = 0; c < cols - 1; c++) {
              const a = r0 + c;
              const b = a + 1;
              const cPt = r1 + c;
              const dPt = cPt + 1;
              if (!flip) {
                rIdx[ptrR++] = a; rIdx[ptrR++] = b; rIdx[ptrR++] = cPt;
                rIdx[ptrR++] = b; rIdx[ptrR++] = dPt; rIdx[ptrR++] = cPt;
              } else {
                rIdx[ptrR++] = a; rIdx[ptrR++] = cPt; rIdx[ptrR++] = b;
                rIdx[ptrR++] = b; rIdx[ptrR++] = cPt; rIdx[ptrR++] = dPt;
              }
            }
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
          g.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
          g.setIndex(new THREE.BufferAttribute(rIdx, 1));
          g.computeVertexNormals();
          hlodParts.push(g);
        };

        // North Continental Shoreline Ribbon (Lagoa / Jardim Botânico / Humaitá)
        const northRibbonPts: { x: number; z: number; nx: number; nz: number; wFront: number; wBack: number }[] = [];
        const northRibbonSteps = 44;
        for (let i = 0; i < northRibbonSteps; i++) {
          const u = i / (northRibbonSteps - 1);
          const sLoc = (lagoaSMin + (lagoaSMax - lagoaSMin) * u) - lagoaSCenter;
          const dShore = evalNorthShoreD(u);
          northRibbonPts.push({
            x: fLagRef.posX + lTx * sLoc + lRx * dShore,
            z: fLagRef.posZ + lTz * sLoc + lRz * dShore,
            nx: lRx,
            nz: lRz,
            wFront: 26.0,
            wBack: 44.0,
          });
        }
        pushContinentalRibbon(northRibbonPts);

        // 1. North Rim — 3 Stepped Urban Rows with Organic Gaps (9–24 m tall, STRICT 0 mountain collisions!)
        const northCount = 74;
        for (let i = 0; i < northCount; i++) {
          const u = i / (northCount - 1);
          const sLoc = (lagoaSMin + (lagoaSMax - lagoaSMin) * u) - lagoaSCenter;
          const dShore = evalNorthShoreD(u);

          // Row 1 (front marginal blocks, 9–15 m, deliberate ~18% street gaps)
          if (hash01(i * 17.3 + 0.4) > 0.18) {
            const dRow1 = dShore - 12.0 + (hash01(i * 3.17) - 0.5) * 6.0;
            const wx = fLagRef.posX + lTx * sLoc + lRx * dRow1;
            const wz = fLagRef.posZ + lTz * sLoc + lRz * dRow1;
            const wS = 16.0 + hash01(i * 5.23) * 11.0;
            const wD = 12.0 + hash01(i * 7.41) * 6.0;
            const h1 = 9.0 + hash01(i * 11.13) * 6.0; // 9–15 m
            pushSkylineBldgIfClear(wx, wz, wS, wD, h1, lagYaw + (hash01(i * 2.9) - 0.5) * 0.10, shorePalette[i % shorePalette.length]);
          }

          // Row 2 (mid neighborhood tier, 13–20 m, offset slightly with ~25% gaps)
          if (hash01(i * 23.1 + 1.2) > 0.25) {
            const dRow2 = dShore + 8.0 + (hash01(i * 4.71) - 0.5) * 7.0;
            const r2x = fLagRef.posX + lTx * (sLoc + 8.0) + lRx * dRow2;
            const r2z = fLagRef.posZ + lTz * (sLoc + 8.0) + lRz * dRow2;
            const wS2 = 18.0 + hash01(i * 8.1) * 12.0;
            const wD2 = 13.0 + hash01(i * 6.3) * 6.0;
            const h2 = 13.0 + hash01(i * 9.7) * 7.0; // 13–20 m
            pushSkylineBldgIfClear(r2x, r2z, wS2, wD2, h2, lagYaw, shorePalette[(i + 2) % shorePalette.length]);
          }

          // Row 3 (rear backdrop tier, 17–24 m, placed ONLY where mountain foot stays > yAgua + 5.0 m clear!)
          if (i % 2 === 0 && hash01(i * 31.7 + 2.5) > 0.28) {
            const dRow3 = dShore + 27.0 + (hash01(i * 6.13) - 0.5) * 6.0;
            const r3x = fLagRef.posX + lTx * (sLoc - 6.0) + lRx * dRow3;
            const r3z = fLagRef.posZ + lTz * (sLoc - 6.0) + lRz * dRow3;
            const wS3 = 20.0 + hash01(i * 12.7) * 10.0;
            const wD3 = 14.0 + hash01(i * 9.1) * 5.0;
            const h3 = 17.0 + hash01(i * 13.3) * 7.0; // 17–24 m
            pushSkylineBldgIfClear(r3x, r3z, wS3, wD3, h3, lagYaw, shorePalette[(i + 4) % shorePalette.length]);
          }

          // Lagoa opposite shoreline halo strictly on dry edge of continental strip (y = yAgua + 3.0 m, 0 over water, 0 in hills!)
          if (i % 2 === 0) {
            const dLamp = dShore - 23.0;
            const lx = fLagRef.posX + lTx * sLoc + lRx * dLamp;
            const lz = fLagRef.posZ + lTz * sLoc + lRz * dLamp;
            if (sampleMountainElevationAtXZ(lx, lz) <= MAX_ALLOWED_HILL_Y) {
              orlaBulbHalos.push({ pos: new THREE.Vector3(lx, yAgua + 3.0, lz), kind: 3 });
              registerWorldLight(lx, lz, 48.0, 0.34, 0);
            }
          }
        }

        // 2. East Flank (Fonte da Saudade / Cantagalo foot) & West Flank (Gávea / Jockey)
        //    STRICTLY filtered by sampleMountainElevationAtXZ <= yAgua + 5.0 m -> ZERO hill piercing!
        for (const flank of [
          { sEdge: lagoaSMin + 12.0, sDir: -1, uEdge: 0.0 },
          { sEdge: lagoaSMax - 12.0, sDir: 1, uEdge: 1.0 },
        ]) {
          const dEnd = evalNorthShoreD(flank.uEdge) - 20.0;
          const dStart = 310.0;
          const flankRibbonPts: { x: number; z: number; nx: number; nz: number; wFront: number; wBack: number }[] = [];
          const flankCount = 26;
          for (let j = 0; j < flankCount; j++) {
            const t = j / (flankCount - 1);
            const dPos = dStart + (dEnd - dStart) * t;
            const sBase = flank.sEdge - lagoaSCenter;
            const bx = fLagRef.posX + lTx * sBase + lRx * dPos;
            const bz = fLagRef.posZ + lTz * sBase + lRz * dPos;
            flankRibbonPts.push({
              x: bx,
              z: bz,
              nx: lTx * flank.sDir,
              nz: lTz * flank.sDir,
              wFront: 14.0,
              wBack: 36.0,
            });

            if (hash01(j * 19.7 + flank.uEdge * 11.0) > 0.20) {
              const sLoc = (flank.sEdge + flank.sDir * (10.0 + hash01(j * 6.7 + flank.uEdge * 13.0) * 10.0)) - lagoaSCenter;
              const wx = fLagRef.posX + lTx * sLoc + lRx * dPos;
              const wz = fLagRef.posZ + lTz * sLoc + lRz * dPos;
              const wS = 16.0 + hash01(j * 4.3) * 10.0;
              const wD = 14.0 + hash01(j * 8.9) * 8.0;
              const hFlank = 10.0 + hash01(j * 10.1 + flank.uEdge * 5.0) * 12.0; // 10–22 m
              pushSkylineBldgIfClear(wx, wz, wS, wD, hFlank, lagYaw, shorePalette[(j + 1) % shorePalette.length]);
            }

            if (j % 2 === 0) {
              const sLamp = (flank.sEdge - flank.sDir * 10.0) - lagoaSCenter;
              const lx = fLagRef.posX + lTx * sLamp + lRx * dPos;
              const lz = fLagRef.posZ + lTz * sLamp + lRz * dPos;
              if (sampleMountainElevationAtXZ(lx, lz) <= MAX_ALLOWED_HILL_Y) {
                orlaBulbHalos.push({ pos: new THREE.Vector3(lx, yAgua + 3.0, lz), kind: 3 });
                registerWorldLight(lx, lz, 42.0, 0.30, 0);
              }
            }
          }
          pushContinentalRibbon(flankRibbonPts);
        }

        const lagoaShoreGeom = this.trackGeo(mergeSimpleGeometriesUint16(hlodParts));
        const lagoaShoreMat = this.trackMat(
          new THREE.ShaderMaterial({
            side: THREE.FrontSide,
            uniforms: {
              uHeightFogColor: rioLiveShaderUniforms.uHorizonNightColor,
              uHeightFogDensity: rioGlobalLightUniforms.uHeightFogDensity,
              uHeightFogFalloff: rioGlobalLightUniforms.uHeightFogFalloff,
              uOceanY: rioGlobalLightUniforms.uOceanY,
              uMoonDir: rioGlobalLightUniforms.uMoonDir,
            },
            vertexShader: `
              attribute vec3 color;
              varying highp vec3 vWorldPos;
              varying mediump vec3 vWorldNormal;
              varying mediump vec3 vBaseCol;
              void main() {
                highp vec4 wp = modelMatrix * vec4(position, 1.0);
                vWorldPos = wp.xyz;
                vWorldNormal = normalize(mat3(modelMatrix) * normal);
                vBaseCol = color;
                gl_Position = projectionMatrix * viewMatrix * wp;
              }
            `,
            fragmentShader: `
              precision highp float;
              uniform mediump vec3 uMoonDir;
              varying highp vec3 vWorldPos;
              varying mediump vec3 vWorldNormal;
              varying mediump vec3 vBaseCol;
              ${getHeightFogGLSL()}
              mediump float winHash(vec2 p) {
                return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
              }
              void main() {
                mediump vec3 N = normalize(vWorldNormal);
                mediump float moonNdl = max(dot(N, normalize(uMoonDir)), 0.0);
                // Dark nocturnal Carioca waterfront facade (#101722) & continental base (#10171f)
                mediump vec3 col = vBaseCol * (0.48 + 0.34 * moonNdl + 0.14 * max(N.y, 0.0));
                // Subtle nocturnal window grid strictly on vertical building walls ABOVE continental ground (+2.8 m)
                // Only 18-24% (~21%) lit windows with emissiveIntensity <= 0.30!
                mediump float isFacade = 1.0 - smoothstep(0.38, 0.65, abs(N.y));
                mediump float aboveGround = smoothstep(2.6, 4.2, float(vWorldPos.y));
                mediump vec3 winGlow = vec3(0.0);
                if (isFacade > 0.05 && aboveGround > 0.05) {
                  mediump float horizCoord = abs(N.x) > abs(N.z) ? float(vWorldPos.z) : float(vWorldPos.x);
                  mediump vec2 winGrid = vec2(horizCoord * 0.22, float(vWorldPos.y) * 0.30);
                  mediump vec2 cellId = floor(winGrid);
                  mediump vec2 cellUv = fract(winGrid);
                  mediump float pane = step(0.26, cellUv.x) * step(cellUv.x, 0.74) * step(0.30, cellUv.y) * step(cellUv.y, 0.70);
                  mediump float litRand = winHash(cellId);
                  mediump float litOn = smoothstep(0.77, 0.81, litRand); // ~21% occupancy (within 18-24%!)
                  mediump vec3 warmWin = mix(vec3(0.98, 0.66, 0.28), vec3(0.92, 0.84, 0.68), step(0.94, litRand));
                  winGlow = warmWin * (pane * litOn * isFacade * aboveGround * 0.28);
                }
                // Subtle warm streetlamp bounce near continental ground strip
                mediump float quayBounce = exp(-max(float(vWorldPos.y) - 1.2, 0.0) * 0.22) * 0.075;
                col += vec3(0.95, 0.60, 0.24) * quayBounce * isFacade;
                // Atmospheric Height Fog attenuation up to 0.70 toward HORIZON_NIGHT_COLOR (#122642)
                mediump float fogRaw = rioEvalHeightFogFactor(vWorldPos);
                mediump float distFog = clamp(fogRaw * 1.25, 0.0, 0.70);
                col = mix(col + winGlow, uHeightFogColor, distFog);
                gl_FragColor = vec4(col, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
              }
            `,
          })
        );
        (lagoaShoreMat as THREE.ShaderMaterial).customProgramCacheKey = () => 'rio_lagoa_opposite_shoreline_hlod_v4_a13d';
        const lagoaShoreMesh = new THREE.Mesh(lagoaShoreGeom, lagoaShoreMat);
        lagoaShoreMesh.name = 'rioLagoaOppositeShorelineHLOD';
        lagoaShoreMesh.frustumCulled = false;
        this.group.add(lagoaShoreMesh);
      }

      // S2-A.13d Radial luminaire, beach floodlight & trimmed Lagoa shoreline necklace halos (1 InstancedMesh billboard!)
      if (orlaBulbHalos.length > 0) {
        const haloGeom = this.trackGeo(new THREE.PlaneGeometry(2.2, 2.2));
        const haloTintData = new Float32Array(orlaBulbHalos.length * 3);
        const haloScaleData = new Float32Array(orlaBulbHalos.length);
        for (let i = 0; i < orlaBulbHalos.length; i++) {
          const kind = orlaBulbHalos[i].kind;
          if (kind === 1) {
            // Soft warm-white beach floodlight (#ffe8c8) — zero harsh blue/white glare
            haloTintData[i * 3] = 0.98;
            haloTintData[i * 3 + 1] = 0.84;
            haloTintData[i * 3 + 2] = 0.62;
            haloScaleData[i] = 1.15;
          } else if (kind === 2) {
            // Secret street entrance lamppost warm amber glow
            haloTintData[i * 3] = 1.0;
            haloTintData[i * 3 + 1] = 0.68;
            haloTintData[i * 3 + 2] = 0.24;
            haloScaleData[i] = 1.18;
          } else if (kind === 3) {
            // Distant Lagoa opposite shoreline necklace bead (-45% scale: 6.4 -> 3.5, strictly on dry shore edge!)
            haloTintData[i * 3] = 0.95;
            haloTintData[i * 3 + 1] = 0.62;
            haloTintData[i * 3 + 2] = 0.24;
            haloScaleData[i] = 3.5;
          } else {
            // Street sodium amber
            haloTintData[i * 3] = RIO_SCENE_CONFIG.lighting.lampHaloOuterLinear[0];
            haloTintData[i * 3 + 1] = RIO_SCENE_CONFIG.lighting.lampHaloOuterLinear[1];
            haloTintData[i * 3 + 2] = RIO_SCENE_CONFIG.lighting.lampHaloOuterLinear[2];
            haloScaleData[i] = 1.0;
          }
        }
        haloGeom.setAttribute('aHaloTint', new THREE.InstancedBufferAttribute(haloTintData, 3));
        haloGeom.setAttribute('aHaloScale', new THREE.InstancedBufferAttribute(haloScaleData, 1));

        const haloMat = this.trackMat(
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            toneMapped: false,
            vertexShader: `
              attribute vec3 aHaloTint;
              attribute float aHaloScale;
              varying vec2 vUv;
              varying highp float vCamDist;
              varying mediump vec3 vHaloTint;
              varying mediump float vIsFarNecklace;
              void main() {
                vUv = uv;
                vHaloTint = aHaloTint;
                vIsFarNecklace = step(2.5, aHaloScale);
                highp vec4 localCenter = vec4(0.0, 0.0, 0.0, 1.0);
                #ifdef USE_INSTANCING
                  localCenter = instanceMatrix * localCenter;
                #endif
                highp vec3 centerW = (modelMatrix * localCenter).xyz;
                highp vec3 toCam = normalize(cameraPosition - centerW);
                centerW += toCam * 0.06;
                mediump vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
                mediump vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
                highp vec3 worldPos = centerW + (camRight * position.x + camUp * position.y) * aHaloScale;
                vCamDist = length(cameraPosition - centerW);
                gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
              }
            `,
            fragmentShader: `
              varying vec2 vUv;
              varying highp float vCamDist;
              varying mediump vec3 vHaloTint;
              varying mediump float vIsFarNecklace;
              void main() {
                mediump vec2 uvc = (vUv - 0.5) * 2.0;
                mediump float r = length(uvc);
                mediump float r2 = dot(uvc, uvc);
                mediump float edgeMask = smoothstep(1.0, 0.52, r);
                mediump vec3 col = ${formatGlslVec3(RIO_SCENE_CONFIG.lighting.lampHaloCoreLinear, 2)} * exp(-r2 * 16.0) + vHaloTint * exp(-r2 * 3.8) * 0.66;
                mediump float nearFade = smoothstep(2.0, 8.0, float(vCamDist)) * smoothstep(280.0, 160.0, float(vCamDist));
                // S2-A.13d -45% brightness on distant Lagoa necklace halos (1.05 -> 0.58)
                mediump float farFade = smoothstep(80.0, 220.0, float(vCamDist)) * smoothstep(3800.0, 2500.0, float(vCamDist)) * 0.58;
                mediump float distFade = mix(nearFade, farFade, vIsFarNecklace);
                gl_FragColor = vec4(col * edgeMask * distFade * 0.90, 1.0);
              }
            `,
          })
        );
        const haloInst = new THREE.InstancedMesh(haloGeom, haloMat, orlaBulbHalos.length);
        haloInst.name = 'rioOrlaLampHalos';
        haloInst.renderOrder = 5;
        for (let i = 0; i < orlaBulbHalos.length; i++) {
          const hp = orlaBulbHalos[i].pos;
          this.dummy.position.set(hp.x, hp.y, hp.z);
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          haloInst.setMatrixAt(i, this.dummy.matrix);
        }
        haloInst.instanceMatrix.needsUpdate = true;
        haloInst.computeBoundingSphere();
        haloInst.frustumCulled = true;
        this.group.add(haloInst);
        this.orlaNearObjects.push(haloInst);
      }

      // S2-A.11h Warm Amber-Gold Vertical Fresnel Light Cones synced 1:1 from y = 7.55 m down to y = 0.60 m
      if (orlaLampConeMats.length > 0) {
        const coneGeom = this.trackGeo(new THREE.CylinderGeometry(0.18, 2.35, CONE_HEIGHT_M, 10, 1, true));
        coneGeom.translate(0, -CONE_HEIGHT_M * 0.5, 0);
        const coneMat = this.trackMat(
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.FrontSide,
            toneMapped: false,
            vertexShader: `
              varying vec2 vUv;
              varying mediump vec3 vNormalView;
              varying highp vec3 vViewPos;
              void main() {
                vUv = uv;
                vec4 localPos = vec4(position, 1.0);
                vec3 localNormal = normal;
                #ifdef USE_INSTANCING
                  localPos = instanceMatrix * localPos;
                  localNormal = mat3(instanceMatrix) * localNormal;
                #endif
                vec4 mvPosition = modelViewMatrix * localPos;
                vViewPos = mvPosition.xyz;
                vNormalView = normalize(normalMatrix * localNormal);
                gl_Position = projectionMatrix * mvPosition;
              }
            `,
            fragmentShader: `
              varying vec2 vUv;
              varying mediump vec3 vNormalView;
              varying highp vec3 vViewPos;
              void main() {
                mediump float edgeSoft = pow(clamp(abs(dot(normalize(vNormalView), normalize(-vec3(vViewPos)))), 0.0, 1.0), 2.2);
                mediump float axial = smoothstep(1.0, 0.88, vUv.y) * pow(max(vUv.y, 0.0), 1.35);
                mediump float camDist = float(length(vViewPos));
                mediump float distFade = smoothstep(3.5, 13.0, camDist) * smoothstep(135.0, 85.0, camDist);
                mediump float alpha = clamp(edgeSoft * axial * distFade * 0.26, 0.0, 0.30);
                gl_FragColor = vec4(${formatGlslVec3(RIO_SCENE_CONFIG.lighting.lampConeLinear, 2)}, alpha);
              }
            `,
          })
        );
        const coneInst = new THREE.InstancedMesh(coneGeom, coneMat, orlaLampConeMats.length);
        coneInst.name = 'rioOrlaLampCones';
        coneInst.renderOrder = 4;
        for (let i = 0; i < orlaLampConeMats.length; i++) {
          coneInst.setMatrixAt(i, orlaLampConeMats[i]);
        }
        coneInst.instanceMatrix.needsUpdate = true;
        coneInst.computeBoundingSphere();
        coneInst.frustumCulled = true;
        this.group.add(coneInst);
        this.orlaNearObjects.push(coneInst);
      }

      // S2-A.11d 4 Electronic Speed Enforcement Radars (60 km/h) strictly at orlaGrid.radarStationsS (+1 draw call max!)
      if (orlaGrid.radarStationsS.length > 0) {
        const radarGeom = this.trackGeo(createOrlaRadarTotemGeomUint16());
        const radarMat = this.trackMat(
          new THREE.MeshLambertMaterial({
            map: orlaRadarSignTex,
            color: 0xffffff,
            emissive: 0x22262e,
            emissiveIntensity: 0.34,
            side: THREE.FrontSide,
          })
        );
        const radarInst = new THREE.InstancedMesh(radarGeom, radarMat, orlaGrid.radarStationsS.length);
        radarInst.name = 'rioOrlaSpeedRadars';
        for (let ri = 0; ri < orlaGrid.radarStationsS.length; ri++) {
          const sRadar = orlaGrid.radarStationsS[ri];
          sampleOrlaExtendedFrameInto(fB, sRadar);
          this.dummy.position.set(
            fB.posX + fB.rightX * 5.95,
            fB.posY + 0.16,
            fB.posZ + fB.rightZ * 5.95
          );
          this.dummy.rotation.set(0, headingYawFromFrame(fB), 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          radarInst.setMatrixAt(ri, this.dummy.matrix);
        }
        radarInst.instanceMatrix.needsUpdate = true;
        radarInst.computeBoundingSphere();
        radarInst.frustumCulled = true;
        this.group.add(radarInst);
        this.orlaNearObjects.push(radarInst);
      }

      // Finalize Zona Sul Mountain Range mesh (already computed above for exact Lagoa collision checks!)
      const p0x = mPos[0], p0z = mPos[2];
      const p1x = mPos[3], p1z = mPos[5];
      const p2x = mPos[colsS * 3], p2z = mPos[colsS * 3 + 2];
      const rangeCrossY = (p1z - p0z) * (p2x - p0x) - (p1x - p0x) * (p2z - p0z);
      const flipRange = rangeCrossY < 0;

      let ptr = 0;
      for (let iv = 0; iv < rowsD - 1; iv++) {
        const r0 = iv * colsS;
        const r1 = r0 + colsS;
        for (let iu = 0; iu < colsS - 1; iu++) {
          const a = r0 + iu;
          const b = a + 1;
          const c = r1 + iu;
          const d = c + 1;
          if (!flipRange) {
            mIdx[ptr++] = a; mIdx[ptr++] = b; mIdx[ptr++] = c;
            mIdx[ptr++] = b; mIdx[ptr++] = d; mIdx[ptr++] = c;
          } else {
            mIdx[ptr++] = a; mIdx[ptr++] = c; mIdx[ptr++] = b;
            mIdx[ptr++] = b; mIdx[ptr++] = c; mIdx[ptr++] = d;
          }
        }
      }

      const rangeGeom = new THREE.BufferGeometry();
      rangeGeom.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
      rangeGeom.setIndex(new THREE.BufferAttribute(mIdx, 1));
      rangeGeom.computeVertexNormals();

      // Nocturnal Atlantic Forest (#0e1b18) + Carioca Granite (#1e242c where normal.y < 0.72)
      const cForest = new THREE.Color(0x162922);
      const cForestLight = new THREE.Color(0x1f352c);
      const cGranite = new THREE.Color(0x2d3540);
      const normAttr = rangeGeom.getAttribute('normal');
      for (let i = 0; i < vCount; i++) {
        const p3 = i * 3;
        const wx = mPos[p3];
        const wy = mPos[p3 + 1];
        const wz = mPos[p3 + 2];
        const ny = normAttr.getY(i);
        const fVar = 0.5 + 0.5 * evalRangeFbm3(wx * 1.6, wz * 1.6);
        const fR = cForest.r + (cForestLight.r - cForest.r) * fVar * 0.55;
        const fG = cForest.g + (cForestLight.g - cForest.g) * fVar * 0.55;
        const fB = cForest.b + (cForestLight.b - cForest.b) * fVar * 0.55;

        const slopeRock = smoothstep(0.75, 0.52, ny);
        const highRock = smoothstep(370.0, 540.0, wy) * 0.65;
        const rockMix = Math.min(1.0, Math.max(slopeRock, highRock));
        mCol[p3] = fR + (cGranite.r - fR) * rockMix;
        mCol[p3 + 1] = fG + (cGranite.g - fG) * rockMix;
        mCol[p3 + 2] = fB + (cGranite.b - fB) * rockMix;
      }
      rangeGeom.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
      rangeGeom.computeBoundingSphere();

      const rangeMat = this.trackMat(
        applyRioNightHillShader(
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            roughness: 0.92,
            metalness: 0.0,
            envMapIntensity: 0.16,
            emissive: 0x0a1214,
            emissiveIntensity: 0.14,
            flatShading: false,
            side: THREE.FrontSide,
            fog: true,
          }),
          'zona_sul_range'
        )
      );

      const rangeMesh = new THREE.Mesh(this.trackGeo(rangeGeom), rangeMat);
      rangeMesh.name = 'rioZonaSulMountainRange';
      rangeMesh.frustumCulled = true;
      this.group.add(rangeMesh);

      // S3-V4 Illuminated Art Déco Cristo Redentor atop Pico do Corcovado (~108 tris, 0 extra DCs, warm nocturnal uplight!)
      // Stepped 8 m pedestal + 36 m tapered folded Art Déco statue (total ~44 m) facing cleanly down Canal do Jardim de Alah!
      const cristoParts: THREE.BufferGeometry[] = [];
      // Stepped Art Déco pedestal (base plinth + upper tier + warm flared uplight collar at base)
      const pedBase = new THREE.BoxGeometry(9.4, 3.8, 9.4);
      pedBase.translate(0, 1.9, 0);
      const pedUpper = new THREE.BoxGeometry(6.8, 4.4, 6.8);
      pedUpper.translate(0, 5.8, 0);
      const pedHalo = new THREE.CylinderGeometry(5.8, 7.2, 1.2, 6, 1, true);
      pedHalo.translate(0, 0.7, 0);
      // Tapered Art Déco robe torso (y = 8..36 m) + 2 angled vertical side mantle folds
      const robeCore = new THREE.CylinderGeometry(2.25, 3.55, 28.0, 6, 1, true);
      robeCore.translate(0, 22.0, 0);
      const foldL = new THREE.BoxGeometry(1.45, 24.0, 2.40);
      foldL.rotateZ(-0.045);
      foldL.translate(-2.45, 20.6, 0);
      const foldR = new THREE.BoxGeometry(1.45, 24.0, 2.40);
      foldR.rotateZ(0.045);
      foldR.translate(2.45, 20.6, 0);
      // Iconic outstretched arms (28.5 m span) + draped Art Déco under-sleeve gussets
      const arms = new THREE.BoxGeometry(28.5, 2.4, 2.2);
      arms.translate(0, 33.0, 0);
      const sleeveL = new THREE.BoxGeometry(9.8, 2.2, 1.7);
      sleeveL.rotateZ(0.15);
      sleeveL.translate(-7.2, 31.1, 0);
      const sleeveR = new THREE.BoxGeometry(9.8, 2.2, 1.7);
      sleeveR.rotateZ(-0.15);
      sleeveR.translate(7.2, 31.1, 0);
      // Proportional Art Déco tilted head (top ~42 m above pedestal base -> ~36 m statue height)
      const head = new THREE.CylinderGeometry(1.60, 1.45, 4.0, 6, 1, false);
      head.rotateX(0.08);
      head.translate(0, 38.2, 0.15);
      cristoParts.push(pedBase, pedUpper, pedHalo, robeCore, foldL, foldR, arms, sleeveL, sleeveR, head);

      const cristoGeom = this.trackGeo(mergeSimpleGeometriesUint16(cristoParts));
      const cristoMat = this.trackMat(
        applyRioHorizonFogShader(
          new THREE.MeshStandardMaterial({
            color: 0xf0e8d8,
            emissive: 0xfff0d4,
            emissiveIntensity: 1.05,
            roughness: 0.62,
            metalness: 0.0,
            side: THREE.FrontSide,
            fog: true,
          }),
          'cristo_redentor_uplight',
          2800.0,
          5600.0
        )
      );
      const fCanalCristo = createRioSplineFrame();
      sampleOrlaExtendedFrameInto(fCanalCristo, sCanal);
      const cristoMesh = new THREE.Mesh(cristoGeom, cristoMat);
      cristoMesh.name = 'rioCorcovadoCristoRedentor';
      cristoMesh.position.set(corcovadoWx, corcovadoBestY - 2.0, corcovadoWz);
      cristoMesh.rotation.y = headingYawFromFrame(fCanalCristo) - Math.PI * 0.5;
      cristoMesh.frustumCulled = true;
      cristoMesh.updateMatrix();
      cristoMesh.matrixAutoUpdate = false;
      this.group.add(cristoMesh);
    }

    const lampPoleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.42, metalness: 0.68 })
    );

    // Street lamps outside Orla (partitioned into 3 corridor bands -> ZERO inside tunnels!)
    const poleParts: THREE.BufferGeometry[] = [];
    const shaft = new THREE.CylinderGeometry(0.08, 0.13, 8.2, 6);
    shaft.translate(0, 4.1, 0);
    const arm = new THREE.BoxGeometry(1.7, 0.12, 0.12);
    arm.translate(0.75, 8.15, 0);
    poleParts.push(shaft, arm);
    const lampPoleGeom = this.trackGeo(mergeSimpleGeometriesUint16(poleParts));
    const lampBulbGeom = this.trackGeo(new THREE.BoxGeometry(0.55, 0.14, 0.24));
    lampBulbGeom.translate(1.45, 8.05, 0);

    const lampBands: { name: string; s0: number; s1: number }[] = [
      { name: 'ZonaSul', s0: sOrlaEnd + 18, s1: B.niemeyerPedreiraStart },
      { name: 'PedreiraSaoConrado', s0: B.niemeyerPedreiraStart, s1: B.joaAcessoStart },
      { name: 'JoaBarra', s0: B.joaAcessoStart, s1: RIO_SPRINT_MAX_S - 40 },
    ];
    // Consolidate all post-Orla street lamp poles & bulbs into 2 InstancedMeshes (-4 draw calls!)
    const postOrlaLampMats: THREE.Matrix4[] = [];
    for (const lb of lampBands) {
      for (let s = lb.s0; s <= lb.s1; s += 42) {
        if (isInTunnel(s, 16)) continue;
        sampleRioSplineInto(fB, s);
        getRoadLateralBoundsInto(bndScratch, s);
        const sec = getTrackSector(s);
        const isCliffOrViaduct =
          sec === 'niemeyer_mirante' ||
          sec === 'niemeyer_vidigal' ||
          sec === 'niemeyer_pedreira' ||
          isOnElevatedSpan(s, 0);
        const side = isCliffOrViaduct ? -1 : 1;
        const lat = side < 0 ? bndScratch.left - 1.1 : bndScratch.right + 1.1;
        const wx = fB.posX + fB.rightX * lat;
        const wz = fB.posZ + fB.rightZ * lat;
        const yaw = headingYawFromFrame(fB) + (side === 1 ? Math.PI : 0);
        this.dummy.position.set(wx, fB.posY, wz);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        postOrlaLampMats.push(this.dummy.matrix.clone());

        // Register post-Orla road emitter in global uWorldLightMap (offset slightly inward over roadway)
        const lightLat = side < 0 ? bndScratch.left + 0.6 : bndScratch.right - 0.6;
        registerWorldLight(
          fB.posX + fB.rightX * lightLat,
          fB.posZ + fB.rightZ * lightLat,
          34.0,
          0.72,
          0
        );
      }
    }
    if (postOrlaLampMats.length > 0) {
      const pInst = new THREE.InstancedMesh(lampPoleGeom, lampPoleMat, postOrlaLampMats.length);
      pInst.name = 'rioLampPoles_PostOrla';
      const gInst = new THREE.InstancedMesh(lampBulbGeom, this.lampGlowMat, postOrlaLampMats.length);
      gInst.name = 'rioLampBulbs_PostOrla';
      for (let i = 0; i < postOrlaLampMats.length; i++) {
        pInst.setMatrixAt(i, postOrlaLampMats[i]);
        gInst.setMatrixAt(i, postOrlaLampMats[i]);
      }
      pInst.instanceMatrix.needsUpdate = true;
      gInst.instanceMatrix.needsUpdate = true;
      pInst.computeBoundingSphere();
      gInst.computeBoundingSphere();
      pInst.frustumCulled = true;
      gInst.frustumCulled = true;
      this.group.add(pInst, gInst);
    }

    // Bake global 1024x1024 RGBA8 2D world lightmap covering Orla + Ave 2 + Cross-Streets + Secret Streets + Mirante + Niemeyer + Sao Conrado + Joa + Barra
    bakeWorldLightMap(
      RIO_LIGHT_CONFIG.worldBoundsMinX,
      RIO_LIGHT_CONFIG.worldBoundsMaxX,
      RIO_LIGHT_CONFIG.worldBoundsMinZ,
      RIO_LIGHT_CONFIG.worldBoundsMaxZ
    );

    // S3-O.1 FULL-BODIED COASTAL PALMS (9×7 RINGED TRUNK + CROWN BULB + 4 COCONUTS + 14 ARCHED V-FRONDS IN 2 CROWNS)
    //        + 24–26 TILTED BEACH COCONUT PALMS ON DRY SAND (d ∈ [-27.2, -32.0 m], 0 ON CALÇADÃO, 0 EXTRA DRAW CALLS!)
    const palmTrunkMat = this.trackMat(
      applyGlobalSurfaceLightShader(
        new THREE.MeshLambertMaterial({
          color: 0xffffff,
          vertexColors: true,
          emissive: 0x161310,
          emissiveIntensity: 0.09,
          side: THREE.FrontSide,
        }),
        'orla_palm_trunks',
        { lightGain: 0.78, heightFade: true, reinhardK: 0.50 }
      )
    );
    const palmFrondMat = this.trackMat(
      applyOrlaWindFoliageShader(
        new THREE.MeshLambertMaterial({
          map: palmFrondTex,
          color: 0xffffff,
          vertexColors: true,
          alphaTest: 0.34,
          transparent: false,
          depthWrite: true,
          emissive: 0x18281a,
          emissiveIntensity: 0.18,
          side: THREE.DoubleSide,
        }),
        'palm'
      )
    );

    const PALM_Y_BOT = -0.50;
    const PALM_Y_TOP = 8.40;
    const PALM_TOP_X = 0.45;
    const palmRings: WeldedTubeRing[] = [];
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const y = PALM_Y_BOT + (PALM_Y_TOP - PALM_Y_BOT) * t;
      const baseR = 0.25 + (0.125 - 0.25) * t;
      // Alternating ±6% ring modulation for authentic Carioca palm stipe texture
      const ringMod = i === 0 ? 1.04 : i % 2 === 1 ? 1.06 : 0.94;
      const r = baseR * ringMod;
      const ox = PALM_TOP_X * t * t;
      const barkHex = i % 2 === 0 ? 0x584e43 : 0x413931;
      palmRings.push({ cx: ox, cy: y, cz: 0, r, colorHex: barkHex });
    }
    const palmTrunkParts: THREE.BufferGeometry[] = [buildContinuousTubeUint16(palmRings, 7)];
    // Compact crownshaft bulb at top (y = 7.95..8.32 m)
    const crownBulb = new THREE.CylinderGeometry(0.18, 0.135, 0.38, 6, 1, true);
    crownBulb.translate(PALM_TOP_X, 8.14, 0);
    palmTrunkParts.push(paintGeomSolidColor(crownBulb, 0x3b4927));
    // 4 clustered green-olive coconuts (#3d4d24, r = 0.11 m) tucked under frond crown
    for (let ci = 0; ci < 4; ci++) {
      const ca = (ci / 4) * Math.PI * 2 + 0.4;
      const coco = new THREE.SphereGeometry(0.11, 6, 2);
      coco.translate(
        PALM_TOP_X + Math.cos(ca) * 0.18,
        8.02 + (ci % 2) * 0.08,
        Math.sin(ca) * 0.18
      );
      palmTrunkParts.push(paintGeomSolidColor(coco, 0x3d4d24));
    }
    const palmTrunkGeom = this.trackGeo(mergeSimpleGeometriesUint16(palmTrunkParts));

    // S3-V6: 14 Parabolic Alpha-Cutout V-Section Coconut Fronds (5 upper @ +28° + 9 lower @ +8°..-12°, 6 segs = 336 tris <= 420, hasUv: true!)
    const makeParabolicPalmFrond = (
      azimuth: number,
      isUpper: boolean,
      lenVar: number,
      lowerDroopVar = 0
    ): THREE.BufferGeometry => {
      const len = (isUpper ? 2.25 : 2.85) + lenVar;
      const segs = 6;
      const pos: number[] = [];
      const norm: number[] = [];
      const uv: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      // S3-V7 Bloco A1: Neutral AO/light gradient multipliers (eliminates green x green darkening!)
      const cBase = new THREE.Color(0x9ea69c);
      const cMid = new THREE.Color(0xe4ece0);
      const cTip = new THREE.Color(0xcfd9c8);
      const cTmp = new THREE.Color();
      const cosA = Math.cos(azimuth);
      const sinA = Math.sin(azimuth);
      // Natural Carioca coconut crown arch: upper +28° (tan = 0.5317), lower +10°..+3° drooping gracefully (-12° tips, safe clearance!)
      const slopeA = isUpper ? len * 0.5317 : len * (0.175 + lowerDroopVar * 0.06);
      const droopB = isUpper ? slopeA + 0.34 : slopeA + (1.16 - lowerDroopVar * 0.14);

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const z = t * len;
        const archY = slopeA * t - droopB * t * t;
        // Full feathery coconut width ~0.76 m (halfW = 0.38 m) so 28-pair alpha-cutout leaflets silhouette crisply against sky & ocean!
        const wShape =
          t <= 0.34
            ? 0.28 + 0.72 * Math.sin((t / 0.34) * Math.PI * 0.5)
            : Math.cos(((t - 0.34) / 0.66) * Math.PI * 0.5);
        const halfW = 0.04 + 0.34 * Math.max(0.0, wShape);
        const vDrop = 0.11 * (1.0 - t * 0.32);
        if (t < 0.48) {
          cTmp.copy(cBase).lerp(cMid, t / 0.48);
        } else {
          cTmp.copy(cMid).lerp(cTip, (t - 0.48) / 0.52);
        }

        const pts: readonly [number, number, number, number][] = [
          [-halfW, archY - vDrop, z, 0.0],
          [0, archY, z, 0.5],
          [halfW, archY - vDrop, z, 1.0],
        ];
        for (let k = 0; k < 3; k++) {
          const [lx, ly, lz, uCoord] = pts[k];
          pos.push(PALM_TOP_X + lx * cosA + lz * sinA, PALM_Y_TOP + ly, -lx * sinA + lz * cosA);
          const tiltX = k === 0 ? -0.34 : k === 2 ? 0.34 : 0.0;
          let nx = tiltX * cosA;
          let ny = 0.94;
          let nz = -tiltX * sinA;
          const nLen = Math.hypot(nx, ny, nz);
          nx /= nLen;
          ny = Math.max(0.30, ny / nLen);
          nz /= nLen;
          norm.push(nx, ny, nz);
          uv.push(uCoord, t);
          col.push(cTmp.r, cTmp.g, cTmp.b);
        }
        if (i < segs) {
          const b0 = i * 3;
          const b1 = (i + 1) * 3;
          idx.push(b0, b1, b0 + 1, b0 + 1, b1, b1 + 1);
          idx.push(b0 + 1, b1 + 1, b0 + 2, b0 + 2, b1 + 1, b1 + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(new THREE.Uint16BufferAttribute(idx, 1));
      return g;
    };

    const palmFrondParts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2 + 0.25;
      palmFrondParts.push(makeParabolicPalmFrond(ang, true, ((k % 2) - 0.5) * 0.08));
    }
    for (let k = 0; k < 9; k++) {
      const ang = (k / 9) * Math.PI * 2 + 0.09;
      palmFrondParts.push(makeParabolicPalmFrond(ang, false, ((k % 3) - 1) * 0.09, ((k % 3) - 1) * 0.5));
    }
    const palmFrondGeom = this.trackGeo(mergeSimpleGeometriesUint16(palmFrondParts));

    // Partition palms into 2 clean corridor InstancedMesh pairs (ZonaSul + SaoConradoBarra)
    type PalmInstanceSpec = {
      x: number;
      y: number;
      z: number;
      yaw: number;
      s: number;
      sY?: number;
      leanRad?: number;
      leanAzimuth?: number;
    };
    const palmGroups: { name: string; list: PalmInstanceSpec[] }[] = [
      { name: 'ZonaSul', list: [] },
      { name: 'SaoConradoBarra', list: [] },
    ];

    // S2-A.7 + S3-O.1: Central median palms (d = -6.65 m), Jardim de Alah palms & dry-sand beachfront coconut palms
    for (let i = 0; i < medianPalmPositions.length; i++) {
      palmGroups[0].list.push(medianPalmPositions[i]);
    }

    // 6 medium-sized palms planted along the Mirante do Leblon crescent landscaped median (zero overlap with road axis!)
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      const sP = MIRANTE_S_CENTER - 42.0 + u * 84.0;
      sampleRioSplineInto(fB, sP);
      const env = evalMiranteEnvelope(sP);
      const hw = getRoadHalfWidth(sP);
      const lat = -(hw + Math.max(2.4, 3.2 * env));
      palmGroups[0].list.push({
        x: fB.posX + fB.rightX * lat,
        y: fB.posY + 0.16,
        z: fB.posZ + fB.rightZ * lat,
        yaw: hash01(sP * 3.7) * Math.PI * 2,
        s: 0.74 + hash01(sP * 5.3) * 0.14,
      });
    }

    // São Conrado Orla + Barra beachfront palms
    for (const sp of beachSpans) {
      for (let s = sp.s0 + 30; s <= sp.s1 - 30; s += 40) {
        sampleRioSplineInto(fB, s);
        const lat = -(fB.curbOuterW + 7.8 + hash01(s * 0.77) * 2.5);
        palmGroups[1].list.push({
          x: fB.posX + fB.rightX * lat,
          y: Math.max(OCEAN_Y + 0.6, fB.posY - 0.22),
          z: fB.posZ + fB.rightZ * lat,
          yaw: hash01(s * 1.9) * Math.PI * 2,
          s: 0.86 + hash01(s * 3.1) * 0.34,
        });
      }
    }
    // 5 organic palms planted inside the 13 m Praia do Pepino Roundabout central island!
    const pepPalmOffsets: readonly [number, number, number][] = [
      [0, 0, 1.05],
      [5.5, 4.2, 0.88],
      [-5.2, 4.8, 0.92],
      [4.6, -5.0, 0.85],
      [-4.8, -4.4, 0.90],
    ];
    for (let i = 0; i < pepPalmOffsets.length; i++) {
      const [ox, oz, sc] = pepPalmOffsets[i];
      palmGroups[1].list.push({
        x: pepinoCenter.x + ox,
        y: pepinoCenter.y + 0.32,
        z: pepinoCenter.z + oz,
        yaw: i * 1.25,
        s: sc,
      });
    }

    const palmQYaw = new THREE.Quaternion();
    const palmQLean = new THREE.Quaternion();
    const palmQAz = new THREE.Quaternion();
    const palmAxisY = new THREE.Vector3(0, 1, 0);
    const palmAxisZ = new THREE.Vector3(0, 0, 1);

    for (const pg of palmGroups) {
      if (pg.list.length === 0) continue;
      const tInst = new THREE.InstancedMesh(palmTrunkGeom, palmTrunkMat, pg.list.length);
      tInst.name = `rioPalmTrunks_${pg.name}`;
      const fInst = new THREE.InstancedMesh(palmFrondGeom, palmFrondMat, pg.list.length);
      fInst.name = `rioPalmFronds_${pg.name}`;
      fInst.renderOrder = 2;
      for (let i = 0; i < pg.list.length; i++) {
        const p = pg.list[i];
        this.dummy.position.set(p.x, p.y, p.z);
        if (p.leanRad && p.leanAzimuth !== undefined) {
          // Tilt top (+Y) toward local -X (-R = Atlantic Ocean) rotated by leanAzimuth, while spinning crown by p.yaw!
          palmQAz.setFromAxisAngle(palmAxisY, p.leanAzimuth);
          palmQLean.setFromAxisAngle(palmAxisZ, p.leanRad);
          palmQYaw.setFromAxisAngle(palmAxisY, p.yaw);
          this.dummy.quaternion.copy(palmQAz).multiply(palmQLean).multiply(palmQYaw);
        } else {
          this.dummy.rotation.set(0, p.yaw, 0);
        }
        this.dummy.scale.set(p.s, p.sY ?? p.s, p.s);
        this.dummy.updateMatrix();
        tInst.setMatrixAt(i, this.dummy.matrix);
        fInst.setMatrixAt(i, this.dummy.matrix);
      }
      tInst.instanceMatrix.needsUpdate = true;
      fInst.instanceMatrix.needsUpdate = true;
      tInst.computeBoundingSphere();
      fInst.computeBoundingSphere();
      tInst.frustumCulled = true;
      fInst.frustumCulled = true;
      this.group.add(tInst, fInst);
      if (pg.name === 'SaoConradoBarra') {
        this.scJoaBarraNearObjects.push(tInst, fInst);
      }
    }

    // ------------------------------------------------------------------------
    // 16. FINAL STATIC SCENE HYGIENE (SHADOWS OFF, BOUNDING SPHERES, STATIC MATRICES)
    // ------------------------------------------------------------------------
    const dynamicNodes = new Set<THREE.Object3D>([
      this.group,
      this.skyCloudDome,
    ]);
    this.group.traverse((obj) => {
      obj.castShadow = false;
      obj.receiveShadow = false;
      if (obj instanceof THREE.InstancedMesh && obj.boundingSphere === null) {
        obj.computeBoundingSphere();
      }
      if (!dynamicNodes.has(obj)) {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      }
    });
    this.group.updateMatrixWorld(true);
    // Apply initial macro-sector visibility at start line s = 0 (Orla active, distant SC/Joá/Barra culled)
    this.applySectorCulling(0, true);
  }

  private applySectorCulling(distanceMeters: number, force: boolean): void {
    // Macro-sector distance culling (ZERO allocations, pure .visible toggle):
    // - Orla fine props visible for s < 2850 m (entire 2.16 km Orla + Mirante + early Niemeyer)
    // - Mirante/Niemeyer mid-distance props visible for 1250 m < s < 5600 m (> 850 m lead time before Mirante, culled across Ipanema/Leblon)
    // - São Conrado / Joá / Barra close props & tunnel portals visible for s > 2400 m (100% culled across Orla)
    const showOrlaNear = distanceMeters < 2850;
    if (force || showOrlaNear !== this.lastOrlaNearVisible) {
      this.lastOrlaNearVisible = showOrlaNear;
      for (let i = 0; i < this.orlaNearObjects.length; i++) {
        this.orlaNearObjects[i].visible = showOrlaNear;
      }
    }
    const showMiranteNiemeyer = distanceMeters > 1250 && distanceMeters < 5600;
    if (force || showMiranteNiemeyer !== this.lastMiranteNiemeyerVisible) {
      this.lastMiranteNiemeyerVisible = showMiranteNiemeyer;
      for (let i = 0; i < this.miranteNiemeyerNearObjects.length; i++) {
        this.miranteNiemeyerNearObjects[i].visible = showMiranteNiemeyer;
      }
    }
    const showScJoaNear = distanceMeters > 2400;
    if (force || showScJoaNear !== this.lastScJoaNearVisible) {
      this.lastScJoaNearVisible = showScJoaNear;
      for (let i = 0; i < this.scJoaBarraNearObjects.length; i++) {
        this.scJoaBarraNearObjects[i].visible = showScJoaNear;
      }
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public syncSkyToCamera(camPos: THREE.Vector3): void {
    // Strictly center sky dome on active camera position (0 allocations -> ZERO far-plane Moon slicing in chase or free-cam!)
    this.skyCloudDome.position.copy(camPos);
  }

  public update(
    elapsedSec: number,
    distanceMeters: number,
    _atmosphere: RioAtmosphereSample
  ): void {
    if (!this.group.visible) return;

    // 0. Macro-sector distance culling (ZERO allocations — pure boolean .visible toggle!)
    this.applySectorCulling(distanceMeters, false);

    // 1. Fallback spline tracking for skyCloudDome (overridden by exact syncSkyToCamera(camera.position) every render frame)
    sampleRioSplineInto(this.updateFrameScratch, clampRioSprintS(distanceMeters));
    this.skyCloudDome.position.set(
      this.updateFrameScratch.posX,
      this.updateFrameScratch.posY,
      this.updateFrameScratch.posZ
    );

    // 2. Subtle animated nocturnal ocean, periodic CPU-reduced highp shader clock & pulsing Rush barrier chevrons (ZERO allocations)
    const wrappedTime = elapsedSec % 6283.185307179586;
    rioGlobalLightUniforms.uTime.value = wrappedTime;
    rioLiveShaderUniforms.uTime.value = wrappedTime;
    this.oceanMat.emissiveIntensity = 0.02 + 0.005 * Math.sin(wrappedTime * 1.4);
    if (this.rushBarrierMat) {
      this.rushBarrierMat.emissiveIntensity = 0.38 + 0.10 * Math.sin(elapsedSec * 2.6);
    }

    // 3. Street & Rioluz LED 4500K-5000K luminaires (ZERO allocations)
    this.lampGlowMat.emissiveIntensity = 1.25;
    this.tunnelLedMat.emissiveIntensity = 1.6;
  }

  public dispose(): void {
    // Strictly detach all children before disposing GPU buffers/textures (WebGL2 hygiene)
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.terrain.dispose();
    for (let i = 0; i < this.textures.length; i++) {
      this.textures[i].dispose();
    }
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
    }
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
    }
  }
}
