import { BONUS_HORIZON_SKY, STAGE_HORIZON_SKY } from './artDirection';
import { BossBodyArchetype, BossLiveryStyle, RIVAL_BOSS_VISUAL_PROFILES } from './constants';
import { ALL_CARS, BONUS_TRACK_ORDER, RIVAL_BOSSES, STAGE_ORDER } from './stages';
import { BonusTrackId, CarId, StageId, TrafficVariant } from './types';

// Procedural 16-bit SNES pixel-art sprite generator using offscreen canvases.
// All sprites use imageSmoothingEnabled = false for razor-sharp pixels.

export interface PlayerCarSprites {
  normal: HTMLCanvasElement;
  left: HTMLCanvasElement;
  right: HTMLCanvasElement;
}

export interface SpriteBank {
  playerCars: Record<CarId, PlayerCarSprites>;
  rivalCars: Record<StageId, PlayerCarSprites>;
  rankingRivalCars: PlayerCarSprites[];
  nemesisCar: PlayerCarSprites;
  yellowCar: HTMLCanvasElement;
  blueCar: HTMLCanvasElement;
  policeFrames: HTMLCanvasElement[];
  policeInterceptorFrames: HTMLCanvasElement[];
  policeSwatFrames: HTMLCanvasElement[];
  ambulanceFrames: HTMLCanvasElement[];
  trafficVariants: Record<TrafficVariant, HTMLCanvasElement>;
  empHeliBody: HTMLCanvasElement;
  jumpRamp: HTMLCanvasElement;
  spikeStrip: HTMLCanvasElement;
  roadblock: HTMLCanvasElement;
  roadsideSign: HTMLCanvasElement;
  roadsideBarrel: HTMLCanvasElement;
  roadsideHydrant: HTMLCanvasElement;
  orangeCatSitFrames: [HTMLCanvasElement, HTMLCanvasElement];
  orangeCatJumpFrames: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  fuelCarFrames: HTMLCanvasElement[];
  fuelCan: HTMLCanvasElement;
  repairWrench: HTMLCanvasElement;
  superRepairKit: HTMLCanvasElement;
  truck: HTMLCanvasElement;
  oilSlick: HTMLCanvasElement;
  cone: HTMLCanvasElement;
  pineTree: HTMLCanvasElement;
  palmTree: HTMLCanvasElement;
  cactus: HTMLCanvasElement;
  rock: HTMLCanvasElement;
  house: HTMLCanvasElement;
  houseBlue: HTMLCanvasElement;
  crowdStand: HTMLCanvasElement;
  umbrellas: HTMLCanvasElement[];
  routeSign: HTMLCanvasElement;
  milePost: HTMLCanvasElement;
  neonSigns: HTMLCanvasElement[];
  helicopter: HTMLCanvasElement;
  containers: HTMLCanvasElement[];
  crane: HTMLCanvasElement;
  streetLight: HTMLCanvasElement;
  building: HTMLCanvasElement;
  jet: HTMLCanvasElement;
  explosionFrames: HTMLCanvasElement[];
  horizons: Record<StageId, HTMLCanvasElement>;
  bonusHorizons: Record<BonusTrackId, HTMLCanvasElement>;
  sectorProps: Record<StageId, HTMLCanvasElement[]>;
  bonusProps: Record<BonusTrackId, HTMLCanvasElement[]>;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function applyMetallicTopDownPolish(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  highlight: string,
  dark: string
): void {
  // Crisp Neo Geo 5-tone specular rim gleam on left shoulder + deep ambient bevel on right flank
  px(ctx, x, y + 2, 1, Math.max(4, h - 5), highlight);
  px(ctx, x + w - 1, y + 2, 1, Math.max(4, h - 5), dark);
  // Bright metallic hood nose specular reflection line
  px(ctx, x + 2, y + 1, Math.max(4, w - 4), 1, '#f8fafc');
  // Subtle panel seam line separating rear deck
  px(ctx, x + 1, y + h - 4, Math.max(4, w - 2), 1, dark);
}

// ==================== SHARED 16-BIT NEO GEO MIRRORED-SYMMETRY VEHICLE HELPERS ====================

function mirrorTrafficLeftToRight(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const half = Math.floor(w / 2);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(ctx.canvas, 0, 0, half, h, 0, 0, half, h);
  ctx.restore();
}

function drawSculptedMirroredBody(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  leftEdgeAt: (y: number) => number,
  yStart: number,
  yEnd: number,
  palette: { outline: string; dark: string; mid: string; light: string; highlight: string }
): void {
  const half = Math.floor(w / 2);
  const centerFillEnd = Math.ceil(w / 2);

  // Pass 1: 1px crisp dark outer outline (left half + nose/tail caps)
  for (let y = yStart; y <= yEnd; y++) {
    const lx = leftEdgeAt(y);
    const prevLx = y > yStart ? leftEdgeAt(y - 1) : lx;
    const nextLx = y < yEnd ? leftEdgeAt(y + 1) : lx;
    const minL = Math.min(lx, prevLx, nextLx);
    px(ctx, minL, y, centerFillEnd - minL, 1, palette.outline);
  }
  const topL = leftEdgeAt(yStart);
  const botL = leftEdgeAt(yEnd);
  px(ctx, topL + 1, Math.max(0, yStart - 1), Math.max(1, centerFillEnd - topL - 1), 1, palette.outline);
  px(ctx, botL + 1, Math.min(h - 1, yEnd + 1), Math.max(1, centerFillEnd - botL - 1), 1, palette.outline);

  // Pass 2: 5-tone metallic interior shading (left half, mirrored afterward)
  for (let y = yStart; y <= yEnd; y++) {
    const lx = leftEdgeAt(y);
    const inStart = lx + 1;
    const inSpan = centerFillEnd - inStart;
    if (inSpan <= 0) continue;

    // Tone 2: dark beveled chassis rim
    px(ctx, inStart, y, inSpan, 1, palette.dark);

    // Tone 3: mid metallic body panel
    if (y > yStart && y < yEnd && inSpan >= 2) {
      px(ctx, inStart + 1, y, inSpan - 1, 1, palette.mid);
    }

    // Tone 4: sculpted hood/roof shoulder crown
    if (y > yStart + 1 && y < yEnd - 1 && inSpan >= 4) {
      px(ctx, inStart + 2, y, inSpan - 2, 1, palette.light);
    }

    // Tone 5: upper metallic specular ridge
    if (y >= yStart + 2 && y <= yStart + Math.floor((yEnd - yStart) * 0.34) && inSpan >= 5) {
      px(ctx, inStart + 3, y, Math.max(1, inSpan - 4), 1, palette.highlight);
    }
  }

  // Subtle hood/trunk seam lines on left half
  const hoodSeamY = yStart + Math.round((yEnd - yStart) * 0.28);
  const trunkSeamY = yEnd - Math.round((yEnd - yStart) * 0.16);
  px(ctx, leftEdgeAt(hoodSeamY) + 2, hoodSeamY, Math.max(1, half - leftEdgeAt(hoodSeamY) - 2), 1, palette.dark);
  px(ctx, leftEdgeAt(trunkSeamY) + 2, trunkSeamY, Math.max(1, half - leftEdgeAt(trunkSeamY) - 2), 1, palette.dark);
}

function applyAsymmetricNeoGeoFinish(
  ctx: CanvasRenderingContext2D,
  w: number,
  leftEdgeAt: (y: number) => number,
  yStart: number,
  yEnd: number,
  highlight: string,
  dark: string
): void {
  // Clean continuous 1px top-left rim edge + subtle right-flank bevel (zero dotted pixel noise)
  for (let y = yStart + 2; y <= yEnd - 2; y++) {
    const lx = leftEdgeAt(y);
    const rx = w - 1 - lx;
    px(ctx, lx + 1, y, 1, 1, highlight);
    px(ctx, rx - 1, y, 1, 1, dark);
  }
  const noseLx = leftEdgeAt(yStart + 2);
  px(ctx, noseLx + 2, yStart + 2, Math.max(3, Math.floor(w * 0.22)), 1, '#f8fafc');
}

function drawArcadeTrapezoidGlass(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  y: number,
  topHalfW: number,
  botHalfW: number,
  h: number,
  glassBase: string,
  glassShine: string
): void {
  for (let row = 0; row < h; row++) {
    const t = h > 1 ? row / (h - 1) : 0;
    const hw = Math.round(topHalfW + (botHalfW - topHalfW) * t);
    const x0 = Math.round(centerX - hw);
    const span = hw * 2;
    px(ctx, x0 - 1, y + row, span + 2, 1, '#080a10');
    if (row > 0 && row < h - 1 && span > 2) {
      px(ctx, x0, y + row, span, 1, glassBase);
    } else if (h <= 3 && span > 2) {
      px(ctx, x0, y + row, span, 1, glassBase);
    }
  }
  // Crisp 2-band Neo Geo diagonal glass reflections
  const innerH = Math.max(1, h - 2);
  const startY = h > 3 ? y + 1 : y;
  for (let row = 0; row < innerH; row++) {
    const gx = Math.round(centerX - Math.min(topHalfW, botHalfW) + 1 + row);
    px(ctx, gx, startY + row, 2, 1, glassShine);
    if (row === 0) {
      px(ctx, gx, startY, 1, 1, '#ffffff');
    }
    if (Math.min(topHalfW, botHalfW) >= 4) {
      const gx2 = gx + 4;
      if (gx2 < centerX + Math.min(topHalfW, botHalfW) - 1) {
        px(ctx, gx2, startY + row, 1, 1, row === 0 ? '#ffffff' : glassShine);
      }
    }
  }
}

function drawLeftHalfWheel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rimColor = '#94a3b8'
): void {
  px(ctx, x, y, w, h, '#080a10');
  if (w >= 2 && h >= 5) {
    px(ctx, x + 1, y + 1, 1, h - 2, '#1e293b');
    px(ctx, x + 1, y + 2, 1, Math.max(1, h - 4), rimColor);
    px(ctx, x + 1, y + 2, 1, 1, '#f8fafc');
  }
}

function buildSportsCar(palette: {
  outline: string;
  dark: string;
  mid: string;
  light: string;
  highlight: string;
  windshield: string;
  windshieldShine: string;
  stripe?: string;
}): HTMLCanvasElement {
  const w = 22;
  const h = 36;
  const [c, ctx] = makeCanvas(w, h);

  // Curved aerodynamic coupe/sedan contour (flared wheel arches, tapered nose & tail)
  const leftEdge = (y: number): number => {
    if (y <= 1) return 5;
    if (y === 2) return 4;
    if (y === 3) return 3;
    if (y >= 4 && y <= 11) return 2; // Front flared fender arch
    if (y >= 12 && y <= 21) return 3; // Sculpted waist
    if (y >= 22 && y <= 30) return 2; // Rear flared quarter arch
    if (y === 31 || y === 32) return 3;
    if (y === 33) return 4;
    return 5;
  };

  // Left-half tires poking cleanly out of wheel wells
  drawLeftHalfWheel(ctx, 0, 5, 3, 7);
  drawLeftHalfWheel(ctx, 0, 23, 3, 7);

  // Left-half sculpted 5-tone metallic chassis
  drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, 34, palette);

  // Left-half side mirror, clean jewel headlight, ruby taillight
  px(ctx, 1, 12, 2, 2, palette.outline);
  px(ctx, 1, 12, 2, 1, palette.light);
  px(ctx, 4, 2, 3, 2, '#fef08a');
  px(ctx, 5, 2, 1, 1, '#ffffff');
  px(ctx, 4, 33, 4, 2, '#dc2626');
  px(ctx, 5, 33, 2, 1, '#fca5a5');

  // Clean flat civilian roof panel on left half
  px(ctx, 5, 17, 6, 7, palette.light);

  // Mirror sculpted left half -> right half!
  mirrorTrafficLeftToRight(ctx, w, h);

  // Optional center stripe (kept strictly for bonus fuel cars, omitted on civilian sedans)
  if (palette.stripe) {
    px(ctx, 10, 2, 2, 9, palette.stripe);
    px(ctx, 10, 17, 2, 7, palette.stripe);
    px(ctx, 10, 27, 2, 6, palette.stripe);
  }

  // Clean 16-bit silhouette rim + crisp trapezoidal windshield & rear glass
  applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, 34, palette.highlight, palette.dark);
  drawArcadeTrapezoidGlass(ctx, 11, 11, 5, 6, 6, palette.windshield, palette.windshieldShine);
  drawArcadeTrapezoidGlass(ctx, 11, 24, 6, 5, 4, palette.windshield, palette.windshieldShine);

  return c;
}

// ==================== 30 ORIGINAL TOP-DOWN PLAYABLE VEHICLES (40x80 16-BIT NEO GEO) ====================
// Rendered into cached 40x80 (1:2 elongated proportion) offscreen canvases with imageSmoothingEnabled = false.
// Uses left-half procedural sculpting + automatic horizontal mirroring, followed by an asymmetric
// Neo Geo lighting & signature detail pass (diagonal glass sheen, #53 badge, blowers, scanners, coils, etc.).

const CAR_SPRITE_W = 40;
const CAR_SPRITE_H = 80;
const CAR_HALF_W = 20;

type CarBodyCategory =
  | 'tuner'
  | 'hatch'
  | 'muscle'
  | 'pickup4x4'
  | 'roadster'
  | 'supercar'
  | 'prototype'
  | 'beetle'
  | 'wagon'
  | 'warrig'
  | 'monster';

interface Car5TonePalette {
  outline: string;
  deepShadow: string;
  dark: string;
  mid: string;
  light: string;
  highlight: string;
  glassDark: string;
  glassMid: string;
  glassShine: string;
}

interface CarDesignConfig {
  category: CarBodyCategory;
  palette: Car5TonePalette;
  dualStripe?: string;
  centerStripe?: string;
  roofColor?: string;
  hoodColor?: string;
  sideAccent?: string;
  wingColor?: string;
  wingStyle?: 'gt' | 'lip' | 'boomerang' | 'split' | 'rally' | 'lmp' | 'none';
  headlight?: string;
  taillight?: string;
  exhaustCount?: 2 | 4;
  blower?: boolean;
  midEngineLouvers?: boolean;
  sideStrakes?: boolean;
  rallyLights?: boolean;
  bullbar?: boolean;
  swatBar?: boolean;
  sharkFin?: string;
  tailfins?: string;
  cockpitSeats?: string;
  fluxCoils?: boolean;
  scannerSlot?: boolean;
  champs53?: boolean;
  ectoGear?: boolean;
  warRig?: boolean;
  monsterTruck?: boolean;
  fullWidthTailbar?: boolean;
  hoodVents?: boolean;
  roofScoop?: boolean;
  sideTrimGlow?: string;
}

type ContourKnot = [y: number, halfW: number];

const BODY_CONTOURS: Record<CarBodyCategory, ContourKnot[]> = {
  // Aerodynamic JDM / Street Tuner coupe with flared arches & pinched waist
  tuner: [
    [3, 6],
    [5, 11],
    [8, 13.5],
    [13, 15.2],
    [19, 15.8],
    [25, 15.0],
    [32, 13.8],
    [46, 14.0],
    [54, 15.8],
    [63, 16.0],
    [70, 14.6],
    [74, 12.2],
    [76, 8.5],
  ],
  // Wide box-flared Group B rally hatch (elongated 1:2, never boxy square)
  hatch: [
    [4, 7.5],
    [6, 12.2],
    [10, 14.2],
    [14, 15.8],
    [24, 15.6],
    [30, 14.6],
    [48, 14.8],
    [54, 16.0],
    [64, 15.8],
    [71, 14.4],
    [74, 12.0],
    [76, 8.5],
  ],
  // Long-hood American Muscle V8 with coke-bottle waist & muscular rear haunches
  muscle: [
    [2, 8],
    [4, 13.5],
    [8, 15.0],
    [13, 15.8],
    [23, 15.6],
    [33, 14.2],
    [47, 14.6],
    [55, 16.5],
    [65, 16.4],
    [72, 14.8],
    [75, 12.5],
    [77, 9.0],
  ],
  // Armored 4x4 Pickup / Tactical SUV (strict 1:2 elongated proportion)
  pickup4x4: [
    [4, 9.5],
    [6, 14.0],
    [11, 15.8],
    [24, 16.0],
    [29, 15.2],
    [51, 15.4],
    [56, 16.2],
    [68, 16.0],
    [74, 14.6],
    [77, 11.5],
  ],
  // Curvy open-top roadster / cruiser with sculpted hips
  roadster: [
    [3, 5.5],
    [6, 11.5],
    [11, 14.5],
    [18, 15.8],
    [25, 14.8],
    [35, 13.4],
    [47, 13.8],
    [56, 16.2],
    [65, 15.8],
    [72, 13.8],
    [75, 10.5],
    [77, 7.0],
  ],
  // Sharp Italian wedge supercar: narrow nose, deep side ducts, wide mid-engine hips
  supercar: [
    [2, 5.0],
    [5, 10.5],
    [10, 14.0],
    [16, 15.8],
    [24, 15.2],
    [32, 14.2],
    [44, 15.2],
    [53, 17.0],
    [64, 16.8],
    [72, 15.2],
    [75, 12.5],
    [77, 9.5],
  ],
  // Futuristic aero dart / LMP prototype with sculpted pontoons & Venturi waist
  prototype: [
    [1, 4.0],
    [4, 9.0],
    [9, 13.8],
    [15, 16.0],
    [24, 15.8],
    [33, 13.6],
    [45, 14.2],
    [54, 16.8],
    [65, 16.8],
    [73, 14.8],
    [76, 11.5],
    [78, 8.0],
  ],
  // Curvy vintage bug coupe (Champs-53) with rounded protruding fenders & running boards
  beetle: [
    [4, 5.5],
    [7, 10.0],
    [12, 14.8],
    [18, 15.4],
    [25, 14.2],
    [32, 12.8],
    [48, 13.0],
    [55, 15.6],
    [63, 15.6],
    [70, 13.4],
    [74, 10.0],
    [76, 6.5],
  ],
  // Long vintage 50s wagon with flaring tailfins (Ecto-59)
  wagon: [
    [2, 8.0],
    [5, 13.5],
    [11, 15.5],
    [23, 15.4],
    [32, 14.6],
    [52, 15.0],
    [62, 16.2],
    [72, 15.8],
    [76, 13.5],
    [78, 9.5],
  ],
  // Armored 6-wheel post-apocalyptic war truck (elongated 1:2)
  warrig: [
    [5, 10.5],
    [8, 14.5],
    [14, 15.4],
    [25, 15.2],
    [31, 14.6],
    [52, 15.0],
    [68, 15.4],
    [75, 14.2],
    [77, 10.5],
  ],
  // Monster truck body (narrower raised pickup cab flanked by huge protruding knobby tires!)
  monster: [
    [6, 8.5],
    [8, 12.0],
    [14, 12.8],
    [28, 12.4],
    [52, 12.6],
    [68, 12.8],
    [73, 11.5],
    [75, 8.5],
  ],
};

function evalHalfWidth(y: number, knots: ContourKnot[]): number {
  if (y < knots[0][0] || y > knots[knots.length - 1][0]) return 0;
  for (let i = 0; i < knots.length - 1; i++) {
    const [y0, w0] = knots[i];
    const [y1, w1] = knots[i + 1];
    if (y >= y0 && y <= y1) {
      const t = y1 === y0 ? 0 : (y - y0) / (y1 - y0);
      return w0 + (w1 - w0) * t;
    }
  }
  return 0;
}

/**
 * Mirrors the left half (x = 0..19) horizontally onto the right half (x = 20..39)
 * pixel-for-pixel with zero blur for exact Neo Geo bilateral chassis symmetry.
 */
