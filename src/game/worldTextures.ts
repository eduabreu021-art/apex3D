import * as THREE from 'three';

// ==================== PUBLIC PBR TEXTURE BUNDLE TYPES ====================

export interface WorldPbrMapSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface WorldGuardrailMapSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export interface WorldBuildingFacadeSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface WorldSignMapSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export interface WorldOceanMapSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface WorldTextureSuite {
  asphalt: WorldPbrMapSet;
  concreteBarrier: WorldPbrMapSet;
  guardrail: WorldGuardrailMapSet;
  curb: WorldPbrMapSet;
  viaductConcrete: WorldPbrMapSet;
  buildings: [
    WorldBuildingFacadeSet, // 0: Corporate Glass Tower
    WorldBuildingFacadeSet, // 1: Commercial / Residential Night Block
    WorldBuildingFacadeSet, // 2: Industrial / Retro Shuto Expressway
    WorldBuildingFacadeSet, // 3: Distant High-Contrast Skyline
  ];
  gantryTruss: WorldPbrMapSet;
  gantrySigns: {
    c1: WorldSignMapSet;
    shibaura: WorldSignMapSet;
    oceanDrive: WorldSignMapSet;
  };
  foliageFrond: THREE.CanvasTexture;
  palmBark: THREE.CanvasTexture;
  ocean: WorldOceanMapSet;
  garageFloor: WorldPbrMapSet;
  garageWall: WorldPbrMapSet;
  dispose: () => void;
}

// ==================== DETERMINISTIC PERIODIC NOISE HELPERS ====================

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * 2D periodic value noise that tiles 100% seamlessly at (periodX, periodY).
 */
