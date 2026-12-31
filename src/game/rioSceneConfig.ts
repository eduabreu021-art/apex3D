/**
 * Contrato Único de Constantes da Cena Rio 3D (Single Source of Truth)
 * Compartilhado exclusivamente entre rioTerrain3d.ts, rioWorld3d.ts e renderer3d.ts
 * para impedir divergências de paleta noturna, exposição AgX e offsets da Orla.
 */

export const RIO_SCENE_CONFIG = {
  lighting: {
    // Paleta oficial de iluminação sódio/âmbar carioca (S3-V1: âmbar rico contra noite azul profunda)
    lampColorHex: 0xff9a36,
    lampColorLinear: [1.0, 0.56, 0.19] as const,
    lampBulbHex: 0xffd082,
    kioskBarGlowHex: 0xffb958,
    lampHaloCoreLinear: [1.0, 0.86, 0.54] as const,
    lampHaloOuterLinear: [1.0, 0.44, 0.08] as const,
    lampConeLinear: [1.0, 0.46, 0.09] as const,
    roadLampHeightM: 7.6,
    ave2LampHeightM: 7.2,
    medianLampArmOffsetM: 1.55,
    ave2PoleSpacingM: 28.0,

    // Atmosfera Noturna Carioca & Exposição AgX (S3-V1: contraste rico sem lavagem cinza/leitosa)
    skyTopLinear: [0.008, 0.018, 0.056] as const,
    skyMidLinear: [0.024, 0.062, 0.148] as const,
    skyHorLinear: [0.062, 0.112, 0.215] as const,
    fogColorLinear: [0.018, 0.044, 0.102] as const,
    fogDensity: 0.00036,
    hemiSkyLinear: [0.085, 0.165, 0.330] as const,
    hemiGroundLinear: [0.075, 0.052, 0.036] as const,
    hemiIntensity: 0.39,
    sunLinear: [0.54, 0.68, 0.95] as const,
    sunIntensity: 0.66,
    sunPosition: [38, 62, -52] as const,
    agxExposure: 1.05,
    tunnelExposure: 1.0,
  },

  orlaGrid: {
    eastMinS: -240.0,
    sandOuterD: -74.0,
    promenadeOuterD: -25.8,
    promenadeInnerD: -19.3,
    cyclewayInnerD: -19.3,
    cyclewayCenterD: -17.95,
    cyclewayOuterD: -16.6,
    pistaPraiaLeftD: -16.35,
    pistaPraiaRightD: -8.05,
    pistaPraiaLaneDividerD: -11.25,
    medianCenterD: -6.65,
    medianLampLeftArmD: -8.2,
    medianLampRightArmD: -5.1,
    asphaltLampLeftD: -8.75,
    asphaltLampRightD: -4.55,
    pistaPrediosLeftD: -5.25,
    pistaPrediosRightD: 5.25,
    rightSidewalkInnerD: 5.5,
    rightSidewalkOuterD: 10.25,
    ave2AsphaltLeftD: 107.0,
    ave2AsphaltRightD: 121.0,
    ave2PoleSouthD: 105.8,
    ave2PoleNorthD: 122.2,
    ave2ShaderLampSouthD: 108.5,
    ave2ShaderLampNorthD: 119.5,
    ave2MidD: 114.0,
  },
} as const;

export function formatGlslFloat(value: number, decimals = 2): string {
  return value.toFixed(decimals);
}

export function formatGlslVec3(
  rgb: readonly [number, number, number],
  decimals = 2
): string {
  return `vec3(${rgb[0].toFixed(decimals)}, ${rgb[1].toFixed(decimals)}, ${rgb[2].toFixed(decimals)})`;
}