function mirrorLeftHalfToRight(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(CAR_SPRITE_W, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(canvas, 0, 0, CAR_HALF_W, CAR_SPRITE_H, 0, 0, CAR_HALF_W, CAR_SPRITE_H);
  ctx.restore();
}

/**
 * Draws a sculpted left-half trapezoidal glass section (windshield or rear window)
 * with dark rubber gasket, A/C-pillar taper, and multi-tone teal-slate glass depth.
 */
function drawLeftHalfTrapezoidGlass(
  ctx: CanvasRenderingContext2D,
  yTop: number,
  yBot: number,
  halfWTop: number,
  halfWBot: number,
  glassDark: string,
  glassMid: string,
  outline = '#080a10'
): void {
  const span = Math.max(1, yBot - yTop);
  for (let y = yTop; y <= yBot; y++) {
    const t = (y - yTop) / span;
    const hw = Math.round(halfWTop + (halfWBot - halfWTop) * t);
    const xLeft = CAR_HALF_W - hw;
    // Outer rubber trim
    px(ctx, xLeft, y, hw, 1, outline);
    if (y > yTop && y < yBot && hw > 2) {
      // Deep gradient teal glass interior
      const tone = t < 0.48 ? glassMid : glassDark;
      px(ctx, xLeft + 2, y, hw - 2, 1, tone);
      // Subtle top-inner rim shading
      if (y === yTop + 1) {
        px(ctx, xLeft + 2, y, hw - 2, 1, glassDark);
      }
    }
  }
}

/**
 * Builds a single sculpted 40x80 16-bit Neo Geo top-down playable car sprite
 * using mirrored left-half sculpting + asymmetric metallic/glass lighting & signature overlays.
 */
function buildSculpted40x80Car(cfg: CarDesignConfig): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(CAR_SPRITE_W, CAR_SPRITE_H);
  const pal = cfg.palette;
  const knots = BODY_CONTOURS[cfg.category];
  const yStart = knots[0][0];
  const yEnd = knots[knots.length - 1][0];

  // -------------------- STEP 1: LEFT-HALF TIRES & WHEEL ARCHES --------------------
  if (cfg.monsterTruck) {
    // Massive oversized knobby monster tires protruding far beyond pickup body
    for (const [ty, th] of [
      [8, 19],
      [50, 19],
    ] as const) {
      px(ctx, 1, ty, 8, th, '#080a10');
      px(ctx, 2, ty + 1, 6, th - 2, '#181c24');
      // Deep knobby tread lugs
      for (let ry = ty + 2; ry < ty + th - 2; ry += 3) {
        px(ctx, 2, ry, 5, 1, '#475569');
        px(ctx, 3, ry + 1, 2, 1, '#090b10');
      }
      // Suspension strut bar connecting tire to chassis
      px(ctx, 8, ty + Math.floor(th / 2) - 1, 4, 3, '#64748b');
      px(ctx, 8, ty + Math.floor(th / 2), 4, 1, '#cbd5e1');
    }
  } else if (cfg.warRig) {
    // 6 heavy armored wheels with steel wheel spikes
    for (const ty of [11, 37, 55]) {
      px(ctx, 2, ty, 5, 12, '#080a10');
      px(ctx, 3, ty + 1, 3, 10, '#1e2430');
      px(ctx, 3, ty + 3, 2, 1, '#64748b');
      px(ctx, 3, ty + 7, 2, 1, '#64748b');
      // Armored hub spike poking out
      px(ctx, 1, ty + 5, 2, 2, '#cbd5e1');
    }
  } else {
    // Standard 4 wide low-profile racing tires tucked tightly inside sculpted wheel wells
    const frontY = cfg.category === 'supercar' || cfg.category === 'prototype' ? 12 : 13;
    const rearY = cfg.category === 'beetle' ? 54 : 53;
    const tireH = cfg.category === 'pickup4x4' ? 14 : 13;
    for (const ty of [frontY, rearY]) {
      const midW = Math.round(evalHalfWidth(ty + Math.floor(tireH / 2), knots));
      const tx = Math.max(1, CAR_HALF_W - midW - 1);
      px(ctx, tx, ty, 4, tireH, '#080a10');
      px(ctx, tx + 1, ty + 1, 2, tireH - 2, '#1c222e');
      // Tread grooves + subtle alloy lip glint
      for (let ry = ty + 2; ry < ty + tireH - 2; ry += 3) {
        px(ctx, tx + 1, ry, 2, 1, '#334155');
      }
      px(ctx, tx + 1, ty + Math.floor(tireH / 2), 1, 2, '#94a3b8');
    }
  }

  // -------------------- STEP 2: LEFT-HALF SCULPTED CHASSIS + 5-TONE METALLIC SHADING --------------------
  for (let y = yStart; y <= yEnd; y++) {
    const hw = Math.round(evalHalfWidth(y, knots));
    if (hw <= 0) continue;
    const xL = CAR_HALF_W - hw;
    const prevHw = Math.round(evalHalfWidth(y - 1, knots));
    const nextHw = Math.round(evalHalfWidth(y + 1, knots));
    const isTopCap = y === yStart || prevHw === 0;
    const isBotCap = y === yEnd || nextHw === 0;

    // 1px continuous dark outer contour (#080a10) following curved silhouette
    px(ctx, xL, y, hw, 1, pal.outline);

    if (!isTopCap && !isBotCap && hw > 2) {
      const innerX = xL + 1;
      const innerW = hw - 1;
      // Tone 1: Deep lower skirt/flank shadow along outer edge
      px(ctx, innerX, y, innerW, 1, pal.deepShadow);

      // Tone 2: Dark curvature bevel (1px inset)
      if (innerW > 1) {
        px(ctx, innerX + 1, y, innerW - 1, 1, pal.dark);
      }

      // Tone 3: Base metallic body paint (2px inset)
      if (innerW > 2) {
        px(ctx, innerX + 2, y, innerW - 2, 1, pal.mid);
      }

      // Tone 4: Raised sculpted fender ridge + hood/deck light plane
      if (innerW > 4) {
        const isFrontArch = y >= 10 && y <= 27;
        const isRearHaunch = y >= 50 && y <= 69;
        const isHoodZone = y >= yStart + 3 && y <= 27;
        const isRearDeck = y >= 58 && y <= yEnd - 4;
        if (isFrontArch || isRearHaunch) {
          // Muscular flared fender ridge highlight
          px(ctx, innerX + 3, y, 2, 1, pal.light);
          if (innerW > 6) {
            px(ctx, innerX + 5, y, innerW - 5, 1, isHoodZone || isRearDeck ? pal.light : pal.mid);
          }
        } else if (isHoodZone || isRearDeck) {
          px(ctx, innerX + 4, y, innerW - 4, 1, pal.light);
        }
      }

      // Tone 5: Sculpted hood crown / center spine metallic highlight
      if (y >= yStart + 5 && y <= 24 && innerW > 7) {
        px(ctx, CAR_HALF_W - Math.min(5, innerW - 5), y, Math.min(5, innerW - 5), 1, pal.highlight);
      }

      // Crisp 1px outer silhouette step guard where contour changes rapidly
      const deltaW = Math.max(Math.abs(hw - prevHw), Math.abs(hw - nextHw));
      if (deltaW >= 2) {
        px(ctx, xL, y, Math.min(hw, deltaW), 1, pal.outline);
      }
    }
  }

  // Optional custom hood color (e.g. Akina Eight-Six carbon panda hood)
  if (cfg.hoodColor) {
    for (let y = yStart + 2; y <= 25; y++) {
      const hw = Math.round(evalHalfWidth(y, knots));
      const hoodW = Math.max(0, hw - 4);
      if (hoodW > 0) {
        px(ctx, CAR_HALF_W - hoodW, y, hoodW, 1, cfg.hoodColor);
      }
    }
    // Hood crease highlight
    px(ctx, CAR_HALF_W - 6, yStart + 5, 1, 16, '#334155');
  }

  // Crisp sporty hood shutlines, front splitter lip & sculpted power-dome crease (left half)
  const hoodEndY = cfg.category === 'supercar' || cfg.category === 'prototype' ? 21 : cfg.category === 'muscle' ? 29 : 25;
  for (let y = yStart + 4; y <= hoodEndY; y++) {
    const hw = Math.round(evalHalfWidth(y, knots));
    if (hw > 6) {
      px(ctx, CAR_HALF_W - hw + 5, y, 1, 1, pal.deepShadow);
      if (y >= yStart + 6 && y <= hoodEndY - 2 && hw > 8) {
        px(ctx, CAR_HALF_W - hw + 6, y, 1, 1, pal.highlight);
      }
    }
  }
  const noseSplitHw = Math.round(evalHalfWidth(yStart + 1, knots));
  if (noseSplitHw > 3) {
    px(ctx, CAR_HALF_W - noseSplitHw + 1, yStart, noseSplitHw - 1, 1, '#1e293b');
  }

  // Side accent skirt / intake duct (left half)
  if (cfg.sideAccent) {
    for (let y = 24; y <= 55; y++) {
      const hw = Math.round(evalHalfWidth(y, knots));
      if (hw > 5) {
        px(ctx, CAR_HALF_W - hw + 2, y, 2, 1, cfg.sideAccent);
      }
    }
  }

  // Iconic horizontal Testa Rossa side strakes (left half)
  if (cfg.sideStrakes) {
    for (let sy = 31; sy <= 53; sy += 3) {
      const hw = Math.round(evalHalfWidth(sy, knots));
      px(ctx, CAR_HALF_W - hw + 2, sy, 4, 1, pal.outline);
      px(ctx, CAR_HALF_W - hw + 3, sy + 1, 3, 1, pal.highlight);
    }
  }

  // Glowing side cyber / flux trim lines (left half)
  if (cfg.sideTrimGlow) {
    for (let y = 20; y <= 60; y++) {
      const hw = Math.round(evalHalfWidth(y, knots));
      if (hw > 5) {
        px(ctx, CAR_HALF_W - hw + 2, y, 1, 1, cfg.sideTrimGlow);
      }
    }
  }

  // Racing stripes (symmetric: dual or center)
  if (cfg.dualStripe) {
    px(ctx, 14, yStart + 2, 4, yEnd - yStart - 4, cfg.dualStripe);
  }
  if (cfg.centerStripe) {
    px(ctx, 18, yStart + 2, 2, yEnd - yStart - 4, cfg.centerStripe);
  }

  // -------------------- STEP 3: CATEGORY-SPECIFIC FRONT DETAILS (BULLBAR, HEADLIGHTS, VENTS) --------------------
  if (cfg.bullbar) {
    // Heavy steel front bullbar / pushbar
    px(ctx, 7, 1, 13, 3, '#080a10');
    px(ctx, 8, 1, 12, 2, '#94a3b8');
    px(ctx, 9, 1, 11, 1, '#f8fafc');
    // Vertical bullbar uprights
    px(ctx, 11, 1, 2, 4, '#64748b');
  }

  if (cfg.warRig) {
    // Spiked armored front ramming plow
    px(ctx, 4, 1, 16, 4, '#080a10');
    px(ctx, 5, 2, 15, 3, '#57534e');
    px(ctx, 6, 2, 14, 1, '#94a3b8');
    // Razor steel teeth
    px(ctx, 5, 0, 2, 3, '#e2e8f0');
    px(ctx, 10, 0, 2, 3, '#e2e8f0');
    px(ctx, 16, 0, 2, 3, '#e2e8f0');
  }

  // Sculpted jewel headlights (left half)
  const headColor = cfg.headlight ?? '#fef08a';
  const headY = cfg.category === 'monster' ? 7 : cfg.warRig ? 6 : yStart + 2;
  const headHw = Math.round(evalHalfWidth(headY + 1, knots));
  const headX = Math.max(5, CAR_HALF_W - headHw + 2);
  if (cfg.category === 'beetle') {
    // Classic round fender headlights
    px(ctx, headX, headY + 2, 4, 4, '#080a10');
    px(ctx, headX + 1, headY + 2, 2, 3, headColor);
    px(ctx, headX + 1, headY + 2, 1, 1, '#ffffff');
  } else if (cfg.scannerSlot) {
    // Stealth recessed LED scanner nose + slim fog pips
    px(ctx, 12, 1, 8, 3, '#080a10');
    px(ctx, 13, 2, 7, 1, '#7f1d1d');
    px(ctx, 16, 2, 4, 1, '#ef4444');
    px(ctx, headX, headY + 2, 3, 2, '#334155');
  } else {
    // Crisp angled multi-pixel arcade headlight cluster (housing + lens + bright specular core)
    px(ctx, headX, headY, 5, 3, '#080a10');
    px(ctx, headX + 1, headY, 4, 2, headColor);
    px(ctx, headX + 1, headY, 2, 1, '#ffffff');
  }

  // Front rally fog-lamp pods (Torino Turbo, Siberia Rally Pro)
  if (cfg.rallyLights) {
    px(ctx, 13, yStart + 1, 3, 2, '#080a10');
    px(ctx, 14, yStart + 1, 2, 1, '#fef9c3');
    px(ctx, 17, yStart + 1, 3, 2, '#080a10');
    px(ctx, 17, yStart + 1, 2, 1, '#ffffff');
  }

  // Sculpted NACA hood air intakes / louver vents (left half)
  if (cfg.hoodVents) {
    px(ctx, 11, yStart + 9, 4, 5, pal.outline);
    px(ctx, 12, yStart + 10, 2, 3, pal.deepShadow);
    px(ctx, 12, yStart + 11, 2, 1, pal.dark);
  }

  // Muscle V8 3D Chrome Supercharger Blower (aligned with drawCarExclusiveOverlay at y=4..13 + ribbed intake housing!)
  if (cfg.blower) {
    // Base manifold housing cutting through the long hood
    px(ctx, 13, 6, 7, 15, '#080a10');
    px(ctx, 14, 7, 6, 13, '#475569');
    // Chrome blower rib fins
    for (let by = 8; by <= 18; by += 2) {
      px(ctx, 15, by, 5, 1, '#cbd5e1');
    }
    // Raised metallic chrome scoop & crimson butterfly throttle intake
    px(ctx, 15, 5, 5, 10, '#94a3b8');
    px(ctx, 16, 6, 4, 8, '#e2e8f0');
    px(ctx, 17, 6, 3, 4, '#ffffff');
    px(ctx, 16, 5, 3, 2, '#dc2626');
    px(ctx, 17, 5, 1, 1, '#fca5a5');
  }

  // War Rig twin chrome V8 engine block + dual vertical exhaust stacks
  if (cfg.warRig) {
    px(ctx, 13, 10, 7, 13, '#080a10');
    px(ctx, 14, 11, 6, 11, '#94a3b8');
    px(ctx, 15, 12, 4, 9, '#e2e8f0');
    px(ctx, 16, 13, 2, 7, '#1e293b');
    // Vertical chrome exhaust stack on left flank
    px(ctx, 4, 34, 3, 10, '#080a10');
    px(ctx, 5, 35, 2, 8, '#cbd5e1');
    px(ctx, 5, 35, 1, 6, '#ffffff');
  }

  // -------------------- STEP 4: CABIN, TRAPEZOIDAL GLASS, ROOF, SIDE MIRRORS & DECK --------------------
  if (cfg.category === 'roadster') {
    // Raked panoramic roadster windshield
    drawLeftHalfTrapezoidGlass(ctx, 25, 33, 11, 12, pal.glassDark, pal.glassMid);
    // Open-top cockpit interior tub
    for (let y = 33; y <= 53; y++) {
      const cw = y < 48 ? 11 : 10;
      px(ctx, CAR_HALF_W - cw, y, cw, 1, '#080a10');
      px(ctx, CAR_HALF_W - cw + 1, y, cw - 1, 1, '#111827');
    }
    // Sculpted bucket seat + headrest + chrome roll hoop (left half)
    const seatCol = cfg.cockpitSeats ?? '#dc2626';
    px(ctx, 11, 36, 7, 13, seatCol);
    px(ctx, 12, 37, 5, 9, '#090b10');
    px(ctx, 13, 38, 4, 7, seatCol);
    px(ctx, 12, 47, 5, 3, '#e2e8f0'); // Chrome rollbar hoop
    px(ctx, 13, 47, 3, 1, '#ffffff');
    // Side mirror
    px(ctx, 4, 29, 3, 3, pal.outline);
    px(ctx, 5, 30, 2, 1, pal.light);
  } else if (cfg.category === 'pickup4x4' && !cfg.swatBar) {
    // Ironclad 4x4: forward cab + chrome roof lightbar + ribbed armored cargo bed
    drawLeftHalfTrapezoidGlass(ctx, 22, 29, 12, 13, pal.glassDark, pal.glassMid);
    // Cab roof (5-tone metallic)
    px(ctx, 7, 29, 13, 13, pal.outline);
    px(ctx, 8, 30, 12, 11, pal.dark);
    px(ctx, 9, 30, 11, 10, pal.mid);
    px(ctx, 10, 31, 10, 8, pal.light);
    px(ctx, 12, 32, 8, 5, pal.highlight);
    // Chrome rollbar with 4 auxiliary roof floodlights (2 on left half -> 4 total!)
    px(ctx, 7, 40, 13, 3, '#080a10');
    px(ctx, 8, 41, 12, 2, '#cbd5e1');
    px(ctx, 10, 39, 3, 3, '#fde047');
    px(ctx, 11, 39, 1, 1, '#ffffff');
    px(ctx, 15, 39, 3, 3, '#fde047');
    px(ctx, 16, 39, 1, 1, '#ffffff');
    // Ribbed dark steel open cargo bed
    px(ctx, 8, 44, 12, 29, '#080a10');
    px(ctx, 9, 45, 11, 27, '#1e293b');
    for (const rx of [11, 14, 17]) {
      px(ctx, rx, 46, 1, 25, '#334155');
    }
    // Bed-mounted spare tire + toolbox detail
    px(ctx, 10, 47, 10, 6, '#334155');
    px(ctx, 11, 48, 8, 4, '#475569');
    // Side mirror
    px(ctx, 3, 25, 3, 4, pal.outline);
    px(ctx, 4, 26, 2, 2, '#cbd5e1');
  } else if (cfg.monsterTruck) {
    // Monster truck raised cab + rollcage + armored bed
    drawLeftHalfTrapezoidGlass(ctx, 25, 31, 9, 10, pal.glassDark, pal.glassMid);
    px(ctx, 10, 31, 10, 14, pal.outline);
    px(ctx, 11, 32, 9, 12, cfg.roofColor ?? '#facc15');
    px(ctx, 13, 33, 7, 9, '#fef08a');
    // Bed + rollbars
    px(ctx, 10, 46, 10, 24, '#080a10');
    px(ctx, 11, 47, 9, 22, '#1e293b');
    px(ctx, 12, 47, 2, 20, '#facc15');
    px(ctx, 15, 48, 5, 18, '#334155');
  } else if (cfg.warRig) {
    // Narrow armored battle cab + rear weathered fuel tanker drum
    drawLeftHalfTrapezoidGlass(ctx, 25, 30, 11, 12, '#7c2d12', '#f97316');
    px(ctx, 8, 30, 12, 16, '#080a10');
    px(ctx, 9, 31, 11, 14, '#292524');
    px(ctx, 11, 32, 9, 11, '#44403c');
    // Rear cylindrical fuel tanker drum
    px(ctx, 9, 47, 11, 26, '#080a10');
    px(ctx, 10, 48, 10, 24, '#7c2d12');
    px(ctx, 12, 49, 8, 22, '#b45309');
    px(ctx, 15, 50, 5, 20, '#f59e0b');
    // Steel tank bands
    px(ctx, 10, 54, 10, 2, '#1c1917');
    px(ctx, 10, 64, 10, 2, '#1c1917');
  } else if (cfg.category === 'wagon') {
    // Ecto-59: long vintage wagon roof + red tailfins + roof gear rack
    drawLeftHalfTrapezoidGlass(ctx, 22, 30, 11, 12, pal.glassDark, pal.glassMid);
    px(ctx, 8, 30, 12, 38, pal.outline);
    px(ctx, 9, 31, 11, 36, pal.dark);
    px(ctx, 10, 31, 10, 36, pal.light);
    px(ctx, 12, 32, 8, 34, pal.highlight);
    // Dramatic crimson rear tailfin running along rear flank
    if (cfg.tailfins) {
      px(ctx, 5, 52, 4, 24, pal.outline);
      px(ctx, 6, 53, 3, 22, cfg.tailfins);
      px(ctx, 7, 54, 1, 20, '#fca5a5');
    }
    // Chrome roof rack rails
    px(ctx, 10, 34, 1, 30, '#64748b');
    // Blue siren lightbar aligned at y=36..43
    px(ctx, 11, 36, 9, 6, '#080a10');
    px(ctx, 12, 37, 7, 4, '#0284c7');
    px(ctx, 13, 38, 4, 2, '#7dd3fc');
    // Side mirror
    px(ctx, 3, 26, 3, 3, pal.outline);
    px(ctx, 4, 27, 2, 1, '#e2e8f0');
  } else {
    // Tuners, Hatches, Muscle V8, Supercars, Prototypes, Beetle, Enforcer SWAT
    const isMidEngine = cfg.category === 'supercar' || cfg.category === 'prototype';
    const isSwat = Boolean(cfg.swatBar);
    const isHatch = cfg.category === 'hatch';
    const isBeetle = cfg.category === 'beetle';

    const wsTop = isMidEngine ? 21 : cfg.category === 'muscle' ? 29 : isSwat ? 23 : isBeetle ? 23 : 26;
    const wsBot = wsTop + (isMidEngine ? 11 : 9);
    const roofBot = isSwat ? 66 : isHatch ? 57 : isMidEngine ? 44 : isBeetle ? 51 : 51;
    const rearGlassBot = isSwat ? 71 : isHatch ? 65 : isMidEngine ? 64 : 61;

    const wsTopW = isMidEngine ? 10 : isBeetle ? 9 : 11;
    const wsBotW = isMidEngine ? 11 : isSwat ? 13 : isBeetle ? 10 : 12;
    const roofW = cfg.sharkFin ? 8 : wsBotW - 1;

    // Front trapezoidal windshield with dark pillars
    drawLeftHalfTrapezoidGlass(ctx, wsTop, wsBot, wsTopW, wsBotW, pal.glassDark, pal.glassMid);

    // Sculpted metallic roof panel (5-tone stepped curvature)
    const roofFillDark = cfg.roofColor ? pal.dark : pal.dark;
    const roofFillMid = cfg.roofColor ?? pal.mid;
    const roofFillLight = cfg.roofColor ? pal.highlight : pal.light;
    for (let y = wsBot; y <= roofBot; y++) {
      const t = (y - wsBot) / Math.max(1, roofBot - wsBot);
      const curW = Math.round(roofW - t * (isMidEngine ? 1.5 : 0.8));
      const rx = CAR_HALF_W - curW;
      px(ctx, rx, y, curW, 1, pal.outline);
      if (curW > 2) {
        px(ctx, rx + 1, y, curW - 1, 1, roofFillDark);
        px(ctx, rx + 2, y, curW - 2, 1, roofFillMid);
      }
      if (curW > 4 && y > wsBot + 1 && y < roofBot - 1) {
        px(ctx, rx + 3, y, curW - 3, 1, roofFillLight);
        if (curW > 6 && !cfg.roofColor) {
          px(ctx, rx + 5, y, curW - 5, 1, pal.highlight);
        }
      }
    }

    // Re-apply racing stripes cleanly across the roof!
    if (cfg.dualStripe && !cfg.champs53) {
      px(ctx, 14, wsBot + 1, 4, roofBot - wsBot - 1, cfg.dualStripe);
    }
    if (cfg.centerStripe) {
      px(ctx, 18, wsBot + 1, 2, roofBot - wsBot - 1, cfg.centerStripe);
    }

    // Side window strips flanking the roof (A/B/C pillar realism!)
    for (let y = wsBot + 1; y <= roofBot - 2; y++) {
      const t = (y - wsBot) / Math.max(1, roofBot - wsBot);
      const curW = Math.round(roofW - t * (isMidEngine ? 1.5 : 0.8));
      const sx = CAR_HALF_W - curW - 2;
      px(ctx, sx, y, 2, 1, pal.glassDark);
      if (y === Math.round((wsBot + roofBot) * 0.5)) {
        // B-pillar divider
        px(ctx, sx, y, 2, 2, pal.outline);
      }
    }

    // Rear glass OR Mid-Engine Louvered Supercar Bay OR Chrono-85 Flux Deck
    if (cfg.fluxCoils) {
      // Chrono-85 stainless-steel rear louver bay + twin glowing cyan flux reactor coils (aligned y=45..64!)
      px(ctx, 9, roofBot, 11, 24, '#080a10');
      px(ctx, 10, roofBot + 1, 10, 22, '#1e293b');
      for (let ly = roofBot + 2; ly <= roofBot + 21; ly += 3) {
        px(ctx, 14, ly, 6, 1, '#475569');
      }
      // Glowing cyan flux coil conduit on left rear deck (mirrors to right!)
      px(ctx, 10, 45, 5, 18, '#083344');
      px(ctx, 11, 46, 3, 16, '#06b6d4');
      px(ctx, 12, 47, 2, 14, '#67e8f9');
      // Gullwing roof center seam
      px(ctx, 19, wsBot, 1, roofBot - wsBot, '#334155');
    } else if (cfg.midEngineLouvers) {
      // Visible V12 mid-engine bay under slatted glass louvers!
      drawLeftHalfTrapezoidGlass(ctx, roofBot, rearGlassBot, roofW - 1, roofW - 3, '#090f1a', '#162336');
      // V12 intake manifold & metallic cylinder head visible through glass
      px(ctx, 14, roofBot + 3, 5, rearGlassBot - roofBot - 6, '#334155');
      px(ctx, 15, roofBot + 4, 3, rearGlassBot - roofBot - 8, '#94a3b8');
      px(ctx, 16, roofBot + 5, 1, rearGlassBot - roofBot - 10, '#ef4444');
      // Horizontal dark aerodynamic louver slats
      for (let ly = roofBot + 3; ly < rearGlassBot - 1; ly += 3) {
        px(ctx, 12, ly, 8, 1, '#080a10');
      }
    } else if (!isSwat) {
      drawLeftHalfTrapezoidGlass(ctx, roofBot, rearGlassBot, roofW - 1, Math.max(6, roofW - 3), pal.glassDark, pal.glassMid);
    } else {
      // Enforcer SWAT armored tactical roof bars + red/blue lightbar base (aligned y=36..43)
      px(ctx, 11, 36, 9, 6, '#080a10');
      px(ctx, 12, 37, 6, 4, '#ef4444');
      px(ctx, 18, 37, 2, 4, '#f8fafc');
      px(ctx, 12, 50, 8, 3, '#cbd5e1');
      px(ctx, 12, 57, 8, 3, '#94a3b8');
    }

    // Optional roof air snorkel (Silverstone F1, Siberia Rally Pro)
    if (cfg.roofScoop) {
      px(ctx, 17, wsBot + 2, 3, 8, '#080a10');
      px(ctx, 18, wsBot + 3, 2, 6, pal.dark);
      px(ctx, 18, wsBot + 3, 2, 2, '#020617');
    }

    // LMP Dorsal Shark-Fin (Phantom LMP)
    if (cfg.sharkFin) {
      px(ctx, 18, roofBot - 2, 2, 26, '#080a10');
      px(ctx, 19, roofBot - 1, 1, 24, cfg.sharkFin);
    }

    // Pixel-art sculpted side mirrors (left half)
    const mirrorY = wsBot - 3;
    const mirrorHw = Math.round(evalHalfWidth(mirrorY, knots));
    const mx = Math.max(1, CAR_HALF_W - mirrorHw - 2);
    px(ctx, mx, mirrorY, 4, 3, pal.outline);
    px(ctx, mx + 1, mirrorY + 1, 2, 1, pal.light);
  }

  // -------------------- STEP 5: REAR WING / SPOILER, TAILLIGHTS, DIFFUSER & EXHAUSTS --------------------
  const wingCol = cfg.wingColor ?? pal.mid;
  if (cfg.wingStyle === 'gt') {
    // High-downforce GT wing with vertical endplates & crisp specular leading edge
    px(ctx, 3, 67, 17, 6, '#080a10');
    px(ctx, 5, 68, 15, 4, pal.deepShadow);
    px(ctx, 5, 68, 15, 2, wingCol);
    px(ctx, 6, 68, 14, 1, pal.highlight);
    // Endplate
    px(ctx, 3, 66, 2, 8, '#080a10');
    px(ctx, 4, 67, 1, 6, wingCol);
  } else if (cfg.wingStyle === 'boomerang') {
    // Wide 80s Countach boomerang wing
    px(ctx, 3, 66, 17, 6, '#080a10');
    px(ctx, 4, 67, 16, 4, wingCol);
    px(ctx, 5, 67, 15, 2, '#ffffff');
    px(ctx, 3, 65, 3, 8, '#080a10');
    px(ctx, 4, 66, 2, 6, pal.dark);
  } else if (cfg.wingStyle === 'lmp' || cfg.wingStyle === 'split') {
    // Wide endurance / futuristic split rear blade wing
    px(ctx, 3, 69, 17, 5, '#080a10');
    px(ctx, 4, 70, 16, 3, pal.deepShadow);
    px(ctx, 5, 70, 15, 2, wingCol);
    px(ctx, 3, 68, 2, 7, wingCol);
  } else if (cfg.wingStyle === 'rally') {
    // Twin-plane Group B rally spoiler
    px(ctx, 4, 65, 16, 6, '#080a10');
    px(ctx, 5, 66, 15, 4, wingCol);
    px(ctx, 6, 66, 14, 1, pal.highlight);
  } else if (cfg.wingStyle === 'lip') {
    // Crisp ducktail / trunk lip spoiler with dark bezel
    px(ctx, 6, 69, 14, 4, '#080a10');
    px(ctx, 7, 70, 13, 2, pal.dark);
    px(ctx, 8, 70, 12, 1, wingCol);
  }

  // Bright ruby-red rear taillight cluster (left half)
  const tailCol = cfg.taillight ?? '#ff1f3d';
  const tailY = yEnd - 3;
  const tailHw = Math.round(evalHalfWidth(tailY, knots));
  const tailX = Math.max(5, CAR_HALF_W - tailHw + 2);
  if (cfg.fullWidthTailbar) {
    px(ctx, tailX, tailY, CAR_HALF_W - tailX, 3, '#080a10');
    px(ctx, tailX + 1, tailY + 1, CAR_HALF_W - tailX - 1, 2, tailCol);
    px(ctx, tailX + 2, tailY + 1, CAR_HALF_W - tailX - 2, 1, '#fecaca');
  } else {
    px(ctx, tailX, tailY, 7, 3, '#080a10');
    px(ctx, tailX + 1, tailY + 1, 5, 2, tailCol);
    px(ctx, tailX + 2, tailY + 1, 3, 1, '#fecaca');
    // Amber outer indicator pip
    px(ctx, tailX + 1, tailY + 1, 1, 1, '#fbbf24');
  }

  // Rear black aerodynamic diffuser + dual or quad chrome exhaust tips (left half)
  px(ctx, 11, yEnd - 1, 9, 2, '#080a10');
  px(ctx, 13, yEnd - 1, 1, 2, '#334155');
  px(ctx, 17, yEnd - 1, 1, 2, '#334155');

  const exCount = cfg.exhaustCount ?? 2;
  if (exCount === 4) {
    // Quad chrome exhaust tips (2 left -> 4 total)
    px(ctx, 11, yEnd, 2, 2, '#94a3b8');
    px(ctx, 11, yEnd, 1, 1, '#ffffff');
    px(ctx, 14, yEnd, 2, 2, '#94a3b8');
    px(ctx, 14, yEnd, 1, 1, '#ffffff');
  } else {
    // Dual large sports exhaust tips (1 left -> 2 total, aligned with Nitro flame emitters!)
    px(ctx, 13, yEnd, 3, 2, '#94a3b8');
    px(ctx, 14, yEnd, 1, 2, '#ffffff');
  }

  // -------------------- STEP 6: MIRROR LEFT HALF TO RIGHT HALF! --------------------
  mirrorLeftHalfToRight(c, ctx);

  // -------------------- STEP 7: ASYMMETRIC 16-BIT NEO GEO LIGHTING & SIGNATURE DETAILS --------------------
  // 7a. Subtle directional lighting (top-left arcade key light + subtle right flank depth)
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  // Left shoulder metallic gleam
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  for (let y = yStart + 6; y <= yEnd - 8; y++) {
    const hw = Math.round(evalHalfWidth(y, knots));
    if (hw > 6) {
      ctx.fillRect(CAR_HALF_W - hw + 3, y, 2, 1);
    }
  }
  // Right flank subtle ambient bevel shade
  ctx.fillStyle = 'rgba(2, 6, 23, 0.2)';
  for (let y = yStart + 4; y <= yEnd - 4; y++) {
    const hw = Math.round(evalHalfWidth(y, knots));
    if (hw > 4) {
      ctx.fillRect(CAR_HALF_W + hw - 4, y, 3, 1);
    }
  }
  ctx.restore();

  // 7b. Two crisp diagonal glass reflection slashes across front windshield & rear glass
  if (!cfg.warRig) {
    const wsRefY =
      cfg.category === 'supercar' || cfg.category === 'prototype'
        ? 23
        : cfg.category === 'muscle'
          ? 31
          : cfg.category === 'pickup4x4'
            ? 24
            : cfg.category === 'wagon'
              ? 24
              : cfg.category === 'roadster'
                ? 27
                : 28;
    // Slash 1 (wide bright cyan-white diagonal sheen)
    for (let i = 0; i < 6; i++) {
      px(ctx, 12 + i, wsRefY + i, 3, 1, pal.glassShine);
      if (i < 4) px(ctx, 12 + i, wsRefY + i, 1, 1, '#ffffff');
    }
    // Slash 2 (slimmer secondary specular streak)
    for (let i = 0; i < 5; i++) {
      px(ctx, 21 + i, wsRefY + i, 2, 1, pal.glassShine);
    }

    // Subtle diagonal rear glass reflection on non-open, non-louver cars
    if (
      cfg.category !== 'roadster' &&
      cfg.category !== 'pickup4x4' &&
      cfg.category !== 'wagon' &&
      !cfg.monsterTruck &&
      !cfg.midEngineLouvers &&
      !cfg.fluxCoils
    ) {
      const rgY = cfg.category === 'hatch' ? 59 : 53;
      for (let i = 0; i < 4; i++) {
        px(ctx, 14 + i, rgY + i, 2, 1, pal.glassShine);
      }
    }
  }

  // 7c. Asymmetric Model Signatures!
  if (cfg.category === 'roadster') {
    // Driver steering wheel on left side of open cockpit
    px(ctx, 12, 34, 5, 2, '#080a10');
    px(ctx, 13, 34, 3, 1, '#94a3b8');
  }

  if (cfg.champs53) {
    // Iconic asymmetric offset Red / White / Blue racing stripe + crisp #53 white roof roundel!
    px(ctx, 13, 6, 3, 68, '#dc2626');
    px(ctx, 16, 6, 1, 68, '#ffffff');
    px(ctx, 17, 6, 3, 68, '#2563eb');
    // Re-cover windshield cleanly over stripe
    for (let y = 24; y <= 31; y++) {
      px(ctx, 13, y, 7, 1, y < 28 ? pal.glassMid : pal.glassDark);
    }
    for (let i = 0; i < 5; i++) {
      px(ctx, 13 + i, 25 + i, 2, 1, pal.glassShine);
    }
    // Crisp circular white racing roundel on roof (aligned with drawCarExclusiveOverlay champs_53 at x:16..24, y:38..45)
    px(ctx, 14, 36, 12, 12, '#080a10');
    px(ctx, 15, 35, 10, 14, '#080a10');
    px(ctx, 15, 37, 10, 10, '#ffffff');
    px(ctx, 16, 36, 8, 12, '#ffffff');
    // Sharp pixel "53" inside roundel
    px(ctx, 16, 39, 3, 1, '#0f172a');
    px(ctx, 16, 40, 1, 2, '#0f172a');
    px(ctx, 16, 41, 3, 1, '#0f172a');
    px(ctx, 18, 42, 1, 2, '#0f172a');
    px(ctx, 16, 43, 3, 1, '#0f172a');
    px(ctx, 21, 39, 3, 1, '#0f172a');
    px(ctx, 23, 40, 1, 4, '#0f172a');
    px(ctx, 21, 41, 3, 1, '#0f172a');
    px(ctx, 21, 43, 3, 1, '#0f172a');
  }

  if (cfg.ectoGear) {
    // Asymmetric roof ghost-hunting equipment: yellow containment cylinder left + cyan radar dish right
    px(ctx, 12, 46, 6, 15, '#080a10');
    px(ctx, 13, 47, 4, 13, '#eab308');
    px(ctx, 14, 48, 2, 11, '#fef08a');
    px(ctx, 22, 47, 6, 12, '#080a10');
    px(ctx, 23, 48, 4, 10, '#475569');
    px(ctx, 24, 50, 2, 5, '#22d3ee');
    // Asymmetric siren lenses (left blue, right bright cyan-white)
    px(ctx, 21, 37, 7, 4, '#38bdf8');
    px(ctx, 23, 38, 3, 2, '#ffffff');
  }

  if (cfg.swatBar) {
    // Right half of SWAT roof siren bar is vivid Police Blue (left half is Red!)
    px(ctx, 21, 37, 7, 4, '#3b82f6');
    px(ctx, 23, 38, 3, 2, '#bae6fd');
  }

  return c;
}

const DEFAULT_GLASS = {
  glassDark: '#0b2538',
  glassMid: '#184e68',
  glassShine: '#bae6fd',
};