function periodicNoise2D(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed: number
): number {
  const gx = ((x % periodX) + periodX) % periodX;
  const gy = ((y % periodY) + periodY) % periodY;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = (x0 + 1) % periodX;
  const y1 = (y0 + 1) % periodY;
  const sx = smoothstep(gx - x0);
  const sy = smoothstep(gy - y0);

  const n00 = hash2D(x0, y0, seed);
  const n10 = hash2D(x1, y0, seed);
  const n01 = hash2D(x0, y1, seed);
  const n11 = hash2D(x1, y1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function periodicFbm2D(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise2D(u * fx, v * fy, fx, fy, seed + o * 97) * amp;
    norm += amp;
    fx *= 2;
    fy *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function nextRand(rng: { s: number }): number {
  rng.s = (Math.imul(rng.s, 1664525) + 1013904223) >>> 0;
  return rng.s / 4294967296;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

// ==================== 1. SEAMLESS NIGHT ASPHALT PBR (512x1024) ====================

function createAsphaltPbrSet(anisotropy: number): WorldPbrMapSet {
  const w = 512;
  const h = 1024;
  const [diffCanvas, diffCtx] = makeCanvas(w, h);
  const [roughCanvas, roughCtx] = makeCanvas(w, h);
  const [bumpCanvas, bumpCtx] = makeCanvas(w, h);

  const diffImg = diffCtx.createImageData(w, h);
  const roughImg = roughCtx.createImageData(w, h);
  const bumpImg = bumpCtx.createImageData(w, h);
  const dData = diffImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  // 3 lanes: centers at u = 1/6, 3/6, 5/6; twin tire tracks offset ±0.068 around each lane center
  const tireTrackCenters = [0.105, 0.232, 0.432, 0.568, 0.768, 0.895];

  for (let y = 0; y < h; y++) {
    const v = y / h; // Periodic in [0, 1) -> 100% seamless vertically
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;

      // Multi-scale periodic aggregate noise (seamless vertically & horizontally)
      const macro = periodicFbm2D(u, v, 8, 16, 3, 101);
      const mid = periodicFbm2D(u, v, 32, 64, 2, 211);
      const fine = hash2D(x, y, 307);
      const microSpeck = hash2D(x >> 1, y >> 1, 419);

      // Tire wear track intensity (6 realistic polished/darkened wheel paths across 3 lanes)
      let trackMask = 0;
      for (let t = 0; t < tireTrackCenters.length; t++) {
        const du = Math.abs(u - tireTrackCenters[t]);
        if (du < 0.065) {
          const g = Math.exp(-(du * du) / (2 * 0.025 * 0.025));
          if (g > trackMask) trackMask = g;
        }
      }

      // Subtle damp sheen patches along the wheel ruts & outer drainage channels
      const puddleNoise = periodicFbm2D(u, v, 4, 8, 3, 523);
      const dampPatch = THREE.MathUtils.smoothstep(puddleNoise, 0.52, 0.76);
      const edgeDarken =
        u < 0.045
          ? 1 - (0.045 - u) / 0.045 * 0.22
          : u > 0.955
            ? 1 - (u - 0.955) / 0.045 * 0.22
            : 1.0;

      // Dark graphite-charcoal mineral asphalt diffuse
      const grit = (fine - 0.5) * 14 + (microSpeck - 0.5) * 9 + (mid - 0.5) * 12 + (macro - 0.5) * 10;
      const rutDarken = trackMask * 8.5 + dampPatch * 4.5;
      const baseLum = (42 + grit - rutDarken) * edgeDarken;

      dData[idx] = clampByte(baseLum * 0.92);
      dData[idx + 1] = clampByte(baseLum * 0.98);
      dData[idx + 2] = clampByte(baseLum * 1.12);
      dData[idx + 3] = 255;

      // Roughness map: dry rough asphalt (~0.84) vs polished tire ruts & damp streaks (~0.24..0.36)
      const dryRough = 0.84 + (fine - 0.5) * 0.08 + (macro - 0.5) * 0.06;
      const polishedFactor = Math.min(1, trackMask * 0.78 + dampPatch * (0.34 + trackMask * 0.42));
      const roughVal = THREE.MathUtils.clamp(
        dryRough - polishedFactor * 0.54,
        0.22,
        0.92
      );
      const rByte = clampByte(roughVal * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      // Micro-bump height map (mineral stone aggregate)
      const bumpVal =
        128 +
        (fine - 0.5) * 76 +
        (microSpeck - 0.5) * 44 +
        (mid - 0.5) * 28 -
        trackMask * 14;
      const bByte = clampByte(bumpVal);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Rare thin tar repair seams (drawn wrapped vertically so 100% seamless)
  const drawSeamlessTarCrack = (
    startX: number,
    startY: number,
    steps: number,
    seed: number
  ) => {
    const rng = { s: seed };
    const pts: Array<[number, number]> = [];
    let cx = startX;
    let cy = startY;
    for (let s = 0; s < steps; s++) {
      pts.push([cx, cy]);
      cx += (nextRand(rng) - 0.5) * 14;
      cy += 9 + nextRand(rng) * 8;
    }
    const drawAtOffset = (yOff: number) => {
      diffCtx.strokeStyle = 'rgba(13, 16, 22, 0.72)';
      diffCtx.lineWidth = 2.1;
      diffCtx.lineCap = 'round';
      diffCtx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        if (i === 0) diffCtx.moveTo(px, py + yOff);
        else diffCtx.lineTo(px, py + yOff);
      }
      diffCtx.stroke();

      // Glossy bitumen tar seam in roughnessMap (smoother than dry stone)
      roughCtx.strokeStyle = 'rgb(64, 64, 64)';
      roughCtx.lineWidth = 2.6;
      roughCtx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        if (i === 0) roughCtx.moveTo(px, py + yOff);
        else roughCtx.lineTo(px, py + yOff);
      }
      roughCtx.stroke();

      // Slight recessed groove in bumpMap
      bumpCtx.strokeStyle = 'rgb(52, 52, 52)';
      bumpCtx.lineWidth = 2.0;
      bumpCtx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        if (i === 0) bumpCtx.moveTo(px, py + yOff);
        else bumpCtx.lineTo(px, py + yOff);
      }
      bumpCtx.stroke();
    };
    drawAtOffset(0);
    drawAtOffset(-h);
    drawAtOffset(h);
  };
  drawSeamlessTarCrack(146, 120, 14, 901);
  drawSeamlessTarCrack(358, 560, 16, 947);
  drawSeamlessTarCrack(244, 890, 12, 991);

  // Subtle horizontal asphalt expansion joint (1 per 36m tile, near mid-canvas so zero seam at y=0/h)
  const jointY = 512;
  diffCtx.fillStyle = 'rgba(14, 18, 25, 0.55)';
  diffCtx.fillRect(0, jointY - 1, w, 3);
  roughCtx.fillStyle = 'rgb(76, 76, 76)';
  roughCtx.fillRect(0, jointY - 2, w, 4);
  bumpCtx.fillStyle = 'rgb(44, 44, 44)';
  bumpCtx.fillRect(0, jointY - 1, w, 3);

  // Crisp continuous outer road boundary lines (solid off-white with subtle tire wear)
  const drawWornSolidEdgeLine = (xCenter: number, lineW: number, color: string) => {
    diffCtx.fillStyle = color;
    diffCtx.fillRect(xCenter - lineW * 0.5, 0, lineW, h);
    roughCtx.fillStyle = 'rgb(168, 168, 168)';
    roughCtx.fillRect(xCenter - lineW * 0.5, 0, lineW, h);
    bumpCtx.fillStyle = 'rgb(148, 148, 148)';
    bumpCtx.fillRect(xCenter - lineW * 0.5, 0, lineW, h);
    // Subtle micro-chipped wear dots along paint line (periodic vertically)
    const rng = { s: Math.round(xCenter * 31) };
    diffCtx.fillStyle = 'rgba(26, 32, 42, 0.42)';
    for (let i = 0; i < 64; i++) {
      const wy = Math.floor(nextRand(rng) * h);
      const wx = xCenter - lineW * 0.5 + nextRand(rng) * lineW;
      const rw = 1.5 + nextRand(rng) * 3.0;
      const rh = 2 + nextRand(rng) * 5;
      diffCtx.fillRect(wx, wy, rw, rh);
    }
  };
  drawWornSolidEdgeLine(18, 8, 'rgba(214, 224, 236, 0.86)');
  drawWornSolidEdgeLine(w - 18, 8, 'rgba(214, 224, 236, 0.86)');
  // Thin amber-yellow inner shoulder warning stripe inside left coastal line
  drawWornSolidEdgeLine(30, 3, 'rgba(224, 166, 46, 0.52)');

  // Lightly worn dashed lane dividers separating the 3 lanes (exact integer 4 cycles per 1024px -> 100% seamless)
  const laneXs = [Math.round(w / 3), Math.round((w * 2) / 3)];
  const dashPeriod = h / 4; // 256px exact divisor of 1024
  const dashLen = 114;
  const wearRng = { s: 4411 };
  for (let l = 0; l < laneXs.length; l++) {
    const lx = laneXs[l];
    for (let d = 0; d < 4; d++) {
      const dy = d * dashPeriod + 36;
      diffCtx.fillStyle = 'rgba(212, 222, 234, 0.82)';
      diffCtx.fillRect(lx - 4, dy, 8, dashLen);
      roughCtx.fillStyle = 'rgb(160, 160, 160)';
      roughCtx.fillRect(lx - 4, dy, 8, dashLen);
      bumpCtx.fillStyle = 'rgb(146, 146, 146)';
      bumpCtx.fillRect(lx - 4, dy, 8, dashLen);

      // Light tire scuff wear speckles across each dash
      diffCtx.fillStyle = 'rgba(28, 34, 44, 0.45)';
      for (let s = 0; s < 14; s++) {
        const sx = lx - 4 + nextRand(wearRng) * 8;
        const sy = dy + nextRand(wearRng) * dashLen;
        diffCtx.fillRect(sx, sy, 2 + nextRand(wearRng) * 3, 3 + nextRand(wearRng) * 6);
      }
    }
  }

  // Crisp road surface markings (forward lane arrow & expressway limit legend, once per 36m cycle)
  const drawLaneForwardArrow = (cx: number, cy: number) => {
    const drawShape = (ctx: CanvasRenderingContext2D, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      // Road V increases forward along -Z, Canvas Y=0 is top (V=1 with flipY=true), so arrow points UP (-Y)
      ctx.moveTo(cx, cy - 58);
      ctx.lineTo(cx + 22, cy - 18);
      ctx.lineTo(cx + 9, cy - 18);
      ctx.lineTo(cx + 9, cy + 54);
      ctx.lineTo(cx - 9, cy + 54);
      ctx.lineTo(cx - 9, cy - 18);
      ctx.lineTo(cx - 22, cy - 18);
      ctx.closePath();
      ctx.fill();
    };
    drawShape(diffCtx, 'rgba(202, 214, 228, 0.48)');
    drawShape(roughCtx, 'rgb(166, 166, 166)');
    drawShape(bumpCtx, 'rgb(142, 142, 142)');
  };
  drawLaneForwardArrow(Math.round(w * 0.167), 270);
  drawLaneForwardArrow(Math.round(w * 0.833), 270);

  // Subtle stenciled expressway speed / route marking in center lane
  diffCtx.save();
  diffCtx.fillStyle = 'rgba(206, 216, 228, 0.40)';
  diffCtx.font = '900 44px sans-serif';
  diffCtx.textAlign = 'center';
  diffCtx.textBaseline = 'middle';
  diffCtx.scale(0.86, 1.42);
  diffCtx.fillText('C1', (w * 0.5) / 0.86, 755 / 1.42);
  diffCtx.restore();

  return {
    map: finalizeTexture(diffCanvas, true, anisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, anisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, anisotropy),
  };
}

// ==================== 2. JERSEY CONCRETE BARRIER, GUARD-RAIL & WEATHRED CURBS ====================

/**
 * NOTE on ribbon UV orientation in renderer3d.ts:
 * For concrete walls & guard-rails:
 *   U (canvas X, 0 -> w) runs VERTICALLY from barrier bottom (u=0) to top (u=1).
 *   V (canvas Y, 0 -> h) runs LONGITUDINALLY along the track distance (tiles seamlessly).
 */
function createConcreteBarrierPbrSet(anisotropy: number): WorldPbrMapSet {
  const w = 512; // U = bottom (0) to top (512)
  const h = 256; // V = longitudinal along track (seamless)
  const [diffCanvas, diffCtx] = makeCanvas(w, h);
  const [roughCanvas, roughCtx] = makeCanvas(w, h);
  const [bumpCanvas, bumpCtx] = makeCanvas(w, h);

  const diffImg = diffCtx.createImageData(w, h);
  const roughImg = roughCtx.createImageData(w, h);
  const bumpImg = bumpCtx.createImageData(w, h);
  const dData = diffImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w; // 0 = base at asphalt, 1 = concrete coping top
      const idx = (y * w + x) * 4;

      const grain = periodicFbm2D(u, v, 16, 8, 3, 601);
      const fine = hash2D(x, y, 617);

      // Strong baked ambient occlusion & road-spray grime near the base (u = 0..0.32)
      const baseAo = THREE.MathUtils.smoothstep(u, 0.0, 0.34);
      const topHighlight = THREE.MathUtils.smoothstep(u, 0.82, 1.0) * 14;
      const stain = periodicFbm2D(u * 0.5, v, 4, 8, 2, 631);
      const grimeDark = (1 - baseAo) * (46 + stain * 22);

      // Subtle dark rubber tire-scuff band around bumper height (u = 0.24..0.52)
      const scuffBand = Math.exp(-Math.pow((u - 0.36) / 0.10, 2));
      const scuffStreak = THREE.MathUtils.smoothstep(periodicFbm2D(u * 2, v, 4, 4, 2, 653), 0.42, 0.72);
      const scuffDark = scuffBand * scuffStreak * 34;

      const lum = 108 + (grain - 0.5) * 26 + (fine - 0.5) * 12 + topHighlight - grimeDark - scuffDark;
      dData[idx] = clampByte(lum * 0.94);
      dData[idx + 1] = clampByte(lum * 0.98);
      dData[idx + 2] = clampByte(lum * 1.07);
      dData[idx + 3] = 255;

      // Roughness: concrete (~0.84), rubber tire scuffs slightly smoother (~0.56)
      const roughVal = THREE.MathUtils.clamp(
        0.84 + (grain - 0.5) * 0.12 - scuffBand * scuffStreak * 0.26,
        0.52,
        0.95
      );
      const rByte = clampByte(roughVal * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      const bByte = clampByte(128 + (grain - 0.5) * 62 + (fine - 0.5) * 32);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Horizontal black-rubber scrape streaks running longitudinally along V (canvas Y)
  const rng = { s: 707 };
  for (let i = 0; i < 8; i++) {
    const sx = 122 + nextRand(rng) * 136;
    const sy = nextRand(rng) * h;
    const len = 34 + nextRand(rng) * 72;
    const drawScuff = (yOff: number) => {
      diffCtx.fillStyle = 'rgba(14, 17, 22, 0.34)';
      diffCtx.fillRect(sx, sy + yOff, 3 + nextRand(rng) * 4, len);
    };
    drawScuff(0);
    drawScuff(-h);
    drawScuff(h);
  }

  // Crisp precast concrete panel expansion joints (horizontal lines in canvas = vertical seams on wall!)
  const seamYs = [0, 128];
  for (const sy of seamYs) {
    diffCtx.fillStyle = 'rgba(12, 16, 24, 0.78)';
    diffCtx.fillRect(0, sy, w, 4);
    diffCtx.fillStyle = 'rgba(176, 190, 208, 0.24)';
    diffCtx.fillRect(0, sy + 4, w, 2);

    bumpCtx.fillStyle = 'rgb(28, 28, 28)';
    bumpCtx.fillRect(0, sy, w, 4);
    bumpCtx.fillStyle = 'rgb(180, 180, 180)';
    bumpCtx.fillRect(0, sy + 4, w, 2);
  }

  // Formwork tie-bolt dimples near upper-mid concrete face
  for (const sy of [64, 192]) {
    for (const sx of [210, 390]) {
      diffCtx.fillStyle = 'rgba(20, 26, 36, 0.65)';
      diffCtx.beginPath();
      diffCtx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      diffCtx.fill();
      bumpCtx.fillStyle = 'rgb(36, 36, 36)';
      bumpCtx.beginPath();
      bumpCtx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      bumpCtx.fill();
    }
  }

  // Top bevel coping shadow line along u ≈ 0.90
  diffCtx.fillStyle = 'rgba(16, 22, 34, 0.45)';
  diffCtx.fillRect(w * 0.88, 0, 5, h);
  bumpCtx.fillStyle = 'rgb(64, 64, 64)';
  bumpCtx.fillRect(w * 0.88, 0, 5, h);

  return {
    map: finalizeTexture(diffCanvas, true, anisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, anisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, anisotropy),
  };
}

function createGuardrailPbrSet(anisotropy: number): WorldGuardrailMapSet {
  const w = 512; // U = bottom (0) to top (512) of W-beam corrugated steel blade
  const h = 256; // V = longitudinal along track (seamless)
  const [diffCanvas, diffCtx] = makeCanvas(w, h);
  const [roughCanvas, roughCtx] = makeCanvas(w, h);
  const [bumpCanvas, bumpCtx] = makeCanvas(w, h);
  const [emisCanvas, emisCtx] = makeCanvas(w, h);

  const diffImg = diffCtx.createImageData(w, h);
  const roughImg = roughCtx.createImageData(w, h);
  const bumpImg = bumpCtx.createImageData(w, h);
  const dData = diffImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  // Classic W-beam corrugated metallic highway guard-rail profile along U (x)
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;

      // Double-wave corrugated steel profile (peaks around u=0.22 & 0.78, valley at u=0.50)
      const wave = Math.cos((u - 0.5) * Math.PI * 4) * 0.5 + 0.5;
      const edgeLip = u < 0.08 || u > 0.92 ? -0.35 : 0;
      const profile = THREE.MathUtils.clamp(0.45 + (1 - wave) * 0.55 + edgeLip, 0.08, 1.0);

      // Brushed galvanized steel streaking along V + subtle road grime at bottom edge
      const brush = periodicFbm2D(u * 2, v, 16, 4, 2, 733);
      const wear = periodicFbm2D(u, v, 8, 8, 2, 751);
      const bottomDirt = (1 - THREE.MathUtils.smoothstep(u, 0.0, 0.25)) * 28;

      const metalLum = (118 + profile * 68 + (brush - 0.5) * 18 - (wear > 0.68 ? 16 : 0) - bottomDirt);
      dData[idx] = clampByte(metalLum * 0.94);
      dData[idx + 1] = clampByte(metalLum * 0.98);
      dData[idx + 2] = clampByte(metalLum * 1.06);
      dData[idx + 3] = 255;

      // Roughness: brushed galvanized steel (~0.32..0.48), grime valleys slightly rougher
      const roughVal = THREE.MathUtils.clamp(
        0.34 + (1 - profile) * 0.16 + (wear - 0.5) * 0.14 + (bottomDirt / 28) * 0.2,
        0.24,
        0.72
      );
      const rByte = clampByte(roughVal * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      // Corrugated W-beam bump map
      const bByte = clampByte(36 + profile * 192 + (brush - 0.5) * 14);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Overlapping steel splice joints + hex bolt heads along V (every 128px)
  for (const sy of [12, 140]) {
    diffCtx.fillStyle = 'rgba(18, 24, 34, 0.62)';
    diffCtx.fillRect(16, sy, w - 32, 4);
    bumpCtx.fillStyle = 'rgb(42, 42, 42)';
    bumpCtx.fillRect(16, sy, w - 32, 4);
    for (const bx of [92, 164, 348, 420]) {
      diffCtx.fillStyle = '#475569';
      diffCtx.beginPath();
      diffCtx.arc(bx, sy + 12, 5, 0, Math.PI * 2);
      diffCtx.fill();
      bumpCtx.fillStyle = 'rgb(235, 235, 235)';
      bumpCtx.beginPath();
      bumpCtx.arc(bx, sy + 12, 5.5, 0, Math.PI * 2);
      bumpCtx.fill();
    }
  }

  // Emissive map: black base + spaced highway retro-reflective delineator markers inside W-beam center groove
  emisCtx.fillStyle = '#000000';
  emisCtx.fillRect(0, 0, w, h);

  const drawReflectorTab = (cy: number, hexColor: string, glowColor: string) => {
    const cx = w * 0.5;
    const tw = 74;
    const th = 22;
    // Housing frame on diffuse
    diffCtx.fillStyle = '#1e293b';
    diffCtx.fillRect(cx - tw * 0.5 - 4, cy - th * 0.5 - 3, tw + 8, th + 6);
    diffCtx.fillStyle = hexColor;
    diffCtx.fillRect(cx - tw * 0.5, cy - th * 0.5, tw, th);

    // Subtle soft glow + crisp core on emissiveMap
    const g = emisCtx.createRadialGradient(cx, cy, 4, cx, cy, tw * 0.8);
    g.addColorStop(0, glowColor);
    g.addColorStop(0.55, hexColor);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    emisCtx.fillStyle = g;
    emisCtx.fillRect(cx - tw, cy - th * 1.4, tw * 2, th * 2.8);
    emisCtx.fillStyle = glowColor;
    emisCtx.fillRect(cx - tw * 0.45, cy - th * 0.42, tw * 0.9, th * 0.84);
  };
  drawReflectorTab(76, '#f59e0b', '#fde68a');
  drawReflectorTab(204, '#e2e8f0', '#f8fafc');

  return {
    map: finalizeTexture(diffCanvas, true, anisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, anisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, anisotropy),
    emissiveMap: finalizeTexture(emisCanvas, true, anisotropy),
  };
}

function createWeatheredCurbPbrSet(anisotropy: number): WorldPbrMapSet {
  const w = 256;
  const h = 256;
  const [diffCanvas, diffCtx] = makeCanvas(w, h);
  const [roughCanvas, roughCtx] = makeCanvas(w, h);
  const [bumpCanvas, bumpCtx] = makeCanvas(w, h);

  const diffImg = diffCtx.createImageData(w, h);
  const roughImg = roughCtx.createImageData(w, h);
  const bumpImg = bumpCtx.createImageData(w, h);
  const dData = diffImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const isRed = y < h / 2;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;

      const grain = periodicFbm2D(u, v, 12, 12, 3, 811);
      const fine = hash2D(x, y, 823);

      // Granulated concrete base peeking through worn paint edges
      const concreteLum = 104 + (grain - 0.5) * 32 + (fine - 0.5) * 18;
      const paintR = isRed ? 156 : 194;
      const paintG = isRed ? 40 : 204;
      const paintB = isRed ? 44 : 216;

      // Rubber tire skid wear concentrated near road-facing edge & block joints
      const edgeWear = Math.exp(-Math.pow((u - 0.72) / 0.24, 2));
      const scuffNoise = THREE.MathUtils.smoothstep(periodicFbm2D(u * 2, v, 6, 8, 2, 839), 0.44, 0.76);
      const rubberMark = edgeWear * scuffNoise * 0.62;
      const paintChip = THREE.MathUtils.smoothstep(grain, 0.66, 0.82) * 0.45;

      let r = paintR * (1 - paintChip) + concreteLum * paintChip + (fine - 0.5) * 12;
      let g = paintG * (1 - paintChip) + concreteLum * paintChip + (fine - 0.5) * 12;
      let b = paintB * (1 - paintChip) + concreteLum * paintChip + (fine - 0.5) * 12;

      // Darken with rubber apex scuffs
      r = r * (1 - rubberMark) + 20 * rubberMark;
      g = g * (1 - rubberMark) + 23 * rubberMark;
      b = b * (1 - rubberMark) + 28 * rubberMark;

      // Subtle concrete block bevel joint at y = 0, 128
      const distJoint = Math.min(y % 128, 128 - (y % 128));
      const jointAo = distJoint < 3 ? 0.55 + (distJoint / 3) * 0.45 : 1.0;

      dData[idx] = clampByte(r * jointAo);
      dData[idx + 1] = clampByte(g * jointAo);
      dData[idx + 2] = clampByte(b * jointAo);
      dData[idx + 3] = 255;

      // Rough concrete paint (~0.84), rubber scuffs slightly smoother (~0.58)
      const rByte = clampByte((0.86 - rubberMark * 0.28 + (fine - 0.5) * 0.08) * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      const bByte = clampByte((128 + (grain - 0.5) * 68 + (fine - 0.5) * 34) * jointAo);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    map: finalizeTexture(diffCanvas, true, anisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, anisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, anisotropy),
  };
}

// ==================== 3. STRUCTURAL VIADUCT CONCRETE (512x256) ====================

function createViaductConcretePbrSet(anisotropy: number): WorldPbrMapSet {
  const w = 512;
  const h = 256;
  const [diffCanvas, diffCtx] = makeCanvas(w, h);
  const [roughCanvas, roughCtx] = makeCanvas(w, h);
  const [bumpCanvas, bumpCtx] = makeCanvas(w, h);

  const diffImg = diffCtx.createImageData(w, h);
  const roughImg = roughCtx.createImageData(w, h);
  const bumpImg = bumpCtx.createImageData(w, h);
  const dData = diffImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;

      const grain = periodicFbm2D(u, v, 10, 8, 3, 1201);
      const streak = periodicFbm2D(u * 0.4, v * 3.0, 4, 16, 2, 1217);
      const fine = hash2D(x, y, 1229);

      // Deep under-deck AO gradient (darkened along top/under-overhang edges)
      const deckAo = 0.62 + 0.38 * Math.sin(u * Math.PI);
      const waterStain = THREE.MathUtils.smoothstep(streak, 0.56, 0.82) * 20;
      const lum = (74 + (grain - 0.5) * 22 + (fine - 0.5) * 10 - waterStain) * deckAo;

      dData[idx] = clampByte(lum * 0.88);
      dData[idx + 1] = clampByte(lum * 0.96);
      dData[idx + 2] = clampByte(lum * 1.12);
      dData[idx + 3] = 255;

      const rByte = clampByte((0.86 + (grain - 0.5) * 0.1) * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      const bByte = clampByte(128 + (grain - 0.5) * 58 + (fine - 0.5) * 26);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Prestressed structural formwork ribs & recessed panel joints
  for (const sy of [0, 64, 128, 192]) {
    diffCtx.fillStyle = 'rgba(10, 14, 22, 0.72)';
    diffCtx.fillRect(0, sy, w, 3);
    bumpCtx.fillStyle = 'rgb(34, 34, 34)';
    bumpCtx.fillRect(0, sy, w, 3);
  }
  for (const sx of [128, 256, 384]) {
    diffCtx.fillStyle = 'rgba(12, 17, 26, 0.52)';
    diffCtx.fillRect(sx, 0, 3, h);
    bumpCtx.fillStyle = 'rgb(54, 54, 54)';
    bumpCtx.fillRect(sx, 0, 3, h);
  }

  return {
    map: finalizeTexture(diffCanvas, true, anisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, anisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, anisotropy),
  };
}

// ==================== 4. FOUR ARCHITECTURAL BUILDING FACADES (512x512) ====================

/**
 * Facade 0: Corporate Glass Curtain-Wall Tower
 * Low-roughness architectural glass panels catching envMap + full lit office floor bands.
 */
function createCorporateGlassFacade(anisotropy: number): WorldBuildingFacadeSet {
  const size = 512;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [emisCanvas, emisCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);

  // Dark anodized structural aluminum mullion grid base
  diffCtx.fillStyle = '#0d1524';
  diffCtx.fillRect(0, 0, size, size);
  emisCtx.fillStyle = '#000000';
  emisCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = 'rgb(184, 184, 184)'; // Structural mullions matte-satin
  roughCtx.fillRect(0, 0, size, size);

  const floors = 16;
  const cols = 12;
  const floorH = size / floors; // 32px
  const colW = size / cols;
  const rng = { s: 20261 };

  for (let f = 0; f < floors; f++) {
    const fy = f * floorH;
    const isMechFloor = f === 0 || f === 8;
    const floorLitProb = isMechFloor ? 0.08 : nextRand(rng) < 0.42 ? 0.85 : 0.24;
    const floorTempWarm = nextRand(rng) < 0.36;

    // Horizontal aluminum spandrel slab between floors
    diffCtx.fillStyle = '#182438';
    diffCtx.fillRect(0, fy, size, 9);
    diffCtx.fillStyle = '#24344f';
    diffCtx.fillRect(0, fy + 8, size, 2);
    roughCtx.fillStyle = 'rgb(168, 168, 168)';
    roughCtx.fillRect(0, fy, size, 10);

    for (let c = 0; c < cols; c++) {
      const cx = Math.floor(c * colW) + 3;
      const cw = Math.ceil(colW) - 5;
      const wy = fy + 11;
      const wh = floorH - 13;

      // Reflective curtain-wall glass pane (low roughness ~0.14..0.22 reacts to PMREM envMap!)
      const glassGrad = diffCtx.createLinearGradient(cx, wy, cx, wy + wh);
      glassGrad.addColorStop(0, '#1e3554');
      glassGrad.addColorStop(0.55, '#13243b');
      glassGrad.addColorStop(1, '#0c182a');
      diffCtx.fillStyle = glassGrad;
      diffCtx.fillRect(cx, wy, cw, wh);

      roughCtx.fillStyle = isMechFloor ? 'rgb(142, 142, 142)' : 'rgb(38, 38, 38)';
      roughCtx.fillRect(cx, wy, cw, wh);

      if (isMechFloor) {
        // Mechanical louver vents
        diffCtx.fillStyle = '#090e18';
        for (let lv = 2; lv < wh - 2; lv += 4) {
          diffCtx.fillRect(cx + 2, wy + lv, cw - 4, 2);
        }
        continue;
      }

      const lit = nextRand(rng) < floorLitProb;
      if (lit) {
        const bright = 0.65 + nextRand(rng) * 0.35;
        const topCol = floorTempWarm
          ? `rgba(255, 224, 160, ${(0.88 * bright).toFixed(2)})`
          : `rgba(206, 234, 255, ${(0.90 * bright).toFixed(2)})`;
        const botCol = floorTempWarm
          ? `rgba(204, 138, 58, ${(0.64 * bright).toFixed(2)})`
          : `rgba(116, 174, 228, ${(0.66 * bright).toFixed(2)})`;

        // Ceiling strip illumination inside glass office
        const eGrad = emisCtx.createLinearGradient(cx, wy, cx, wy + wh);
        eGrad.addColorStop(0.0, topCol);
        eGrad.addColorStop(0.45, topCol);
        eGrad.addColorStop(1.0, botCol);
        emisCtx.fillStyle = eGrad;
        emisCtx.fillRect(cx + 1, wy + 1, cw - 2, wh - 2);

        // Interior desk/partition silhouette breaking flat yellow/blue rectangles
        const divX = cx + 4 + Math.floor(nextRand(rng) * (cw - 10));
        emisCtx.fillStyle = 'rgba(10, 16, 28, 0.52)';
        emisCtx.fillRect(divX, wy + Math.floor(wh * 0.45), 3, Math.ceil(wh * 0.55));
        emisCtx.fillRect(cx + 1, wy + wh - 4, cw - 2, 3);

        diffCtx.fillStyle = floorTempWarm ? '#3a342c' : '#263b54';
        diffCtx.fillRect(cx + 1, wy + 1, cw - 2, wh - 2);
      }
    }
  }

  // Subtle vertical structural corner fin highlights
  diffCtx.fillStyle = '#22324d';
  diffCtx.fillRect(0, 0, 5, size);
  diffCtx.fillRect(size - 5, 0, 5, size);

  const map = finalizeTexture(diffCanvas, true, anisotropy);
  const emissiveMap = finalizeTexture(emisCanvas, true, anisotropy);
  const roughnessMap = finalizeTexture(roughCanvas, false, anisotropy);
  map.repeat.set(1, 2);
  emissiveMap.repeat.set(1, 2);
  roughnessMap.repeat.set(1, 2);
  return { map, emissiveMap, roughnessMap };
}

/**
 * Facade 1: Nocturnal Commercial / Residential Concrete Building
 * Detailed apartment windows with blinds, rich color/intensity variation & lit ground lobby.
 */
function createCommercialResidentialFacade(anisotropy: number): WorldBuildingFacadeSet {
  const size = 512;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [emisCanvas, emisCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);

  // Dark textured architectural concrete base
  diffCtx.fillStyle = '#192130';
  diffCtx.fillRect(0, 0, size, size);
  emisCtx.fillStyle = '#000000';
  emisCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = 'rgb(212, 212, 212)';
  roughCtx.fillRect(0, 0, size, size);

  const rng = { s: 30377 };
  // Concrete panel noise & subtle grime
  for (let i = 0; i < 600; i++) {
    const px = nextRand(rng) * size;
    const py = nextRand(rng) * size;
    const pw = 6 + nextRand(rng) * 24;
    const ph = 4 + nextRand(rng) * 16;
    const shade = 20 + Math.floor(nextRand(rng) * 20);
    diffCtx.fillStyle = `rgba(${shade}, ${shade + 7}, ${shade + 18}, 0.25)`;
    diffCtx.fillRect(px, py, pw, ph);
  }

  const floors = 12;
  const cols = 8;
  const floorH = size / floors;
  const colW = size / cols;

  // Vertical concrete pilasters
  for (let c = 0; c <= cols; c++) {
    const px = Math.floor(c * colW);
    diffCtx.fillStyle = '#243044';
    diffCtx.fillRect(px - 3, 0, 6, size);
    diffCtx.fillStyle = '#0d131f';
    diffCtx.fillRect(px + 3, 0, 2, size);
  }

  const roomPalettes = [
    ['#ffd782', '#d98a2b'], // Warm tungsten living room
    ['#f8c67e', '#b56e24'], // Soft amber bedroom
    ['#d4ebff', '#7bb3e6'], // Cool fluorescent kitchen
    ['#9bd6ff', '#4b86bf'], // TV-blue evening glow
    ['#ffbfa0', '#c46a49'], // Warm peach lamp
  ];

  for (let f = 0; f < floors; f++) {
    const fy = Math.floor(f * floorH);
    const isGroundLobby = f === floors - 1;

    // Concrete balcony ledge / floor slab shadow
    diffCtx.fillStyle = '#29364d';
    diffCtx.fillRect(0, fy, size, 6);
    diffCtx.fillStyle = '#0b101b';
    diffCtx.fillRect(0, fy + 6, size, 4);

    if (isGroundLobby) {
      // Lit commercial storefront / lobby band across bottom floor
      for (let c = 0; c < cols; c++) {
        const sx = Math.floor(c * colW) + 6;
        const sw = Math.floor(colW) - 12;
        const sy = fy + 10;
        const sh = Math.floor(floorH) - 12;
        const isWarm = c % 2 === 0;
        const lg = emisCtx.createLinearGradient(sx, sy, sx, sy + sh);
        lg.addColorStop(0, isWarm ? '#ffe29f' : '#bae6fd');
        lg.addColorStop(1, isWarm ? '#d97706' : '#38bdf8');
        emisCtx.fillStyle = lg;
        emisCtx.fillRect(sx, sy, sw, sh);

        diffCtx.fillStyle = '#2b3d54';
        diffCtx.fillRect(sx, sy, sw, sh);
        roughCtx.fillStyle = 'rgb(44, 44, 44)';
        roughCtx.fillRect(sx, sy, sw, sh);

        // Awning / glass mullion bar
        emisCtx.fillStyle = 'rgba(10, 14, 22, 0.65)';
        emisCtx.fillRect(sx, sy + 5, sw, 3);
        emisCtx.fillRect(sx + sw * 0.5 - 1, sy, 2, sh);
      }
      continue;
    }

    for (let c = 0; c < cols; c++) {
      const wx = Math.floor(c * colW) + 9;
      const ww = Math.floor(colW) - 18;
      const wy = fy + 12;
      const wh = Math.floor(floorH) - 16;

      // Recessed dark window frame
      diffCtx.fillStyle = '#090e18';
      diffCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      diffCtx.fillStyle = '#152236';
      diffCtx.fillRect(wx, wy, ww, wh);
      roughCtx.fillStyle = 'rgb(46, 46, 46)';
      roughCtx.fillRect(wx, wy, ww, wh);

      const litRoll = nextRand(rng);
      if (litRoll < 0.44) {
        const pal = roomPalettes[Math.floor(nextRand(rng) * roomPalettes.length)];
        const intensity = 0.48 + nextRand(rng) * 0.52;
        const eg = emisCtx.createLinearGradient(wx, wy, wx, wy + wh);
        eg.addColorStop(0, pal[0]);
        eg.addColorStop(1, pal[1]);
        emisCtx.save();
        emisCtx.globalAlpha = intensity;
        emisCtx.fillStyle = eg;
        emisCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        emisCtx.restore();

        // Partially drawn venetian blinds or window cross-mullion
        const blindDrop = nextRand(rng) < 0.55 ? Math.floor(wh * (0.28 + nextRand(rng) * 0.35)) : 0;
        if (blindDrop > 0) {
          emisCtx.fillStyle = 'rgba(14, 18, 28, 0.56)';
          for (let by = wy + 2; by < wy + blindDrop; by += 3) {
            emisCtx.fillRect(wx + 1, by, ww - 2, 1.5);
          }
        }
        // Center vertical sash bar
        emisCtx.fillStyle = 'rgba(8, 12, 20, 0.72)';
        emisCtx.fillRect(wx + Math.floor(ww * 0.5) - 1, wy, 2, wh);
      } else {
        // Dark window catches subtle sky gradient reflection
        diffCtx.fillStyle = '#1c314d';
        diffCtx.fillRect(wx + 1, wy + 1, ww - 2, Math.floor(wh * 0.38));
      }
    }
  }

  const map = finalizeTexture(diffCanvas, true, anisotropy);
  const emissiveMap = finalizeTexture(emisCanvas, true, anisotropy);
  const roughnessMap = finalizeTexture(roughCanvas, false, anisotropy);
  map.repeat.set(1, 2);
  emissiveMap.repeat.set(1, 2);
  roughnessMap.repeat.set(1, 2);
  return { map, emissiveMap, roughnessMap };
}

/**
 * Facade 2: Industrial / Retro Shuto Expressway Tower
 * Metallic horizontal siding, subtle vertical pipes, restrained Wangan vertical signage in emissiveMap.
 */
function createIndustrialRetroFacade(anisotropy: number): WorldBuildingFacadeSet {
  const size = 512;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [emisCanvas, emisCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);

  diffCtx.fillStyle = '#161e2c';
  diffCtx.fillRect(0, 0, size, size);
  emisCtx.fillStyle = '#000000';
  emisCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = 'rgb(132, 132, 132)'; // Brushed industrial steel siding
  roughCtx.fillRect(0, 0, size, size);

  // Horizontal ribbed metallic cladding bands
  for (let y = 0; y < size; y += 8) {
    diffCtx.fillStyle = y % 16 === 0 ? '#202c40' : '#131b29';
    diffCtx.fillRect(0, y, size, 4);
    roughCtx.fillStyle = y % 16 === 0 ? 'rgb(112, 112, 112)' : 'rgb(162, 162, 162)';
    roughCtx.fillRect(0, y, size, 4);
  }

  // Industrial vertical piping / conduit stacks along left & right edges
  const pipeXs = [26, 40, size - 44, size - 30];
  for (const px of pipeXs) {
    const pg = diffCtx.createLinearGradient(px - 4, 0, px + 4, 0);
    pg.addColorStop(0, '#0d131f');
    pg.addColorStop(0.45, '#3b4c68');
    pg.addColorStop(1, '#0d131f');
    diffCtx.fillStyle = pg;
    diffCtx.fillRect(px - 4, 0, 8, size);
    roughCtx.fillStyle = 'rgb(88, 88, 88)';
    roughCtx.fillRect(px - 4, 0, 8, size);
  }

  // Horizontal service catwalk bands & narrow industrial ribbon windows
  const rng = { s: 40499 };
  const rows = 10;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const ry = Math.floor(r * rowH);
    // Steel service beam
    diffCtx.fillStyle = '#0c111b';
    diffCtx.fillRect(0, ry, size, 7);
    diffCtx.fillStyle = '#2d3d56';
    diffCtx.fillRect(0, ry + 7, size, 2);

    // Ribbon window strip
    const wy = ry + 14;
    const wh = 16;
    for (let s = 0; s < 6; s++) {
      const sx = 64 + s * 56;
      const sw = 44;
      diffCtx.fillStyle = '#0b121e';
      diffCtx.fillRect(sx, wy, sw, wh);
      roughCtx.fillStyle = 'rgb(44, 44, 44)';
      roughCtx.fillRect(sx, wy, sw, wh);

      if (nextRand(rng) < 0.36) {
        const isAmber = nextRand(rng) < 0.55;
        emisCtx.fillStyle = isAmber ? 'rgba(245, 178, 66, 0.82)' : 'rgba(154, 218, 255, 0.78)';
        emisCtx.fillRect(sx + 2, wy + 2, sw - 4, wh - 4);
        emisCtx.fillStyle = 'rgba(10, 14, 22, 0.55)';
        emisCtx.fillRect(sx + sw * 0.5 - 1, wy, 2, wh);
      }
    }
  }

  // Contained vertical Shuto/Wangan glowing sign blade on right side (clean, non-intrusive)
  const signX = size - 108;
  const signY = 58;
  const signW = 46;
  const signH = 270;
  drawRoundedRectPath(diffCtx, signX - 4, signY - 4, signW + 8, signH + 8, 4);
  diffCtx.fillStyle = '#090e18';
  diffCtx.fill();

  drawRoundedRectPath(diffCtx, signX, signY, signW, signH, 3);
  diffCtx.fillStyle = '#0c2334';
  diffCtx.fill();

  drawRoundedRectPath(emisCtx, signX, signY, signW, signH, 3);
  emisCtx.fillStyle = '#0a2538';
  emisCtx.fill();
  emisCtx.strokeStyle = '#38bdf8';
  emisCtx.lineWidth = 3;
  emisCtx.stroke();

  const chars = ['首', '都', '高', 'C', '1'];
  emisCtx.fillStyle = '#bae6fd';
  emisCtx.font = '900 28px sans-serif';
  emisCtx.textAlign = 'center';
  emisCtx.textBaseline = 'middle';
  for (let i = 0; i < chars.length; i++) {
    emisCtx.fillText(chars[i], signX + signW * 0.5, signY + 34 + i * 50);
  }

  // Small restrained amber exit/bay box on lower left
  drawRoundedRectPath(emisCtx, 66, size - 118, 96, 30, 3);
  emisCtx.fillStyle = '#3a1d06';
  emisCtx.fill();
  emisCtx.strokeStyle = '#f59e0b';
  emisCtx.lineWidth = 2;
  emisCtx.stroke();
  emisCtx.fillStyle = '#fde68a';
  emisCtx.font = '900 15px sans-serif';
  emisCtx.fillText('BAY C1', 114, size - 102);

  const map = finalizeTexture(diffCanvas, true, anisotropy);
  const emissiveMap = finalizeTexture(emisCanvas, true, anisotropy);
  const roughnessMap = finalizeTexture(roughCanvas, false, anisotropy);
  map.repeat.set(1, 2);
  emissiveMap.repeat.set(1, 2);
  roughnessMap.repeat.set(1, 2);
  return { map, emissiveMap, roughnessMap };
}

/**
 * Facade 3: High-Contrast Distant Skyline Parallax Facade
 * Optimized bold architectural silhouette with crisp nocturnal light bands for deep city parallax.
 */
function createDistantSkylineFacade(anisotropy: number): WorldBuildingFacadeSet {
  const size = 512;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [emisCanvas, emisCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);

  const bgGrad = diffCtx.createLinearGradient(0, 0, 0, size);
  bgGrad.addColorStop(0, '#121e33');
  bgGrad.addColorStop(1, '#080e1a');
  diffCtx.fillStyle = bgGrad;
  diffCtx.fillRect(0, 0, size, size);

  emisCtx.fillStyle = '#000000';
  emisCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = 'rgb(148, 148, 148)';
  roughCtx.fillRect(0, 0, size, size);

  const rng = { s: 50539 };
  const rows = 24;
  const cols = 16;
  const rowH = size / rows;
  const colW = size / cols;

  // Crisp top crown accent line
  emisCtx.fillStyle = 'rgba(125, 211, 252, 0.72)';
  emisCtx.fillRect(10, 8, size - 20, 5);

  for (let r = 1; r < rows; r++) {
    const ry = Math.floor(r * rowH) + 5;
    const bandActive = nextRand(rng) < 0.56;
    const warmBand = nextRand(rng) < 0.48;
    for (let c = 0; c < cols; c++) {
      const cx = Math.floor(c * colW) + 5;
      const cw = Math.floor(colW) - 9;
      const ch = Math.floor(rowH) - 10;

      if (bandActive && nextRand(rng) < 0.62) {
        const b = 0.45 + nextRand(rng) * 0.55;
        emisCtx.fillStyle = warmBand
          ? `rgba(251, 191, 78, ${b.toFixed(2)})`
          : `rgba(186, 226, 255, ${b.toFixed(2)})`;
        emisCtx.fillRect(cx, ry, cw, ch);
      } else {
        diffCtx.fillStyle = '#182840';
        diffCtx.fillRect(cx, ry, cw, ch);
      }
    }
  }

  const map = finalizeTexture(diffCanvas, true, anisotropy);
  const emissiveMap = finalizeTexture(emisCanvas, true, anisotropy);
  const roughnessMap = finalizeTexture(roughCanvas, false, anisotropy);
  map.repeat.set(1, 2);
  emissiveMap.repeat.set(1, 2);
  roughnessMap.repeat.set(1, 2);
  return { map, emissiveMap, roughnessMap };
}

// ==================== 5. GANTRY STEEL TRUSS & BACKLIT EXPRESSWAY SIGNS ====================

function createGantryTrussPbrSet(anisotropy: number): WorldPbrMapSet {
  const size = 256;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size, size);

  diffCtx.fillStyle = '#141d2c';
  diffCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = 'rgb(165, 165, 165)';
  roughCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = 'rgb(64, 64, 64)';
  bumpCtx.fillRect(0, 0, size, size);

  // Steel box-truss diagonal X-bracing & perimeter flange beams
  const drawTrussBeam = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    color: string,
    bumpCol: string
  ) => {
    diffCtx.strokeStyle = color;
    diffCtx.lineWidth = width;
    diffCtx.beginPath();
    diffCtx.moveTo(x0, y0);
    diffCtx.lineTo(x1, y1);
    diffCtx.stroke();

    roughCtx.strokeStyle = 'rgb(96, 96, 96)';
    roughCtx.lineWidth = width;
    roughCtx.beginPath();
    roughCtx.moveTo(x0, y0);
    roughCtx.lineTo(x1, y1);
    roughCtx.stroke();

    bumpCtx.strokeStyle = bumpCol;
    bumpCtx.lineWidth = width;
    bumpCtx.beginPath();
    bumpCtx.moveTo(x0, y0);
    bumpCtx.lineTo(x1, y1);
    bumpCtx.stroke();
  };

  // Diagonal lattice struts
  for (let cell = 0; cell < 2; cell++) {
    const x0 = cell * 128;
    const x1 = x0 + 128;
    drawTrussBeam(x0 + 10, 14, x1 - 10, size - 14, 14, '#29384f', 'rgb(196, 196, 196)');
    drawTrussBeam(x1 - 10, 14, x0 + 10, size - 14, 14, '#334561', 'rgb(212, 212, 212)');
    drawTrussBeam(x0, 0, x0, size, 16, '#394c69', 'rgb(224, 224, 224)');
  }
  // Top & bottom heavy flange chords
  drawTrussBeam(0, 12, size, 12, 22, '#3d5170', 'rgb(235, 235, 235)');
  drawTrussBeam(0, size - 12, size, size - 12, 22, '#354763', 'rgb(235, 235, 235)');

  // Rivet dots along flanges
  for (let rx = 16; rx < size; rx += 32) {
    for (const ry of [12, size - 12]) {
      diffCtx.fillStyle = '#647996';
      diffCtx.beginPath();
      diffCtx.arc(rx, ry, 3, 0, Math.PI * 2);
      diffCtx.fill();
      bumpCtx.fillStyle = 'rgb(255, 255, 255)';
      bumpCtx.beginPath();
      bumpCtx.arc(rx, ry, 3.2, 0, Math.PI * 2);
      bumpCtx.fill();
    }
  }

  return {
    map: finalizeTexture(diffCanvas, true, anisotropy),
    roughnessMap: finalizeTexture(roughCanvas, false, anisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, anisotropy),
  };
}

function createBacklitGantrySignSet(
  routeCode: string,
  titleEn: string,
  titleJp: string,
  subLabel: string,
  bgTopHex: string,
  bgBotHex: string,
  badgeHex: string,
  anisotropy: number
): WorldSignMapSet {
  const w = 512;
  const h = 256;
  const [diffCanvas, diffCtx] = makeCanvas(w, h);
  const [emisCanvas, emisCtx] = makeCanvas(w, h);

  const paintSign = (ctx: CanvasRenderingContext2D, isEmissive: boolean) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, bgTopHex);
    grad.addColorStop(1, bgBotHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle overhead floodlight cone gradient illuminating the top-center of the board
    const spot = ctx.createRadialGradient(w * 0.5, 26, 20, w * 0.5, 110, 290);
    spot.addColorStop(0, isEmissive ? 'rgba(220, 244, 255, 0.34)' : 'rgba(220, 244, 255, 0.16)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, w, h);

    // Crisp retro-reflective border frame
    drawRoundedRectPath(ctx, 10, 10, w - 20, h - 20, 10);
    ctx.strokeStyle = isEmissive ? '#e2f2ff' : '#eef6ff';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Route shield badge (left side)
    drawRoundedRectPath(ctx, 28, 30, 88, 72, 10);
    ctx.fillStyle = badgeHex;
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(routeCode, 72, 68);

    // High-legibility bold destination header (English + Japanese)
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 42px sans-serif';
    ctx.fillText(titleEn, 134, 62);

    ctx.fillStyle = '#dbeafe';
    ctx.font = '700 22px sans-serif';
    ctx.fillText(titleJp, 136, 104);

    // Horizontal divider + subtitle
    ctx.fillStyle = 'rgba(241, 245, 249, 0.52)';
    ctx.fillRect(28, 128, w - 56, 3);

    ctx.fillStyle = '#fde68a';
    ctx.font = '800 18px sans-serif';
    ctx.fillText(subLabel, 34, 156);

    // 3 crisp downward lane arrows aligned with the 3 highway lanes
    const arrowXs = [108, 256, 404];
    ctx.fillStyle = '#f8fafc';
    for (const ax of arrowXs) {
      ctx.beginPath();
      ctx.moveTo(ax, 224);
      ctx.lineTo(ax - 22, 198);
      ctx.lineTo(ax - 9, 198);
      ctx.lineTo(ax - 9, 174);
      ctx.lineTo(ax + 9, 174);
      ctx.lineTo(ax + 9, 198);
      ctx.lineTo(ax + 22, 198);
      ctx.closePath();
      ctx.fill();
    }
  };

  paintSign(diffCtx, false);
  paintSign(emisCtx, true);

  return {
    map: finalizeTexture(diffCanvas, true, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping),
    emissiveMap: finalizeTexture(
      emisCanvas,
      true,
      anisotropy,
      THREE.ClampToEdgeWrapping,
      THREE.ClampToEdgeWrapping
    ),
  };
}

// ==================== 6. STYLIZED NOCTURNAL PALM FOLIAGE (ALPHA-TEST) & BARK ====================

function createPalmFrondTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // UV layout: U = 0..1 across width (center stem at 0.5), V = 0 (base near trunk) -> 1 (frond tip)
  // Canvas Y = size is V=0 (base), Y = 0 is V=1 (tip)
  const cx = size * 0.5;

  // Central woody midrib rachis
  const ribGrad = ctx.createLinearGradient(0, size, 0, 8);
  ribGrad.addColorStop(0, '#1b3536');
  ribGrad.addColorStop(0.6, '#234a4c');
  ribGrad.addColorStop(1, '#3b7380');
  ctx.strokeStyle = ribGrad;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, size - 4);
  ctx.lineTo(cx, 12);
  ctx.stroke();

  // Feathered palm leaflets fanning left & right with cool moonlit blue-teal rim highlights
  const leafletPairs = 16;
  for (let i = 0; i < leafletPairs; i++) {
    const t = i / (leafletPairs - 1); // 0 = base, 1 = tip
    const yBase = size - 14 - t * (size - 32);
    const envelope = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const leafLen = 28 + envelope * 94;
    const leafDrop = 12 + (1 - t) * 16;
    const leafThick = 7 + envelope * 5;

    for (let side = -1; side <= 1; side += 2) {
      const tipX = cx + side * leafLen;
      const tipY = Math.max(4, yBase - 18 - t * 14 + leafDrop * 0.25);

      const lg = ctx.createLinearGradient(cx, yBase, tipX, tipY);
      lg.addColorStop(0.0, '#10272a');
      lg.addColorStop(0.55, '#193d42');
      lg.addColorStop(0.84, '#295d69');
      // Subtle nocturnal moonlight catch along leaflet tips & outer silhouettes
      lg.addColorStop(1.0, '#5089a6');

      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(cx, yBase + leafThick * 0.45);
      ctx.quadraticCurveTo(
        cx + side * leafLen * 0.52,
        yBase - 16,
        tipX,
        tipY
      );
      ctx.quadraticCurveTo(
        cx + side * leafLen * 0.48,
        yBase - 2,
        cx,
        yBase - leafThick * 0.45
      );
      ctx.closePath();
      ctx.fill();
    }
  }

  return finalizeTexture(
    canvas,
    true,
    anisotropy,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping
  );
}

function createPalmBarkTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);

  ctx.fillStyle = '#1f232c';
  ctx.fillRect(0, 0, w, h);

  // Horizontal palm trunk growth rings with subtle cool moonlit top bevel
  for (let y = 0; y < h; y += 16) {
    ctx.fillStyle = '#14171f';
    ctx.fillRect(0, y, w, 4);
    ctx.fillStyle = '#2d3544';
    ctx.fillRect(0, y + 4, w, 4);
    ctx.fillStyle = '#3b4a5e';
    ctx.fillRect(0, y + 8, w, 2);
  }

  return finalizeTexture(canvas, true, anisotropy);
}

