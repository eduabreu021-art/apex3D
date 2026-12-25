/**
 * Contrato Único de Constantes da Cena Rio 3D (Single Source of Truth)
 * Compartilhado exclusivamente entre rioTerrain3d.ts, rioWorld3d.ts e renderer3d.ts
 * para impedir divergências de paleta noturna, exposição AgX e offsets da Orla.
 */

export const RIO_SCENE_CONFIG = {
  lighting: {
    // Paleta oficial de iluminação sódio/âmbar carioca
    lampColorHex: 0xffb85c,
    lampColorLinear: [1.0, 0.72, 0.36] as const,
    lampBulbHex: 0xffe0a8,
    kioskBarGlowHex: 0xffd28a,
    lampHaloCoreLinear: [1.0, 0.92, 0.72] as const,
    lampHaloOuterLinear: [1.0, 0.58, 0.18] as const,
    lampConeLinear: [1.0, 0.54, 0.12] as const,
    roadLampHeightM: 7.6,
    ave2LampHeightM: 7.2,
    medianLampArmOffsetM: 1.55,
    ave2PoleSpacingM: 28.0,

    // Atmosfera Noturna Carioca & Exposição AgX
    skyTopLinear: [0.0157, 0.0314, 0.0784] as const,
    skyMidLinear: [0.0392, 0.0902, 0.1804] as const,
    skyHorLinear: [0.0941, 0.1490, 0.2510] as const,
    fogColorLinear: [0.0314, 0.0667, 0.1333] as const,
    fogDensity: 0.00042,
    hemiSkyLinear: [0.1098, 0.1961, 0.3490] as const,
    hemiGroundLinear: [0.0863, 0.0667, 0.0549] as const,
    hemiIntensity: 0.48,
    sunLinear: [0.6078, 0.7216, 0.9255] as const,
    sunIntensity: 0.78,
    sunPosition: [38, 62, -52] as const,
    agxExposure: 1.12,
    tunnelExposure: 1.04,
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