function buildPlayerCarSprite(carId: CarId): HTMLCanvasElement {
  switch (carId) {
    // ==================== 6 BASE ORIGINAL CARS ====================
    case 'apex_gt96':
      return buildSculpted40x80Car({
        category: 'tuner',
        palette: {
          outline: '#080a10',
          deepShadow: '#450a0a',
          dark: '#991b1b',
          mid: '#dc2626',
          light: '#ef4444',
          highlight: '#fca5a5',
          ...DEFAULT_GLASS,
        },
        dualStripe: '#111827',
        hoodVents: true,
        wingStyle: 'gt',
        wingColor: '#dc2626',
        exhaustCount: 4,
      });

    case 'torino_turbo':
      return buildSculpted40x80Car({
        category: 'hatch',
        palette: {
          outline: '#080a10',
          deepShadow: '#422006',
          dark: '#ca8a04',
          mid: '#eab308',
          light: '#facc15',
          highlight: '#fef08a',
          ...DEFAULT_GLASS,
        },
        dualStripe: '#111827',
        rallyLights: true,
        hoodVents: true,
        wingStyle: 'rally',
        wingColor: '#eab308',
        exhaustCount: 2,
      });

    case 'vulcan_v6':
      return buildSculpted40x80Car({
        category: 'tuner',
        palette: {
          outline: '#080a10',
          deepShadow: '#082f49',
          dark: '#1d4ed8',
          mid: '#2563eb',
          light: '#3b82f6',
          highlight: '#93c5fd',
          ...DEFAULT_GLASS,
        },
        sideAccent: '#cbd5e1',
        hoodVents: true,
        wingStyle: 'lip',
        wingColor: '#60a5fa',
        exhaustCount: 2,
      });

    case 'interceptor_rs':
      return buildSculpted40x80Car({
        category: 'tuner',
        palette: {
          outline: '#080a10',
          deepShadow: '#1e293b',
          dark: '#64748b',
          mid: '#94a3b8',
          light: '#cbd5e1',
          highlight: '#f8fafc',
          ...DEFAULT_GLASS,
        },
        dualStripe: '#0284c7',
        hoodVents: true,
        wingStyle: 'gt',
        wingColor: '#38bdf8',
        exhaustCount: 4,
      });

    case 'ironclad_4x4':
      return buildSculpted40x80Car({
        category: 'pickup4x4',
        palette: {
          outline: '#080a10',
          deepShadow: '#052e16',
          dark: '#14532d',
          mid: '#15803d',
          light: '#22c55e',
          highlight: '#86efac',
          ...DEFAULT_GLASS,
        },
        bullbar: true,
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'cobra_s200':
      return buildSculpted40x80Car({
        category: 'roadster',
        palette: {
          outline: '#080a10',
          deepShadow: '#090b10',
          dark: '#111827',
          mid: '#1f2937',
          light: '#374151',
          highlight: '#6b7280',
          ...DEFAULT_GLASS,
        },
        centerStripe: '#dc2626',
        cockpitSeats: '#dc2626',
        wingStyle: 'none',
        exhaustCount: 4,
      });

    // ==================== 24 LEGENDARY ORIGINAL CARS ====================
    case 'blackbird_v8':
      return buildSculpted40x80Car({
        category: 'muscle',
        palette: {
          outline: '#080a10',
          deepShadow: '#090b10',
          dark: '#18181b',
          mid: '#27272a',
          light: '#3f3f46',
          highlight: '#71717a',
          glassDark: '#0f293a',
          glassMid: '#1e4d66',
          glassShine: '#bae6fd',
        },
        blower: true,
        fullWidthTailbar: true,
        wingStyle: 'lip',
        wingColor: '#3f3f46',
        exhaustCount: 4,
      });

    case 'chrono_85':
      return buildSculpted40x80Car({
        category: 'prototype',
        palette: {
          outline: '#080a10',
          deepShadow: '#334155',
          dark: '#64748b',
          mid: '#94a3b8',
          light: '#cbd5e1',
          highlight: '#f8fafc',
          glassDark: '#0c2d48',
          glassMid: '#0284c7',
          glassShine: '#e0f2fe',
        },
        fluxCoils: true,
        sideTrimGlow: '#38bdf8',
        headlight: '#fef08a',
        taillight: '#38bdf8',
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'shadow_2000':
      return buildSculpted40x80Car({
        category: 'prototype',
        palette: {
          outline: '#020617',
          deepShadow: '#020617',
          dark: '#0f172a',
          mid: '#1e293b',
          light: '#334155',
          highlight: '#64748b',
          glassDark: '#082f49',
          glassMid: '#0369a1',
          glassShine: '#e0f2fe',
        },
        scannerSlot: true,
        fullWidthTailbar: true,
        wingStyle: 'lip',
        wingColor: '#334155',
        exhaustCount: 2,
      });

    case 'champs_53':
      return buildSculpted40x80Car({
        category: 'beetle',
        palette: {
          outline: '#080a10',
          deepShadow: '#64748b',
          dark: '#cbd5e1',
          mid: '#e2e8f0',
          light: '#f8fafc',
          highlight: '#ffffff',
          ...DEFAULT_GLASS,
        },
        champs53: true,
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'dominator_rt':
      return buildSculpted40x80Car({
        category: 'muscle',
        palette: {
          outline: '#080a10',
          deepShadow: '#431407',
          dark: '#c2410c',
          mid: '#ea580c',
          light: '#f97316',
          highlight: '#fdba74',
          ...DEFAULT_GLASS,
        },
        dualStripe: '#111827',
        blower: true,
        fullWidthTailbar: true,
        wingStyle: 'lip',
        wingColor: '#ea580c',
        exhaustCount: 4,
      });

    case 'ecto_59':
      return buildSculpted40x80Car({
        category: 'wagon',
        palette: {
          outline: '#080a10',
          deepShadow: '#64748b',
          dark: '#cbd5e1',
          mid: '#e2e8f0',
          light: '#f8fafc',
          highlight: '#ffffff',
          ...DEFAULT_GLASS,
        },
        tailfins: '#dc2626',
        ectoGear: true,
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'akina_86':
      return buildSculpted40x80Car({
        category: 'hatch',
        palette: {
          outline: '#080a10',
          deepShadow: '#475569',
          dark: '#94a3b8',
          mid: '#e2e8f0',
          light: '#f8fafc',
          highlight: '#ffffff',
          ...DEFAULT_GLASS,
        },
        hoodColor: '#111827',
        sideAccent: '#111827',
        wingStyle: 'lip',
        wingColor: '#111827',
        exhaustCount: 2,
      });

    case 'midnight_devil_z':
      return buildSculpted40x80Car({
        category: 'tuner',
        palette: {
          outline: '#020617',
          deepShadow: '#0a1636',
          dark: '#172554',
          mid: '#1e3a8a',
          light: '#2563eb',
          highlight: '#60a5fa',
          ...DEFAULT_GLASS,
        },
        hoodVents: true,
        wingStyle: 'lip',
        wingColor: '#1d4ed8',
        exhaustCount: 2,
      });

    case 'silverstone_f1':
      return buildSculpted40x80Car({
        category: 'supercar',
        palette: {
          outline: '#080a10',
          deepShadow: '#7c2d12',
          dark: '#c2410c',
          mid: '#f97316',
          light: '#fb923c',
          highlight: '#fed7aa',
          glassDark: '#0c2d48',
          glassMid: '#0284c7',
          glassShine: '#ffffff',
        },
        sideAccent: '#111827',
        midEngineLouvers: true,
        roofScoop: true,
        wingStyle: 'lip',
        wingColor: '#f97316',
        exhaustCount: 4,
      });

    case 'countach_lp88':
      return buildSculpted40x80Car({
        category: 'supercar',
        palette: {
          outline: '#080a10',
          deepShadow: '#475569',
          dark: '#94a3b8',
          mid: '#e2e8f0',
          light: '#f8fafc',
          highlight: '#ffffff',
          ...DEFAULT_GLASS,
        },
        midEngineLouvers: true,
        sideAccent: '#334155',
        wingStyle: 'boomerang',
        wingColor: '#f8fafc',
        exhaustCount: 4,
      });

    case 'testa_rossa_89':
      return buildSculpted40x80Car({
        category: 'supercar',
        palette: {
          outline: '#080a10',
          deepShadow: '#450a0a',
          dark: '#b91c1c',
          mid: '#dc2626',
          light: '#ef4444',
          highlight: '#fca5a5',
          ...DEFAULT_GLASS,
        },
        sideStrakes: true,
        midEngineLouvers: true,
        fullWidthTailbar: true,
        wingStyle: 'none',
        exhaustCount: 4,
      });

    case 'autobahn_konig':
      return buildSculpted40x80Car({
        category: 'tuner',
        palette: {
          outline: '#080a10',
          deepShadow: '#0f172a',
          dark: '#334155',
          mid: '#475569',
          light: '#64748b',
          highlight: '#cbd5e1',
          glassDark: '#020617',
          glassMid: '#1e293b',
          glassShine: '#94a3b8',
        },
        dualStripe: '#e2e8f0',
        wingStyle: 'lip',
        wingColor: '#64748b',
        exhaustCount: 4,
      });

    case 'war_rig_v8':
      return buildSculpted40x80Car({
        category: 'warrig',
        palette: {
          outline: '#080a10',
          deepShadow: '#1c1917',
          dark: '#44403c',
          mid: '#57534e',
          light: '#78716c',
          highlight: '#a8a29e',
          glassDark: '#7c2d12',
          glassMid: '#f97316',
          glassShine: '#fde047',
        },
        warRig: true,
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'cyber_katana':
      return buildSculpted40x80Car({
        category: 'prototype',
        palette: {
          outline: '#090418',
          deepShadow: '#1e1b4b',
          dark: '#4c1d95',
          mid: '#7e22ce',
          light: '#c026d3',
          highlight: '#f472b6',
          glassDark: '#083344',
          glassMid: '#06b6d4',
          glassShine: '#ecfeff',
        },
        sideTrimGlow: '#22d3ee',
        midEngineLouvers: true,
        wingStyle: 'split',
        wingColor: '#ec4899',
        headlight: '#22d3ee',
        taillight: '#ec4899',
        exhaustCount: 2,
      });

    case 'havana_cruiser_59':
      return buildSculpted40x80Car({
        category: 'roadster',
        palette: {
          outline: '#080a10',
          deepShadow: '#115e59',
          dark: '#0d9488',
          mid: '#14b8a6',
          light: '#2dd4bf',
          highlight: '#99f6e4',
          glassDark: '#0c4a6e',
          glassMid: '#38bdf8',
          glassShine: '#ffffff',
        },
        centerStripe: '#ffffff',
        sideAccent: '#f8fafc',
        cockpitSeats: '#fef3c7',
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'siberia_rally_pro':
      return buildSculpted40x80Car({
        category: 'hatch',
        palette: {
          outline: '#080a10',
          deepShadow: '#1e3a8a',
          dark: '#2563eb',
          mid: '#f1f5f9',
          light: '#ffffff',
          highlight: '#ffffff',
          ...DEFAULT_GLASS,
        },
        dualStripe: '#1d4ed8',
        roofColor: '#1d4ed8',
        rallyLights: true,
        roofScoop: true,
        hoodVents: true,
        wingStyle: 'rally',
        wingColor: '#2563eb',
        exhaustCount: 2,
      });

    case 'enforcer_swat':
      return buildSculpted40x80Car({
        category: 'pickup4x4',
        palette: {
          outline: '#020617',
          deepShadow: '#020617',
          dark: '#0f172a',
          mid: '#1e293b',
          light: '#334155',
          highlight: '#64748b',
          ...DEFAULT_GLASS,
        },
        bullbar: true,
        swatBar: true,
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'golias_monster':
      return buildSculpted40x80Car({
        category: 'monster',
        palette: {
          outline: '#080a10',
          deepShadow: '#450a0a',
          dark: '#991b1b',
          mid: '#dc2626',
          light: '#ef4444',
          highlight: '#fca5a5',
          ...DEFAULT_GLASS,
        },
        dualStripe: '#facc15',
        roofColor: '#eab308',
        monsterTruck: true,
        wingStyle: 'none',
        exhaustCount: 2,
      });

    case 'phantom_lmp':
      return buildSculpted40x80Car({
        category: 'prototype',
        palette: {
          outline: '#080a10',
          deepShadow: '#334155',
          dark: '#94a3b8',
          mid: '#e2e8f0',
          light: '#f8fafc',
          highlight: '#ffffff',
          glassDark: '#0c4a6e',
          glassMid: '#0284c7',
          glassShine: '#e0f2fe',
        },
        sideAccent: '#0284c7',
        sharkFin: '#ef4444',
        wingStyle: 'lmp',
        wingColor: '#38bdf8',
        headlight: '#fef08a',
        exhaustCount: 2,
      });

    case 'diablo_canyon_gt':
      return buildSculpted40x80Car({
        category: 'supercar',
        palette: {
          outline: '#080a10',
          deepShadow: '#450a0a',
          dark: '#991b1b',
          mid: '#dc2626',
          light: '#f97316',
          highlight: '#facc15',
          glassDark: '#78350f',
          glassMid: '#f59e0b',
          glassShine: '#fef9c3',
        },
        sideTrimGlow: '#facc15',
        midEngineLouvers: true,
        wingStyle: 'gt',
        wingColor: '#f97316',
        headlight: '#fde047',
        taillight: '#f97316',
        exhaustCount: 4,
      });

    case 'hyperion_2099':
      return buildSculpted40x80Car({
        category: 'prototype',
        palette: {
          outline: '#041c2c',
          deepShadow: '#083344',
          dark: '#0e7490',
          mid: '#06b6d4',
          light: '#22d3ee',
          highlight: '#cffafe',
          glassDark: '#701a75',
          glassMid: '#ec4899',
          glassShine: '#fdf2f8',
        },
        sideTrimGlow: '#ec4899',
        midEngineLouvers: true,
        wingStyle: 'split',
        wingColor: '#22d3ee',
        headlight: '#67e8f9',
        taillight: '#ec4899',
        exhaustCount: 2,
      });

    case 'golden_apex':
      return buildSculpted40x80Car({
        category: 'tuner',
        palette: {
          outline: '#080a10',
          deepShadow: '#422006',
          dark: '#b45309',
          mid: '#eab308',
          light: '#facc15',
          highlight: '#fef9c3',
          glassDark: '#1c1917',
          glassMid: '#44403c',
          glassShine: '#fef08a',
        },
        dualStripe: '#ffffff',
        hoodVents: true,
        wingStyle: 'gt',
        wingColor: '#fde047',
        exhaustCount: 4,
      });

    case 'nemesis_x1':
      return buildSculpted40x80Car({
        category: 'prototype',
        palette: {
          outline: '#020617',
          deepShadow: '#020617',
          dark: '#111827',
          mid: '#1f2937',
          light: '#374151',
          highlight: '#6b7280',
          glassDark: '#450a0a',
          glassMid: '#dc2626',
          glassShine: '#fca5a5',
        },
        sideTrimGlow: '#ef4444',
        midEngineLouvers: true,
        wingStyle: 'split',
        wingColor: '#ef4444',
        headlight: '#ef4444',
        taillight: '#ef4444',
        exhaustCount: 4,
      });

    case 'omega_prototype':
      return buildSculpted40x80Car({
        category: 'prototype',
        palette: {
          outline: '#080a10',
          deepShadow: '#1e293b',
          dark: '#64748b',
          mid: '#e2e8f0',
          light: '#f8fafc',
          highlight: '#ffffff',
          glassDark: '#78350f',
          glassMid: '#f59e0b',
          glassShine: '#fef9c3',
        },
        sideTrimGlow: '#facc15',
        sharkFin: '#facc15',
        wingStyle: 'lmp',
        wingColor: '#facc15',
        headlight: '#fef08a',
        taillight: '#38bdf8',
        exhaustCount: 4,
      });

    case 'apex_tricolor':
      return buildSculpted40x80Car({
        category: 'tuner',
        palette: {
          outline: '#080a10',
          deepShadow: '#4c0519',
          dark: '#8a1538',
          mid: '#f5f7fa',
          light: '#ffffff',
          highlight: '#d1fae5',
          glassDark: '#064e3b',
          glassMid: '#008b5e',
          glassShine: '#a7f3d0',
        },
        dualStripe: '#008b5e',
        sideTrimGlow: '#008b5e',
        hoodVents: true,
        wingStyle: 'gt',
        wingColor: '#8a1538',
        headlight: '#6ee7b7',
        taillight: '#f43f5e',
        exhaustCount: 4,
      });
  }
}

function buildShearedCar(src: HTMLCanvasElement, shiftPx: number): HTMLCanvasElement {
  const isHiRes = src.height >= 72;
  const pad = isHiRes ? 4 : 3;
  const scaledShift = isHiRes ? shiftPx * 2 : shiftPx;
  const w = src.width + pad * 2;
  const h = src.height;
  const [c, ctx] = makeCanvas(w, h);
  const third = Math.floor(h / 3);
  // Subtle SNES chassis roll + front-wheel steering deflection
  ctx.drawImage(src, 0, 0, src.width, third, pad + scaledShift, 0, src.width, third);
  ctx.drawImage(src, 0, third, src.width, third, pad + Math.round(scaledShift * 0.5), third, src.width, third);
  ctx.drawImage(src, 0, third * 2, src.width, h - third * 2, pad, third * 2, src.width, h - third * 2);

  // Explicit turned front tires poking out cleanly at steer angle
  const dir = shiftPx < 0 ? -1 : 1;
  if (h >= 90) {
    // 48x96 sculpted Boss sprites: aligned tightly to widebody front wheel wells
    px(ctx, 3 + dir * 2, 16, 4, 7, '#080a10');
    px(ctx, 3 + dir * 3, 23, 4, 7, '#080a10');
    px(ctx, w - 7 + dir * 2, 16, 4, 7, '#080a10');
    px(ctx, w - 7 + dir * 3, 23, 4, 7, '#080a10');
  } else if (isHiRes) {
    px(ctx, 4 + dir * 2, 13, 4, 6, '#080a10');
    px(ctx, 4 + dir * 3, 19, 4, 6, '#080a10');
    px(ctx, w - 8 + dir * 2, 13, 4, 6, '#080a10');
    px(ctx, w - 8 + dir * 3, 19, 4, 6, '#080a10');
  } else {
    px(ctx, 2 + dir, 6, 3, 3, '#090b10');
    px(ctx, 2 + dir * 2, 9, 3, 3, '#090b10');
    px(ctx, w - 5 + dir, 6, 3, 3, '#090b10');
    px(ctx, w - 5 + dir * 2, 9, 3, 3, '#090b10');
  }
  return c;
}

// ==================== 48x96 16-BIT NEO GEO BOSS CAR SCULPTOR (RIVALS & NÊMESIS) ====================

const BOSS_SPRITE_W = 48;
const BOSS_SPRITE_H = 96;
const BOSS_HALF_W = 24;

const BOSS_CONTOURS: Record<BossBodyArchetype, ContourKnot[]> = {
  // Aggressive Japanese/Euro Widebody GT Coupe with deep fender flares & side aero skirts
  gt_widebody: [
    [2, 8.5],
    [5, 14.5],
    [10, 18.0],
    [16, 20.4],
    [26, 20.0],
    [35, 17.8],
    [52, 18.4],
    [62, 21.0],
    [76, 20.6],
    [85, 18.4],
    [90, 14.8],
    [93, 10.5],
  ],
  // Brutal Armored Widebody Muscle Interceptor with massive rear haunches & front splitter
  muscle_boss: [
    [3, 11.0],
    [6, 16.5],
    [12, 19.6],
    [20, 20.6],
    [30, 19.4],
    [50, 19.2],
    [60, 21.4],
    [76, 21.2],
    [86, 19.2],
    [91, 15.8],
    [93, 12.0],
  ],
  // Exotic Wedge GT3 Supercar with sculpted intake waist & huge mid-engine rear hips
  supercar_boss: [
    [1, 6.5],
    [5, 13.0],
    [11, 17.6],
    [18, 20.0],
    [28, 19.0],
    [38, 17.4],
    [52, 18.8],
    [63, 21.6],
    [77, 21.2],
    [86, 19.0],
    [91, 15.2],
    [93, 11.5],
  ],
  // Apex LMP/Hyper Prototype Boss with knife nose, aero pontoons & twin Venturi tunnels
  hyper_proto: [
    [1, 5.5],
    [4, 11.5],
    [10, 17.0],
    [17, 20.4],
    [29, 19.6],
    [39, 16.8],
    [53, 17.8],
    [64, 21.4],
    [78, 21.2],
    [87, 18.8],
    [91, 14.5],
    [94, 10.0],
  ],
};

interface BossCar48x96Config {
  archetype: BossBodyArchetype;
  livery: BossLiveryStyle;
  isNemesis?: boolean;
  palette: {
    outline: string;
    dark: string;
    mid: string;
    light: string;
    highlight: string;
    stripe: string;
    windshield: string;
    windshieldShine: string;
    spoiler: string;
  };
}

function buildBoss48x96Car(cfg: BossCar48x96Config): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(BOSS_SPRITE_W, BOSS_SPRITE_H);
  const pal = cfg.palette;
  const knots = BOSS_CONTOURS[cfg.archetype];
  const yStart = knots[0][0];
  const yEnd = knots[knots.length - 1][0];

  // -------------------- STEP 1: LEFT-HALF WIDE RACING SLICK TIRES --------------------
  for (const [ty, th] of [
    [14, 17],
    [62, 18],
  ] as const) {
    const midW = Math.round(evalHalfWidth(ty + Math.floor(th / 2), knots));
    const tx = Math.max(1, BOSS_HALF_W - midW - 2);
    px(ctx, tx, ty, 5, th, '#080a10');
    px(ctx, tx + 1, ty + 1, 3, th - 2, '#161b26');
    for (let ry = ty + 2; ry < ty + th - 2; ry += 3) {
      px(ctx, tx + 1, ry, 2, 1, '#334155');
    }
    // Colored racing brake caliper / forged alloy rim highlight
    px(ctx, tx + 2, ty + Math.floor(th / 2) - 2, 1, 4, cfg.isNemesis ? '#ef4444' : pal.stripe);
  }

  // -------------------- STEP 2: LEFT-HALF CARBON FRONT SPLITTER & CANARDS --------------------
  const noseW = Math.round(evalHalfWidth(yStart + 3, knots));
  px(ctx, BOSS_HALF_W - noseW - 1, Math.max(0, yStart - 1), noseW + 1, 4, '#080a10');
  px(ctx, BOSS_HALF_W - noseW, yStart, noseW, 2, '#1e293b');
  px(ctx, BOSS_HALF_W - noseW + 1, yStart, Math.max(2, noseW - 3), 1, cfg.isNemesis ? '#ef4444' : pal.stripe);
  // Aero dive-plane canard sticking slightly outside front bumper
  px(ctx, Math.max(1, BOSS_HALF_W - Math.round(evalHalfWidth(10, knots)) - 1), 9, 3, 4, '#080a10');
  px(ctx, Math.max(2, BOSS_HALF_W - Math.round(evalHalfWidth(10, knots))), 10, 2, 2, '#334155');

  // -------------------- STEP 3: LEFT-HALF SCULPTED 5-TONE METALLIC WIDEBODY --------------------
  for (let y = yStart; y <= yEnd; y++) {
    const hw = Math.round(evalHalfWidth(y, knots));
    if (hw <= 1) continue;
    const xL = BOSS_HALF_W - hw;
    const prevHw = y > yStart ? Math.round(evalHalfWidth(y - 1, knots)) : hw;
    const nextHw = y < yEnd ? Math.round(evalHalfWidth(y + 1, knots)) : hw;
    const outerL = Math.min(xL, BOSS_HALF_W - prevHw, BOSS_HALF_W - nextHw);

    // Tone 1: Crisp 1px dark outer contour
    px(ctx, outerL, y, BOSS_HALF_W - outerL, 1, '#080a10');

    const innerStart = xL + 1;
    const innerSpan = BOSS_HALF_W - innerStart;
    if (innerSpan <= 0) continue;

    // Tone 2: Deep shadowed widebody bevel
    px(ctx, innerStart, y, innerSpan, 1, pal.dark);

    // Tone 3: Mid metallic basecoat
    if (y > yStart + 1 && y < yEnd - 1 && innerSpan >= 3) {
      px(ctx, innerStart + 2, y, innerSpan - 2, 1, pal.mid);
    }

    // Tone 4: Sculpted upper fender crown & hood plane
    if (y > yStart + 2 && y < yEnd - 2 && innerSpan >= 5) {
      px(ctx, innerStart + 4, y, innerSpan - 4, 1, pal.light);
    }

    // Tone 5: Metallic specular crest along front hood & fender shoulders
    if (y >= yStart + 3 && y <= 34 && innerSpan >= 7) {
      px(ctx, innerStart + 5, y, Math.max(2, innerSpan - 7), 1, pal.highlight);
    }
  }

  // Sculpted widebody side-skirt aero blades & rear brake cooling ducts (left half)
  for (let y = 33; y <= 58; y++) {
    const hw = Math.round(evalHalfWidth(y, knots));
    const xL = BOSS_HALF_W - hw;
    px(ctx, xL + 1, y, 2, 1, '#0f172a');
    px(ctx, xL + 3, y, 1, 1, pal.dark);
  }
  // Recessed side air intake scoop ahead of rear widebody fender
  px(ctx, BOSS_HALF_W - 18, 53, 4, 9, '#080a10');
  px(ctx, BOSS_HALF_W - 17, 54, 2, 7, '#1e293b');
  px(ctx, BOSS_HALF_W - 16, 55, 1, 5, cfg.isNemesis ? '#dc2626' : pal.stripe);

  // -------------------- STEP 4: EXCLUSIVE BOSS LIVERY (CARBON HOOD / RACING STRIPES) --------------------
  if (cfg.livery === 'carbon_hood' || cfg.isNemesis) {
    // Woven 2x2 Carbon-Fiber Hood sculpted to contour
    for (let y = 8; y <= 31; y++) {
      const hoodHalfW = Math.min(13, Math.round(evalHalfWidth(y, knots)) - 6);
      if (hoodHalfW <= 2) continue;
      const x0 = BOSS_HALF_W - hoodHalfW;
      px(ctx, x0, y, 1, 1, '#080a10');
      for (let x = x0 + 1; x < BOSS_HALF_W; x++) {
        const checker = ((x + y) & 1) === 0;
        const weave = (x % 3 === 0 && y % 2 === 0) ? '#334155' : checker ? '#181e2c' : '#0f172a';
        px(ctx, x, y, 1, 1, weave);
      }
    }
    // Recessed twin carbon NACA hood extractor vents + metallic hood pins
    px(ctx, BOSS_HALF_W - 9, 14, 5, 9, '#080a10');
    px(ctx, BOSS_HALF_W - 8, 15, 3, 7, cfg.isNemesis ? '#7f1d1d' : '#1e293b');
    px(ctx, BOSS_HALF_W - 8, 16, 3, 1, cfg.isNemesis ? '#ef4444' : pal.stripe);
    px(ctx, BOSS_HALF_W - 8, 19, 3, 1, cfg.isNemesis ? '#f59e0b' : '#64748b');
    // Hood lock pin glint
    px(ctx, BOSS_HALF_W - 11, 10, 2, 2, '#e2e8f0');

    // Roof carbon panel or twin accent rails
    for (let y = 44; y <= 61; y++) {
      for (let x = BOSS_HALF_W - 9; x < BOSS_HALF_W; x++) {
        px(ctx, x, y, 1, 1, ((x + y) & 1) === 0 ? '#111827' : '#1e293b');
      }
    }
    // Twin accent racing pinstripes flanking center (menacing crimson neon for Nemesis)
    if (cfg.isNemesis) {
      px(ctx, BOSS_HALF_W - 6, 6, 1, 82, '#7f1d1d');
      px(ctx, BOSS_HALF_W - 5, 6, 2, 82, '#ef4444');
      px(ctx, BOSS_HALF_W - 4, 7, 1, 80, '#fca5a5');
    } else {
      px(ctx, BOSS_HALF_W - 4, 7, 2, 24, pal.stripe);
      px(ctx, BOSS_HALF_W - 4, 63, 2, 25, pal.stripe);
    }
  } else if (cfg.livery === 'dual_stripes') {
    // Classic twin championship racing stripes (hood -> roof -> rear deck) with 1px dark borders
    px(ctx, BOSS_HALF_W - 7, 5, 1, 84, pal.outline);
    px(ctx, BOSS_HALF_W - 6, 5, 4, 84, pal.stripe);
    px(ctx, BOSS_HALF_W - 5, 6, 2, 82, '#f8fafc');
    px(ctx, BOSS_HALF_W - 2, 5, 1, 84, pal.outline);
    // Recessed hood heat vents outside stripes
    px(ctx, BOSS_HALF_W - 12, 16, 4, 7, '#080a10');
    px(ctx, BOSS_HALF_W - 11, 17, 2, 5, '#1e293b');
  } else if (cfg.livery === 'center_viper') {
    // Bold wide center GT racing band + thin outer pinstripes + carbon hood louvers
    px(ctx, BOSS_HALF_W - 6, 5, 6, 84, pal.stripe);
    px(ctx, BOSS_HALF_W - 7, 5, 1, 84, '#080a10');
    px(ctx, BOSS_HALF_W - 9, 7, 1, 80, pal.highlight);
    px(ctx, BOSS_HALF_W - 13, 15, 4, 8, '#080a10');
    px(ctx, BOSS_HALF_W - 12, 16, 2, 2, '#475569');
    px(ctx, BOSS_HALF_W - 12, 20, 2, 2, '#475569');
  } else {
    // 'chevron_gt': V-chevron endurance livery across hood + twin fender accent slashes
    for (let y = 7; y <= 26; y++) {
      const diagX = BOSS_HALF_W - 2 - Math.floor((y - 7) * 0.65);
      if (diagX > BOSS_HALF_W - 15) {
        px(ctx, diagX, y, 4, 2, pal.stripe);
        px(ctx, diagX + 1, y, 2, 1, '#ffffff');
      }
    }
    px(ctx, BOSS_HALF_W - 5, 44, 3, 44, pal.stripe);
  }

  // -------------------- STEP 5: ARMORED SUPERCHARGER / MID-ENGINE LOUVERS --------------------
  if (cfg.archetype === 'muscle_boss' || cfg.isNemesis) {
    // Menacing chrome/carbon twin-intake hood blower bulge
    px(ctx, BOSS_HALF_W - 6, 12, 6, 13, '#080a10');
    px(ctx, BOSS_HALF_W - 5, 13, 5, 11, '#334155');
    px(ctx, BOSS_HALF_W - 4, 14, 4, 9, '#94a3b8');
    px(ctx, BOSS_HALF_W - 4, 13, 3, 2, cfg.isNemesis ? '#ef4444' : '#f8fafc');
    px(ctx, BOSS_HALF_W - 4, 18, 3, 1, '#0f172a');
    px(ctx, BOSS_HALF_W - 4, 21, 3, 1, '#0f172a');
  } else if (cfg.archetype === 'supercar_boss' || cfg.archetype === 'hyper_proto') {
    // Slatted rear mid-engine glass & carbon louvers
    px(ctx, BOSS_HALF_W - 10, 66, 10, 14, '#080a10');
    for (let ly = 67; ly <= 78; ly += 3) {
      px(ctx, BOSS_HALF_W - 9, ly, 9, 2, '#1e293b');
      px(ctx, BOSS_HALF_W - 8, ly, 7, 1, '#475569');
    }
  }

  // -------------------- STEP 6: LEFT-HALF TRAPEZOIDAL WINDSHIELD, ROOF & REAR GLASS --------------------
  const drawBossGlassHalf = (
    yTop: number,
    yBot: number,
    hwTop: number,
    hwBot: number,
    darkGlass: string,
    midGlass: string
  ) => {
    const span = Math.max(1, yBot - yTop);
    for (let y = yTop; y <= yBot; y++) {
      const t = (y - yTop) / span;
      const hw = Math.round(hwTop + (hwBot - hwTop) * t);
      const xL = BOSS_HALF_W - hw;
      px(ctx, xL, y, hw, 1, '#080a10');
      if (y > yTop && y < yBot && hw > 2) {
        px(ctx, xL + 2, y, hw - 2, 1, t < 0.45 ? midGlass : darkGlass);
      }
    }
  };

  // Front raked windshield (y 31..43)
  drawBossGlassHalf(31, 43, 13, 11, pal.windshield, cfg.isNemesis ? '#3b0764' : '#1e3a5f');
  // Side cabin cockpit glass & sculpted A/B/C pillars
  px(ctx, BOSS_HALF_W - 13, 44, 2, 16, '#080a10');
  px(ctx, BOSS_HALF_W - 12, 45, 1, 14, '#1e3a5f');
  // Roof specular crown bevel
  px(ctx, BOSS_HALF_W - 10, 44, 1, 17, pal.highlight);
  // Rear tapered glass (y 61..69)
  drawBossGlassHalf(61, 69, 10, 12, '#090d16', pal.windshield);

  // Sculpted aerodynamic side mirror (left half)
  px(ctx, BOSS_HALF_W - 21, 35, 5, 4, '#080a10');
  px(ctx, BOSS_HALF_W - 20, 36, 3, 2, pal.light);
  px(ctx, BOSS_HALF_W - 20, 36, 2, 1, pal.highlight);

  // -------------------- STEP 7: QUAD LED HEADLIGHTS, TAILLIGHTS & QUAD EXHAUSTS --------------------
  // Aggressive twin-projector LED headlights
  px(ctx, BOSS_HALF_W - 14, 5, 6, 4, '#080a10');
  px(ctx, BOSS_HALF_W - 13, 6, 5, 2, cfg.isNemesis ? '#ef4444' : '#fef08a');
  px(ctx, BOSS_HALF_W - 12, 6, 3, 1, '#ffffff');
  px(ctx, BOSS_HALF_W - 10, 8, 2, 1, cfg.isNemesis ? '#facc15' : '#38bdf8');

  // Sculpted rear LED taillight bar & diffuser
  px(ctx, BOSS_HALF_W - 15, 89, 12, 3, '#080a10');
  px(ctx, BOSS_HALF_W - 14, 90, 10, 2, '#dc2626');
  px(ctx, BOSS_HALF_W - 13, 90, 6, 1, '#fca5a5');
  // Rear carbon diffuser fins + twin left chrome/titanium exhaust pipes
  px(ctx, BOSS_HALF_W - 11, 92, 11, 3, '#080a10');
  px(ctx, BOSS_HALF_W - 9, 93, 3, 2, '#94a3b8');
  px(ctx, BOSS_HALF_W - 8, 93, 1, 1, '#f8fafc');
  px(ctx, BOSS_HALF_W - 5, 93, 3, 2, '#94a3b8');
  px(ctx, BOSS_HALF_W - 4, 93, 1, 1, '#f8fafc');

  // -------------------- STEP 8: WIDE GT CARBON REAR WING WITH ENDPLATES --------------------
  // Spans nearly full widebody width (left half x = 2..24) with tall endplates & uprights
  px(ctx, 2, 79, 3, 11, '#080a10'); // Outer wing endplate contour
  px(ctx, 3, 80, 1, 9, cfg.isNemesis ? '#ef4444' : pal.stripe); // Glowing endplate blade
  px(ctx, 4, 81, 20, 7, '#080a10'); // Wing airfoil shadow contour
  px(ctx, 5, 82, 19, 5, pal.spoiler); // Carbon GT airfoil main element
  px(ctx, 5, 82, 19, 1, '#94a3b8'); // Crisp specular leading edge of GT wing
  px(ctx, 5, 86, 19, 1, cfg.isNemesis ? '#facc15' : pal.stripe); // Trailing edge Gurney flap accent
  // Aluminum swan-neck wing upright pylon
  px(ctx, BOSS_HALF_W - 8, 78, 3, 4, '#080a10');
  px(ctx, BOSS_HALF_W - 7, 78, 1, 4, '#cbd5e1');

  // -------------------- STEP 9: PIXEL-EXACT BILATERAL MIRROR (LEFT -> RIGHT) --------------------
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(BOSS_SPRITE_W, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(c, 0, 0, BOSS_HALF_W, BOSS_SPRITE_H, 0, 0, BOSS_HALF_W, BOSS_SPRITE_H);
  ctx.restore();

  // -------------------- STEP 10: ASYMMETRIC NEO GEO LIGHTING & DIAGONAL GLASS REFLECTIONS --------------------
  // Top-left key-light rim gleam along left widebody flank + deep right ambient shade
  for (let y = yStart + 3; y <= yEnd - 3; y++) {
    const hw = Math.round(evalHalfWidth(y, knots));
    if (hw <= 3) continue;
    const xL = BOSS_HALF_W - hw;
    const xR = BOSS_HALF_W + hw - 1;
    if (y % 2 === 0 || y < 22) {
      px(ctx, xL + 1, y, 1, 1, pal.highlight);
    }
    px(ctx, xR - 1, y, 1, 1, pal.outline);
  }
  // Crisp front-left hood specular gleam
  px(ctx, BOSS_HALF_W - 12, yStart + 3, 9, 1, '#f8fafc');

  // Crisp 2-band diagonal Neo Geo reflection streaks across front windshield & rear glass
  const shineColor = pal.windshieldShine || '#e0f2fe';
  for (let i = 0; i < 9; i++) {
    const gx = BOSS_HALF_W - 9 + i;
    const gy = 33 + Math.floor(i * 0.9);
    if (gy <= 41) {
      px(ctx, gx, gy, 3, 1, shineColor);
      if (i < 5) px(ctx, gx + 1, gy, 1, 1, '#ffffff');
    }
    const gx2 = BOSS_HALF_W + 2 + i;
    const gy2 = 33 + Math.floor(i * 0.9);
    if (gy2 <= 41 && gx2 < BOSS_HALF_W + 10) {
      px(ctx, gx2, gy2, 2, 1, shineColor);
    }
  }
  // Rear glass subtle diagonal reflection streak
  for (let i = 0; i < 6; i++) {
    px(ctx, BOSS_HALF_W - 7 + i, 62 + i, 2, 1, shineColor);
  }

  // Subtle metallic roof scoop / boss crest emblem at roof front center
  px(ctx, BOSS_HALF_W - 3, 45, 6, 4, '#080a10');
  px(ctx, BOSS_HALF_W - 2, 46, 4, 2, cfg.isNemesis ? '#ef4444' : pal.stripe);

  return c;
}

function buildRivalBossSprite(stageId: StageId): HTMLCanvasElement {
  const meta = RIVAL_BOSSES[stageId];
  const visual = RIVAL_BOSS_VISUAL_PROFILES[stageId] ?? RIVAL_BOSS_VISUAL_PROFILES[1];
  return buildBoss48x96Car({
    archetype: visual.bodyStyle,
    livery: visual.livery,
    isNemesis: false,
    palette: meta.palette,
  });
}

function buildNemesisCar(): HTMLCanvasElement {
  return buildBoss48x96Car({
    archetype: 'muscle_boss',
    livery: 'carbon_hood',
    isNemesis: true,
    palette: {
      outline: '#05060a',
      dark: '#0c1018',
      mid: '#181e29',
      light: '#2d3748',
      highlight: '#64748b',
      stripe: '#ef4444',
      windshield: '#2a0815',
      windshieldShine: '#fca5a5',
      spoiler: '#0b0f17',
    },
  });
}

function buildRankingRivalCar(variantIndex: number): HTMLCanvasElement {
  const configs: BossCar48x96Config[] = [
    {
      archetype: 'gt_widebody',
      livery: 'center_viper',
      palette: {
        outline: '#080a10',
        dark: '#1e3a8a',
        mid: '#2563eb',
        light: '#3b82f6',
        highlight: '#93c5fd',
        stripe: '#f8fafc',
        windshield: '#0c2d48',
        windshieldShine: '#bae6fd',
        spoiler: '#0f172a',
      },
    },
    {
      archetype: 'supercar_boss',
      livery: 'center_viper',
      palette: {
        outline: '#080a10',
        dark: '#991b1b',
        mid: '#dc2626',
        light: '#ef4444',
        highlight: '#fca5a5',
        stripe: '#fef08a',
        windshield: '#0f172a',
        windshieldShine: '#bae6fd',
        spoiler: '#111827',
      },
    },
    {
      archetype: 'gt_widebody',
      livery: 'center_viper',
      palette: {
        outline: '#080a10',
        dark: '#065f46',
        mid: '#059669',
        light: '#10b981',
        highlight: '#6ee7b7',
        stripe: '#fde047',
        windshield: '#0b2538',
        windshieldShine: '#a7f3d0',
        spoiler: '#090d16',
      },
    },
    {
      archetype: 'supercar_boss',
      livery: 'center_viper',
      palette: {
        outline: '#080a10',
        dark: '#9a3412',
        mid: '#ea580c',
        light: '#f97316',
        highlight: '#fdba74',
        stripe: '#111827',
        windshield: '#0f172a',
        windshieldShine: '#fef08a',
        spoiler: '#1e293b',
      },
    },
    {
      archetype: 'gt_widebody',
      livery: 'center_viper',
      palette: {
        outline: '#080a10',
        dark: '#64748b',
        mid: '#cbd5e1',
        light: '#f1f5f9',
        highlight: '#ffffff',
        stripe: '#dc2626',
        windshield: '#0c2d48',
        windshieldShine: '#e0f2fe',
        spoiler: '#0f172a',
      },
    },
    {
      archetype: 'supercar_boss',
      livery: 'center_viper',
      palette: {
        outline: '#080a10',
        dark: '#4c1d95',
        mid: '#7c3aed',
        light: '#8b5cf6',
        highlight: '#c4b5fd',
        stripe: '#22d3ee',
        windshield: '#0f172a',
        windshieldShine: '#a5f3fc',
        spoiler: '#111827',
      },
    },
  ];
  return buildBoss48x96Car(configs[((variantIndex % configs.length) + configs.length) % configs.length]);
}

function buildPoliceCar(redLeft: boolean): HTMLCanvasElement {
  // Black & White Sporty Highway Patrol Cruiser (elongated 22x40, mirrored 16-bit Neo Geo)
  const w = 22;
  const h = 40;
  const [c, ctx] = makeCanvas(w, h);

  const leftEdge = (y: number): number => {
    if (y <= 3) return 5;
    if (y === 4) return 4;
    if (y === 5) return 3;
    if (y >= 6 && y <= 13) return 2; // Front flared wheel arches
    if (y >= 14 && y <= 25) return 3; // Sculpted patrol doors
    if (y >= 26 && y <= 34) return 2; // Rear muscle arches
    if (y === 35 || y === 36) return 3;
    if (y === 37) return 4;
    return 5;
  };

  // Left-half visible heavy patrol tires with silver alloy hubs
  drawLeftHalfWheel(ctx, 0, 7, 3, 7, '#cbd5e1');
  drawLeftHalfWheel(ctx, 0, 26, 3, 7, '#cbd5e1');

  // Left-half sculpted obsidian 5-tone metallic chassis (hood & rear deck)
  drawSculptedMirroredBody(ctx, w, h, leftEdge, 3, 38, {
    outline: '#080a10',
    dark: '#0f172a',
    mid: '#1e293b',
    light: '#334155',
    highlight: '#64748b',
  });

  // Crisp White Police doors & roof section (5-tone pearl-white shading)
  for (let y = 14; y <= 26; y++) {
    const lx = leftEdge(y);
    px(ctx, lx + 1, y, 11 - (lx + 1), 1, '#94a3b8');
    px(ctx, lx + 2, y, 11 - (lx + 2), 1, '#e2e8f0');
    if (y >= 17 && y <= 24) {
      px(ctx, lx + 3, y, 11 - (lx + 3), 1, '#f8fafc');
    }
  }

  // Heavy steel front pushbar / quebra-mato (left half)
  px(ctx, 5, 0, 6, 3, '#080a10');
  px(ctx, 6, 1, 5, 2, '#64748b');
  px(ctx, 7, 1, 4, 1, '#e2e8f0');
  px(ctx, 6, 2, 2, 2, '#334155'); // Vertical ram upright

  // Hood vents, side mirror, jewel headlight, rear brake bar & twin chrome exhaust
  px(ctx, 6, 9, 2, 2, '#080a10');
  px(ctx, 1, 14, 2, 2, '#080a10');
  px(ctx, 1, 14, 2, 1, '#f8fafc');
  px(ctx, 4, 4, 3, 2, '#fef08a');
  px(ctx, 5, 4, 1, 1, '#ffffff');
  px(ctx, 4, 37, 4, 2, '#ef4444');
  px(ctx, 5, 37, 2, 1, '#fecaca');
  px(ctx, 6, 38, 2, 2, '#cbd5e1');

  // Mirror left half -> right half!
  mirrorTrafficLeftToRight(ctx, w, h);

  // Asymmetric Neo Geo specular lighting + diagonal-sheen windshield & rear window
  applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 3, 38, '#94a3b8', '#020617');
  drawArcadeTrapezoidGlass(ctx, 11, 12, 5, 6, 6, '#0c4a6e', '#7dd3fc');
  drawArcadeTrapezoidGlass(ctx, 11, 26, 6, 5, 4, '#0c4a6e', '#38bdf8');
  // Subtle police roof unit emblem
  px(ctx, 9, 23, 4, 2, '#1e293b');
  px(ctx, 10, 23, 2, 2, '#cbd5e1');

  // Pulsing Red/Blue Giroflex Roof Lightbar + glowing spill on white roof
  const leftMain = redLeft ? '#ef4444' : '#3b82f6';
  const rightMain = redLeft ? '#3b82f6' : '#ef4444';
  const leftSpill = redLeft ? 'rgba(239, 68, 68, 0.42)' : 'rgba(59, 130, 246, 0.42)';
  const rightSpill = redLeft ? 'rgba(59, 130, 246, 0.42)' : 'rgba(239, 68, 68, 0.42)';
  px(ctx, 3, 18, 7, 5, leftSpill);
  px(ctx, 12, 18, 7, 5, rightSpill);
  px(ctx, 4, 19, 14, 3, '#080a10');
  px(ctx, 5, 19, 5, 3, leftMain);
  px(ctx, 10, 19, 2, 3, '#f8fafc');
  px(ctx, 12, 19, 5, 3, rightMain);
  px(ctx, 6, 20, 3, 1, '#ffffff');
  px(ctx, 13, 20, 3, 1, '#ffffff');

  return c;
}

function buildFuelCan(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(16, 18);
  px(ctx, 2, 3, 12, 14, '#090b10');
  px(ctx, 3, 4, 10, 12, '#db2777');
  px(ctx, 4, 5, 8, 10, '#f472b6');
  // Spout & handle
  px(ctx, 4, 1, 3, 3, '#facc15');
  px(ctx, 8, 2, 5, 2, '#1f2937');
  // X emboss / GAS highlight
  px(ctx, 6, 7, 4, 5, '#fef08a');
  px(ctx, 7, 8, 2, 3, '#db2777');
  return c;
}

function buildRepairWrench(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(18, 18);
  // Crisp dark outer silhouette badge for asphalt readability
  px(ctx, 2, 2, 14, 14, '#090b10');
  px(ctx, 3, 3, 12, 12, '#042f2e');
  // Neon emerald-cyan bezel border
  px(ctx, 3, 3, 12, 1, '#00ff88');
  px(ctx, 3, 14, 12, 1, '#22d3ee');
  px(ctx, 3, 3, 1, 12, '#00ff88');
  px(ctx, 14, 3, 1, 12, '#22d3ee');
  // Dark metallic interior recess
  px(ctx, 4, 4, 10, 10, '#0b1320');
  // Shiny pixel-art wrench silhouette with dark shadow & specular edge
  px(ctx, 9, 4, 5, 4, '#00ff88');
  px(ctx, 10, 4, 3, 2, '#a7f3d0');
  px(ctx, 11, 5, 2, 2, '#0b1320'); // open wrench jaw
  px(ctx, 8, 7, 3, 3, '#22d3ee');
  px(ctx, 6, 9, 3, 3, '#00ff88');
  px(ctx, 5, 11, 3, 3, '#10b981');
  px(ctx, 6, 12, 1, 1, '#ecfeff'); // specular glint
  return c;
}

function buildSuperRepairKit(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(18, 18);
  // Crisp dark silhouette around suitcase & top handle
  px(ctx, 6, 1, 6, 3, '#090b10');
  px(ctx, 7, 2, 4, 1, '#fde047');
  px(ctx, 1, 4, 16, 12, '#090b10');
  // Golden metallic suitcase body & beveled highlight
  px(ctx, 2, 5, 14, 10, '#b45309');
  px(ctx, 2, 5, 14, 2, '#fef08a');
  px(ctx, 3, 6, 12, 8, '#f59e0b');
  px(ctx, 3, 6, 12, 2, '#fde047');
  // Corner rivets / chrome latches
  px(ctx, 4, 5, 2, 2, '#ffffff');
  px(ctx, 12, 5, 2, 2, '#ffffff');
  // Shield badge & bright emerald/white medical cross
  px(ctx, 6, 8, 6, 5, '#090b10');
  px(ctx, 7, 9, 4, 3, '#065f46');
  px(ctx, 8, 8, 2, 5, '#00ff88');
  px(ctx, 6, 10, 6, 1, '#ffffff');
  px(ctx, 8, 9, 2, 3, '#a7f3d0');
  return c;
}

function buildTruck(): HTMLCanvasElement {
  // 16-bit Neo Geo Heavy Box Truck (28x58, mirrored symmetry + 5-tone metallic cab & corrugated box)
  const w = 28;
  const h = 58;
  const [c, ctx] = makeCanvas(w, h);

  // 6 heavy steel-belted tires (left half)
  drawLeftHalfWheel(ctx, 0, 7, 3, 8, '#94a3b8');
  drawLeftHalfWheel(ctx, 0, 33, 3, 8, '#64748b');
  drawLeftHalfWheel(ctx, 0, 45, 3, 8, '#64748b');

  // Tractor cab (sculpted tapered nose + chrome bumper)
  const cabLeft = (y: number): number => {
    if (y <= 2) return 6;
    if (y === 3) return 4;
    if (y >= 4 && y <= 14) return 3;
    return 4;
  };
  drawSculptedMirroredBody(ctx, w, h, cabLeft, 2, 16, {
    outline: '#080a10',
    dark: '#1e3a8a',
    mid: '#1d4ed8',
    light: '#3b82f6',
    highlight: '#93c5fd',
  });
  // Chrome front bumper, grille, side mirrors, cab air horn & headlights (left half)
  px(ctx, 5, 1, 9, 2, '#080a10');
  px(ctx, 6, 1, 8, 1, '#e2e8f0');
  px(ctx, 4, 3, 3, 2, '#fef08a');
  px(ctx, 5, 3, 1, 1, '#ffffff');
  px(ctx, 1, 9, 2, 3, '#080a10');
  px(ctx, 1, 9, 2, 1, '#cbd5e1');
  px(ctx, 7, 13, 2, 2, '#cbd5e1');

  // Articulated fifth-wheel hitch gap
  px(ctx, 6, 16, 8, 2, '#080a10');
  px(ctx, 8, 16, 6, 2, '#334155');

  // Corrugated steel cargo box trailer (left half)
  px(ctx, 2, 18, 12, 38, '#080a10');
  px(ctx, 3, 19, 11, 36, '#94a3b8');
  px(ctx, 4, 19, 10, 35, '#cbd5e1');
  px(ctx, 6, 20, 8, 33, '#f1f5f9');
  // Corrugated roof ribs + orange logistics side trim
  for (let y = 22; y <= 50; y += 4) {
    px(ctx, 4, y, 10, 1, '#94a3b8');
    px(ctx, 5, y + 1, 9, 1, '#ffffff');
  }
  px(ctx, 3, 21, 2, 31, '#ea580c');
  px(ctx, 3, 21, 1, 31, '#fdba74');

  // Rear steel bumper & brake lamp cluster (left half)
  px(ctx, 3, 55, 11, 2, '#080a10');
  px(ctx, 4, 55, 10, 1, '#64748b');
  px(ctx, 4, 55, 4, 2, '#ef4444');
  px(ctx, 5, 55, 2, 1, '#fecaca');

  mirrorTrafficLeftToRight(ctx, w, h);

  // Asymmetric Neo Geo shading: left bright metallic sheen + right ambient bevel
  applyAsymmetricNeoGeoFinish(ctx, w, cabLeft, 2, 16, '#bfdbfe', '#172554');
  px(ctx, 3, 19, 1, 35, '#ffffff');
  px(ctx, 24, 19, 1, 35, '#64748b');
  px(ctx, 23, 21, 2, 31, '#c2410c');
  // Panoramic cab windshield with 2 diagonal reflections
  drawArcadeTrapezoidGlass(ctx, 14, 7, 7, 8, 5, '#0c4a6e', '#7dd3fc');

  return c;
}

function buildOilSlick(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(28, 20);
  px(ctx, 6, 2, 16, 16, '#090b10');
  px(ctx, 3, 5, 22, 10, '#090b10');
  px(ctx, 2, 7, 24, 6, '#111827');
  px(ctx, 8, 4, 10, 4, '#1e293b');
  px(ctx, 6, 9, 7, 3, '#312e81');
  px(ctx, 14, 11, 6, 2, '#0f766e');
  px(ctx, 9, 5, 3, 1, '#94a3b8');
  return c;
}

function buildCone(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(14, 16);
  px(ctx, 2, 12, 10, 3, '#1f2937');
  px(ctx, 3, 10, 8, 3, '#ea580c');
  px(ctx, 4, 7, 6, 3, '#f8fafc');
  px(ctx, 5, 3, 4, 4, '#f97316');
  px(ctx, 6, 1, 2, 2, '#fdba74');
  return c;
}

function buildPineTree(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(28, 36);
  px(ctx, 6, 28, 18, 6, 'rgba(0,0,0,0.28)');
  px(ctx, 11, 25, 6, 9, '#5c3317');
  px(ctx, 12, 25, 2, 9, '#7c4723');
  px(ctx, 3, 18, 22, 8, '#14532d');
  px(ctx, 5, 16, 18, 8, '#15803d');
  px(ctx, 7, 16, 8, 4, '#22c55e');
  px(ctx, 5, 10, 18, 8, '#14532d');
  px(ctx, 7, 9, 14, 6, '#16a34a');
  px(ctx, 9, 9, 6, 3, '#4ade80');
  px(ctx, 8, 4, 12, 6, '#15803d');
  px(ctx, 10, 2, 8, 4, '#22c55e');
  px(ctx, 12, 1, 4, 2, '#86efac');
  return c;
}

function buildPalmTree(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(34, 38);
  px(ctx, 8, 30, 18, 6, 'rgba(0,0,0,0.25)');
  px(ctx, 14, 24, 5, 10, '#78350f');
  px(ctx, 15, 16, 5, 9, '#92400e');
  px(ctx, 16, 11, 4, 6, '#b45309');
  px(ctx, 3, 8, 12, 4, '#15803d');
  px(ctx, 1, 11, 8, 3, '#16a34a');
  px(ctx, 19, 8, 12, 4, '#15803d');
  px(ctx, 25, 11, 8, 3, '#16a34a');
  px(ctx, 8, 3, 18, 5, '#22c55e');
  px(ctx, 12, 1, 10, 3, '#4ade80');
  px(ctx, 6, 12, 9, 4, '#14532d');
  px(ctx, 19, 12, 9, 4, '#14532d');
  px(ctx, 15, 10, 2, 2, '#451a03');
  px(ctx, 18, 10, 2, 2, '#451a03');
  return c;
}

function buildCactus(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(22, 30);
  px(ctx, 6, 24, 12, 4, 'rgba(0,0,0,0.25)');
  px(ctx, 8, 4, 6, 23, '#14532d');
  px(ctx, 9, 3, 4, 23, '#16a34a');
  px(ctx, 10, 4, 1, 20, '#4ade80');
  px(ctx, 3, 10, 5, 4, '#15803d');
  px(ctx, 3, 7, 4, 7, '#16a34a');
  px(ctx, 4, 7, 1, 5, '#4ade80');
  px(ctx, 14, 13, 5, 4, '#15803d');
  px(ctx, 15, 9, 4, 8, '#16a34a');
  px(ctx, 16, 9, 1, 6, '#4ade80');
  return c;
}

function buildRock(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(24, 18);
  px(ctx, 3, 12, 18, 5, 'rgba(0,0,0,0.28)');
  px(ctx, 4, 5, 16, 10, '#6b2714');
  px(ctx, 6, 3, 12, 10, '#9a3412');
  px(ctx, 8, 3, 8, 5, '#c2410c');
  px(ctx, 9, 4, 4, 2, '#fdba74');
  return c;
}

function buildSuburbanHouse(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(34, 34);
  px(ctx, 4, 26, 28, 6, 'rgba(0,0,0,0.28)');
  // Walls & brick foundation
  px(ctx, 4, 12, 26, 18, '#e2e8f0');
  px(ctx, 5, 13, 24, 16, '#f8fafc');
  px(ctx, 4, 27, 26, 3, '#94a3b8');
  // Pitched shingle roof + chimney
  px(ctx, 22, 2, 4, 6, '#7f1d1d');
  px(ctx, 2, 8, 30, 6, '#991b1b');
  px(ctx, 5, 4, 24, 5, '#b91c1c');
  px(ctx, 8, 2, 18, 3, '#dc2626');
  px(ctx, 4, 9, 26, 1, '#fca5a5');
  // Door & glowing windows
  px(ctx, 14, 21, 6, 9, '#78350f');
  px(ctx, 15, 22, 4, 2, '#fde047');
  px(ctx, 7, 16, 5, 6, '#0f172a');
  px(ctx, 8, 17, 3, 4, '#38bdf8');
  px(ctx, 22, 16, 5, 6, '#0f172a');
  px(ctx, 23, 17, 3, 4, '#38bdf8');
  return c;
}

function buildCrowdStand(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(34, 34);
  px(ctx, 3, 27, 28, 6, 'rgba(0,0,0,0.32)');
  // Grandstand steel structure & concrete risers
  px(ctx, 2, 10, 30, 20, '#1e293b');
  px(ctx, 3, 12, 28, 17, '#334155');
  px(ctx, 3, 25, 28, 4, '#64748b');
  // Red & white racing canopy roof
  px(ctx, 1, 3, 32, 8, '#090b10');
  for (let x = 2; x < 32; x += 6) {
    px(ctx, x, 4, 3, 6, '#dc2626');
    px(ctx, x + 3, 4, 3, 6, '#f8fafc');
  }
  px(ctx, 2, 10, 30, 1, '#991b1b');
  // Two crisp rows of spectators behind railing
  const shirts = ['#fde047', '#38bdf8', '#f97316', '#4ade80', '#f472b6'];
  for (let row = 0; row < 2; row++) {
    const sy = 13 + row * 6;
    for (let col = 0; col < 5; col++) {
      const sx = 5 + col * 5;
      px(ctx, sx, sy, 3, 2, '#fed7aa');
      px(ctx, sx, sy + 2, 3, 3, shirts[(row * 3 + col) % shirts.length]);
    }
    px(ctx, 3, sy + 5, 28, 1, '#94a3b8');
  }
  return c;
}

function buildBeachUmbrella(colorA: string, colorB: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(18, 18);
  px(ctx, 4, 5, 12, 11, 'rgba(0,0,0,0.22)');
  px(ctx, 8, 9, 2, 7, '#78350f');
  px(ctx, 3, 3, 12, 10, '#0f172a');
  px(ctx, 4, 4, 10, 8, colorA);
  px(ctx, 6, 4, 2, 8, colorB);
  px(ctx, 10, 4, 2, 8, colorB);
  px(ctx, 8, 7, 2, 2, '#fef08a');
  return c;
}

function buildRouteSign(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(18, 22);
  px(ctx, 8, 13, 2, 8, '#64748b');
  px(ctx, 2, 2, 14, 12, '#090b10');
  px(ctx, 3, 3, 12, 10, '#f8fafc');
  px(ctx, 3, 3, 12, 3, '#b91c1c');
  px(ctx, 5, 8, 8, 3, '#0f172a');
  return c;
}

function buildMilePost(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(16, 18);
  px(ctx, 7, 10, 2, 7, '#64748b');
  px(ctx, 2, 2, 12, 9, '#064e3b');
  px(ctx, 3, 3, 10, 7, '#15803d');
  px(ctx, 4, 5, 8, 2, '#f8fafc');
  return c;
}

function buildNeonSign(primary: string, glow: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(24, 14);
  px(ctx, 0, 0, 24, 14, '#090b10');
  px(ctx, 1, 1, 22, 12, '#1e293b');
  px(ctx, 2, 2, 20, 10, primary);
  px(ctx, 4, 4, 16, 6, '#090b10');
  px(ctx, 5, 5, 4, 4, glow);
  px(ctx, 11, 5, 8, 2, glow);
  px(ctx, 11, 8, 6, 1, '#f8fafc');
  return c;
}

function buildPoliceHelicopter(): HTMLCanvasElement {
  // Imposing 16-bit Neo Geo Top-Down Patrol Helicopter (68x78):
  // Offset asphalt shadow, chin searchlight cone, detailed armored police fuselage,
  // tapered tail boom with visible spinning tail rotor, and unclipped semitransparent spinning main rotor!
  const w = 68;
  const h = 78;
  const [c, ctx] = makeCanvas(w, h);
  const cx = 34;
  const rotorY = 32;

  // 1. Subtle chin searchlight cone projecting forward ahead of nose
  const beamGrad = ctx.createLinearGradient(cx, 16, cx, 0);
  beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.4)');
  beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 3, 15);
  ctx.lineTo(cx - 18, 0);
  ctx.lineTo(cx + 18, 0);
  ctx.lineTo(cx + 3, 15);
  ctx.closePath();
  ctx.fill();

  // 2. Offset silhouette drop shadow down-right (for aerial altitude separation)
  ctx.fillStyle = 'rgba(4, 6, 12, 0.32)';
  ctx.beginPath();
  ctx.ellipse(cx + 9, rotorY + 12, 11, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  px(ctx, cx + 6, rotorY + 26, 6, 20, 'rgba(4, 6, 12, 0.28)');

  // 3. Draw Left-Half Detailed Armored Police Fuselage + Skids + Tail Boom (y shifted +5px for unclipped rotor)
  const [bodyCanvas, bCtx] = makeCanvas(w, h);
  // Landing skid & mounting struts (left half)
  px(bCtx, 20, 20, 3, 27, '#080a10');
  px(bCtx, 21, 21, 1, 25, '#94a3b8');
  px(bCtx, 22, 25, 4, 2, '#475569');
  px(bCtx, 22, 39, 4, 2, '#475569');

  // Side radar/strobe stub wing (left half)
  px(bCtx, 16, 30, 9, 6, '#080a10');
  px(bCtx, 17, 31, 8, 4, '#1e293b');
  px(bCtx, 18, 31, 6, 2, '#f8fafc');

  // Sculpted teardrop armored fuselage (left half)
  const fuseLeft = (y: number): number => {
    if (y <= 16) return 30;
    if (y === 17) return 28;
    if (y === 18) return 27;
    if (y <= 21) return 25;
    if (y <= 39) return 24;
    if (y <= 43) return 26;
    if (y <= 47) return 28;
    return 30;
  };
  drawSculptedMirroredBody(bCtx, w, h, fuseLeft, 16, 49, {
    outline: '#080a10',
    dark: '#0f172a',
    mid: '#1e293b',
    light: '#334155',
    highlight: '#64748b',
  });
  // White POLICE side fuselage panels & turbine exhaust nacelles (left half)
  px(bCtx, 25, 27, 4, 12, '#e2e8f0');
  px(bCtx, 26, 28, 2, 10, '#ffffff');
  px(bCtx, 28, 35, 3, 8, '#080a10');
  px(bCtx, 29, 36, 2, 6, '#475569');

  // Tapered armored tail boom + horizontal stabilizer (left half)
  px(bCtx, 31, 49, 3, 25, '#080a10');
  px(bCtx, 32, 49, 2, 24, '#1e293b');
  px(bCtx, 32, 51, 1, 20, '#64748b');
  px(bCtx, 23, 64, 11, 5, '#080a10');
  px(bCtx, 24, 65, 10, 3, '#334155');
  px(bCtx, 24, 65, 9, 1, '#f8fafc');

  // Mirror fuselage cleanly to right half
  mirrorTrafficLeftToRight(bCtx, w, h);

  // Asymmetric Neo Geo cockpit canopy + diagonal glass reflections + strobes
  drawArcadeTrapezoidGlass(bCtx, cx, 17, 4, 7, 10, '#0c4a6e', '#7dd3fc');
  px(bCtx, cx - 1, 17, 2, 10, '#080a10'); // Center cockpit armored strut
  // Chin spotlight emitter
  px(bCtx, cx - 2, 14, 4, 3, '#fef08a');
  px(bCtx, cx - 1, 15, 2, 1, '#ffffff');
  // Alternating red/blue police wingtip strobes + tail beacon
  px(bCtx, 16, 32, 4, 3, '#ef4444');
  px(bCtx, 17, 33, 2, 1, '#ffffff');
  px(bCtx, 48, 32, 4, 3, '#3b82f6');
  px(bCtx, 49, 33, 2, 1, '#ffffff');
  px(bCtx, cx - 1, 72, 2, 2, '#ef4444');
  // Spinning rear tail rotor (protruding clearly on left side of tail fin)
  px(bCtx, 28, 68, 4, 2, '#94a3b8');
  px(bCtx, 27, 63, 2, 12, 'rgba(226, 232, 240, 0.82)');
  px(bCtx, 28, 65, 1, 8, '#ffffff');

  ctx.drawImage(bodyCanvas, 0, 0);

  // 4. Unclipped Semitransparent Spinning Main Rotor Motion Disc + 4 Angled Blades + Steel Mast
  ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.beginPath();
  ctx.arc(cx, rotorY, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, rotorY, 29, 0, Math.PI * 2);
  ctx.stroke();

  // 4 semitransparent blades (cross + yellow safety tips)
  ctx.save();
  ctx.translate(cx, rotorY);
  for (let b = 0; b < 4; b++) {
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.fillRect(-2, -29, 4, 27);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.fillRect(-1, -28, 2, 25);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.fillRect(-1, -28, 2, 3); // Yellow safety rotor blade tip!
  }
  // Armored central rotor hub
  px(ctx, -4, -4, 8, 8, '#080a10');
  px(ctx, -3, -3, 6, 6, '#64748b');
  px(ctx, -2, -2, 4, 4, '#cbd5e1');
  px(ctx, -1, -1, 2, 2, '#38bdf8');
  ctx.restore();

  return c;
}

function buildContainer(dark: string, mid: string, light: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(30, 48);
  px(ctx, 3, 4, 25, 42, 'rgba(0,0,0,0.35)');
  px(ctx, 2, 2, 24, 42, dark);
  px(ctx, 3, 3, 22, 40, mid);
  px(ctx, 4, 4, 4, 38, light);
  for (let y = 6; y < 40; y += 5) {
    px(ctx, 4, y, 20, 2, dark);
    px(ctx, 4, y + 2, 20, 1, light);
  }
  return c;
}

function buildPortCrane(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(36, 44);
  px(ctx, 4, 34, 28, 8, 'rgba(0,0,0,0.3)');
  px(ctx, 8, 6, 8, 32, '#b45309');
  px(ctx, 10, 6, 4, 32, '#f59e0b');
  px(ctx, 2, 10, 32, 6, '#d97706');
  px(ctx, 3, 11, 30, 3, '#fbbf24');
  px(ctx, 12, 14, 10, 8, '#0284c7'); // Crane cab
  return c;
}

function buildStreetLight(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(22, 30);
  px(ctx, 7, 24, 8, 5, 'rgba(0,0,0,0.28)');
  px(ctx, 8, 22, 6, 5, '#334155');
  px(ctx, 10, 6, 2, 19, '#64748b');
  px(ctx, 11, 6, 1, 18, '#cbd5e1');
  // Twin symmetric highway arms & glowing lamps
  px(ctx, 3, 5, 16, 2, '#94a3b8');
  px(ctx, 2, 7, 4, 2, '#fef08a');
  px(ctx, 16, 7, 4, 2, '#fef08a');
  px(ctx, 1, 9, 6, 3, 'rgba(254, 240, 138, 0.35)');
  px(ctx, 15, 9, 6, 3, 'rgba(254, 240, 138, 0.35)');
  return c;
}

function buildBuilding(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(44, 52);
  px(ctx, 2, 2, 40, 48, '#0f172a');
  px(ctx, 4, 4, 36, 44, '#1e293b');
  px(ctx, 6, 4, 14, 44, '#273549');
  for (let wy = 8; wy < 44; wy += 6) {
    for (let wx = 7; wx < 37; wx += 6) {
      const lit = (wx * 7 + wy * 13) % 5 !== 0;
      px(ctx, wx, wy, 3, 4, lit ? ((wx + wy) % 4 === 0 ? '#fde047' : '#38bdf8') : '#0f172a');
    }
  }
  return c;
}

function buildSupersonicJet(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(44, 44);
  px(ctx, 18, 8, 8, 34, 'rgba(0,0,0,0.35)');
  px(ctx, 19, 37, 2, 6, '#f97316');
  px(ctx, 23, 37, 2, 6, '#f97316');
  px(ctx, 19, 36, 2, 3, '#fef08a');
  px(ctx, 23, 36, 2, 3, '#fef08a');
  px(ctx, 4, 22, 36, 8, '#334155');
  px(ctx, 7, 19, 30, 8, '#64748b');
  px(ctx, 10, 17, 24, 6, '#cbd5e1');
  px(ctx, 13, 31, 18, 5, '#475569');
  px(ctx, 19, 3, 6, 33, '#e2e8f0');
  px(ctx, 20, 1, 4, 34, '#f8fafc');
  px(ctx, 21, 0, 2, 4, '#ef4444');
  px(ctx, 11, 24, 5, 2, '#ef4444');
  px(ctx, 28, 24, 5, 2, '#ef4444');
  px(ctx, 20, 8, 4, 8, '#0284c7');
  px(ctx, 21, 9, 2, 5, '#7dd3fc');
  return c;
}

function buildExplosionFrames(): HTMLCanvasElement[] {
  const frames: HTMLCanvasElement[] = [];
  const total = 8;
  for (let f = 0; f < total; f++) {
    const [c, ctx] = makeCanvas(48, 48);
    const t = f / (total - 1);
    const rOuter = Math.round(6 + Math.sin(t * Math.PI) * 17);
    const rMid = Math.round(rOuter * 0.72);
    const rCore = Math.round(rOuter * 0.42);
    const cx = 24;
    const cy = 24;

    const drawPixelCircle = (radius: number, color: string, ox = 0, oy = 0) => {
      ctx.fillStyle = color;
      for (let y = -radius; y <= radius; y += 2) {
        for (let x = -radius; x <= radius; x += 2) {
          if (x * x + y * y <= radius * radius) {
            ctx.fillRect(cx + x + ox, cy + y + oy, 2, 2);
          }
        }
      }
    };

    if (t < 0.75) {
      drawPixelCircle(rOuter, '#7f1d1d', 0, 0);
      drawPixelCircle(rMid, '#ea580c', -2, -1);
      drawPixelCircle(rMid - 2, '#f97316', 2, 1);
      drawPixelCircle(rCore, '#fde047', 0, -1);
      if (f < 3) {
        drawPixelCircle(Math.max(2, rCore - 2), '#ffffff', 0, 0);
      }
    } else {
      drawPixelCircle(Math.round(rOuter * 0.8), '#334155', -4, -3);
      drawPixelCircle(Math.round(rOuter * 0.7), '#475569', 5, 3);
      drawPixelCircle(Math.round(rOuter * 0.5), '#64748b', 0, -4);
    }

    frames.push(c);
  }
  return frames;
}

// ==================== SNES 3-TONE SECTOR PROP CATALOGS (5 PER SECTOR) ====================

function buildBlueBungalow(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(34, 34);
  px(ctx, 4, 26, 28, 6, 'rgba(0,0,0,0.28)');
  px(ctx, 4, 13, 26, 16, '#fed7aa');
  px(ctx, 5, 14, 24, 14, '#fef3c7');
  px(ctx, 4, 26, 26, 3, '#b45309');
  // Blue tiled hip roof + highlight
  px(ctx, 2, 9, 30, 6, '#1e3a8a');
  px(ctx, 5, 5, 24, 5, '#1d4ed8');
  px(ctx, 8, 3, 18, 3, '#3b82f6');
  px(ctx, 6, 9, 22, 1, '#93c5fd');
  // Porch & warm windows
  px(ctx, 13, 20, 7, 9, '#451a03');
  px(ctx, 14, 21, 5, 3, '#fde047');
  px(ctx, 6, 17, 5, 5, '#0f172a');
  px(ctx, 7, 18, 3, 3, '#fde047');
  px(ctx, 23, 17, 5, 5, '#0f172a');
  px(ctx, 24, 18, 3, 3, '#fde047');
  return c;
}

function buildCornerDiner(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(38, 36);
  px(ctx, 3, 28, 33, 6, 'rgba(0,0,0,0.3)');
  // Brick & chrome body
  px(ctx, 3, 10, 32, 21, '#334155');
  px(ctx, 4, 11, 30, 19, '#e2e8f0');
  px(ctx, 4, 27, 30, 3, '#64748b');
  // Red & white striped diner awning
  for (let x = 3; x < 35; x += 4) {
    px(ctx, x, 15, 2, 4, '#dc2626');
    px(ctx, x + 2, 15, 2, 4, '#f8fafc');
  }
  // Glowing neon rooftop sign ("DINER / BAR")
  px(ctx, 7, 2, 24, 8, '#090b10');
  px(ctx, 8, 3, 22, 6, '#be185d');
  px(ctx, 10, 5, 18, 2, '#f472b6');
  px(ctx, 11, 5, 6, 2, '#fef08a');
  // Wide diner glass window
  px(ctx, 6, 20, 16, 7, '#0f172a');
  px(ctx, 7, 21, 14, 5, '#fbbf24');
  px(ctx, 8, 21, 5, 2, '#fef9c3');
  px(ctx, 25, 20, 6, 9, '#1e293b');
  px(ctx, 26, 21, 4, 4, '#38bdf8');
  return c;
}

function buildRetroGasStation(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(38, 38);
  px(ctx, 3, 30, 32, 6, 'rgba(0,0,0,0.32)');
  // Canopy & red/white fascia
  px(ctx, 2, 6, 34, 10, '#0f172a');
  px(ctx, 3, 7, 32, 8, '#f8fafc');
  px(ctx, 3, 7, 32, 3, '#dc2626');
  px(ctx, 3, 13, 32, 2, '#22d3ee');
  // Glowing GAS totem on top
  px(ctx, 12, 1, 14, 6, '#090b10');
  px(ctx, 13, 2, 12, 4, '#facc15');
  px(ctx, 15, 3, 8, 2, '#dc2626');
  // Steel canopy pillars & island
  px(ctx, 6, 16, 4, 15, '#94a3b8');
  px(ctx, 28, 16, 4, 15, '#94a3b8');
  px(ctx, 5, 29, 28, 4, '#475569');
  // Retro twin fuel pumps
  px(ctx, 12, 20, 5, 10, '#dc2626');
  px(ctx, 13, 21, 3, 3, '#fef08a');
  px(ctx, 21, 20, 5, 10, '#dc2626');
  px(ctx, 22, 21, 3, 3, '#fef08a');
  return c;
}

function buildHighwayBillboard(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(38, 32);
  px(ctx, 5, 25, 28, 5, 'rgba(0,0,0,0.28)');
  px(ctx, 9, 17, 3, 12, '#64748b');
  px(ctx, 26, 17, 3, 12, '#64748b');
  px(ctx, 10, 17, 1, 12, '#cbd5e1');
  px(ctx, 27, 17, 1, 12, '#cbd5e1');
  // Frame & retro banner
  px(ctx, 2, 2, 34, 16, '#090b10');
  px(ctx, 3, 3, 32, 14, '#1e3a8a');
  px(ctx, 4, 4, 30, 5, '#ec4899');
  px(ctx, 4, 9, 30, 7, '#0f172a');
  px(ctx, 6, 5, 20, 3, '#fef08a');
  px(ctx, 7, 11, 24, 3, '#22d3ee');
  px(ctx, 6, 1, 4, 2, '#fde047');
  px(ctx, 28, 1, 4, 2, '#fde047');
  return c;
}

function buildIndustrialWarehouse(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(40, 42);
  px(ctx, 3, 34, 34, 6, 'rgba(0,0,0,0.34)');
  px(ctx, 3, 8, 34, 28, '#1e293b');
  px(ctx, 4, 9, 32, 26, '#475569');
  // Corrugated steel roof ribs
  px(ctx, 4, 9, 32, 11, '#64748b');
  for (let x = 6; x < 34; x += 4) {
    px(ctx, x, 9, 2, 11, '#94a3b8');
  }
  // Yellow/black hazard stripe & loading dock doors
  px(ctx, 4, 20, 32, 2, '#f59e0b');
  px(ctx, 7, 23, 10, 12, '#0f172a');
  px(ctx, 8, 24, 8, 3, '#334155');
  px(ctx, 22, 23, 10, 12, '#0f172a');
  px(ctx, 23, 24, 8, 3, '#334155');
  px(ctx, 18, 23, 3, 3, '#fde047');
  return c;
}

function buildHazardBarrels(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(28, 26);
  px(ctx, 2, 19, 24, 5, 'rgba(0,0,0,0.28)');
  px(ctx, 3, 17, 22, 4, '#78350f');
  // Drum 1 (yellow hazard)
  px(ctx, 4, 5, 8, 13, '#090b10');
  px(ctx, 5, 6, 6, 11, '#eab308');
  px(ctx, 5, 10, 6, 3, '#1e293b');
  px(ctx, 6, 6, 2, 10, '#fef08a');
  // Drum 2 (red)
  px(ctx, 11, 7, 8, 12, '#090b10');
  px(ctx, 12, 8, 6, 10, '#dc2626');
  px(ctx, 12, 12, 6, 2, '#f8fafc');
  px(ctx, 13, 8, 2, 9, '#f87171');
  // Drum 3 (blue)
  px(ctx, 17, 4, 8, 13, '#090b10');
  px(ctx, 18, 5, 6, 11, '#2563eb');
  px(ctx, 19, 5, 2, 10, '#93c5fd');
  return c;
}

function buildDockedBoat(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(38, 44);
  px(ctx, 2, 4, 34, 38, 'rgba(2, 132, 199, 0.28)');
  // Timber dock edge
  px(ctx, 2, 2, 8, 40, '#78350f');
  px(ctx, 3, 4, 6, 36, '#92400e');
  // Hull
  px(ctx, 12, 4, 22, 36, '#0f172a');
  px(ctx, 14, 3, 18, 36, '#b91c1c');
  px(ctx, 16, 6, 14, 30, '#e2e8f0');
  px(ctx, 18, 11, 10, 14, '#f8fafc');
  // Pilot cabin & radar
  px(ctx, 19, 13, 8, 6, '#0284c7');
  px(ctx, 20, 14, 6, 3, '#bae6fd');
  px(ctx, 21, 20, 6, 6, '#475569');
  px(ctx, 22, 21, 4, 4, '#f59e0b');
  return c;
}

function buildPalmCluster(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(38, 40);
  ctx.drawImage(buildPalmTree(), 0, 2);
  ctx.drawImage(buildPalmTree(), 10, 0, 24, 34, 14, 4, 24, 34);
  return c;
}

function buildBeachKiosk(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(34, 32);
  px(ctx, 3, 24, 28, 6, 'rgba(0,0,0,0.26)');
  // Wooden posts & counter
  px(ctx, 6, 14, 3, 13, '#78350f');
  px(ctx, 25, 14, 3, 13, '#78350f');
  px(ctx, 6, 20, 22, 7, '#b45309');
  px(ctx, 7, 19, 20, 3, '#fde047');
  // Thatched straw roof + colorful awning
  px(ctx, 2, 8, 30, 7, '#a16207');
  px(ctx, 5, 4, 24, 6, '#ca8a04');
  px(ctx, 9, 2, 16, 4, '#eab308');
  for (let x = 4; x < 30; x += 6) {
    px(ctx, x, 13, 3, 2, '#0ea5e9');
    px(ctx, x + 3, 13, 3, 2, '#f97316');
  }
  return c;
}

function buildSurfboardRack(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(28, 28);
  px(ctx, 3, 22, 22, 4, 'rgba(0,0,0,0.22)');
  px(ctx, 4, 18, 20, 5, '#78350f');
  // 3 colorful vertical surfboards
  px(ctx, 5, 3, 5, 17, '#0284c7');
  px(ctx, 6, 2, 3, 17, '#38bdf8');
  px(ctx, 7, 5, 1, 12, '#f8fafc');
  px(ctx, 12, 2, 5, 18, '#dc2626');
  px(ctx, 13, 1, 3, 18, '#f97316');
  px(ctx, 14, 4, 1, 13, '#fde047');
  px(ctx, 19, 4, 5, 16, '#16a34a');
  px(ctx, 20, 3, 3, 16, '#4ade80');
  px(ctx, 21, 6, 1, 11, '#fef08a');
  return c;
}

function buildCoastalRocks(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(30, 24);
  px(ctx, 2, 17, 26, 5, 'rgba(0,0,0,0.28)');
  px(ctx, 3, 16, 24, 3, '#a5f3fc'); // sea foam base
  px(ctx, 5, 7, 14, 11, '#334155');
  px(ctx, 7, 5, 10, 10, '#64748b');
  px(ctx, 8, 5, 5, 4, '#94a3b8');
  px(ctx, 16, 10, 10, 8, '#475569');
  px(ctx, 18, 8, 6, 7, '#94a3b8');
  return c;
}

function buildLighthouse(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(30, 48);
  px(ctx, 4, 39, 22, 7, 'rgba(0,0,0,0.3)');
  // Coastal rock plinth
  px(ctx, 4, 34, 22, 8, '#475569');
  px(ctx, 6, 32, 18, 6, '#64748b');
  // Red & white striped tower
  px(ctx, 10, 11, 10, 23, '#0f172a');
  px(ctx, 11, 11, 8, 6, '#dc2626');
  px(ctx, 11, 17, 8, 6, '#f8fafc');
  px(ctx, 11, 23, 8, 6, '#dc2626');
  px(ctx, 10, 29, 10, 5, '#f8fafc');
  // Gallery & glowing lantern room
  px(ctx, 8, 9, 14, 2, '#1e293b');
  px(ctx, 11, 4, 8, 5, '#fef08a');
  px(ctx, 12, 5, 6, 3, '#ffffff');
  px(ctx, 10, 2, 10, 2, '#dc2626');
  // Light beam flare
  px(ctx, 2, 4, 8, 4, 'rgba(254, 240, 138, 0.36)');
  px(ctx, 20, 4, 8, 4, 'rgba(254, 240, 138, 0.36)');
  return c;
}

function buildDesertWindmill(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(30, 42);
  px(ctx, 5, 34, 20, 6, 'rgba(0,0,0,0.28)');
  px(ctx, 9, 14, 3, 23, '#78350f');
  px(ctx, 18, 14, 3, 23, '#78350f');
  px(ctx, 10, 22, 10, 2, '#92400e');
  px(ctx, 10, 29, 10, 2, '#92400e');
  // Rotor wheel
  px(ctx, 7, 3, 16, 16, '#475569');
  px(ctx, 9, 5, 12, 12, '#94a3b8');
  px(ctx, 13, 9, 4, 4, '#dc2626');
  return c;
}

function buildDesertMotelSign(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(30, 34);
  px(ctx, 13, 18, 4, 14, '#64748b');
  px(ctx, 3, 3, 24, 16, '#090b10');
  px(ctx, 4, 4, 22, 14, '#7c2d12');
  px(ctx, 5, 5, 20, 5, '#f97316');
  px(ctx, 7, 6, 16, 3, '#fef08a');
  px(ctx, 6, 12, 18, 4, '#22d3ee');
  return c;
}

function buildMountainRock(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(28, 22);
  px(ctx, 3, 15, 22, 5, 'rgba(0,0,0,0.32)');
  px(ctx, 4, 6, 20, 11, '#1e293b');
  px(ctx, 6, 4, 15, 10, '#334155');
  px(ctx, 8, 4, 8, 4, '#64748b');
  px(ctx, 7, 10, 7, 3, '#15803d'); // moss patch
  return c;
}

function buildCurveChevronSign(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(22, 26);
  px(ctx, 10, 16, 2, 9, '#64748b');
  px(ctx, 3, 2, 16, 15, '#090b10');
  px(ctx, 4, 3, 14, 13, '#facc15');
  px(ctx, 7, 5, 4, 3, '#090b10');
  px(ctx, 10, 8, 4, 3, '#090b10');
  px(ctx, 7, 11, 4, 3, '#090b10');
  return c;
}

function buildAlpineCabin(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(34, 34);
  px(ctx, 4, 26, 26, 6, 'rgba(0,0,0,0.32)');
  px(ctx, 5, 14, 24, 15, '#5c3317');
  px(ctx, 6, 15, 22, 13, '#78350f');
  px(ctx, 2, 9, 30, 7, '#0f172a');
  px(ctx, 5, 5, 24, 6, '#334155');
  px(ctx, 8, 3, 18, 3, '#475569');
  px(ctx, 9, 18, 6, 6, '#fde047'); // warm lit cabin window
  px(ctx, 20, 19, 5, 9, '#451a03');
  return c;
}

function buildTunnelProp(kind: 0 | 1 | 2 | 3 | 4): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(18, 28);
  if (kind === 0) {
    // Exhaust fan housing
    px(ctx, 2, 4, 14, 20, '#27272a');
    px(ctx, 3, 5, 12, 18, '#52525b');
    px(ctx, 5, 7, 8, 8, '#090b10');
    px(ctx, 6, 10, 6, 2, '#94a3b8');
    px(ctx, 8, 8, 2, 6, '#94a3b8');
  } else if (kind === 1) {
    // Emergency SOS phone box
    px(ctx, 3, 5, 12, 18, '#18181b');
    px(ctx, 4, 6, 10, 16, '#dc2626');
    px(ctx, 6, 8, 6, 5, '#fef08a');
    px(ctx, 7, 15, 4, 5, '#f8fafc');
  } else if (kind === 2) {
    // Yellow/black hazard chevron pillar
    px(ctx, 4, 2, 10, 24, '#18181b');
    for (let y = 4; y < 24; y += 6) {
      px(ctx, 5, y, 8, 3, '#facc15');
    }
  } else if (kind === 3) {
    // Metallic utility pipe manifold
    px(ctx, 3, 2, 3, 24, '#71717a');
    px(ctx, 8, 2, 3, 24, '#a1a1aa');
    px(ctx, 2, 10, 12, 4, '#ea580c');
    px(ctx, 2, 18, 12, 3, '#52525b');
  } else {
    // Sodium-amber & green lane beacon
    px(ctx, 4, 6, 10, 16, '#18181b');
    px(ctx, 5, 7, 8, 6, '#f97316');
    px(ctx, 6, 8, 6, 4, '#fed7aa');
    px(ctx, 6, 15, 6, 4, '#22c55e');
  }
  return c;
}

function buildArcadeStorefront(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(38, 42);
  px(ctx, 2, 2, 34, 38, '#090b10');
  px(ctx, 4, 4, 30, 34, '#1e1b4b');
  px(ctx, 5, 6, 28, 7, '#db2777');
  px(ctx, 7, 8, 24, 3, '#fef08a');
  px(ctx, 6, 16, 26, 12, '#0284c7');
  px(ctx, 8, 18, 22, 8, '#22d3ee');
  px(ctx, 13, 30, 12, 8, '#0f172a');
  return c;
}

function buildBridgePylon(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(34, 52);
  px(ctx, 4, 42, 26, 8, 'rgba(0,0,0,0.4)');
  px(ctx, 7, 4, 7, 44, '#334155');
  px(ctx, 20, 4, 7, 44, '#334155');
  px(ctx, 8, 4, 3, 44, '#94a3b8');
  px(ctx, 21, 4, 3, 44, '#94a3b8');
  px(ctx, 7, 14, 20, 5, '#475569');
  px(ctx, 7, 28, 20, 5, '#475569');
  px(ctx, 9, 1, 3, 3, '#ef4444');
  px(ctx, 22, 1, 3, 3, '#ef4444');
  return c;
}

function buildFloodlightTower(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(24, 36);
  px(ctx, 10, 10, 4, 24, '#475569');
  px(ctx, 11, 10, 1, 24, '#cbd5e1');
  px(ctx, 3, 3, 18, 8, '#0f172a');
  px(ctx, 4, 4, 4, 5, '#fef9c3');
  px(ctx, 10, 4, 4, 5, '#fef9c3');
  px(ctx, 16, 4, 4, 5, '#fef9c3');
  return c;
}

// ==================== 17-STAGE + 3 BONUS 36px PANORAMIC PARALLAX HORIZONS ====================

function buildStageHorizon(stageId: StageId): HTMLCanvasElement {
  const W = 640;
  const H = 36;
  const [c, ctx] = makeCanvas(W, H);
  const sky = STAGE_HORIZON_SKY[stageId];

  // 3-band SNES dithered sky gradient
  px(ctx, 0, 0, W, 12, sky.top);
  px(ctx, 0, 12, W, 12, sky.mid);
  px(ctx, 0, 24, W, 12, sky.bottom);
  for (let x = 0; x < W; x += 4) {
    px(ctx, x, 11, 2, 2, sky.mid);
    px(ctx, x + 2, 23, 2, 2, sky.bottom);
  }

  if (stageId === 1) {
    // 01. Ocean Drive '86 (Miami): Neon Art Deco sunset + palms + pastel ocean
    px(ctx, 290, 5, 26, 20, '#fef08a');
    px(ctx, 290, 13, 26, 2, '#fb7185');
    px(ctx, 290, 18, 26, 2, '#f43f5e');
    for (let i = 0; i < 20; i++) {
      const bx = i * 32;
      const bh = 12 + ((i * 7) % 14);
      px(ctx, bx, H - bh, 18, bh, '#311042');
      px(ctx, bx + 2, H - bh + 2, 14, 2, i % 2 === 0 ? '#22d3ee' : '#f472b6');
      px(ctx, bx + 22, H - 14, 2, 14, '#1e1b4b');
      px(ctx, bx + 18, H - 15, 10, 3, '#0f766e');
    }
    px(ctx, 0, H - 5, W, 5, '#0891b2');
  } else if (stageId === 2 || stageId === 18 || stageId === 20 || stageId === 21) {
    // Rio de Janeiro Circuits (02 Copacabana, 18 Barra da Tijuca, 20 Centro RJ, 21 Santa Teresa)
    px(ctx, 110, 4, 18, 14, stageId === 20 ? '#f8fafc' : '#fef08a');
    for (let m = 0; m < 4; m++) {
      const mx = m * 160 + 20;
      px(ctx, mx, 16, 46, 20, stageId === 20 ? '#0f172a' : '#0f5132');
      px(ctx, mx + 10, 10, 26, 10, stageId === 20 ? '#1e293b' : '#14532d');
      px(ctx, mx + 18, 6, 10, 6, stageId === 20 ? '#334155' : '#166534');
      for (let b = 0; b < 5; b++) {
        const bx = mx + 56 + b * 18;
        const bh = 12 + ((b * 5 + m) % 12);
        px(ctx, bx, H - bh, 14, bh, stageId === 20 ? '#1e293b' : '#f8fafc');
        px(
          ctx,
          bx + 2,
          H - bh + 3,
          10,
          2,
          stageId === 20 ? '#fbbf24' : stageId === 18 ? '#008B5E' : '#38bdf8'
        );
      }
    }
    px(ctx, 0, H - 6, W, 6, stageId === 21 ? '#14532d' : '#0284c7');
  } else if (stageId === 3) {
    // 03. San Francisco Hills: Golden Gate crimson towers & bay
    for (let b = 0; b < 4; b++) {
      const tx = b * 160 + 28;
      px(ctx, tx, 4, 6, 28, '#b91c1c');
      px(ctx, tx + 68, 4, 6, 28, '#b91c1c');
      px(ctx, tx, 10, 6, 2, '#ef4444');
      px(ctx, tx + 68, 10, 6, 2, '#ef4444');
      for (let cx = 0; cx < 68; cx += 4) {
        const sag = Math.round(Math.sin((cx / 68) * Math.PI) * 14);
        px(ctx, tx + 4 + cx, 7 + sag, 4, 1, '#dc2626');
      }
      px(ctx, tx + 88, 16, 20, 16, '#334155');
      px(ctx, tx + 112, 12, 24, 20, '#475569');
    }
    px(ctx, 0, H - 7, W, 7, '#0369a1');
  } else if (stageId === 4 || stageId === 23) {
    // 04. Bayview Port Nights / 23. Redline Harbor: Harbor cranes & cargo ships
    px(ctx, 0, 27, W, 9, '#0c2d48');
    px(ctx, 0, 27, W, 2, stageId === 23 ? '#ef4444' : '#f59e0b');
    for (let i = 0; i < 8; i++) {
      const cx = i * 80 + 12;
      px(ctx, cx, 8, 3, 22, '#7c2d12');
      px(ctx, cx + 12, 10, 3, 20, '#7c2d12');
      px(ctx, cx - 8, 8, 28, 3, stageId === 23 ? '#dc2626' : '#ea580c');
      px(ctx, cx + 2, 6, 2, 2, '#ef4444');
      const sx = cx + 30;
      px(ctx, sx, 23, 36, 7, '#0f172a');
      px(ctx, sx + 2, 21, 8, 3, '#dc2626');
      px(ctx, sx + 11, 21, 8, 3, '#2563eb');
      px(ctx, sx + 20, 21, 8, 3, '#eab308');
    }
  } else if (stageId === 5 || stageId === 16 || stageId === 19) {
    // 05. Monument Valley '71 / 16. Wasteland / 19. Baja Coastline: Red rock mesas & burning sun
    px(ctx, 290, 7, 22, 18, stageId === 16 ? '#fb923c' : '#fef08a');
    for (let m = 0; m < 8; m++) {
      const mx = m * 80;
      px(ctx, mx + 6, 15, 42, 21, stageId === 16 ? '#57200c' : '#7c2d12');
      px(ctx, mx + 14, 11, 26, 6, stageId === 16 ? '#7c2d12' : '#9a3412');
      px(ctx, mx + 36, 19, 38, 17, '#451a03');
    }
    px(ctx, 0, 32, W, 4, stageId === 19 ? '#0369a1' : '#290f02');
  } else if (stageId === 6) {
    // 06. Côte d'Azur & Monte Carlo: Riviera cliffs, white yachts & sea
    px(ctx, 130, 4, 16, 14, '#fef08a');
    for (let isl = 0; isl < 4; isl++) {
      const ix = isl * 160 + 24;
      px(ctx, ix, 15, 56, 12, '#64748b');
      px(ctx, ix + 10, 11, 36, 8, '#cbd5e1');
      px(ctx, ix + 14, 14, 8, 4, '#f8fafc');
      px(ctx, ix + 28, 14, 8, 4, '#f8fafc');
    }
    px(ctx, 0, 25, W, 11, '#0284c7');
    for (let y = 0; y < 8; y++) {
      px(ctx, y * 80 + 30, 27, 14, 3, '#ffffff');
      px(ctx, y * 80 + 36, 22, 2, 5, '#f8fafc');
    }
  } else if (stageId === 7) {
    // 07. Thames & Big Ben Midnight: London gothic clock tower & mist
    for (let i = 0; i < 4; i++) {
      const bx = i * 160 + 40;
      px(ctx, bx, 4, 14, 32, '#1e293b');
      px(ctx, bx + 2, 1, 10, 4, '#334155');
      px(ctx, bx + 4, 9, 6, 6, '#fde047'); // Illuminated Big Ben dial!
      px(ctx, bx + 20, 14, 48, 22, '#0f172a');
      for (let w = 0; w < 4; w++) {
        px(ctx, bx + 24 + w * 10, 20, 4, 6, '#fbbf24');
      }
    }
    px(ctx, 0, H - 5, W, 5, 'rgba(148,163,184,0.35)');
  } else if (stageId === 8 || stageId === 22) {
    // 08. Autobahn No Limit / 22. Passo Stelvio: Alpine snow peaks
    for (let p = 0; p < 16; p++) {
      const px0 = p * 40;
      const peakH = 14 + ((p * 7) % 14);
      for (let row = 0; row < peakH; row += 2) {
        const half = Math.max(2, Math.floor((row / peakH) * 22));
        px(ctx, px0 + 20 - half, H - peakH + row, half * 2, 2, row < 4 ? '#f8fafc' : '#334155');
      }
    }
    px(ctx, 0, H - 5, W, 5, '#1e293b');
  } else if (stageId === 9) {
    // 09. Castelo dos Cárpatos: Gothic castle spires + full blood/silver moon
    px(ctx, 290, 4, 16, 16, '#f8fafc');
    for (let c0 = 0; c0 < 4; c0++) {
      const cx = c0 * 160 + 30;
      px(ctx, cx, 12, 42, 24, '#09090b');
      px(ctx, cx + 4, 4, 8, 12, '#18181b');
      px(ctx, cx + 30, 6, 8, 10, '#18181b');
      px(ctx, cx + 16, 2, 10, 14, '#18181b');
      px(ctx, cx + 20, 10, 2, 4, '#ef4444');
    }
    px(ctx, 0, H - 4, W, 4, '#1e1b4b');
  } else if (stageId === 10) {
    // 10. Serra de Akina Touge: Moonlit Japanese mountain silhouettes & pine ridge
    px(ctx, 180, 4, 14, 14, '#e2e8f0');
    for (let p = 0; p < 16; p++) {
      const px0 = p * 40;
      const peakH = 14 + ((p * 9) % 12);
      for (let row = 0; row < peakH; row += 2) {
        const half = Math.max(2, Math.floor((row / peakH) * 24));
        px(ctx, px0 + 20 - half, H - peakH + row, half * 2, 2, p % 2 === 0 ? '#1e293b' : '#0f172a');
      }
    }
    px(ctx, 0, H - 4, W, 4, '#052e16');
  } else if (stageId === 11 || stageId === 17 || stageId === 24) {
    // 11. Wangan Bay / 17. APEX World Finale / 24. Hyper-Loop: Suspension bridge + metropolitan skyline
    for (let s = 0; s < 32; s++) {
      px(ctx, (s * 37) % W, (s * 13) % 14, 1, 1, '#e2e8f0');
    }
    for (let b = 0; b < 4; b++) {
      const tx = b * 160 + 24;
      px(ctx, tx, 5, 5, 31, '#1e293b');
      px(ctx, tx + 64, 5, 5, 31, '#1e293b');
      px(
        ctx,
        tx + 1,
        4,
        3,
        2,
        stageId === 17 ? '#facc15' : stageId === 24 ? '#22d3ee' : '#ef4444'
      );
      px(
        ctx,
        tx + 65,
        4,
        3,
        2,
        stageId === 17 ? '#facc15' : stageId === 24 ? '#22d3ee' : '#ef4444'
      );
      for (let cx = 0; cx < 64; cx += 4) {
        const sag = Math.round(Math.sin((cx / 64) * Math.PI) * 14);
        px(ctx, tx + 4 + cx, 7 + sag, 4, 1, '#94a3b8');
      }
      px(ctx, tx + 80, 12, 24, 24, '#090b10');
      px(ctx, tx + 110, 8, 28, 28, '#0f172a');
      px(ctx, tx + 114, 12, 3, 3, '#fde047');
      px(ctx, tx + 122, 16, 3, 3, '#38bdf8');
    }
    px(ctx, 0, H - 5, W, 5, '#090b10');
  } else if (stageId === 12 || stageId === 13 || stageId === 25) {
    // 12. Kowloon / 13. Neo-Seoul / 25. Shuto Midnight: Dense neon towers
    for (let s = 0; s < 36; s++) {
      px(ctx, (s * 29) % W, (s * 11) % 14, 1, 1, s % 2 === 0 ? '#38bdf8' : '#f8fafc');
    }
    for (let i = 0; i < 32; i++) {
      const bx = i * 20;
      const bw = 15 + ((i * 5) % 6);
      const bh = 12 + ((i * 11) % 20);
      const by = H - bh;
      px(ctx, bx, by, bw, bh, '#0f172a');
      px(ctx, bx + 2, by + 2, bw - 4, 2, i % 2 === 0 ? '#ec4899' : '#22d3ee');
      for (let wy = by + 6; wy < H - 3; wy += 4) {
        px(ctx, bx + 3, wy, 2, 2, (wy + i) % 2 === 0 ? '#22d3ee' : '#f472b6');
        px(ctx, bx + bw - 5, wy, 2, 2, '#fde047');
      }
    }
  } else if (stageId === 14) {
    // 14. Malecón Havana '59: Colonial skyline + sunset sea + palms
    px(ctx, 220, 4, 20, 16, '#fef08a');
    for (let i = 0; i < 16; i++) {
      const bx = i * 40;
      const col = i % 3 === 0 ? '#fb7185' : i % 3 === 1 ? '#fbbf24' : '#2dd4bf';
      px(ctx, bx + 4, 16, 26, 16, col);
      px(ctx, bx + 8, 20, 5, 6, '#451a03');
      px(ctx, bx + 18, 20, 5, 6, '#451a03');
    }
    px(ctx, 0, H - 6, W, 6, '#0284c7');
  } else {
    // 15. Siberia Aurora Highway: Northern Lights emerald/cyan curtains + snowy peaks
    for (let x = 0; x < W; x += 8) {
      const wave = Math.round(Math.sin(x * 0.04) * 5);
      px(ctx, x, 3 + wave, 6, 8, 'rgba(34, 211, 238, 0.55)');
      px(ctx, x + 2, 6 + wave, 4, 6, 'rgba(16, 185, 129, 0.65)');
    }
    for (let p = 0; p < 16; p++) {
      const px0 = p * 40;
      const peakH = 14 + ((p * 9) % 12);
      for (let row = 0; row < peakH; row += 2) {
        const half = Math.max(2, Math.floor((row / peakH) * 22));
        px(ctx, px0 + 20 - half, H - peakH + row, half * 2, 2, row < 6 ? '#f8fafc' : '#334155');
      }
    }
  }

  return c;
}

function buildBonusHorizon(bonusId: BonusTrackId): HTMLCanvasElement {
  const W = 640;
  const H = 36;
  const [c, ctx] = makeCanvas(W, H);
  const sky = BONUS_HORIZON_SKY[bonusId] ?? BONUS_HORIZON_SKY.b5;

  px(ctx, 0, 0, W, 12, sky.top);
  px(ctx, 0, 12, W, 12, sky.mid);
  px(ctx, 0, 24, W, 12, sky.bottom);
  for (let x = 0; x < W; x += 4) {
    px(ctx, x, 11, 2, 2, sky.mid);
    px(ctx, x + 2, 23, 2, 2, sky.bottom);
  }

  if (bonusId === 'b1') {
    // 26. Autobahn Fantasma: Retrowave night overdrive horizon
    px(ctx, 286, 2, 68, 26, '#f43f5e');
    px(ctx, 292, 4, 56, 12, '#facc15');
    for (let sy = 14; sy < 28; sy += 4) {
      px(ctx, 284, sy, 72, 2, '#2e1065');
    }
    for (let x = 0; x < W; x += 24) {
      px(ctx, x, 26, 2, 10, '#22d3ee');
    }
    px(ctx, 0, 26, W, 2, '#ec4899');
    px(ctx, 0, 31, W, 1, '#22d3ee');
  } else if (bonusId === 'b2') {
    // 27. Touge dos Deuses: Storm clouds + electric arcs + mountain silhouettes
    for (let i = 0; i < 8; i++) {
      const bx = i * 80;
      px(ctx, bx + 10, 4, 46, 8, '#1e293b');
      px(ctx, bx + 28, 12, 2, 16, '#38bdf8');
      px(ctx, bx + 30, 18, 4, 2, '#e0f2fe');
      px(ctx, bx + 54, 16, 18, 20, '#0f172a');
    }
  } else if (bonusId === 'b3') {
    // 28. Fuga do Cânion 666: Volcanic jagged crags + glowing magma veins
    for (let p = 0; p < 16; p++) {
      const px0 = p * 40;
      const peakH = 14 + ((p * 11) % 14);
      for (let row = 0; row < peakH; row += 2) {
        const half = Math.max(2, Math.floor((row / peakH) * 22));
        px(ctx, px0 + 20 - half, H - peakH + row, half * 2, 2, '#290f02');
      }
      px(ctx, px0 + 18, H - 10, 4, 10, '#f97316');
    }
    px(ctx, 0, H - 4, W, 4, '#ea580c');
  } else if (bonusId === 'b4') {
    // 29. Rali da Meia-Noite: Nordic aurora ribbon + dark pine treeline
    for (let x = 0; x < W; x += 8) {
      const wave = Math.round(Math.sin(x * 0.04) * 3);
      px(ctx, x, 7 + wave, 8, 3, '#34d399');
      px(ctx, x, 10 + wave, 8, 2, '#22d3ee');
    }
    for (let x = 0; x < W; x += 14) {
      const th = 10 + ((x * 7) % 9);
      px(ctx, x + 4, H - th, 6, th, '#061316');
      px(ctx, x + 6, H - th - 3, 2, 3, '#0f2d2e');
    }
  } else {
    // 30. Copa Tricolor - Serra da Tijuca: Rio peaks + sunset bay
    for (let p = 0; p < 10; p++) {
      const px0 = p * 64;
      const peakH = 14 + ((p * 9) % 12);
      for (let row = 0; row < peakH; row += 2) {
        const half = Math.max(3, Math.floor((row / peakH) * 28));
        px(ctx, px0 + 32 - half, H - peakH + row, half * 2, 2, '#143326');
      }
    }
    px(ctx, 0, H - 4, W, 4, '#0284c7');
  }

  return c;
}

let cachedBank: SpriteBank | null = null;

export function getSpriteBank(): SpriteBank {
  if (cachedBank) return cachedBank;

  const makeSet = (base: HTMLCanvasElement): PlayerCarSprites => ({
    normal: base,
    left: buildShearedCar(base, -2),
    right: buildShearedCar(base, 2),
  });

  const playerCars = {} as Record<CarId, PlayerCarSprites>;
  for (const car of ALL_CARS) {
    playerCars[car.id] = makeSet(buildPlayerCarSprite(car.id));
  }

  const yellowCar = buildSportsCar({
    outline: '#291c02',
    dark: '#b45309',
    mid: '#eab308',
    light: '#facc15',
    highlight: '#fef08a',
    windshield: '#0369a1',
    windshieldShine: '#bae6fd',
  });

  const blueCar = buildSportsCar({
    outline: '#08182e',
    dark: '#1e3a8a',
    mid: '#2563eb',
    light: '#3b82f6',
    highlight: '#93c5fd',
    windshield: '#0f172a',
    windshieldShine: '#38bdf8',
  });

  const fuelPalettes = [
    {
      outline: '#3b0724',
      dark: '#be185d',
      mid: '#ec4899',
      light: '#f472b6',
      highlight: '#fbcfe8',
      windshield: '#fde047',
      windshieldShine: '#ffffff',
      stripe: '#22d3ee',
    },
    {
      outline: '#1e1b4b',
      dark: '#7e22ce',
      mid: '#a855f7',
      light: '#e879f9',
      highlight: '#fdf4ff',
      windshield: '#34d399',
      windshieldShine: '#ffffff',
      stripe: '#fde047',
    },
    {
      outline: '#064e3b',
      dark: '#059669',
      mid: '#10b981',
      light: '#34d399',
      highlight: '#a7f3d0',
      windshield: '#f472b6',
      windshieldShine: '#ffffff',
      stripe: '#ffffff',
    },
    {
      outline: '#422006',
      dark: '#d97706',
      mid: '#f59e0b',
      light: '#fbbf24',
      highlight: '#fef3c7',
      windshield: '#ec4899',
      windshieldShine: '#ffffff',
      stripe: '#38bdf8',
    },
  ];

  const rivalCars = {} as Record<StageId, PlayerCarSprites>;
  const horizons = {} as Record<StageId, HTMLCanvasElement>;
  for (const sid of STAGE_ORDER) {
    rivalCars[sid] = makeSet(buildRivalBossSprite(sid));
    horizons[sid] = buildStageHorizon(sid);
  }

  const rankingRivalCars: PlayerCarSprites[] = [];
  for (let i = 0; i < 6; i++) {
    rankingRivalCars.push(makeSet(buildRankingRivalCar(i)));
  }

  const bonusHorizons = {} as Record<BonusTrackId, HTMLCanvasElement>;
  for (const bid of BONUS_TRACK_ORDER) {
    bonusHorizons[bid] = buildBonusHorizon(bid);
  }

  const nemesisBase = buildNemesisCar();
  const houseRed = buildSuburbanHouse();
  const houseBlue = buildBlueBungalow();
  const pineTree = buildPineTree();
  const palmTree = buildPalmTree();
  const cactus = buildCactus();
  const rock = buildRock();
  const crowdStand = buildCrowdStand();
  const routeSign = buildRouteSign();
  const milePost = buildMilePost();
  const crane = buildPortCrane();
  const streetLight = buildStreetLight();
  const building = buildBuilding();
  const containers = [
    buildContainer('#7f1d1d', '#dc2626', '#f87171'),
    buildContainer('#1e3a8a', '#2563eb', '#60a5fa'),
    buildContainer('#0f766e', '#0d9488', '#2dd4bf'),
    buildContainer('#92400e', '#d97706', '#fbbf24'),
  ];
  const neonSigns = [
    buildNeonSign('#be185d', '#f472b6'),
    buildNeonSign('#0369a1', '#22d3ee'),
    buildNeonSign('#b45309', '#fde047'),
  ];

  const diner = buildCornerDiner();
  const gasStation = buildRetroGasStation();
  const billboard = buildHighwayBillboard();
  const warehouse = buildIndustrialWarehouse();
  const barrels = buildHazardBarrels();
  const boat = buildDockedBoat();
  const palmCluster = buildPalmCluster();
  const beachKiosk = buildBeachKiosk();
  const surfRack = buildSurfboardRack();
  const coastalRocks = buildCoastalRocks();
  const lighthouse = buildLighthouse();
  const windmill = buildDesertWindmill();
  const motelSign = buildDesertMotelSign();
  const alpineCabin = buildAlpineCabin();
  const mountainRock = buildMountainRock();
  const chevronSign = buildCurveChevronSign();
  const arcadeStore = buildArcadeStorefront();
  const bridgePylon = buildBridgePylon();
  const floodlight = buildFloodlightTower();
  const tunnelProps = [
    buildTunnelProp(0),
    buildTunnelProp(1),
    buildTunnelProp(2),
    buildTunnelProp(3),
    buildTunnelProp(4),
  ];

  const sectorProps: Record<StageId, HTMLCanvasElement[]> = {
    1: [palmCluster, neonSigns[0], beachKiosk, diner, neonSigns[1]],
    2: [cactus, rock, routeSign, windmill, motelSign],
    3: [pineTree, alpineCabin, mountainRock, routeSign, streetLight],
    4: [building, neonSigns[0], arcadeStore, neonSigns[1], streetLight],
    5: [palmCluster, beachKiosk, surfRack, coastalRocks, lighthouse],
    6: [pineTree, mountainRock, alpineCabin, chevronSign, streetLight],
    7: [palmTree, lighthouse, coastalRocks, beachKiosk, houseBlue],
    8: [pineTree, chevronSign, billboard, gasStation, streetLight],
    9: [pineTree, mountainRock, alpineCabin, chevronSign, floodlight],
    10: [palmCluster, beachKiosk, surfRack, lighthouse, bridgePylon],
    11: [bridgePylon, floodlight, building, chevronSign, neonSigns[1]],
    12: [pineTree, alpineCabin, mountainRock, chevronSign, streetLight],
    13: [building, neonSigns[1], arcadeStore, neonSigns[0], neonSigns[2]],
    14: [cactus, rock, barrels, windmill, routeSign],
    15: [building, bridgePylon, streetLight, neonSigns[1], diner],
    16: [mountainRock, pineTree, chevronSign, alpineCabin, floodlight],
    17: [palmTree, billboard, diner, rock, floodlight],
    18: [pineTree, coastalRocks, lighthouse, alpineCabin, floodlight],
    19: [pineTree, mountainRock, alpineCabin, floodlight, chevronSign],
    20: [houseRed, houseBlue, palmTree, streetLight, chevronSign],
    21: [rock, barrels, windmill, cactus, motelSign],
    22: [tunnelProps[0], tunnelProps[1], tunnelProps[2], tunnelProps[3], tunnelProps[4]],
    23: [bridgePylon, coastalRocks, streetLight, billboard, houseBlue],
    24: [pineTree, mountainRock, alpineCabin, chevronSign, floodlight],
    25: [bridgePylon, floodlight, crowdStand, neonSigns[2], billboard],
  };

  const bonusProps: Record<BonusTrackId, HTMLCanvasElement[]> = {
    b1: [neonSigns[0], neonSigns[1], tunnelProps[0], tunnelProps[4], arcadeStore],
    b2: [pineTree, mountainRock, chevronSign, floodlight, streetLight],
    b3: [rock, mountainRock, barrels, chevronSign, windmill],
    b4: [pineTree, alpineCabin, mountainRock, floodlight, chevronSign],
    b5: [palmCluster, pineTree, beachKiosk, lighthouse, chevronSign],
    rio_de_janeiro: [palmCluster, pineTree, beachKiosk, lighthouse, chevronSign],
  };

  const buildCompactCar = (body: string, dark: string, roof: string): HTMLCanvasElement => {
    // Sculpted 16-bit Neo Geo Compact Hatchback (20x32, mirrored symmetry + 5-tone metallic)
    const w = 20;
    const h = 32;
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 1) return 5;
      if (y === 2) return 4;
      if (y === 3) return 3;
      if (y >= 4 && y <= 10) return 2; // Front flared fenders
      if (y >= 11 && y <= 20) return 3; // Doors
      if (y >= 21 && y <= 27) return 2; // Rear hatch arches
      if (y === 28 || y === 29) return 3;
      return 4;
    };

    drawLeftHalfWheel(ctx, 0, 4, 2, 6, '#94a3b8');
    drawLeftHalfWheel(ctx, 0, 21, 2, 6, '#94a3b8');
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, 30, {
      outline: '#080a10',
      dark,
      mid: body,
      light: roof,
      highlight: '#f8fafc',
    });

    // Side mirror, jewel headlight, ruby taillight, roof bevel
    px(ctx, 1, 10, 2, 2, '#080a10');
    px(ctx, 1, 10, 2, 1, roof);
    px(ctx, 4, 2, 3, 2, '#fef08a');
    px(ctx, 5, 2, 1, 1, '#ffffff');
    px(ctx, 4, 29, 3, 2, '#ef4444');
    px(ctx, 5, 29, 1, 1, '#fecaca');
    px(ctx, 5, 13, 5, 9, roof);

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, 30, roof, dark);
    drawArcadeTrapezoidGlass(ctx, 10, 8, 4, 5, 5, '#0f172a', '#7dd3fc');
    drawArcadeTrapezoidGlass(ctx, 10, 23, 5, 4, 4, '#0f172a', '#7dd3fc');
    return c;
  };

  const buildRegionalTaxi = (
    body: string,
    dark: string,
    roofSign: string,
    sideStripe?: string,
    checker = false
  ): HTMLCanvasElement => {
    // Sculpted 16-bit Neo Geo Regional Taxi (22x38, mirrored symmetry + glowing roof TAXI sign)
    const w = 22;
    const h = 38;
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 1) return 5;
      if (y === 2) return 4;
      if (y === 3) return 3;
      if (y >= 4 && y <= 11) return 2;
      if (y >= 12 && y <= 23) return 3;
      if (y >= 24 && y <= 32) return 2;
      if (y === 33 || y === 34) return 3;
      if (y === 35) return 4;
      return 5;
    };

    drawLeftHalfWheel(ctx, 0, 5, 3, 7, '#cbd5e1');
    drawLeftHalfWheel(ctx, 0, 25, 3, 7, '#cbd5e1');
    const taxiLight =
      body === '#1e293b'
        ? '#475569'
        : body === '#10b981'
          ? '#6ee7b7'
          : '#fef08a';
    const taxiRim =
      body === '#1e293b'
        ? '#64748b'
        : body === '#10b981'
          ? '#a7f3d0'
          : '#fef9c3';
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, 36, {
      outline: '#080a10',
      dark,
      mid: body,
      light: taxiLight,
      highlight: taxiRim,
    });

    if (sideStripe) {
      px(ctx, 3, 6, 2, 26, sideStripe);
    }
    if (checker) {
      for (let y = 6; y < 31; y += 4) {
        px(ctx, 3, y, 2, 2, '#080a10');
        px(ctx, 3, y + 2, 2, 2, '#f8fafc');
      }
    }

    // Side mirror, headlights, ruby taillights & exhaust
    px(ctx, 1, 12, 2, 2, '#080a10');
    px(ctx, 1, 12, 2, 1, body);
    px(ctx, 4, 2, 3, 2, '#fef08a');
    px(ctx, 5, 2, 1, 1, '#ffffff');
    px(ctx, 4, 35, 4, 2, '#ef4444');
    px(ctx, 5, 35, 2, 1, '#fecaca');
    px(ctx, 6, 36, 2, 2, '#cbd5e1');

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, 36, taxiRim, dark);
    drawArcadeTrapezoidGlass(ctx, 11, 10, 5, 6, 5, '#0f172a', '#bae6fd');
    drawArcadeTrapezoidGlass(ctx, 11, 25, 6, 5, 4, '#0f172a', '#7dd3fc');

    // Illuminated TAXI rooftop sign with warm halo & specular bulb
    px(ctx, 6, 17, 10, 5, 'rgba(254, 240, 138, 0.28)');
    px(ctx, 7, 18, 8, 3, '#080a10');
    px(ctx, 8, 19, 6, 1, roofSign);
    px(ctx, 10, 19, 2, 1, '#ffffff');
    return c;
  };

  const buildPickupOrSuv = (
    body: string,
    dark: string,
    isSuv: boolean,
    bedColor = '#1e293b'
  ): HTMLCanvasElement => {
    // Sculpted 16-bit Neo Geo Pickup / SUV (24x40, mirrored symmetry + 5-tone metallic)
    const w = 24;
    const h = 40;
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 2) return 5;
      if (y === 3) return 4;
      if (y >= 4 && y <= 12) return 3; // Heavy front arches
      if (y >= 13 && y <= 24) return 4; // Rugged cab flanks
      if (y >= 25 && y <= 35) return 3; // Rear wheel wells
      if (y === 36 || y === 37) return 4;
      return 5;
    };

    const truckLight =
      body === '#334155'
        ? '#475569'
        : body === '#f97316'
          ? '#fb923c'
          : body === '#2563eb'
            ? '#60a5fa'
            : '#d97706';
    const truckHighlight =
      body === '#334155'
        ? '#64748b'
        : body === '#f97316'
          ? '#fdba74'
          : body === '#2563eb'
            ? '#93c5fd'
            : '#fbbf24';

    drawLeftHalfWheel(ctx, 0, 5, 3, 8, '#cbd5e1');
    drawLeftHalfWheel(ctx, 0, 26, 3, 8, '#cbd5e1');
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 2, 38, {
      outline: '#080a10',
      dark,
      mid: body,
      light: truckLight,
      highlight: truckHighlight,
    });

    // Steel front bumper, side mirrors, headlights, taillights (left half)
    px(ctx, 5, 1, 7, 2, '#080a10');
    px(ctx, 6, 1, 6, 1, '#cbd5e1');
    px(ctx, 2, 11, 2, 2, '#080a10');
    px(ctx, 2, 11, 2, 1, '#94a3b8');
    px(ctx, 4, 3, 3, 2, '#fef08a');
    px(ctx, 5, 3, 1, 1, '#ffffff');
    px(ctx, 4, 36, 4, 2, '#ef4444');
    px(ctx, 5, 36, 2, 1, '#fecaca');

    if (isSuv) {
      // SUV full roof + luggage rack rails (left half)
      px(ctx, 6, 15, 6, 16, dark);
      px(ctx, 7, 16, 5, 14, body);
      px(ctx, 6, 17, 1, 12, '#cbd5e1');
    } else {
      // Pickup cab roof + steel rollbar + deep ribbed bed (left half)
      px(ctx, 6, 15, 6, 8, body);
      px(ctx, 5, 22, 7, 2, '#94a3b8'); // Rollbar
      px(ctx, 5, 24, 7, 12, '#080a10');
      px(ctx, 6, 25, 6, 10, bedColor);
      for (let by = 26; by <= 33; by += 2) {
        px(ctx, 7, by, 5, 1, '#0f172a');
      }
      px(ctx, 8, 28, 4, 2, '#94a3b8');
    }

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 2, 38, '#e2e8f0', dark);
    drawArcadeTrapezoidGlass(ctx, 12, 9, 5, 6, 5, '#0f172a', '#93c5fd');
    if (isSuv) {
      drawArcadeTrapezoidGlass(ctx, 12, 31, 6, 5, 4, '#0f172a', '#7dd3fc');
    }
    return c;
  };

  const buildDeliveryOrKeiVan = (
    w: number,
    h: number,
    body: string,
    stripe: string
  ): HTMLCanvasElement => {
    // Sculpted 16-bit Neo Geo Delivery / Kei Van (mirrored symmetry + contoured cab nose)
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 1) return 5;
      if (y === 2) return 4;
      if (y === 3) return 3;
      if (y >= h - 3) return 4;
      return 2;
    };

    drawLeftHalfWheel(ctx, 0, 5, 2, 7, '#94a3b8');
    drawLeftHalfWheel(ctx, 0, h - 12, 2, 7, '#94a3b8');
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, h - 2, {
      outline: '#080a10',
      dark: '#94a3b8',
      mid: '#e2e8f0',
      light: body,
      highlight: '#ffffff',
    });

    // Side mirror, courier accent stripe, ribbed roof cargo panel, headlights & taillights
    px(ctx, 1, 8, 2, 2, '#080a10');
    px(ctx, 1, 8, 2, 1, '#94a3b8');
    px(ctx, 3, 12, Math.floor(w / 2) - 3, 3, stripe);
    for (let ry = 18; ry < h - 6; ry += 5) {
      px(ctx, 5, ry, Math.floor(w / 2) - 5, 1, '#cbd5e1');
      px(ctx, 6, ry + 1, Math.floor(w / 2) - 6, 1, '#ffffff');
    }
    px(ctx, 4, 2, 3, 2, '#fef08a');
    px(ctx, 5, 2, 1, 1, '#ffffff');
    px(ctx, 4, h - 4, 3, 2, '#ef4444');
    px(ctx, 5, h - 4, 1, 1, '#fecaca');

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, h - 2, '#ffffff', '#64748b');
    drawArcadeTrapezoidGlass(ctx, w / 2, 5, Math.floor(w / 2) - 4, Math.floor(w / 2) - 3, 5, '#0c4a6e', '#7dd3fc');
    return c;
  };

  const buildAmbulance = (flashA: boolean): HTMLCanvasElement => {
    // Sculpted 16-bit Neo Geo Emergency Ambulance (24x44, mirrored symmetry + pulsing giroflex)
    const w = 24;
    const h = 44;
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 1) return 6;
      if (y === 2) return 4;
      if (y === 3) return 3;
      if (y <= 13) return 2; // Sculpted front van cab
      if (y <= 40) return 2; // Medical box module with flared corners
      if (y === 41) return 3;
      return 4;
    };

    drawLeftHalfWheel(ctx, 0, 6, 2, 8, '#cbd5e1');
    drawLeftHalfWheel(ctx, 0, 30, 2, 8, '#cbd5e1');
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, 42, {
      outline: '#080a10',
      dark: '#94a3b8',
      mid: '#e2e8f0',
      light: '#f8fafc',
      highlight: '#ffffff',
    });

    // Chrome front bumper, side mirror, crimson emergency belt & hood chevron (left half)
    px(ctx, 6, 0, 6, 2, '#080a10');
    px(ctx, 7, 1, 5, 1, '#cbd5e1');
    px(ctx, 1, 9, 2, 2, '#080a10');
    px(ctx, 1, 9, 2, 1, '#dc2626');
    px(ctx, 3, 12, 9, 2, '#dc2626');
    px(ctx, 3, 17, 2, 22, '#dc2626'); // Side crimson stripe
    px(ctx, 4, 2, 3, 2, '#fef08a');
    px(ctx, 5, 2, 1, 1, '#ffffff');
    px(ctx, 4, 40, 4, 2, '#ef4444');
    px(ctx, 5, 40, 2, 1, '#fecaca');

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, 42, '#ffffff', '#64748b');

    // Cab panoramic windshield with diagonal sheen
    drawArcadeTrapezoidGlass(ctx, 12, 5, 6, 7, 5, '#0c4a6e', '#bae6fd');

    // High-contrast dark-outlined crimson rooftop medical cross
    px(ctx, 9, 20, 6, 14, '#080a10');
    px(ctx, 5, 24, 14, 6, '#080a10');
    px(ctx, 10, 21, 4, 12, '#dc2626');
    px(ctx, 6, 25, 12, 4, '#dc2626');
    px(ctx, 10, 21, 2, 11, '#ef4444');
    px(ctx, 6, 25, 11, 2, '#ef4444');

    // Pulsing Red/White/Amber Emergency Giroflex Roof Bar + Rear Corner Strobes
    const leftBar = flashA ? '#ef4444' : '#ffffff';
    const rightBar = flashA ? '#ffffff' : '#ef4444';
    px(ctx, 3, 13, 9, 5, flashA ? 'rgba(239, 68, 68, 0.36)' : 'rgba(255, 255, 255, 0.28)');
    px(ctx, 12, 13, 9, 5, flashA ? 'rgba(255, 255, 255, 0.28)' : 'rgba(239, 68, 68, 0.36)');
    px(ctx, 4, 14, 16, 3, '#080a10');
    px(ctx, 5, 14, 6, 3, leftBar);
    px(ctx, 11, 14, 2, 3, '#facc15');
    px(ctx, 13, 14, 6, 3, rightBar);
    px(ctx, 6, 15, 4, 1, '#ffffff');
    px(ctx, 14, 15, 4, 1, '#ffffff');
    // Rear emergency flashing pods
    px(ctx, 4, 38, 3, 2, flashA ? '#ef4444' : '#facc15');
    px(ctx, 17, 38, 3, 2, flashA ? '#facc15' : '#ef4444');
    return c;
  };

  const buildArticulatedBus = (): HTMLCanvasElement => {
    // 16-bit Neo Geo Articulated City Bus (26x66, mirrored symmetry + HVAC pods + bellows)
    const w = 26;
    const h = 66;
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 1) return 5;
      if (y === 2) return 3;
      if (y >= 34 && y <= 40) return 4; // Accordion bellows waist
      if (y >= 63) return 4;
      return 2;
    };

    drawLeftHalfWheel(ctx, 0, 8, 2, 9, '#94a3b8');
    drawLeftHalfWheel(ctx, 0, 31, 2, 8, '#64748b');
    drawLeftHalfWheel(ctx, 0, 50, 2, 9, '#94a3b8');
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, 64, {
      outline: '#080a10',
      dark: '#0369a1',
      mid: '#0284c7',
      light: '#38bdf8',
      highlight: '#bae6fd',
    });

    // Front mirrors, headlights, taillights, rooftop AC pods (left half)
    px(ctx, 1, 5, 2, 2, '#080a10');
    px(ctx, 1, 5, 2, 1, '#cbd5e1');
    px(ctx, 4, 2, 4, 2, '#fef08a');
    px(ctx, 5, 2, 2, 1, '#ffffff');
    px(ctx, 4, 62, 4, 2, '#ef4444');
    px(ctx, 5, 62, 2, 1, '#fecaca');

    // Roof HVAC units (left half)
    for (const acY of [13, 23, 46]) {
      px(ctx, 7, acY, 6, 7, '#080a10');
      px(ctx, 8, acY + 1, 5, 5, '#cbd5e1');
      px(ctx, 9, acY + 2, 4, 3, '#f8fafc');
      px(ctx, 9, acY + 3, 3, 1, '#64748b');
    }

    // Articulated accordion bellows (left half)
    px(ctx, 4, 34, 9, 7, '#080a10');
    px(ctx, 5, 35, 8, 5, '#1e293b');
    px(ctx, 5, 36, 8, 1, '#64748b');
    px(ctx, 5, 38, 8, 1, '#475569');

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, 64, '#e0f2fe', '#0c4a6e');
    drawArcadeTrapezoidGlass(ctx, 13, 4, 8, 9, 5, '#0f172a', '#bae6fd');
    return c;
  };

  const buildDoubleDeckerBus = (): HTMLCanvasElement => {
    // 16-bit Neo Geo Double-Decker Bus (26x58, mirrored symmetry + 5-tone crimson shading)
    const w = 26;
    const h = 58;
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 1) return 5;
      if (y === 2) return 3;
      if (y >= 55) return 4;
      return 2;
    };

    drawLeftHalfWheel(ctx, 0, 8, 2, 9, '#94a3b8');
    drawLeftHalfWheel(ctx, 0, 42, 2, 9, '#94a3b8');
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, 56, {
      outline: '#080a10',
      dark: '#7f1d1d',
      mid: '#b91c1c',
      light: '#dc2626',
      highlight: '#f87171',
    });

    // Side mirrors, emergency roof skylight hatches, headlights & taillights
    px(ctx, 1, 5, 2, 2, '#080a10');
    px(ctx, 4, 2, 3, 2, '#fef08a');
    px(ctx, 5, 2, 1, 1, '#ffffff');
    px(ctx, 4, 54, 4, 2, '#f97316');
    px(ctx, 5, 54, 2, 1, '#fef08a');
    for (const hy of [14, 26, 38]) {
      px(ctx, 7, hy, 6, 5, '#7f1d1d');
      px(ctx, 8, hy + 1, 5, 3, '#fca5a5');
    }

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, 56, '#fca5a5', '#450a0a');
    drawArcadeTrapezoidGlass(ctx, 13, 4, 8, 9, 5, '#0f172a', '#bae6fd');
    return c;
  };

  const buildExplosiveTanker = (): HTMLCanvasElement => {
    // 16-bit Neo Geo Heavy Fuel Tanker Truck (28x64):
    // Robust front tractor cab + articulated fifth-wheel hitch + long cylindrical silver/chrome
    // metallic fuel tank with longitudinal specular light reflection, red/yellow diagonal
    // flammable hazard bands, discrete flame diamond symbol (zero "TNT" text), and rear taillights/flashers.
    const w = 28;
    const h = 64;
    const [c, ctx] = makeCanvas(w, h);

    // 8 heavy steel-belted tires (left half, mirrored to right)
    drawLeftHalfWheel(ctx, 0, 6, 3, 7, '#cbd5e1');
    drawLeftHalfWheel(ctx, 0, 24, 3, 7, '#94a3b8');
    drawLeftHalfWheel(ctx, 0, 44, 3, 7, '#94a3b8');
    drawLeftHalfWheel(ctx, 0, 53, 3, 7, '#94a3b8');

    // 1. Robust front tractor cab (left half, y = 2..16)
    const cabLeft = (y: number): number => {
      if (y <= 2) return 6;
      if (y === 3) return 4;
      return 3;
    };
    drawSculptedMirroredBody(ctx, w, h, cabLeft, 2, 16, {
      outline: '#080a10',
      dark: '#7f1d1d',
      mid: '#b91c1c',
      light: '#dc2626',
      highlight: '#fca5a5',
    });
    // Heavy chrome front bumper + dark radiator grille
    px(ctx, 5, 1, 9, 2, '#080a10');
    px(ctx, 6, 1, 8, 1, '#f1f5f9');
    px(ctx, 8, 2, 6, 1, '#1e293b');
    // West-Coast side mirrors
    px(ctx, 1, 8, 2, 4, '#080a10');
    px(ctx, 1, 8, 2, 1, '#e2e8f0');
    // Dual front headlights + amber corner hazard lamp
    px(ctx, 4, 3, 2, 2, '#f59e0b');
    px(ctx, 6, 3, 3, 2, '#fef08a');
    px(ctx, 7, 3, 1, 1, '#ffffff');
    // Roof amber clearance lights & chrome exhaust stack behind cab
    px(ctx, 9, 13, 2, 1, '#f59e0b');
    px(ctx, 12, 13, 2, 1, '#fbbf24');
    px(ctx, 4, 15, 2, 3, '#080a10');
    px(ctx, 4, 15, 1, 2, '#e2e8f0');

    // 2. Articulated fifth-wheel chassis coupling gap (y = 17..19)
    px(ctx, 6, 17, 8, 3, '#080a10');
    px(ctx, 7, 17, 3, 3, '#334155');
    px(ctx, 11, 17, 3, 3, '#1e293b');

    // 3. Long cylindrical fuel tank outer outline & domed endcaps (y = 19..61)
    const tankLeft = (y: number): number => {
      if (y === 19 || y === 61) return 7;
      if (y === 20 || y === 60) return 5;
      if (y === 21 || y === 59) return 3;
      return 2;
    };
    for (let y = 19; y <= 61; y++) {
      const lx = tankLeft(y);
      px(ctx, lx, y, 14 - lx, 1, '#080a10');
    }

    // Rear steel underride bumper, red brake tail lamps & amber hazard blinkers (y = 61..63)
    px(ctx, 3, 61, 11, 2, '#080a10');
    px(ctx, 4, 62, 10, 1, '#475569');
    px(ctx, 4, 61, 2, 2, '#f59e0b'); // Outer amber hazard flasher
    px(ctx, 4, 61, 1, 1, '#fef08a');
    px(ctx, 7, 61, 4, 2, '#ef4444'); // Red tail/brake lamp
    px(ctx, 8, 61, 2, 1, '#fecaca');

    mirrorTrafficLeftToRight(ctx, w, h);

    // 4. 6-Tone Asymmetric Cylindrical Brushed Silver/Chrome Shading across the tank (y = 20..60)
    for (let y = 20; y <= 60; y++) {
      const lx = tankLeft(y) + 1;
      const rx = w - 1 - lx;
      const span = rx - lx + 1;
      if (span <= 2) continue;
      px(ctx, lx, y, span, 1, '#1e293b'); // Deep outer steel cylinder curvature
      px(ctx, lx + 1, y, Math.max(1, span - 2), 1, '#475569'); // Dark slate steel
      if (span >= 6) {
        px(ctx, lx + 2, y, span - 4, 1, '#64748b'); // Mid industrial steel
      }
      if (span >= 10) {
        px(ctx, lx + 3, y, span - 7, 1, '#94a3b8'); // Brushed silver aluminum
      }
      if (span >= 14) {
        px(ctx, lx + 4, y, span - 10, 1, '#cbd5e1'); // Polished metallic silver
      }
      // Off-center longitudinal specular light reflection along left-center of cylinder
      const specX = Math.max(lx + 4, 8);
      if (specX + 4 <= rx - 2) {
        px(ctx, specX, y, 4, 1, '#e2e8f0');
        px(ctx, specX + 1, y, 2, 1, '#ffffff');
      }
      // Subtle right-side rim shadow & metallic bounce
      if (span >= 8) {
        px(ctx, rx - 2, y, 1, 1, '#64748b');
        px(ctx, rx - 1, y, 1, 1, '#334155');
      }
    }

    // 5. Structural cylindrical baffle rings / steel hoops along tank body
    for (const ringY of [31, 48]) {
      px(ctx, 3, ringY, 22, 1, '#1e293b');
      px(ctx, 4, ringY + 1, 20, 1, '#64748b');
      px(ctx, 9, ringY, 2, 2, '#f8fafc');
    }

    // 6. High-Contrast Red/Yellow Diagonal Flammable Hazard Bands (front & rear tank collars)
    for (const bandY of [23, 52]) {
      px(ctx, 3, bandY - 1, 22, 1, '#080a10');
      px(ctx, 3, bandY, 22, 5, '#facc15');
      for (let row = 0; row < 5; row++) {
        for (let sx = 3 + ((row * 2) % 6); sx < 24; sx += 6) {
          const stripeW = Math.min(3, 25 - sx);
          if (stripeW > 0) {
            px(ctx, sx, bandY + row, stripeW, 1, '#dc2626');
          }
        }
      }
      // Preserve cylindrical specular highlight gleam over the hazard collar
      px(ctx, 9, bandY, 2, 5, '#fef08a');
      px(ctx, 23, bandY, 2, 5, '#7f1d1d');
      px(ctx, 3, bandY + 5, 22, 1, '#080a10');
    }

    // 7. Top inspection catwalk spine, pressurized valve domes & discrete Flame Hazard Diamond (ZERO "TNT" text)
    px(ctx, 13, 29, 2, 22, '#475569');
    // Top & bottom pressurized manhole valve domes
    px(ctx, 12, 33, 4, 3, '#080a10');
    px(ctx, 13, 34, 2, 1, '#f8fafc');
    px(ctx, 12, 45, 4, 3, '#080a10');
    px(ctx, 13, 46, 2, 1, '#f8fafc');

    // Discrete central flammable diamond placard with pixel-art flame symbol
    px(ctx, 11, 37, 6, 7, '#080a10');
    px(ctx, 10, 38, 8, 5, '#080a10');
    px(ctx, 12, 38, 4, 5, '#dc2626');
    px(ctx, 11, 39, 6, 3, '#dc2626');
    // Crisp pixel-art flame glyph inside diamond
    px(ctx, 12, 40, 4, 2, '#f97316');
    px(ctx, 13, 38, 2, 4, '#facc15');
    px(ctx, 13, 40, 2, 1, '#ffffff');

    // 8. Cab asymmetric Neo Geo finish & panoramic windshield
    applyAsymmetricNeoGeoFinish(ctx, w, cabLeft, 2, 16, '#fecaca', '#450a0a');
    drawArcadeTrapezoidGlass(ctx, 14, 6, 7, 8, 5, '#0c4a6e', '#7dd3fc');
    return c;
  };

  const buildClassic59Pink = (): HTMLCanvasElement => {
    // 16-bit Neo Geo '59 Pink Convertible with Sweeping Chrome Tailfins (22x38)
    const w = 22;
    const h = 38;
    const [c, ctx] = makeCanvas(w, h);
    const leftEdge = (y: number): number => {
      if (y <= 1) return 5;
      if (y === 2) return 4;
      if (y >= 3 && y <= 11) return 3;
      if (y >= 12 && y <= 24) return 3;
      if (y >= 25 && y <= 35) return 2; // Wide classic '59 chrome tailfins!
      return 3;
    };

    drawLeftHalfWheel(ctx, 0, 6, 2, 7, '#f8fafc'); // Whitewalls!
    drawLeftHalfWheel(ctx, 0, 25, 2, 7, '#f8fafc');
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 1, 36, {
      outline: '#080a10',
      dark: '#be185d',
      mid: '#ec4899',
      light: '#f472b6',
      highlight: '#fbcfe8',
    });

    // Chrome bumper, chrome sweeping tailfin spears, open cream interior, headlights & taillights
    px(ctx, 4, 1, 7, 1, '#f8fafc');
    px(ctx, 3, 26, 2, 10, '#cbd5e1');
    px(ctx, 3, 27, 1, 9, '#ffffff');
    px(ctx, 6, 15, 5, 11, '#fdf2f8'); // Cream open convertible cabin
    px(ctx, 7, 17, 4, 3, '#9d174d'); // Front bench seat
    px(ctx, 7, 21, 4, 3, '#9d174d'); // Rear bench seat
    px(ctx, 4, 2, 3, 2, '#fef08a');
    px(ctx, 5, 2, 1, 1, '#ffffff');
    px(ctx, 3, 35, 3, 2, '#ef4444');
    px(ctx, 4, 35, 1, 1, '#fecaca');

    mirrorTrafficLeftToRight(ctx, w, h);
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 1, 36, '#fbcfe8', '#9d174d');
    drawArcadeTrapezoidGlass(ctx, 11, 10, 5, 6, 4, '#0284c7', '#e0f2fe');
    // Steering wheel on left driver side
    px(ctx, 7, 15, 3, 2, '#080a10');
    return c;
  };

  const buildMotorcycle = (
    bikeColor: string,
    helmetColor: string,
    hasCourierBox = false
  ): HTMLCanvasElement => {
    // 16-bit Neo Geo Top-Down Motorcycle & Rider (12x24, mirrored symmetry + specular helmet)
    const w = 12;
    const h = 24;
    const [c, ctx] = makeCanvas(w, h);
    // Front & rear treaded tires (left half)
    px(ctx, 4, 0, 2, 5, '#080a10');
    px(ctx, 5, 1, 1, 3, '#334155');
    px(ctx, 4, 18, 2, 6, '#080a10');
    px(ctx, 5, 19, 1, 4, '#334155');
    // Sculpted fairing, handlebars with mirrors & exhaust (left half)
    px(ctx, 1, 5, 5, 2, '#080a10');
    px(ctx, 2, 5, 4, 1, '#cbd5e1');
    px(ctx, 3, 3, 3, 16, '#080a10');
    px(ctx, 4, 4, 2, 14, bikeColor);
    px(ctx, 3, 14, 1, 6, '#94a3b8'); // Chrome side exhaust
    // Rider leather jacket shoulders & sculpted helmet (left half)
    px(ctx, 2, 9, 4, 6, '#080a10');
    px(ctx, 3, 10, 3, 4, '#1e293b');
    px(ctx, 4, 10, 2, 4, helmetColor);
    if (hasCourierBox) {
      px(ctx, 2, 15, 4, 6, '#080a10');
      px(ctx, 3, 16, 3, 4, '#facc15');
      px(ctx, 4, 17, 2, 2, '#ea580c');
    }

    mirrorTrafficLeftToRight(ctx, w, h);
    // Headlight, visor glare, asymmetric helmet shine & taillight
    px(ctx, 5, 2, 2, 2, '#fef08a');
    px(ctx, 5, 2, 1, 1, '#ffffff');
    px(ctx, 4, 10, 4, 1, '#38bdf8');
    px(ctx, 5, 11, 1, 1, '#ffffff');
    px(ctx, 5, 20, 2, 2, '#ef4444');
    return c;
  };

  const buildPoliceInterceptor = (redLeft: boolean): HTMLCanvasElement => {
    // Blue & White Sporty Highway Pursuit Interceptor (elongated 22x40, mirrored 16-bit Neo Geo)
    const w = 22;
    const h = 40;
    const [c, ctx] = makeCanvas(w, h);

    const leftEdge = (y: number): number => {
      if (y <= 3) return 5;
      if (y === 4) return 4;
      if (y === 5) return 3;
      if (y >= 6 && y <= 13) return 2; // Wide front aero fenders
      if (y >= 14 && y <= 24) return 3; // Sleek tapered cockpit waist
      if (y >= 25 && y <= 34) return 2; // Wide rear pursuit haunches
      if (y === 35 || y === 36) return 3;
      if (y === 37) return 4;
      return 5;
    };

    // Visible sporty low-profile tires with alloy hubs
    drawLeftHalfWheel(ctx, 0, 7, 3, 7, '#e2e8f0');
    drawLeftHalfWheel(ctx, 0, 26, 3, 7, '#e2e8f0');

    // 5-Tone Metallic Interceptor Blue chassis
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 3, 38, {
      outline: '#080a10',
      dark: '#172554',
      mid: '#1d4ed8',
      light: '#3b82f6',
      highlight: '#93c5fd',
    });

    // Crisp White Pursuit Doors, Hood Center & Roof Panels (Blue/White Livery!)
    px(ctx, 7, 4, 4, 8, '#e2e8f0');
    px(ctx, 8, 5, 3, 6, '#ffffff');
    for (let y = 14; y <= 26; y++) {
      const lx = leftEdge(y);
      px(ctx, lx + 1, y, 11 - (lx + 1), 1, '#cbd5e1');
      px(ctx, lx + 2, y, 11 - (lx + 2), 1, '#f8fafc');
    }

    // Sporty Steel Pushbar / Quebra-mato (left half)
    px(ctx, 5, 0, 6, 3, '#080a10');
    px(ctx, 6, 1, 5, 2, '#94a3b8');
    px(ctx, 7, 1, 4, 1, '#ffffff');
    px(ctx, 6, 2, 2, 2, '#334155');

    // NACA hood vent, side mirror, jewel headlight, rear aero GT spoiler, taillights & exhausts
    px(ctx, 5, 8, 2, 2, '#080a10');
    px(ctx, 1, 14, 2, 2, '#080a10');
    px(ctx, 1, 14, 2, 1, '#60a5fa');
    px(ctx, 4, 4, 3, 2, '#fef08a');
    px(ctx, 5, 4, 1, 1, '#ffffff');
    // Rear carbon GT aero wing
    px(ctx, 2, 33, 9, 3, '#080a10');
    px(ctx, 3, 34, 8, 1, '#334155');
    px(ctx, 4, 37, 4, 2, '#ef4444');
    px(ctx, 5, 37, 2, 1, '#fecaca');
    px(ctx, 6, 38, 2, 2, '#cbd5e1');

    mirrorTrafficLeftToRight(ctx, w, h);

    // Asymmetric metallic rim gleam + diagonal-sheen windshield & rear glass
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 3, 38, '#bfdbfe', '#0f172a');
    drawArcadeTrapezoidGlass(ctx, 11, 12, 5, 6, 5, '#0c4a6e', '#7dd3fc');
    drawArcadeTrapezoidGlass(ctx, 11, 25, 6, 5, 4, '#0c4a6e', '#38bdf8');

    // Aerodynamic V-Shaped Pulsing Red/Blue Giroflex Bar + Glow Spill
    const leftMain = redLeft ? '#ef4444' : '#3b82f6';
    const rightMain = redLeft ? '#3b82f6' : '#ef4444';
    px(ctx, 3, 17, 7, 5, redLeft ? 'rgba(239, 68, 68, 0.44)' : 'rgba(59, 130, 246, 0.44)');
    px(ctx, 12, 17, 7, 5, redLeft ? 'rgba(59, 130, 246, 0.44)' : 'rgba(239, 68, 68, 0.44)');
    px(ctx, 4, 18, 14, 3, '#080a10');
    px(ctx, 5, 19, 5, 2, leftMain);
    px(ctx, 9, 18, 4, 2, '#f8fafc'); // V-apex strobe
    px(ctx, 12, 19, 5, 2, rightMain);
    px(ctx, 6, 19, 3, 1, '#ffffff');
    px(ctx, 13, 19, 3, 1, '#ffffff');

    return c;
  };

  const buildPoliceSwatTruck = (redLeft: boolean): HTMLCanvasElement => {
    // Robust Elongated Armored SWAT SUV (26x46, mirrored 16-bit Neo Geo + reinforced roof + tactical giroflex)
    const w = 26;
    const h = 46;
    const [c, ctx] = makeCanvas(w, h);

    const leftEdge = (y: number): number => {
      if (y <= 4) return 5;
      if (y === 5) return 3;
      if (y >= 6 && y <= 15) return 2; // Flared armored front wheel arches
      if (y >= 16 && y <= 29) return 3; // Heavy plated side armor
      if (y >= 30 && y <= 40) return 2; // Flared rear armor arches
      if (y === 41 || y === 42) return 3;
      return 4;
    };

    // 4 massive heavy-duty off-road armored tires with bolted hubs (left half)
    drawLeftHalfWheel(ctx, 0, 7, 3, 9, '#64748b');
    drawLeftHalfWheel(ctx, 0, 30, 3, 9, '#64748b');

    // Heavy steel front ram bullbar with tow shackles (left half)
    px(ctx, 3, 0, 10, 4, '#080a10');
    px(ctx, 4, 1, 9, 2, '#94a3b8');
    px(ctx, 5, 1, 8, 1, '#f8fafc');
    px(ctx, 5, 3, 2, 2, '#475569');

    // 5-Tone Metallic Armored Tactical Gunmetal-Navy Chassis (left half)
    drawSculptedMirroredBody(ctx, w, h, leftEdge, 4, 44, {
      outline: '#080a10',
      dark: '#090d16',
      mid: '#1e293b',
      light: '#334155',
      highlight: '#64748b',
    });

    // Armored hood louvers, rugged mirrors, tactical side rails & reinforced roof plate (left half)
    px(ctx, 7, 7, 3, 2, '#080a10');
    px(ctx, 1, 13, 2, 3, '#080a10');
    px(ctx, 1, 13, 2, 1, '#94a3b8');
    px(ctx, 4, 18, 1, 20, '#38bdf8'); // Tactical blue side accent stripe
    px(ctx, 5, 17, 8, 22, '#0f172a'); // Recessed reinforced roof armor deck
    px(ctx, 6, 18, 7, 20, '#1e293b');
    px(ctx, 6, 20, 1, 16, '#94a3b8'); // Steel tactical roof rack rail
    // Bolted circular/octagonal tactical roof turret hatch
    px(ctx, 8, 23, 5, 10, '#080a10');
    px(ctx, 9, 24, 4, 8, '#334155');
    px(ctx, 10, 25, 3, 6, '#475569');
    // Armored headlights & rear tail lamps
    px(ctx, 4, 5, 3, 2, '#fef08a');
    px(ctx, 5, 5, 1, 1, '#ffffff');
    px(ctx, 4, 42, 4, 2, '#ef4444');
    px(ctx, 5, 42, 2, 1, '#fecaca');

    mirrorTrafficLeftToRight(ctx, w, h);

    // Asymmetric armored rim speculars + tinted armored slit windshield & rear window
    applyAsymmetricNeoGeoFinish(ctx, w, leftEdge, 4, 44, '#94a3b8', '#020617');
    drawArcadeTrapezoidGlass(ctx, 13, 10, 6, 7, 4, '#020617', '#38bdf8');
    px(ctx, 12, 10, 2, 4, '#080a10'); // Armored center windshield pillar
    drawArcadeTrapezoidGlass(ctx, 13, 39, 6, 5, 3, '#020617', '#38bdf8');

    // Roof rivets & bright Tactical Red/Blue Giroflex Lightbar
    px(ctx, 8, 24, 1, 1, '#cbd5e1');
    px(ctx, 17, 24, 1, 1, '#cbd5e1');
    px(ctx, 8, 31, 1, 1, '#cbd5e1');
    px(ctx, 17, 31, 1, 1, '#cbd5e1');
    const leftMain = redLeft ? '#ef4444' : '#38bdf8';
    const rightMain = redLeft ? '#38bdf8' : '#ef4444';
    px(ctx, 3, 14, 9, 5, redLeft ? 'rgba(239, 68, 68, 0.42)' : 'rgba(56, 189, 248, 0.42)');
    px(ctx, 14, 14, 9, 5, redLeft ? 'rgba(56, 189, 248, 0.42)' : 'rgba(239, 68, 68, 0.42)');
    px(ctx, 4, 15, 18, 3, '#080a10');
    px(ctx, 5, 15, 7, 3, leftMain);
    px(ctx, 12, 15, 2, 3, '#f8fafc');
    px(ctx, 14, 15, 7, 3, rightMain);
    px(ctx, 6, 16, 4, 1, '#ffffff');
    px(ctx, 16, 16, 4, 1, '#ffffff');

    return c;
  };

  const buildEmpHeliBody = (): HTMLCanvasElement => {
    // Imposing 5-Star Police Tactical Gunship Helicopter (60x72, mirrored 16-bit Neo Geo):
    // Rotor mast aligned precisely at (30, 30) = (cx, h/2 - 6) to match engine.ts spinning 4-blade rotor!
    // Features armored fuselage, chin spotlight cone, twin EMP weapon pods, white police stripes,
    // tinted dual-pane canopy with diagonal reflections, and tapered tail boom with spinning rear rotor!
    const w = 60;
    const h = 72;
    const [c, ctx] = makeCanvas(w, h);
    const cx = 30;

    // 1. Subtle chin searchlight cone projecting forward ahead of nose
    const coneGrad = ctx.createLinearGradient(cx, 10, cx, 0);
    coneGrad.addColorStop(0, 'rgba(254, 249, 195, 0.38)');
    coneGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 3, 10);
    ctx.lineTo(cx - 16, 0);
    ctx.lineTo(cx + 16, 0);
    ctx.lineTo(cx + 3, 10);
    ctx.closePath();
    ctx.fill();

    // 2. Left-half sculpted armored gunship hull, skids, weapon pods & tail boom
    const [bodyCanvas, bCtx] = makeCanvas(w, h);

    // Armored landing skids + struts (left half)
    px(bCtx, 13, 16, 3, 28, '#080a10');
    px(bCtx, 14, 17, 1, 26, '#94a3b8');
    px(bCtx, 15, 22, 6, 2, '#475569');
    px(bCtx, 15, 36, 6, 2, '#475569');

    // Tactical stub wing + glowing EMP weapon pod (left half)
    px(bCtx, 6, 22, 14, 16, '#080a10');
    px(bCtx, 7, 23, 13, 14, '#1e293b');
    px(bCtx, 8, 24, 5, 12, '#334155');
    px(bCtx, 9, 25, 3, 10, '#0284c7');
    px(bCtx, 10, 26, 1, 8, '#7dd3fc'); // Glowing cyan EMP coil core
    px(bCtx, 13, 27, 7, 5, '#475569'); // Wing pylon

    // Sculpted teardrop armored gunship fuselage (left half)
    const fuseLeft = (y: number): number => {
      if (y <= 10) return 26;
      if (y === 11) return 24;
      if (y === 12) return 22;
      if (y <= 16) return 20;
      if (y <= 36) return 19;
      if (y <= 41) return 21;
      if (y <= 45) return 24;
      return 26;
    };
    drawSculptedMirroredBody(bCtx, w, h, fuseLeft, 10, 47, {
      outline: '#080a10',
      dark: '#090d16',
      mid: '#1e293b',
      light: '#334155',
      highlight: '#64748b',
    });

    // Police white fuselage flank stripe + twin turbine exhaust nacelles (left half)
    px(bCtx, 20, 22, 3, 15, '#e2e8f0');
    px(bCtx, 21, 23, 1, 13, '#ffffff');
    px(bCtx, 23, 32, 4, 10, '#080a10');
    px(bCtx, 24, 33, 2, 8, '#475569');
    px(bCtx, 24, 40, 2, 2, '#0284c7'); // Turbine vent

    // Long tapered tail boom + horizontal stabilizers (left half)
    px(bCtx, 26, 47, 4, 22, '#080a10');
    px(bCtx, 27, 47, 3, 21, '#1e293b');
    px(bCtx, 28, 48, 2, 19, '#475569');
    px(bCtx, 17, 59, 13, 5, '#080a10');
    px(bCtx, 18, 60, 12, 3, '#334155');
    px(bCtx, 18, 60, 11, 1, '#e2e8f0'); // White police tail fin trim

    // Mirror left half cleanly -> right half
    mirrorTrafficLeftToRight(bCtx, w, h);

    // Asymmetric armored speculars + dual-pane tinted gunship canopy with diagonal glare
    applyAsymmetricNeoGeoFinish(bCtx, w, fuseLeft, 10, 47, '#94a3b8', '#020617');
    drawArcadeTrapezoidGlass(bCtx, cx, 12, 5, 8, 10, '#0c4a6e', '#7dd3fc');
    px(bCtx, cx - 1, 12, 2, 10, '#080a10'); // Armored center canopy mullion

    // Chin spotlight turret lens
    px(bCtx, cx - 2, 8, 4, 3, '#fef08a');
    px(bCtx, cx - 1, 9, 2, 1, '#ffffff');

    // Wingtip tactical police red/blue strobes + tail beacon
    px(bCtx, 5, 28, 3, 4, '#ef4444');
    px(bCtx, 6, 29, 1, 2, '#ffffff');
    px(bCtx, 52, 28, 3, 4, '#3b82f6');
    px(bCtx, 53, 29, 1, 2, '#ffffff');
    px(bCtx, cx - 1, 67, 2, 2, '#ef4444');

    // Spinning semitransparent rear tail rotor mounted on left of tail fin
    px(bCtx, 23, 63, 4, 2, '#cbd5e1');
    px(bCtx, 22, 57, 2, 14, 'rgba(226, 232, 240, 0.84)');
    px(bCtx, 23, 59, 1, 10, '#ffffff');

    // Armored central rotor mast housing at (30, 30) matching engine.ts rotor center (0, -6)
    px(bCtx, cx - 4, 26, 8, 8, '#080a10');
    px(bCtx, cx - 3, 27, 6, 6, '#64748b');
    px(bCtx, cx - 2, 28, 4, 4, '#cbd5e1');
    px(bCtx, cx - 1, 29, 2, 2, '#38bdf8');

    ctx.drawImage(bodyCanvas, 0, 0);
    return c;
  };

  const buildJumpRamp = (): HTMLCanvasElement => {
    const [c, ctx] = makeCanvas(38, 28);
    px(ctx, 0, 0, 38, 28, '#090b10');
    // Base yellow/black diagonal hazard chevrons
    px(ctx, 2, 2, 34, 24, '#facc15');
    for (let x = -20; x < 42; x += 8) {
      for (let row = 0; row < 24; row++) {
        const sx = x + Math.floor(row * 0.5);
        if (sx >= 2 && sx < 34) {
          px(ctx, sx, 2 + row, Math.min(4, 36 - sx), 1, '#111827');
        }
      }
    }
    // Bright top lip (launch edge) & directional up arrows
    px(ctx, 2, 2, 34, 3, '#fef08a');
    px(ctx, 2, 23, 34, 3, '#78350f');
    px(ctx, 17, 7, 4, 10, '#ffffff');
    px(ctx, 14, 10, 10, 3, '#ffffff');
    px(ctx, 16, 8, 6, 2, '#ffffff');
    return c;
  };

  const buildSpikeStrip = (): HTMLCanvasElement => {
    // High-Contrast 16-bit Neo Geo Police Stinger Spike Strip (44x12, unmistakable on asphalt!)
    const [c, ctx] = makeCanvas(44, 12);
    // Cast shadow beneath steel bar
    px(ctx, 1, 9, 42, 3, 'rgba(4, 6, 12, 0.55)');
    // Heavy dark rubber & steel accordion frame with 1px dark outline
    px(ctx, 0, 2, 44, 8, '#080a10');
    px(ctx, 1, 3, 42, 6, '#334155');
    px(ctx, 2, 4, 40, 4, '#475569');
    // High-visibility yellow/black caution endcaps on both ends
    px(ctx, 1, 3, 4, 6, '#facc15');
    px(ctx, 2, 5, 2, 2, '#080a10');
    px(ctx, 39, 3, 4, 6, '#facc15');
    px(ctx, 40, 5, 2, 2, '#080a10');
    // Razor-sharp protruding metallic steel spikes with bright white/cyan specular glints
    for (let x = 6; x <= 36; x += 4) {
      px(ctx, x, 1, 3, 10, '#080a10');
      px(ctx, x + 1, 1, 1, 10, '#94a3b8');
      px(ctx, x + 1, 0, 1, 4, '#ffffff'); // Razor top glint
      px(ctx, x + 1, 8, 1, 3, '#e2e8f0'); // Razor bottom glint
      px(ctx, x, 5, 3, 2, '#cbd5e1'); // Steel collar
      px(ctx, x + 1, 5, 1, 2, '#ef4444'); // Armed red indicator core
    }
    return c;
  };

  const buildRoadblock = (): HTMLCanvasElement => {
    // High-Contrast 16-bit Neo Geo Police Zebra Barricade with Flashing Warning Beacons (42x14)
    const [c, ctx] = makeCanvas(42, 14);
    // Ground cast shadow & steel A-frame support feet
    px(ctx, 2, 11, 38, 3, 'rgba(4, 6, 12, 0.52)');
    px(ctx, 4, 10, 4, 4, '#080a10');
    px(ctx, 5, 10, 2, 3, '#64748b');
    px(ctx, 34, 10, 4, 4, '#080a10');
    px(ctx, 35, 10, 2, 3, '#64748b');

    // Main barricade plank with 1px crisp dark outline
    px(ctx, 0, 3, 42, 9, '#080a10');
    px(ctx, 1, 4, 40, 7, '#ea580c');
    // Crisp diagonal red-orange / white reflective zebra chevrons
    for (let row = 0; row < 7; row++) {
      for (let x = 1; x < 41; x++) {
        const stripeIdx = Math.floor((x + row) / 5) % 2;
        if (stripeIdx === 0) {
          px(ctx, x, 4 + row, 1, 1, row === 0 ? '#ffffff' : row === 6 ? '#cbd5e1' : '#f8fafc');
        } else {
          px(ctx, x, 4 + row, 1, 1, row === 0 ? '#fb923c' : row === 6 ? '#9a3412' : '#dc2626');
        }
      }
    }
    // Metallic top specular rail
    px(ctx, 2, 4, 38, 1, 'rgba(255, 255, 255, 0.45)');

    // Twin High-Visibility Warning Beacons mounted on both ends with bright glow halo
    for (const bx of [2, 34]) {
      px(ctx, bx - 1, 0, 8, 5, 'rgba(250, 204, 21, 0.35)');
      px(ctx, bx, 0, 6, 4, '#080a10');
      px(ctx, bx + 1, 1, 4, 2, '#facc15');
      px(ctx, bx + 2, 1, 2, 1, '#ffffff');
    }
    return c;
  };

  const buildRoadsideSign = (): HTMLCanvasElement => {
    const [c, ctx] = makeCanvas(14, 18);
    px(ctx, 5, 9, 4, 9, '#475569');
    px(ctx, 6, 9, 2, 9, '#94a3b8');
    px(ctx, 1, 1, 12, 10, '#090b10');
    px(ctx, 2, 2, 10, 8, '#facc15');
    px(ctx, 4, 4, 6, 2, '#090b10');
    px(ctx, 5, 7, 4, 1, '#090b10');
    return c;
  };

  const buildRoadsideBarrel = (): HTMLCanvasElement => {
    const [c, ctx] = makeCanvas(14, 16);
    px(ctx, 2, 1, 10, 14, '#090b10');
    px(ctx, 3, 2, 8, 12, '#ea580c');
    px(ctx, 3, 5, 8, 3, '#f8fafc');
    px(ctx, 3, 10, 8, 2, '#f8fafc');
    px(ctx, 4, 2, 6, 2, '#fdba74');
    return c;
  };

  const buildRoadsideHydrant = (): HTMLCanvasElement => {
    const [c, ctx] = makeCanvas(12, 14);
    px(ctx, 3, 2, 6, 11, '#090b10');
    px(ctx, 1, 5, 10, 4, '#090b10');
    px(ctx, 4, 3, 4, 9, '#dc2626');
    px(ctx, 2, 6, 8, 2, '#ef4444');
    px(ctx, 4, 1, 4, 2, '#cbd5e1');
    px(ctx, 5, 4, 2, 3, '#fca5a5');
    return c;
  };

  const buildOrangeCatSitFrame = (animFrame: 0 | 1): HTMLCanvasElement => {
    // 24x26 (~1.7x larger) crisp 16-bit pixel-art orange tabby cat ("Cadu")
    // Strong 1-2px dark outline (#090b10) + animated paws & wagging tail for trotting/sitting
    const [c, ctx] = makeCanvas(24, 26);

    // 1. Strong 2px dark outer silhouette outline (#090b10)
    // Ears outline
    px(ctx, 3, 0, 5, 5, '#090b10');
    px(ctx, 13, 0, 5, 5, '#090b10');
    // Head outline
    px(ctx, 2, 3, 17, 9, '#090b10');
    px(ctx, 1, 5, 19, 6, '#090b10');
    // Torso & hips outline
    px(ctx, 3, 11, 15, 12, '#090b10');
    px(ctx, 2, 13, 17, 10, '#090b10');
    // Paws base outline
    px(ctx, 2, 21, 17, 5, '#090b10');

    // 2. Pointed ears: vibrant orange (#f97316) + warm highlight (#fb923c) + pink inner ear (#fda4af)
    px(ctx, 4, 1, 3, 3, '#f97316');
    px(ctx, 14, 1, 3, 3, '#f97316');
    px(ctx, 5, 2, 2, 2, '#fda4af');
    px(ctx, 14, 2, 2, 2, '#fda4af');

    // 3. Head: vibrant orange coat (#f97316), bright top highlight (#fb923c), dark tabby M-stripes (#c2410c)
    px(ctx, 3, 4, 15, 7, '#f97316');
    px(ctx, 5, 4, 11, 2, '#fb923c');
    px(ctx, 9, 4, 1, 3, '#c2410c');
    px(ctx, 11, 4, 1, 3, '#c2410c');
    px(ctx, 3, 6, 2, 1, '#c2410c');
    px(ctx, 16, 6, 2, 1, '#c2410c');
    px(ctx, 3, 8, 2, 1, '#c2410c');
    px(ctx, 16, 8, 2, 1, '#c2410c');

    // 4. Expressive large eyes (#fef08a + #090b10 pupil), white muzzle (#fff7ed) & pink nose (#fb7185)
    px(ctx, 5, 6, 3, 3, '#090b10');
    px(ctx, 13, 6, 3, 3, '#090b10');
    px(ctx, 5, 6, 2, 2, '#fef08a');
    px(ctx, 13, 6, 2, 2, '#fef08a');
    px(ctx, 5, 6, 1, 1, '#ffffff');
    px(ctx, 13, 6, 1, 1, '#ffffff');
    px(ctx, 7, 9, 7, 2, '#fff7ed');
    px(ctx, 9, 8, 3, 2, '#fb7185');

    // 5. Body: vibrant orange (#f97316), warm side highlights (#fb923c) & bold tiger stripes (#c2410c)
    px(ctx, 4, 12, 13, 10, '#f97316');
    px(ctx, 5, 12, 11, 2, '#fb923c');
    px(ctx, 4, 14, 3, 1, '#c2410c');
    px(ctx, 14, 14, 3, 1, '#c2410c');
    px(ctx, 4, 16, 3, 1, '#c2410c');
    px(ctx, 14, 16, 3, 1, '#c2410c');
    px(ctx, 4, 18, 3, 1, '#c2410c');
    px(ctx, 14, 18, 3, 1, '#c2410c');
    px(ctx, 4, 20, 3, 1, '#c2410c');
    px(ctx, 14, 20, 3, 1, '#c2410c');

    // 6. Cream/white chest bib (#ffedd5 / #fff7ed)
    px(ctx, 7, 13, 7, 6, '#ffedd5');
    px(ctx, 8, 14, 5, 4, '#fff7ed');

    // 7. Animated paws (2-frame step/trot motion + seated pose) & wagging tail
    if (animFrame === 0) {
      // Left paw forward/down, right paw slightly raised
      px(ctx, 3, 22, 5, 3, '#fff7ed');
      px(ctx, 13, 21, 5, 3, '#ffedd5');
      // Tail curled high on right
      px(ctx, 17, 11, 6, 9, '#090b10');
      px(ctx, 18, 12, 4, 7, '#f97316');
      px(ctx, 19, 12, 2, 3, '#fb923c');
      px(ctx, 19, 10, 3, 2, '#fff7ed');
    } else {
      // Right paw forward/down, left paw slightly raised
      px(ctx, 3, 21, 5, 3, '#ffedd5');
      px(ctx, 13, 22, 5, 3, '#fff7ed');
      // Tail swept lower/outward
      px(ctx, 17, 14, 7, 8, '#090b10');
      px(ctx, 18, 15, 5, 6, '#f97316');
      px(ctx, 20, 15, 2, 3, '#fb923c');
      px(ctx, 21, 13, 2, 2, '#fff7ed');
    }
    return c;
  };

  const buildOrangeCatJumpFrame = (jumpFrame: 0 | 1 | 2): HTMLCanvasElement => {
    const [c, ctx] = makeCanvas(24, 26);
    const yOff = jumpFrame === 1 ? 0 : 3;

    // 1. Strong 2px dark outline for agile leaping silhouette
    px(ctx, 3, yOff, 18, 17, '#090b10');
    px(ctx, 1, yOff + 3, 22, 11, '#090b10');

    // 2. Ears & head
    px(ctx, 5, yOff + 1, 3, 3, '#f97316');
    px(ctx, 16, yOff + 1, 3, 3, '#f97316');
    px(ctx, 6, yOff + 2, 1, 1, '#fda4af');
    px(ctx, 17, yOff + 2, 1, 1, '#fda4af');

    // 3. Vibrant orange body + back highlight + tiger stripes
    px(ctx, 4, yOff + 3, 16, 12, '#f97316');
    px(ctx, 6, yOff + 3, 12, 3, '#fb923c');
    px(ctx, 5, yOff + 7, 14, 2, '#c2410c');
    px(ctx, 5, yOff + 10, 14, 2, '#c2410c');

    // 4. Eyes & cream chest
    px(ctx, 6, yOff + 4, 2, 2, '#fef08a');
    px(ctx, 16, yOff + 4, 2, 2, '#fef08a');
    px(ctx, 8, yOff + 6, 8, 5, '#ffedd5');

    // 5. Outstretched white paws & tail
    if (jumpFrame === 0) {
      px(ctx, 2, yOff + 13, 5, 4, '#fff7ed');
      px(ctx, 17, yOff + 13, 5, 4, '#fff7ed');
    } else if (jumpFrame === 1) {
      px(ctx, 0, yOff + 5, 4, 4, '#fff7ed');
      px(ctx, 20, yOff + 5, 4, 4, '#fff7ed');
      px(ctx, 9, yOff + 15, 6, 5, '#090b10');
      px(ctx, 10, yOff + 15, 4, 4, '#f97316');
    } else {
      px(ctx, 2, yOff + 12, 5, 4, '#fff7ed');
      px(ctx, 17, yOff + 12, 5, 4, '#fff7ed');
      px(ctx, 9, yOff + 15, 6, 3, '#ffedd5');
    }
    return c;
  };

  const ambulanceFrames = [buildAmbulance(true), buildAmbulance(false)];
  const trafficVariants: Record<TrafficVariant, HTMLCanvasElement> = {
    taxi_rio: buildRegionalTaxi('#facc15', '#ca8a04', '#fef08a', '#2563eb'),
    taxi_miami: buildRegionalTaxi('#fbbf24', '#d97706', '#ffffff', undefined, true),
    taxi_london: buildRegionalTaxi('#1e293b', '#0f172a', '#fbbf24'),
    taxi_tokyo: buildRegionalTaxi('#10b981', '#047857', '#fef08a', '#f8fafc'),
    taxi_ny: buildRegionalTaxi('#eab308', '#a16207', '#fef08a', undefined, true),
    bus_articulated: buildArticulatedBus(),
    bus_doubledecker: buildDoubleDeckerBus(),
    box_truck: buildTruck(),
    delivery_van: buildDeliveryOrKeiVan(23, 42, '#f8fafc', '#2563eb'),
    tanker_explosive: buildExplosiveTanker(),
    ambulance: ambulanceFrames[0],
    pickup_work: buildPickupOrSuv('#f97316', '#c2410c', false, '#475569'),
    compact_red: buildCompactCar('#ef4444', '#b91c1c', '#fca5a5'),
    compact_mint: buildCompactCar('#2dd4bf', '#0d9488', '#99f6e4'),
    compact_silver: buildCompactCar('#cbd5e1', '#64748b', '#f1f5f9'),
    sedan_white: buildSportsCar({
      outline: '#0f172a',
      dark: '#94a3b8',
      mid: '#e2e8f0',
      light: '#f8fafc',
      highlight: '#ffffff',
      windshield: '#0f172a',
      windshieldShine: '#7dd3fc',
    }),
    sedan_teal: buildSportsCar({
      outline: '#083344',
      dark: '#0e7490',
      mid: '#06b6d4',
      light: '#22d3ee',
      highlight: '#a5f3fc',
      windshield: '#0f172a',
      windshieldShine: '#cffafe',
    }),
    sedan_burgundy: buildSportsCar({
      outline: '#4c0519',
      dark: '#881337',
      mid: '#be123c',
      light: '#e11d48',
      highlight: '#fda4af',
      windshield: '#0f172a',
      windshieldShine: '#fecdd3',
    }),
    sedan_champagne: buildSportsCar({
      outline: '#422006',
      dark: '#a16207',
      mid: '#d4a359',
      light: '#f3d59c',
      highlight: '#fef3c7',
      windshield: '#0f172a',
      windshieldShine: '#fde68a',
    }),
    pickup_rust: buildPickupOrSuv('#b45309', '#78350f', false, '#451a03'),
    pickup_blue: buildPickupOrSuv('#2563eb', '#1d4ed8', false, '#1e293b'),
    suv_black: buildPickupOrSuv('#334155', '#0f172a', true),
    classic_59_pink: buildClassic59Pink(),
    classic_70_gold: buildSportsCar({
      outline: '#422006',
      dark: '#a16207',
      mid: '#eab308',
      light: '#facc15',
      highlight: '#fef08a',
      windshield: '#0f172a',
      windshieldShine: '#fde047',
    }),
    kei_van: buildDeliveryOrKeiVan(20, 34, '#f1f5f9', '#10b981'),
    moto_sport: buildMotorcycle('#ef4444', '#f8fafc', false),
    moto_cruiser: buildMotorcycle('#64748b', '#1e293b', false),
    moto_courier: buildMotorcycle('#facc15', '#ef4444', true),
  };

  cachedBank = {
    playerCars,
    rivalCars,
    rankingRivalCars,
    nemesisCar: makeSet(nemesisBase),
    yellowCar,
    blueCar,
    policeFrames: [buildPoliceCar(true), buildPoliceCar(false)],
    policeInterceptorFrames: [buildPoliceInterceptor(true), buildPoliceInterceptor(false)],
    policeSwatFrames: [buildPoliceSwatTruck(true), buildPoliceSwatTruck(false)],
    ambulanceFrames,
    trafficVariants,
    empHeliBody: buildEmpHeliBody(),
    jumpRamp: buildJumpRamp(),
    spikeStrip: buildSpikeStrip(),
    roadblock: buildRoadblock(),
    roadsideSign: buildRoadsideSign(),
    roadsideBarrel: buildRoadsideBarrel(),
    roadsideHydrant: buildRoadsideHydrant(),
    fuelCarFrames: fuelPalettes.map(buildSportsCar),
    fuelCan: buildFuelCan(),
    repairWrench: buildRepairWrench(),
    superRepairKit: buildSuperRepairKit(),
    truck: buildTruck(),
    oilSlick: buildOilSlick(),
    cone: buildCone(),
    pineTree,
    palmTree,
    cactus,
    rock,
    house: houseRed,
    houseBlue,
    crowdStand,
    umbrellas: [
      buildBeachUmbrella('#ef4444', '#f8fafc'),
      buildBeachUmbrella('#0ea5e9', '#fde047'),
      buildBeachUmbrella('#f97316', '#f8fafc'),
    ],
    routeSign,
    milePost,
    neonSigns,
    helicopter: buildPoliceHelicopter(),
    containers,
    crane,
    orangeCatSitFrames: [buildOrangeCatSitFrame(0), buildOrangeCatSitFrame(1)],
    orangeCatJumpFrames: [
      buildOrangeCatJumpFrame(0),
      buildOrangeCatJumpFrame(1),
      buildOrangeCatJumpFrame(2),
    ],
    streetLight,
    building,
    jet: buildSupersonicJet(),
    explosionFrames: buildExplosionFrames(),
    horizons,
    bonusHorizons,
    sectorProps,
    bonusProps,
  };

  return cachedBank;
}