// ==================== 7. ANIMATED COASTAL NIGHT OCEAN (512x512 SEAMLESS) ====================

function createOceanPbrSet(anisotropy: number): WorldOceanMapSet {
  const size = 512;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);

  const diffImg = diffCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const dData = diffImg.data;
  const bData = bumpImg.data;
  const rData = roughImg.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Elongated coastal ocean swells + cross-ripples (100% periodic in U & V)
      const swellA = periodicFbm2D(u, v, 6, 18, 3, 1501);
      const swellB = periodicFbm2D(u + 0.37, v + 0.19, 12, 32, 2, 1559);
      const sineWave =
        Math.sin(v * Math.PI * 16 + Math.sin(u * Math.PI * 6) * 1.4) * 0.5 + 0.5;
      const height = THREE.MathUtils.clamp(swellA * 0.52 + swellB * 0.28 + sineWave * 0.20, 0, 1);

      // Deep nocturnal marine palette with crisp moonlight crest catching
      const crest = THREE.MathUtils.smoothstep(height, 0.58, 0.90);
      const r = 7 + height * 13 + crest * 22;
      const g = 18 + height * 26 + crest * 34;
      const b = 36 + height * 42 + crest * 46;

      dData[idx] = clampByte(r);
      dData[idx + 1] = clampByte(g);
      dData[idx + 2] = clampByte(b);
      dData[idx + 3] = 255;

      // Smooth wave normals via bumpMap
      const bByte = clampByte(height * 255);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;

      // Low-roughness troughs & reflective moonlight ripples (0.14..0.38) reacting to scene envMap
      const roughVal = THREE.MathUtils.clamp(0.38 - crest * 0.24 + (swellB - 0.5) * 0.08, 0.12, 0.44);
      const rByte = clampByte(roughVal * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const map = finalizeTexture(diffCanvas, true, anisotropy);
  const bumpMap = finalizeTexture(bumpCanvas, false, anisotropy);
  const roughnessMap = finalizeTexture(roughCanvas, false, anisotropy);
  map.repeat.set(10, 18);
  bumpMap.repeat.set(10, 18);
  roughnessMap.repeat.set(10, 18);
  return { map, bumpMap, roughnessMap };
}