export interface ProgressiveDamageOverlayOptions {
  hp?: number;
  maxHp?: number;
  width: number;
  height: number;
  isPolice?: boolean;
  isMotorcycle?: boolean;
  isWrecked?: boolean;
  animTime?: number;
  seed?: number;
}

/**
 * Renders the 4-stage progressive visual damage overlay in crisp pixel-art directly
 * over any vehicle (player, police cruiser, rival, nemesis, street racer, or struck civilian):
 *  - Stage 1 (75%-100% HP): Intact bodywork & full lights.
 *  - Stage 2 (45%-74% HP): Hood/flank scratches & dents, 1 broken/flickering headlight,
 *    and half-dead giroflex on police units.
 *  - Stage 3 (1%-44% HP): Crumpled front/rear bumpers, cracked windshield (X/diagonal),
 *    destroyed/sparking giroflex on police units, and glowing hood fire cracks.
 *  - Stage 4 (0% HP / Wrecked): Charred chassis, shattered glass, and electrical/ember sparks.
 */
export function drawVehicleProgressiveDamageOverlay(
  ctx: CanvasRenderingContext2D,
  opts: ProgressiveDamageOverlayOptions
): void {
  const maxHp = opts.maxHp ?? 100;
  const hp = opts.isWrecked ? 0 : (opts.hp ?? maxHp);
  if (maxHp <= 0) return;
  const ratio = Math.max(0, Math.min(1, hp / maxHp));
  if (ratio >= 0.75 && !opts.isWrecked) return; // Stage 1: Intact

  const stage: 2 | 3 | 4 = opts.isWrecked || ratio <= 0 ? 4 : ratio < 0.45 ? 3 : 2;
  const w = opts.width;
  const h = opts.height;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const seed = Math.abs(Math.round(opts.seed ?? 1));
  const flipSide = seed % 2 === 0 ? 1 : -1;
  const t = opts.animTime ?? 0;

  ctx.save();

  if (opts.isMotorcycle) {
    // Compact progressive damage for motorcycles
    ctx.fillStyle = '#090d16';
    ctx.fillRect(-hw * 0.35 * flipSide, -hh * 0.55, 3, 5);
    if (stage >= 3) {
      ctx.fillStyle = '#020617';
      ctx.fillRect(-hw * 0.45, -hh * 0.85, w * 0.42, 4);
      ctx.fillStyle = Math.sin(t * 28 + seed) > 0 ? '#fb923c' : '#fde047';
      ctx.fillRect(hw * 0.1 * flipSide, -hh * 0.35, 2, 2);
    }
    ctx.restore();
    return;
  }

  // --- STAGE 2+ (45%-74% HP): Dents, dark scratches on hood/flanks, 1 broken headlight ---
  // 1. One broken / flickering front headlight (left or right based on seed)
  const brokenLightX = flipSide > 0 ? -hw + 3 : hw - 9;
  const flickerOff = stage >= 3 || Math.sin(t * 24 + seed * 1.7) > -0.35;
  if (flickerOff) {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(brokenLightX, -hh + 1, 6, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(brokenLightX + 1, -hh + 2, 3, 2);
  }

  // 2. Dark pixel-art scratches & panel dents on hood and side doors
  ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
  // Hood dent & scratch
  ctx.fillRect(-hw * 0.42 * flipSide, -hh * 0.68, 7, 3);
  ctx.fillRect(-hw * 0.28 * flipSide, -hh * 0.62, 5, 2);
  // Side flank scrape
  ctx.fillRect(flipSide > 0 ? -hw + 1 : hw - 4, -hh * 0.18, 3, 12);
  ctx.fillRect(flipSide > 0 ? hw - 4 : -hw + 1, hh * 0.12, 3, 10);

  // Exposed metallic scratch highlight next to dark dent
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.fillRect(-hw * 0.40 * flipSide, -hh * 0.65, 5, 1);
  ctx.fillRect(flipSide > 0 ? -hw + 3 : hw - 4, -hh * 0.16, 1, 9);

  // 3. Police Giroflex Stage 2: half of the roof lightbar goes dark & sparks intermittently
  if (opts.isPolice) {
    const barY = -4;
    const deadSideX = flipSide > 0 ? -hw * 0.56 : 1;
    ctx.fillStyle = '#090d16';
    ctx.fillRect(deadSideX, barY, hw * 0.54, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(deadSideX + 1, barY + 1, hw * 0.46, 3);
    if (Math.sin(t * 30 + seed) > 0.45) {
      ctx.fillStyle = '#fde047';
      ctx.fillRect(deadSideX + 3, barY + 1, 2, 2);
    }
  }

  // --- STAGE 3+ (1%-44% HP): Disfigured bumpers, cracked windshield, destroyed giroflex, hood ember glow ---
  if (stage >= 3) {
    // 1. Crumpled / notched front and rear bumper corners (irregular silhouette)
    ctx.fillStyle = '#050811';
    // Front crumpled corner + indented grille notch
    ctx.fillRect(flipSide > 0 ? -hw : hw - 10, -hh, 10, 6);
    ctx.fillRect(-hw * 0.25, -hh, 9, 4);
    // Rear crumpled bumper corner
    ctx.fillRect(flipSide > 0 ? hw - 9 : -hw, hh - 5, 9, 5);

    // Jagged dark metal crease across hood
    ctx.fillStyle = '#090d16';
    ctx.fillRect(-hw * 0.55, -hh * 0.56, w * 0.52, 3);
    ctx.fillRect(-hw * 0.22, -hh * 0.74, w * 0.44, 3);
    // Side door caved-in shadow
    ctx.fillRect(-hw + 1, -hh * 0.05, 4, 15);
    ctx.fillRect(hw - 5, -hh * 0.22, 4, 14);

    // 2. Cracked windshield (crisp pixel-art diagonal / X glass fracture lines)
    const wsTop = -hh * 0.34;
    const wsLeft = -hw * 0.48;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(wsLeft + i * 2.2, wsTop + i * 1.6, 2, 1.5);
      ctx.fillRect(wsLeft + 11 - i * 1.8, wsTop + i * 1.6, 1.8, 1.5);
    }
    ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
    ctx.fillRect(-2, wsTop + 2, 7, 1.2);

    // 3. Police Giroflex Stage 3: entire roof lightbar destroyed/charred with electrical sparks
    if (opts.isPolice) {
      const barY = -4;
      ctx.fillStyle = '#050811';
      ctx.fillRect(-hw * 0.58, barY, w * 0.58, 6);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-hw * 0.48, barY + 2, w * 0.22, 2);
      ctx.fillRect(2, barY + 1, w * 0.18, 2);
      if (Math.sin(t * 38 + seed * 3) > -0.1) {
        ctx.fillStyle = Math.cos(t * 44) > 0 ? '#38bdf8' : '#fde047';
        const sparkX = Math.sin(t * 19 + seed) * (hw * 0.35);
        ctx.fillRect(sparkX, barY + 1, 2.5, 2.5);
      }
    }

    // 4. Hood fire / glowing ember fissure under crumpled hood
    const emberPulse = 0.65 + 0.35 * Math.sin(t * 26 + seed);
    ctx.fillStyle = `rgba(249, 115, 22, ${emberPulse.toFixed(2)})`;
    ctx.fillRect(-hw * 0.28, -hh * 0.58, 7, 3);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-hw * 0.22, -hh * 0.57, 3, 2);
  }

  // --- STAGE 4 (0% HP / Wrecked): Full scorched hull & active electrical/fire sparks ---
  if (stage === 4) {
    ctx.fillStyle = 'rgba(5, 8, 17, 0.52)';
    ctx.fillRect(-hw + 2, -hh + 2, w - 4, h - 4);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(-hw * 0.35, -hh * 0.62, 9, 5);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(hw * 0.12, -hh * 0.48, 4, 4);
  }

  ctx.restore();
}

export interface SpriteSourceRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Validates that a sprite canvas exists and has positive finite pixel dimensions.
 */
export function isValidSpriteCanvas(
  sprite: HTMLCanvasElement | null | undefined
): sprite is HTMLCanvasElement {
  return Boolean(
    sprite &&
      Number.isFinite(sprite.width) &&
      Number.isFinite(sprite.height) &&
      sprite.width > 0 &&
      sprite.height > 0
  );
}

/**
 * Validates that an optional source crop rectangle lies strictly within the sprite canvas bounds.
 */
export function isValidSpriteCropRect(
  sprite: HTMLCanvasElement | null | undefined,
  srcRect?: SpriteSourceRect | null
): boolean {
  if (!isValidSpriteCanvas(sprite)) return false;
  if (!srcRect) return true;
  const { sx, sy, sw, sh } = srcRect;
  if (
    !Number.isFinite(sx) ||
    !Number.isFinite(sy) ||
    !Number.isFinite(sw) ||
    !Number.isFinite(sh)
  ) {
    return false;
  }
  return sx >= 0 && sy >= 0 && sw > 0 && sh > 0 && sx + sw <= sprite.width && sy + sh <= sprite.height;
}

/**
 * Returns a guaranteed valid fallback car sprite from the sprite bank so a rival never draws a corrupted frame.
 */