// ==================== 8. GARAGE SHOWROOM POLISHED CONCRETE & CORRUGATED WALLS ====================

function createGarageFloorPbrSet(anisotropy: number): WorldPbrMapSet {
  const size = 512;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size, size);

  const diffImg = diffCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const dData = diffImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const cloud = periodicFbm2D(u, v, 6, 6, 3, 1801);
      const micro = periodicFbm2D(u, v, 24, 24, 2, 1823);
      const fine = hash2D(x, y, 1847);

      // Sleek dark epoxy-sealed concrete slab
      const lum = 28 + (cloud - 0.5) * 14 + (micro - 0.5) * 8 + (fine - 0.5) * 6;
      dData[idx] = clampByte(lum * 0.90);
      dData[idx + 1] = clampByte(lum * 1.00);
      dData[idx + 2] = clampByte(lum * 1.18);
      dData[idx + 3] = 255;

      // Polished showroom floor roughness variation (0.24..0.52) so cyan ring & car reflect cleanly
      const polish = THREE.MathUtils.smoothstep(cloud, 0.35, 0.72);
      const roughVal = THREE.MathUtils.clamp(0.50 - polish * 0.24 + (micro - 0.5) * 0.08, 0.22, 0.58);
      const rByte = clampByte(roughVal * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      const bByte = clampByte(128 + (micro - 0.5) * 32 + (fine - 0.5) * 18);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Subtle concrete slab control joints
  const joints = [0, 256];
  for (const j of joints) {
    diffCtx.fillStyle = 'rgba(8, 12, 20, 0.72)';
    diffCtx.fillRect(j, 0, 3, size);
    diffCtx.fillRect(0, j, size, 3);

    roughCtx.fillStyle = 'rgb(218, 218, 218)';
    roughCtx.fillRect(j, 0, 4, size);
    roughCtx.fillRect(0, j, size, 4);

    bumpCtx.fillStyle = 'rgb(34, 34, 34)';
    bumpCtx.fillRect(j, 0, 3, size);
    bumpCtx.fillRect(0, j, size, 3);
  }

  // Subtle circular workshop rubber scuffs & bay markings
  diffCtx.strokeStyle = 'rgba(10, 14, 22, 0.34)';
  diffCtx.lineWidth = 6;
  diffCtx.beginPath();
  diffCtx.arc(256, 256, 168, 0.2, 1.35);
  diffCtx.stroke();
  diffCtx.beginPath();
  diffCtx.arc(256, 256, 184, 3.3, 4.4);
  diffCtx.stroke();

  const map = finalizeTexture(diffCanvas, true, anisotropy);
  const roughnessMap = finalizeTexture(roughCanvas, false, anisotropy);
  const bumpMap = finalizeTexture(bumpCanvas, false, anisotropy);
  map.repeat.set(4, 4);
  roughnessMap.repeat.set(4, 4);
  bumpMap.repeat.set(4, 4);
  return { map, roughnessMap, bumpMap };
}