export function getSafeDefaultRivalSprite(bank: SpriteBank): HTMLCanvasElement {
  const candidates: Array<HTMLCanvasElement | undefined> = [
    bank.rankingRivalCars?.[0]?.normal,
    bank.rivalCars?.[1]?.normal,
    bank.blueCar,
    bank.yellowCar,
    bank.playerCars?.apex_gt96?.normal,
  ];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (isValidSpriteCanvas(c)) return c;
  }
  return bank.blueCar;
}

/**
 * Resolves a rival sprite from a spawn-locked sprite index / fleet canvas,
 * strictly validating index bounds and canvas dimensions with automatic fallback.
 */
export function resolveValidatedRivalSprite(
  bank: SpriteBank,
  lockedSpriteIndex: number,
  steerAngle: number,
  lockedFleetSprite?: HTMLCanvasElement | null,
  preferredSet?: PlayerCarSprites | null
): { sprite: HTMLCanvasElement; isFleet: boolean } {
  if (isValidSpriteCanvas(lockedFleetSprite)) {
    return { sprite: lockedFleetSprite, isFleet: true };
  }

  let selectedSet: PlayerCarSprites | null = null;
  if (preferredSet && isValidSpriteCanvas(preferredSet.normal)) {
    selectedSet = preferredSet;
  } else if (
    Array.isArray(bank.rankingRivalCars) &&
    Number.isInteger(lockedSpriteIndex) &&
    lockedSpriteIndex >= 0 &&
    lockedSpriteIndex < bank.rankingRivalCars.length
  ) {
    const candidateSet = bank.rankingRivalCars[lockedSpriteIndex];
    if (candidateSet && isValidSpriteCanvas(candidateSet.normal)) {
      selectedSet = candidateSet;
    }
  }

  if (selectedSet) {
    const oriented =
      steerAngle < -0.22
        ? selectedSet.left
        : steerAngle > 0.22
          ? selectedSet.right
          : selectedSet.normal;
    if (isValidSpriteCanvas(oriented)) {
      return { sprite: oriented, isFleet: false };
    }
    if (isValidSpriteCanvas(selectedSet.normal)) {
      return { sprite: selectedSet.normal, isFleet: false };
    }
  }

  return { sprite: getSafeDefaultRivalSprite(bank), isFleet: false };
}

/**
 * Draws a sprite only after verifying valid canvas dimensions and optional crop rectangle bounds.
 * Automatically falls back to a valid default car sprite if the target sprite or crop rectangle is invalid.
 */
export function drawValidatedSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement | null | undefined,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  fallbackSprite: HTMLCanvasElement,
  srcRect?: SpriteSourceRect | null
): boolean {
  if (
    !Number.isFinite(dx) ||
    !Number.isFinite(dy) ||
    !Number.isFinite(dw) ||
    !Number.isFinite(dh) ||
    dw <= 0 ||
    dh <= 0
  ) {
    return false;
  }

  if (isValidSpriteCanvas(sprite) && isValidSpriteCropRect(sprite, srcRect)) {
    if (srcRect) {
      ctx.drawImage(sprite, srcRect.sx, srcRect.sy, srcRect.sw, srcRect.sh, dx, dy, dw, dh);
    } else {
      ctx.drawImage(sprite, dx, dy, dw, dh);
    }
    return true;
  }

  if (isValidSpriteCanvas(fallbackSprite)) {
    ctx.drawImage(fallbackSprite, dx, dy, dw, dh);
  }
  return false;
}