function createGarageCorrugatedWallPbrSet(anisotropy: number): WorldPbrMapSet {
  const size = 512;
  const [diffCanvas, diffCtx] = makeCanvas(size, size);
  const [roughCanvas, roughCtx] = makeCanvas(size, size);
  const [bumpCanvas, bumpCtx] = makeCanvas(size, size);

  const diffImg = diffCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const dData = diffImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  // Vertical industrial corrugated steel sheet panels
  for (let y = 0; y < size; y++) {
    const v = y / size; // 0 = top, 1 = bottom
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Trapezoidal corrugated rib profile (16 vertical ribs per tile)
      const phase = (u * 16) % 1;
      let rib = 0.5;
      if (phase < 0.25) rib = 0.15;
      else if (phase < 0.38) rib = 0.15 + ((phase - 0.25) / 0.13) * 0.85;
      else if (phase < 0.72) rib = 1.0;
      else if (phase < 0.85) rib = 1.0 - ((phase - 0.72) / 0.13) * 0.85;
      else rib = 0.15;

      const brush = periodicFbm2D(u * 2, v, 16, 8, 2, 1907);
      const bottomAo = 1 - THREE.MathUtils.smoothstep(v, 0.78, 1.0) * 0.35;
      const lum = (24 + rib * 24 + (brush - 0.5) * 7) * bottomAo;

      dData[idx] = clampByte(lum * 0.86);
      dData[idx + 1] = clampByte(lum * 0.98);
      dData[idx + 2] = clampByte(lum * 1.20);
      dData[idx + 3] = 255;

      const roughVal = THREE.MathUtils.clamp(0.46 + (1 - rib) * 0.22 + (brush - 0.5) * 0.1, 0.32, 0.76);
      const rByte = clampByte(roughVal * 255);
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;

      const bByte = clampByte(32 + rib * 196);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Horizontal steel sheet overlaps & fastener seams
  for (const hy of [170, 340]) {
    diffCtx.fillStyle = 'rgba(6, 10, 18, 0.75)';
    diffCtx.fillRect(0, hy, size, 4);
    bumpCtx.fillStyle = 'rgb(28, 28, 28)';
    bumpCtx.fillRect(0, hy, size, 4);
  }

  const map = finalizeTexture(diffCanvas, true, anisotropy);
  const roughnessMap = finalizeTexture(roughCanvas, false, anisotropy);
  const bumpMap = finalizeTexture(bumpCanvas, false, anisotropy);
  map.repeat.set(4, 1);
  roughnessMap.repeat.set(4, 1);
  bumpMap.repeat.set(4, 1);
  return { map, roughnessMap, bumpMap };
}

// ==================== MASTER SUITE FACTORY ====================

export function createWorldTextureSuite(maxAnisotropy: number): WorldTextureSuite {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  const asphalt = createAsphaltPbrSet(aniso);
  const concreteBarrier = createConcreteBarrierPbrSet(aniso);
  const guardrail = createGuardrailPbrSet(aniso);
  const curb = createWeatheredCurbPbrSet(aniso);
  const viaductConcrete = createViaductConcretePbrSet(aniso);

  const buildings: WorldTextureSuite['buildings'] = [
    createCorporateGlassFacade(aniso),
    createCommercialResidentialFacade(aniso),
    createIndustrialRetroFacade(aniso),
    createDistantSkylineFacade(aniso),
  ];

  const gantryTruss = createGantryTrussPbrSet(aniso);
  const gantrySigns = {
    c1: createBacklitGantrySignSet(
      'C1',
      'SHUTO LOOP',
      '首都高速 都心環状線',
      'INNER CIRCULAR · EXPRESS LANES',
      '#0b663e',
      '#063d25',
      '#15803d',
      aniso
    ),
    shibaura: createBacklitGantrySignSet(
      '11',
      'SHIBAURA',
      '芝浦 · レインボーブリッジ',
      'BAYSHORE JCT · 2.0 KM',
      '#13478a',
      '#0a2854',
      '#1d4ed8',
      aniso
    ),
    oceanDrive: createBacklitGantrySignSet(
      '86',
      'OCEAN DRIVE',
      'オーシャンドライブ · 湾岸線',
      'COASTAL EXPRESSWAY · KEEP SPEED',
      '#0f5278',
      '#082e47',
      '#0369a1',
      aniso
    ),
  };

  const foliageFrond = createPalmFrondTexture(aniso);
  const palmBark = createPalmBarkTexture(aniso);
  const ocean = createOceanPbrSet(aniso);
  const garageFloor = createGarageFloorPbrSet(aniso);
  const garageWall = createGarageCorrugatedWallPbrSet(aniso);

  const allTextures: THREE.Texture[] = [
    asphalt.map,
    asphalt.roughnessMap,
    asphalt.bumpMap,
    concreteBarrier.map,
    concreteBarrier.roughnessMap,
    concreteBarrier.bumpMap,
    guardrail.map,
    guardrail.roughnessMap,
    guardrail.bumpMap,
    guardrail.emissiveMap,
    curb.map,
    curb.roughnessMap,
    curb.bumpMap,
    viaductConcrete.map,
    viaductConcrete.roughnessMap,
    viaductConcrete.bumpMap,
    ...buildings.flatMap((b) => [b.map, b.emissiveMap, b.roughnessMap]),
    gantryTruss.map,
    gantryTruss.roughnessMap,
    gantryTruss.bumpMap,
    gantrySigns.c1.map,
    gantrySigns.c1.emissiveMap,
    gantrySigns.shibaura.map,
    gantrySigns.shibaura.emissiveMap,
    gantrySigns.oceanDrive.map,
    gantrySigns.oceanDrive.emissiveMap,
    foliageFrond,
    palmBark,
    ocean.map,
    ocean.bumpMap,
    ocean.roughnessMap,
    garageFloor.map,
    garageFloor.roughnessMap,
    garageFloor.bumpMap,
    garageWall.map,
    garageWall.roughnessMap,
    garageWall.bumpMap,
  ];

  return {
    asphalt,
    concreteBarrier,
    guardrail,
    curb,
    viaductConcrete,
    buildings,
    gantryTruss,
    gantrySigns,
    foliageFrond,
    palmBark,
    ocean,
    garageFloor,
    garageWall,
    dispose: () => {
      for (let i = 0; i < allTextures.length; i++) {
        allTextures[i].dispose();
      }
    },
  };
}
