import * as THREE from 'three';
import { CAR_BLUEPRINTS_BR, type CarBlueprintSpec } from './carBlueprintsBR';
import { getWorldLightSampleGLSL, rioGlobalLightUniforms } from './rioLightingSystem';

/**
 * Motor Paramétrico Hard-Surface CAD "Pneu-Primeiro" (S2-C.01)
 *
 * Convenção de eixos do jogo (auditada na Etapa 0):
 *  - -Z: frente do carro (zFrontTip = -L/2, zFrontAxle = -L/2 + FO)
 *  - +Z: traseira do carro (zRearAxle = zFrontAxle + WB, zRearTip = +L/2)
 *  - +Y: vertical para cima (asfalto em y = 0.000 m, cubo da roda em yHub = spec.Rw)
 *  - -X: esquerda (motorista), +X: direita (passageiro)
 *
 * Travas WebGL2 Mobile:
 *  - 12 draw calls totais (6 carroçaria + 4 rodas/discos giratórios + 2 pinças dianteiras fixas)
 *  - 100% Uint16Array (uint32Count = 0), FrontSide CCW, Float32Array normals na pintura
 *  - roughness >= 0.09 em todos os materiais, vidros sem transmission (0 render-target extra)
 *  - 0 PointLight, 7 zonas estruturais damage-ready com damageWeight = 0 nas bordas dos arcos
 */

export type CarDamageZoneName =
  | 'chassisCore'
  | 'frontBumper'
  | 'rearBumper'
  | 'hood'
  | 'roof'
  | 'leftSide'
  | 'rightSide';

export const CAR_DAMAGE_ZONE_IDS: Readonly<Record<CarDamageZoneName, number>> = {
  chassisCore: 0,
  frontBumper: 1,
  rearBumper: 2,
  hood: 3,
  roof: 4,
  leftSide: 5,
  rightSide: 6,
};

export interface CadDamageRig {
  readonly zones: readonly CarDamageZoneName[];
  readonly restPositionsByMesh: ReadonlyMap<string, Float32Array>;
  readonly zoneVertexCounts: Readonly<Record<CarDamageZoneName, number>>;
  readonly archLockedVertexCount: number;
}

export interface CadCarBuildMetrics {
  readonly roofWidthRatio: number;
  readonly archRadiusM: number;
  readonly archCenterYM: number;
  readonly frontAxleZ: number;
  readonly rearAxleZ: number;
  readonly drawCallCount: number;
  readonly totalTriangles: number;
}

export interface CadCarBuildOptions {
  readonly colorIndex?: number;
  readonly maxAnisotropy?: number;
}

export interface CadWheelFootprintSpec {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly radius: number;
}

export interface CadCarRig3D {
  readonly spec: CarBlueprintSpec;
  readonly bodyGroup: THREE.Group;
  readonly wheelsGroup: THREE.Group;
  readonly frontSteerPivots: THREE.Group[];
  readonly wheelSpinPivots: THREE.Group[];
  readonly frontCalipers: readonly THREE.Mesh[];
  readonly wheelRadius: number;
  readonly rearHalfTrack: number;
  readonly rearAxleZ: number;
  readonly wheelFootprints: [
    CadWheelFootprintSpec,
    CadWheelFootprintSpec,
    CadWheelFootprintSpec,
    CadWheelFootprintSpec,
  ];
  readonly bounds: {
    readonly width: number;
    readonly height: number;
    readonly length: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
  readonly frontLightMat: THREE.MeshStandardMaterial;
  readonly rearLightMat: THREE.MeshStandardMaterial;
  readonly reverseLightMat: THREE.MeshStandardMaterial;
  readonly taillightEmissiveMats: THREE.MeshStandardMaterial[];
  readonly taillightMats: THREE.MeshBasicMaterial[];
  readonly taillightAnchors: [THREE.Vector3, THREE.Vector3];
  readonly exhaustAnchors: THREE.Vector3[];
  readonly paintMaterial: THREE.MeshPhysicalMaterial;
  readonly damageRig: CadDamageRig;
  readonly metrics: CadCarBuildMetrics;
  setReverseLightActive(active: boolean): void;
  dispose(): void;
}

// ============================================================================
// 1. UTILITÁRIOS DE GEOMETRIA HARD-SURFACE (UINT16, FLOAT32 NORMALS, FRONT CCW)
// ============================================================================

function ensureIndexedUint16(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src : src.clone();
  const posAttr = g.getAttribute('position');
  if (!posAttr) throw new Error('[carCadBuilder3d] Geometry missing position attribute');
  if (posAttr.count > 65535) {
    throw new Error(`[carCadBuilder3d] Vertex count ${posAttr.count} exceeds Uint16 limit 65535`);
  }
  if (!g.index) {
    const idx = new Uint16Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  } else if (!(g.index.array instanceof Uint16Array)) {
    const oldArr = g.index.array;
    const u16 = new Uint16Array(oldArr.length);
    for (let i = 0; i < oldArr.length; i++) u16[i] = oldArr[i];
    g.setIndex(new THREE.BufferAttribute(u16, 1));
  }
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  // Guarantee Float32Array normals (NEVER Int8 quantization under clearcoat)
  const normAttr = g.getAttribute('normal');
  if (!(normAttr.array instanceof Float32Array)) {
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normAttr.array), 3));
  }
  if (!g.getAttribute('uv')) {
    const uvs = new Float32Array(posAttr.count * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  return g;
}

function paintGeometryColor(geom: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = ensureIndexedUint16(geom);
  const count = g.getAttribute('position').count;
  const c = new THREE.Color(hex);
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function setGeometryUvRect(
  geom: THREE.BufferGeometry,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): THREE.BufferGeometry {
  const g = ensureIndexedUint16(geom);
  const uv = g.getAttribute('uv');
  const out = new Float32Array(uv.count * 2);
  const du = u1 - u0;
  const dv = v1 - v0;
  for (let i = 0; i < uv.count; i++) {
    out[i * 2] = u0 + uv.getX(i) * du;
    out[i * 2 + 1] = v0 + uv.getY(i) * dv;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(out, 2));
  return g;
}

function mergeGeometriesUint16(
  parts: THREE.BufferGeometry[],
  withVertexColors = false
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  const prepped: THREE.BufferGeometry[] = [];
  for (let p = 0; p < parts.length; p++) {
    const g = ensureIndexedUint16(parts[p]);
    prepped.push(g);
    totalVerts += g.getAttribute('position').count;
    totalIdx += g.index!.count;
  }
  if (totalVerts > 65535) {
    throw new Error(`[carCadBuilder3d] Merged vertex count ${totalVerts} exceeds Uint16 limit`);
  }

  const posOut = new Float32Array(totalVerts * 3);
  const normOut = new Float32Array(totalVerts * 3);
  const uvOut = new Float32Array(totalVerts * 2);
  const colOut = withVertexColors ? new Float32Array(totalVerts * 3) : null;
  const idxOut = new Uint16Array(totalIdx);

  let vCursor = 0;
  let iCursor = 0;
  for (let p = 0; p < prepped.length; p++) {
    const g = prepped[p];
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const col = g.getAttribute('color');
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const dst3 = (vCursor + i) * 3;
      const dst2 = (vCursor + i) * 2;
      posOut[dst3] = pos.getX(i);
      posOut[dst3 + 1] = pos.getY(i);
      posOut[dst3 + 2] = pos.getZ(i);
      normOut[dst3] = norm.getX(i);
      normOut[dst3 + 1] = norm.getY(i);
      normOut[dst3 + 2] = norm.getZ(i);
      uvOut[dst2] = uv.getX(i);
      uvOut[dst2 + 1] = uv.getY(i);
      if (colOut) {
        if (col) {
          colOut[dst3] = col.getX(i);
          colOut[dst3 + 1] = col.getY(i);
          colOut[dst3 + 2] = col.getZ(i);
        } else {
          colOut[dst3] = 1;
          colOut[dst3 + 1] = 1;
          colOut[dst3 + 2] = 1;
        }
      }
    }

    const idx = g.index!;
    for (let k = 0; k < idx.count; k++) {
      idxOut[iCursor + k] = idx.getX(k) + vCursor;
    }
    vCursor += count;
    iCursor += idx.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
  if (colOut) {
    merged.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
  }
  merged.setIndex(new THREE.BufferAttribute(idxOut, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Constroi um quad/ribbon orientado garantindo normal externa CCW (FrontSide).
 */
function buildOrientedQuadStrip(
  rows: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>>,
  flipWinding = false
): THREE.BufferGeometry {
  const numRows = rows.length;
  const cols = rows[0].length;
  const pos = new Float32Array(numRows * cols * 3);
  const uv = new Float32Array(numRows * cols * 2);
  const idx: number[] = [];

  for (let r = 0; r < numRows; r++) {
    const v = numRows > 1 ? r / (numRows - 1) : 0;
    for (let c = 0; c < cols; c++) {
      const u = cols > 1 ? c / (cols - 1) : 0;
      const vi = r * cols + c;
      const pt = rows[r][c];
      pos[vi * 3] = pt[0];
      pos[vi * 3 + 1] = pt[1];
      pos[vi * 3 + 2] = pt[2];
      uv[vi * 2] = u;
      uv[vi * 2 + 1] = v;
    }
  }

  for (let r = 0; r < numRows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      if (!flipWinding) {
        idx.push(a, d, b, b, d, e);
      } else {
        idx.push(a, b, d, b, e, d);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
  geom.computeVertexNormals();
  return geom;
}

/**
 * Cria caixa chanfrada/posicional com coordenadas [x0, x1] x [y0, y1] x [z0, z1].
 */
function makeBoxBounds(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(
    Math.max(1e-4, Math.abs(x1 - x0)),
    Math.max(1e-4, Math.abs(y1 - y0)),
    Math.max(1e-4, Math.abs(z1 - z0))
  );
  g.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
  return ensureIndexedUint16(g);
}

/**
 * Cria um prisma trapezoidal simétrico no eixo X entre duas seções (z0, z1) com larguras/alturas distintas.
 */
function makeTrapezoidBlock(
  z0: number,
  z1: number,
  yBot0: number,
  yTop0: number,
  halfWBot0: number,
  halfWTop0: number,
  yBot1: number,
  yTop1: number,
  halfWBot1: number,
  halfWTop1: number
): THREE.BufferGeometry {
  // z0 < z1 (z0 = frontward, z1 = rearward)
  const parts: THREE.BufferGeometry[] = [];
  // Top face (+Y): (-x,z0)->(-x,z1)->(+x,z1)->(+x,z0)
  parts.push(
    buildOrientedQuadStrip(
      [
        [
          [-halfWTop0, yTop0, z0],
          [halfWTop0, yTop0, z0],
        ],
        [
          [-halfWTop1, yTop1, z1],
          [halfWTop1, yTop1, z1],
        ],
      ],
      false
    )
  );
  // Bottom face (-Y)
  parts.push(
    buildOrientedQuadStrip(
      [
        [
          [-halfWBot0, yBot0, z0],
          [halfWBot0, yBot0, z0],
        ],
        [
          [-halfWBot1, yBot1, z1],
          [halfWBot1, yBot1, z1],
        ],
      ],
      true
    )
  );
  // Right side (+X)
  parts.push(
    buildOrientedQuadStrip(
      [
        [
          [halfWBot0, yBot0, z0],
          [halfWTop0, yTop0, z0],
        ],
        [
          [halfWBot1, yBot1, z1],
          [halfWTop1, yTop1, z1],
        ],
      ],
      true
    )
  );
  // Left side (-X)
  parts.push(
    buildOrientedQuadStrip(
      [
        [
          [-halfWBot0, yBot0, z0],
          [-halfWTop0, yTop0, z0],
        ],
        [
          [-halfWBot1, yBot1, z1],
          [-halfWTop1, yTop1, z1],
        ],
      ],
      false
    )
  );
  // Front cap (-Z)
  parts.push(
    buildOrientedQuadStrip(
      [
        [
          [-halfWBot0, yBot0, z0],
          [halfWBot0, yBot0, z0],
        ],
        [
          [-halfWTop0, yTop0, z0],
          [halfWTop0, yTop0, z0],
        ],
      ],
      false
    )
  );
  // Rear cap (+Z)
  parts.push(
    buildOrientedQuadStrip(
      [
        [
          [-halfWBot1, yBot1, z1],
          [halfWBot1, yBot1, z1],
        ],
        [
          [-halfWTop1, yTop1, z1],
          [halfWTop1, yTop1, z1],
        ],
      ],
      true
    )
  );
  return mergeGeometriesUint16(parts, false);
}

// ============================================================================
// 2. TEXTURAS PROCEDURAIS ZERO-404 (PBR RODA ORBITAL, ÓPTICA, PLACA GTI-1993)
// ============================================================================

interface ProceduralTextureBundle {
  wheelMap: THREE.CanvasTexture;
  wheelRoughMap: THREE.CanvasTexture;
  wheelMetalMap: THREE.CanvasTexture;
  badgesAtlas: THREE.CanvasTexture;
  frontOpticsMap: THREE.CanvasTexture;
  rearOpticsMap: THREE.CanvasTexture;
  rearOpticsEmissiveMap: THREE.CanvasTexture;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function createProceduralCarTextures(
  plateText: string,
  maxAnisotropy: number
): ProceduralTextureBundle {
  const aniso = Math.max(1, Math.min(4, maxAnisotropy));

  // --- A. Wheel PBR Atlas (512x256):
  //     Left half [u: 0..0.50]   = Matte rubber tire tread & sidewall (rough 0.78, metal 0.0)
  //     Mid strip [u: 0.50..0.82]= Machined silver Orbital 14" alloy rim (rough 0.22, metal 0.84)
  //     Right     [u: 0.82..1.00]= Ventilated brushed steel brake disc/drum (rough 0.34, metal 0.80)
  const [wMapC, wMapCtx] = makeCanvas(512, 256);
  const [wRoughC, wRoughCtx] = makeCanvas(512, 256);
  const [wMetalC, wMetalCtx] = makeCanvas(512, 256);

  if (wMapCtx && wRoughCtx && wMetalCtx) {
    // 1. Tire rubber (left half)
    wMapCtx.fillStyle = '#1b1e23';
    wMapCtx.fillRect(0, 0, 256, 256);
    // Subtle circumferential tread grooves & sidewall molding ring
    wMapCtx.fillStyle = '#13161a';
    for (let x = 24; x < 180; x += 28) {
      wMapCtx.fillRect(x, 0, 8, 256);
    }
    wMapCtx.strokeStyle = '#2a2f37';
    wMapCtx.lineWidth = 4;
    wMapCtx.strokeRect(190, 12, 56, 232);

    wRoughCtx.fillStyle = 'rgb(200,200,200)'; // roughness ~0.78
    wRoughCtx.fillRect(0, 0, 256, 256);
    wMetalCtx.fillStyle = 'rgb(0,0,0)'; // dielectric rubber
    wMetalCtx.fillRect(0, 0, 256, 256);

    // 2. Orbital / Acapulco 14" Machined Silver Alloy (u: 0.50..0.82 -> x: 256..420)
    const alloyGrad = wMapCtx.createLinearGradient(256, 0, 420, 256);
    alloyGrad.addColorStop(0, '#d8dde3');
    alloyGrad.addColorStop(0.5, '#f0f3f7');
    alloyGrad.addColorStop(1, '#bcc4ce');
    wMapCtx.fillStyle = alloyGrad;
    wMapCtx.fillRect(256, 0, 164, 256);
    // Darker recessed orbital pocket accent strip (bottom quarter v: 0..0.28)
    wMapCtx.fillStyle = '#252a32';
    wMapCtx.fillRect(256, 184, 164, 72);

    wRoughCtx.fillStyle = 'rgb(56,56,56)'; // roughness ~0.22 (strictly >= 0.09!)
    wRoughCtx.fillRect(256, 0, 164, 184);
    wRoughCtx.fillStyle = 'rgb(148,148,148)'; // matte dark pocket recess
    wRoughCtx.fillRect(256, 184, 164, 72);

    wMetalCtx.fillStyle = 'rgb(214,214,214)'; // metalness ~0.84
    wMetalCtx.fillRect(256, 0, 164, 184);
    wMetalCtx.fillStyle = 'rgb(90,90,90)';
    wMetalCtx.fillRect(256, 184, 164, 72);

    // 3. Ventilated Steel Brake Rotor (u: 0.82..1.0 -> x: 420..512)
    wMapCtx.fillStyle = '#8b939e';
    wMapCtx.fillRect(420, 0, 92, 256);
    wMapCtx.strokeStyle = '#6c737d';
    wMapCtx.lineWidth = 2;
    for (let y = 8; y < 256; y += 10) {
      wMapCtx.beginPath();
      wMapCtx.moveTo(420, y);
      wMapCtx.lineTo(512, y);
      wMapCtx.stroke();
    }
    wRoughCtx.fillStyle = 'rgb(88,88,88)'; // roughness ~0.34
    wRoughCtx.fillRect(420, 0, 92, 256);
    wMetalCtx.fillStyle = 'rgb(206,206,206)'; // metalness ~0.81
    wMetalCtx.fillRect(420, 0, 92, 256);
  }

  const wheelMap = new THREE.CanvasTexture(wMapC);
  wheelMap.colorSpace = THREE.SRGBColorSpace;
  wheelMap.anisotropy = aniso;
  const wheelRoughMap = new THREE.CanvasTexture(wRoughC);
  wheelRoughMap.colorSpace = THREE.NoColorSpace;
  const wheelMetalMap = new THREE.CanvasTexture(wMetalC);
  wheelMetalMap.colorSpace = THREE.NoColorSpace;

  // --- B. Badges & Classic Brazilian License Plate Atlas (512x256):
  //     Top half    [v: 0.5..1.0, u: 0..0.72]   = Classic gray Brazilian plate "GTI-1993"
  //     Top right   [v: 0.5..1.0, u: 0.72..1.0] = Chrome circular VW grille emblem
  //     Bottom left [v: 0..0.5,   u: 0..0.50]   = Red/chrome "GTI" grille/tail badge
  //     Bottom right[v: 0..0.5,   u: 0.50..1.0] = Brushed chrome exhaust / trim metal
  const [badgeC, bCtx] = makeCanvas(512, 256);
  if (bCtx) {
    // Classic Brazilian Gray Plate (1990s cinza alumínio)
    bCtx.fillStyle = '#cfd4da';
    bCtx.fillRect(0, 0, 368, 128);
    bCtx.strokeStyle = '#1c2026';
    bCtx.lineWidth = 7;
    bCtx.strokeRect(6, 6, 356, 116);
    // City header strip "RJ - RIO DE JANEIRO"
    bCtx.fillStyle = '#252a32';
    bCtx.font = 'bold 18px monospace';
    bCtx.textAlign = 'center';
    bCtx.textBaseline = 'middle';
    bCtx.fillText('RJ · RIO DE JANEIRO', 184, 28);
    // Stamped plate characters "GTI-1993"
    bCtx.fillStyle = '#111418';
    bCtx.font = '900 58px monospace';
    bCtx.fillText(plateText, 184, 80);

    // Circular VW Emblem (top right: x 368..512, y 0..128)
    bCtx.fillStyle = '#14171c';
    bCtx.fillRect(368, 0, 144, 128);
    bCtx.strokeStyle = '#e8edf2';
    bCtx.lineWidth = 8;
    bCtx.beginPath();
    bCtx.arc(440, 64, 48, 0, Math.PI * 2);
    bCtx.stroke();
    // Classic V / W monogram bars
    bCtx.beginPath();
    bCtx.moveTo(416, 28);
    bCtx.lineTo(440, 62);
    bCtx.lineTo(464, 28);
    bCtx.moveTo(410, 46);
    bCtx.lineTo(428, 96);
    bCtx.lineTo(440, 72);
    bCtx.lineTo(452, 96);
    bCtx.lineTo(470, 46);
    bCtx.stroke();

    // Red/Silver GTI Badge (bottom left: x 0..256, y 128..256)
    bCtx.fillStyle = '#171a1f';
    bCtx.fillRect(0, 128, 256, 128);
    bCtx.fillStyle = '#d91e26';
    bCtx.font = '900 italic 66px sans-serif';
    bCtx.fillText('GTI', 128, 194);
    bCtx.strokeStyle = '#e6ebf0';
    bCtx.lineWidth = 3;
    bCtx.strokeText('GTI', 128, 194);

    // Chrome trim metal (bottom right: x 256..512, y 128..256)
    const chGrad = bCtx.createLinearGradient(256, 128, 512, 256);
    chGrad.addColorStop(0, '#c8d0d8');
    chGrad.addColorStop(0.5, '#f2f6fa');
    chGrad.addColorStop(1, '#9aa3ae');
    bCtx.fillStyle = chGrad;
    bCtx.fillRect(256, 128, 256, 128);
  }
  const badgesAtlas = new THREE.CanvasTexture(badgeC);
  badgesAtlas.colorSpace = THREE.SRGBColorSpace;
  badgesAtlas.anisotropy = aniso;

  // --- C. Front Optics Atlas (256x128):
  //     Left  [u: 0..0.55]   = Chinesinha fluted halogen headlight glass
  //     Mid   [u: 0.55..0.80]= Corner crystal-amber turn signal
  //     Right [u: 0.80..1.00]= Lower rectangular fog light lens
  const [fOptC, fCtx] = makeCanvas(256, 128);
  if (fCtx) {
    // Halogen headlamp reflector + vertical glass flutes
    const hGrad = fCtx.createRadialGradient(70, 64, 8, 70, 64, 72);
    hGrad.addColorStop(0, '#fffdf5');
    hGrad.addColorStop(0.6, '#f4ebd4');
    hGrad.addColorStop(1, '#c8c4b8');
    fCtx.fillStyle = hGrad;
    fCtx.fillRect(0, 0, 141, 128);
    fCtx.strokeStyle = 'rgba(130, 140, 155, 0.35)';
    fCtx.lineWidth = 2;
    for (let x = 8; x < 140; x += 10) {
      fCtx.beginPath();
      fCtx.moveTo(x, 0);
      fCtx.lineTo(x, 128);
      fCtx.stroke();
    }
    // Amber corner indicator
    const aGrad = fCtx.createLinearGradient(141, 0, 205, 128);
    aGrad.addColorStop(0, '#ffd470');
    aGrad.addColorStop(0.5, '#f59e0b');
    aGrad.addColorStop(1, '#d97706');
    fCtx.fillStyle = aGrad;
    fCtx.fillRect(141, 0, 64, 128);
    // Fog light yellow-white lens
    fCtx.fillStyle = '#fff3cf';
    fCtx.fillRect(205, 0, 51, 128);
  }
  const frontOpticsMap = new THREE.CanvasTexture(fOptC);
  frontOpticsMap.colorSpace = THREE.SRGBColorSpace;
  frontOpticsMap.anisotropy = aniso;

  // --- D. Rear Smoked Gol GTI Taillight Atlas (256x128):
  //     Top half (y: 0..56 in canvas = v: 0.56..1.0) = Dark smoked reverse/amber strip (low emissive)
  //     Divider  (y: 56..64)                        = Black horizontal housing rib
  //     Bottom   (y: 64..128 in canvas = v: 0..0.5) = Rich ruby-red running/brake bar (bright emissiveMap!)
  const [rOptC, rCtx] = makeCanvas(256, 128);
  const [rEmC, rEmCtx] = makeCanvas(256, 128);
  if (rCtx && rEmCtx) {
    // Smoked upper reverse/turn housing
    rCtx.fillStyle = '#2d2b30';
    rCtx.fillRect(0, 0, 256, 56);
    // Subtle smoked amber outer & frosted reverse inner chambers
    rCtx.fillStyle = '#4a3d2b';
    rCtx.fillRect(156, 6, 94, 44);
    rCtx.fillStyle = '#494d54';
    rCtx.fillRect(6, 6, 142, 44);
    // Crisp black horizontal rib
    rCtx.fillStyle = '#0e1014';
    rCtx.fillRect(0, 56, 256, 10);
    // Deep ruby lower brake/running lens with horizontal optic ridges
    const rubGrad = rCtx.createLinearGradient(0, 66, 0, 128);
    rubGrad.addColorStop(0, '#dc1c2c');
    rubGrad.addColorStop(0.5, '#ff2638');
    rubGrad.addColorStop(1, '#a80f1c');
    rCtx.fillStyle = rubGrad;
    rCtx.fillRect(0, 66, 256, 62);
    rCtx.strokeStyle = 'rgba(40, 5, 10, 0.32)';
    rCtx.lineWidth = 3;
    for (let y = 76; y < 124; y += 12) {
      rCtx.beginPath();
      rCtx.moveTo(0, y);
      rCtx.lineTo(256, y);
      rCtx.stroke();
    }
    // Vertical chamber dividers
    rCtx.strokeStyle = '#14151a';
    rCtx.lineWidth = 5;
    rCtx.strokeRect(3, 3, 250, 122);
    rCtx.beginPath();
    rCtx.moveTo(86, 66);
    rCtx.lineTo(86, 128);
    rCtx.moveTo(172, 66);
    rCtx.lineTo(172, 128);
    rCtx.stroke();

    // Emissive map: upper smoked strip stays dark (#120c0c), lower ruby bar glows bright (#ff2b3a)
    rEmCtx.fillStyle = '#100c0d';
    rEmCtx.fillRect(0, 0, 256, 66);
    rEmCtx.fillStyle = '#ff2838';
    rEmCtx.fillRect(6, 70, 76, 52);
    rEmCtx.fillRect(90, 70, 78, 52);
    rEmCtx.fillRect(176, 70, 74, 52);
  }
  const rearOpticsMap = new THREE.CanvasTexture(rOptC);
  rearOpticsMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsMap.anisotropy = aniso;

  const rearOpticsEmissiveMap = new THREE.CanvasTexture(rEmC);
  rearOpticsEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  rearOpticsEmissiveMap.anisotropy = aniso;

  return {
    wheelMap,
    wheelRoughMap,
    wheelMetalMap,
    badgesAtlas,
    frontOpticsMap,
    rearOpticsMap,
    rearOpticsEmissiveMap,
    dispose() {
      wheelMap.dispose();
      wheelRoughMap.dispose();
      wheelMetalMap.dispose();
      badgesAtlas.dispose();
      frontOpticsMap.dispose();
      rearOpticsMap.dispose();
      rearOpticsEmissiveMap.dispose();
    },
  };
}

// ============================================================================
// 3. INJEÇÃO LEVE DE uWorldLightMap NA PINTURA CLEARCOAT & ACABAMENTOS
// ============================================================================

function applyCarWorldLightmapBath<T extends THREE.MeshStandardMaterial>(
  mat: T,
  cacheKey: string,
  diffuseGain: number,
  specSheenGain: number
): T {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldLightMap = rioGlobalLightUniforms.uWorldLightMap;
    shader.uniforms.uWorldLightMin = rioGlobalLightUniforms.uWorldLightMin;
    shader.uniforms.uWorldLightInvSize = rioGlobalLightUniforms.uWorldLightInvSize;
    shader.uniforms.uMoonDir = rioGlobalLightUniforms.uMoonDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vCadWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mediump vec3 uMoonDir;
        varying highp vec3 vCadWorldPos;
        varying mediump vec3 vCadWorldNormal;
        ${getWorldLightSampleGLSL()}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          mediump vec3 cadN = normalize(vCadWorldNormal);
          mediump vec3 cadV = normalize(cameraPosition - vCadWorldPos);
          mediump vec3 lampDirWS;
          mediump vec3 wLight = rioSampleWorldLightColorAndDirWS(vCadWorldPos.xz, lampDirWS);
          // Banho difuso amplo dos postes reais da Orla (uWorldLightMap) + luz ambiente costeira
          mediump float upWrap = clamp(cadN.y * 0.50 + 0.58, 0.22, 1.0);
          mediump float ndl = clamp(dot(cadN, lampDirWS) * 0.55 + 0.45, 0.24, 1.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * wLight * (upWrap * ndl * ${diffuseGain.toFixed(3)});
          // Brilho especular clearcoat dos postes sódio + reflexo prateado da lua nos vincos
          mediump vec3 H = normalize(lampDirWS + cadV);
          mediump float coatSpec = pow(max(dot(cadN, H), 0.0), 26.0);
          mediump vec3 Hmoon = normalize(normalize(uMoonDir) + cadV);
          mediump float moonSpec = pow(max(dot(cadN, Hmoon), 0.0), 36.0);
          mediump float fres = pow(1.0 - max(dot(cadN, cadV), 0.0), 3.0);
          reflectedLight.indirectSpecular += wLight * (coatSpec * ${specSheenGain.toFixed(3)} + fres * ${(specSheenGain * 0.34).toFixed(3)});
          reflectedLight.indirectSpecular += vec3(0.42, 0.58, 0.85) * (moonSpec * ${(specSheenGain * 0.55).toFixed(3)} + fres * ${(specSheenGain * 0.16).toFixed(3)});
        }`
      );
  };
  return mat;
}

// ============================================================================
// 4. GERADOR PNEU-PRIMEIRO: RODA ORBITAL 14" + PNEU + DISCO + PINÇA FIXA
// ============================================================================

/**
 * Constrói uma roda 3D giratória (1 único draw call por roda):
 * - Pneu com ombro chanfrado e flanco arredondado (base exata em y = -Rw no local -> y = 0.000 m no mundo!)
 * - Jante 3D Orbital / Acapulco 14" (aro profundo, 5 aberturas/raios curvos, prato central e tampa VW)
 * - Disco de travão ventilado metálico (dianteira) ou tambor metálico (traseira)
 *
 * Convenção local da roda: eixo de rotação = eixo X (roda no plano Y-Z), face externa em +X (sideSign = +1) ou -X (sideSign = -1).
 */
function buildOrbitalWheelAssemblyGeom(
  spec: CarBlueprintSpec,
  sideSign: -1 | 1,
  isFront: boolean
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const Rw = spec.Rw; // 0.2888 m no Gol GTI
  const halfW = spec.Wt * 0.5; // 0.0925 m
  const rRim = Rw * 0.615; // ~0.1776 m (aro 14" = 355.6 mm dia -> r = 0.1778 m!)
  const rInnerBead = rRim * 0.92;
  const rShoulder = Rw - 0.014;

  // 1. Perfil de revolução do pneu (LatheGeometry em torno de Y -> rotacionado para eixo X!)
  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rInnerBead, -halfW * 0.88),
    new THREE.Vector2(rRim, -halfW * 0.94),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.45, -halfW * 1.00),
    new THREE.Vector2(rShoulder, -halfW * 0.96),
    new THREE.Vector2(Rw, -halfW * 0.78),
    new THREE.Vector2(Rw, 0.0),
    new THREE.Vector2(Rw, halfW * 0.78),
    new THREE.Vector2(rShoulder, halfW * 0.96),
    new THREE.Vector2(rRim + (Rw - rRim) * 0.45, halfW * 1.00),
    new THREE.Vector2(rRim, halfW * 0.94),
    new THREE.Vector2(rInnerBead, halfW * 0.88),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 24);
  tireGeo.rotateZ(-Math.PI * 0.5); // Y -> +X (rolling axis X!)
  parts.push(setGeometryUvRect(tireGeo, 0.02, 0.02, 0.48, 0.98));

  // 2. Aro metálico externo & tambor interno da jante Orbital 14" (u: 0.52..0.80, v: 0.34..0.96)
  const rimProfile: THREE.Vector2[] = [
    new THREE.Vector2(rInnerBead * 0.86, -halfW * 0.84),
    new THREE.Vector2(rRim * 1.01, -halfW * 0.84),
    new THREE.Vector2(rRim * 1.01, halfW * 0.84),
    new THREE.Vector2(rRim * 0.94, halfW * 0.90),
    new THREE.Vector2(rRim * 0.86, halfW * 0.78),
    new THREE.Vector2(rRim * 0.84, halfW * 0.62),
  ];
  // Orient outer dish toward sideSign (+1 = right/+X, -1 = left/-X)
  const rimGeo = new THREE.LatheGeometry(rimProfile, 24);
  rimGeo.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  parts.push(setGeometryUvRect(rimGeo, 0.52, 0.36, 0.80, 0.96));

  // 3. Fundo escurecido interno da jante (dá contraste real atrás das 5 aberturas Orbital!)
  const pocketDisk = new THREE.CylinderGeometry(rRim * 0.85, rRim * 0.85, 0.016, 20);
  pocketDisk.rotateZ(Math.PI * 0.5);
  pocketDisk.translate(sideSign * (halfW * 0.42), 0, 0);
  parts.push(setGeometryUvRect(pocketDisk, 0.54, 0.02, 0.78, 0.24));

  // 4. Prato central sólido + calota central VW da Orbital 14"
  const centerDish = new THREE.CylinderGeometry(rRim * 0.44, rRim * 0.50, 0.028, 16);
  centerDish.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  centerDish.translate(sideSign * (halfW * 0.68), 0, 0);
  parts.push(setGeometryUvRect(centerDish, 0.54, 0.42, 0.78, 0.94));

  const hubCap = new THREE.CylinderGeometry(rRim * 0.19, rRim * 0.22, 0.016, 12);
  hubCap.rotateZ(sideSign > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
  hubCap.translate(sideSign * (halfW * 0.80), 0, 0);
  parts.push(setGeometryUvRect(hubCap, 0.58, 0.50, 0.74, 0.88));

  // 5. Os 5 raios largos icônicos da Orbital 14" (unindo o prato central ao anel da jante com 5 janelas ovaladas!)
  const spokeCount = 5;
  const spokeLen = rRim * 0.50;
  const spokeMidR = rRim * 0.64;
  for (let s = 0; s < spokeCount; s++) {
    const ang = (s / spokeCount) * Math.PI * 2;
    const spoke = new THREE.BoxGeometry(0.024, spokeLen, rRim * 0.27);
    // Twist slightly to emulate Orbital's signature sculpted curved blade face
    spoke.translate(sideSign * (halfW * 0.66), spokeMidR, 0);
    spoke.rotateX(ang);
    parts.push(setGeometryUvRect(spoke, 0.54, 0.44, 0.78, 0.94));
  }

  // 6. Disco de travão ventilado giratório (dianteira) ou tambor metálico (traseira)
  const rRotor = isFront ? rRim * 0.76 : rRim * 0.68;
  const rotorThick = isFront ? 0.022 : 0.044;
  const rotorX = sideSign * (isFront ? halfW * 0.14 : halfW * 0.08);
  const rotor = new THREE.CylinderGeometry(rRotor, rRotor, rotorThick, 20);
  rotor.rotateZ(Math.PI * 0.5);
  rotor.translate(rotorX, 0, 0);
  parts.push(setGeometryUvRect(rotor, 0.84, 0.06, 0.98, 0.94));

  // Cubo interno do eixo
  const hubBell = new THREE.CylinderGeometry(rRim * 0.34, rRim * 0.38, halfW * 0.72, 12);
  hubBell.rotateZ(Math.PI * 0.5);
  hubBell.translate(-sideSign * (halfW * 0.18), 0, 0);
  parts.push(setGeometryUvRect(hubBell, 0.84, 0.08, 0.98, 0.92));

  return mergeGeometriesUint16(parts, false);
}

/**
 * Pinça de travão metálica fixa (montada no steerPivot, FORA do spinPivot -> esterça em ±28°, NUNCA gira!).
 */
function buildFixedBrakeCaliperGeom(spec: CarBlueprintSpec, sideSign: -1 | 1): THREE.BufferGeometry {
  const rRim = spec.Rw * 0.615;
  const halfW = spec.Wt * 0.5;
  const calX = sideSign * (halfW * 0.18);
  // Posicionada no quadrante traseiro do disco (+Z no eixo dianteiro) como nos VW Gol/Voyage reais
  const parts: THREE.BufferGeometry[] = [];
  const body = makeBoxBounds(
    calX - 0.028,
    calX + 0.028,
    -0.062,
    0.062,
    rRim * 0.46,
    rRim * 0.82
  );
  const bridge = makeBoxBounds(
    calX - 0.032,
    calX + 0.032,
    -0.034,
    0.034,
    rRim * 0.62,
    rRim * 0.84
  );
  parts.push(body, bridge);
  return mergeGeometriesUint16(parts, false);
}

// ============================================================================
// 5. LOFT PARAMÉTRICO DA CARROÇARIA BX COM RECORTES REAIS DE ARCO + DOBRA
// ============================================================================

interface ArchEnvelope {
  readonly zFrontAxle: number;
  readonly zRearAxle: number;
  readonly yHub: number;
  readonly archCenterY: number;
  readonly archRadiusM: number;
  readonly xWellInner: number;
}

function computeArchEnvelope(spec: CarBlueprintSpec): ArchEnvelope {
  const zFrontTip = -spec.L * 0.5;
  const zFrontAxle = zFrontTip + spec.FO;
  const zRearAxle = zFrontAxle + spec.WB;
  const yHub = spec.Rw;
  // R_arch = Rw + 0.042 m (0.3308 m no Gol GTI); centro elevado +0.024 m garante > 22 mm de folga real em ±28° + 35 mm compressão!
  const archRadiusM = spec.Rw + 0.042;
  const archCenterY = yHub + 0.024;
  // Envelope lateral interno varrido a ±28°: TrF/2 - (Wt/2)*cos(28°) - Rw*sin(28°) - folga 32 mm
  const steerRad = THREE.MathUtils.degToRad(spec.telemetry.maxSteerDeg);
  const minInnerTireX =
    spec.TrF * 0.5 - (spec.Wt * 0.5) * Math.cos(steerRad) - spec.Rw * Math.sin(steerRad);
  const xWellInner = Math.max(0.34, minInnerTireX - 0.032);
  return {
    zFrontAxle,
    zRearAxle,
    yHub,
    archCenterY,
    archRadiusM,
    xWellInner,
  };
}

function evalArchCutoutY(z: number, arch: ArchEnvelope, sillY: number): number {
  let yOut = sillY;
  for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
    const dz = Math.abs(z - zAxle);
    if (dz < arch.archRadiusM - 1e-4) {
      const u = dz / arch.archRadiusM;
      const yArc = arch.archCenterY + arch.archRadiusM * Math.sqrt(Math.max(0, 1 - u * u));
      if (yArc > yOut) yOut = yArc;
    }
  }
  return yOut;
}

function isInsideArchSpan(z: number, arch: ArchEnvelope): boolean {
  return (
    Math.abs(z - arch.zFrontAxle) < arch.archRadiusM - 0.002 ||
    Math.abs(z - arch.zRearAxle) < arch.archRadiusM - 0.002
  );
}

/**
 * Classifica cada vértice nas 7 zonas estruturais damage-ready e crava damageWeight = 0
 * em todos os vértices das bordas dos arcos de roda e suportes de suspensão.
 */
function attachDamageZoneAttributes(
  geom: THREE.BufferGeometry,
  spec: CarBlueprintSpec,
  arch: ArchEnvelope,
  meshKey: string,
  restMap: Map<string, Float32Array>,
  zoneCounts: Record<CarDamageZoneName, number>
): number {
  const pos = geom.getAttribute('position');
  const count = pos.count;
  const zoneIds = new Float32Array(count);
  const weights = new Float32Array(count);
  restMap.set(meshKey, new Float32Array(pos.array));

  const yBelt = spec.H * spec.antiClone.beltlineHeightRatio;
  const zWindshieldBase = -spec.L * 0.5 + spec.L * spec.antiClone.hoodLengthRatio;
  const archLockOuterR = arch.archRadiusM + 0.075;
  let archLockedCount = 0;

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    // 1. Checa proximidade às bordas dos 4 arcos de roda ou torres/suportes de suspensão -> damageWeight = 0 ESTRITO!
    const dyArch = y - arch.archCenterY;
    const dFrontR = Math.hypot(z - arch.zFrontAxle, Math.max(0, dyArch));
    const dRearR = Math.hypot(z - arch.zRearAxle, Math.max(0, dyArch));
    const nearArchRim =
      ((dFrontR <= archLockOuterR && Math.abs(z - arch.zFrontAxle) <= archLockOuterR) ||
        (dRearR <= archLockOuterR && Math.abs(z - arch.zRearAxle) <= archLockOuterR)) &&
      y <= arch.archCenterY + archLockOuterR;
    const isUnderChassis = y <= spec.GC + 0.06 || Math.abs(x) <= arch.xWellInner + 0.025 && y <= arch.archCenterY + arch.archRadiusM + 0.02;

    let zoneName: CarDamageZoneName;
    let w = 0.0;

    if (nearArchRim || isUnderChassis) {
      zoneName = 'chassisCore';
      w = 0.0;
      archLockedCount++;
    } else if (z < arch.zFrontAxle - arch.archRadiusM - 0.02 && y < yBelt - 0.06) {
      zoneName = 'frontBumper';
      w = 0.85;
    } else if (z > arch.zRearAxle + arch.archRadiusM + 0.02 && y < yBelt - 0.08) {
      zoneName = 'rearBumper';
      w = 0.85;
    } else if (z <= zWindshieldBase && y >= yBelt - 0.10) {
      zoneName = 'hood';
      w = 0.72;
    } else if (y >= yBelt + 0.24) {
      zoneName = 'roof';
      w = 0.45;
    } else if (x < -0.45) {
      zoneName = 'leftSide';
      w = 0.65;
    } else if (x > 0.45) {
      zoneName = 'rightSide';
      w = 0.65;
    } else {
      zoneName = 'chassisCore';
      w = 0.0;
    }

    zoneIds[i] = CAR_DAMAGE_ZONE_IDS[zoneName];
    weights[i] = w;
    zoneCounts[zoneName]++;
  }

  geom.setAttribute('aDamageZone', new THREE.BufferAttribute(zoneIds, 1));
  geom.setAttribute('aDamageWeight', new THREE.BufferAttribute(weights, 1));
  geom.userData.restPositions = restMap.get(meshKey);
  return archLockedCount;
}

// ============================================================================
// 6. CONSTRUTOR COMPLETO DO #1 VW GOL GTI QUADRADO 1993
// ============================================================================

export function buildCadCar3D(
  spec: CarBlueprintSpec = CAR_BLUEPRINTS_BR.gol_gti_1993,
  options: CadCarBuildOptions = {}
): CadCarRig3D {
  const colorIdx = THREE.MathUtils.clamp(options.colorIndex ?? 0, 0, spec.colors.length - 1);
  const paintHex = new THREE.Color(spec.colors[colorIdx].hex).getHex();
  const accentHex = spec.antiClone.accentStripeHex
    ? new THREE.Color(spec.antiClone.accentStripeHex).getHex()
    : 0xd61f26;
  const claddingHex = spec.antiClone.lowerCladdingHex
    ? new THREE.Color(spec.antiClone.lowerCladdingHex).getHex()
    : 0x2b3038;

  const arch = computeArchEnvelope(spec);
  const L = spec.L;
  const W = spec.W;
  const H = spec.H;
  const halfW = W * 0.5; // 0.8005 m
  const halfWRoof = halfW * spec.antiClone.roofWidthRatio; // 0.6804 m -> W_roof / W === 0.850!
  const zFront = -L * 0.5; // -1.9245 m
  const zRear = L * 0.5; // +1.9245 m
  const sillY = spec.GC + 0.042; // 0.172 m (lower rocker panel edge above GC 0.130 m)
  const yBelt = H * spec.antiClone.beltlineHeightRatio; // 0.729 m
  const yRoof = H; // 1.350 m

  // Estações longitudinais autênticas do Gol BX Quadrado 1993 ("chinesinha"):
  const zNose = zFront + 0.065; // -1.8595 m (frente inclinada chinesinha)
  const zHoodFront = zFront + 0.088; // -1.8365 m (borda dianteira do capô)
  const zCowl = zFront + L * spec.antiClone.hoodLengthRatio; // -0.808 m (~29% de L!)
  const aPillarRun = (yRoof - (yBelt + 0.025)) / Math.tan(THREE.MathUtils.degToRad(spec.antiClone.aPillarDeg));
  const zRoofFront = zCowl + aPillarRun; // ~ -0.308 m (50° rake!)
  const zTailTop = zRear - 0.125; // +1.7995 m (base da tampa traseira / vidro)
  const cPillarRun = (yRoof - (yBelt + 0.03)) / Math.tan(THREE.MathUtils.degToRad(spec.antiClone.cPillarDeg));
  const zRoofRear = zTailTop - cPillarRun; // ~ +1.430 m (58° rear hatch!)
  const zTailBelt = zRear - 0.075; // +1.8495 m

  const texBundle = createProceduralCarTextures(spec.defaultPlateText, options.maxAnisotropy ?? 4);

  // ---- MATERIAIS MOBILE WEBGL2 (roughness >= 0.09, 0 transmission, uWorldLightMap na lataria) ----
  const paintMaterial = applyCarWorldLightmapBath(
    new THREE.MeshPhysicalMaterial({
      color: paintHex,
      roughness: 0.24,
      metalness: 0.22,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.95,
      side: THREE.FrontSide,
    }),
    'cad_car_paint_clearcoat_v2',
    0.58,
    0.34
  );

  const glassMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      color: 0x0d1520,
      roughness: 0.11,
      metalness: 0.15,
      envMapIntensity: 0.9,
      side: THREE.FrontSide,
    }),
    'cad_car_glass_mobile_v2',
    0.10,
    0.42
  );

  const trimMatteMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.08,
      envMapIntensity: 0.34,
      side: THREE.FrontSide,
    }),
    'cad_car_trim_matte_v2',
    0.34,
    0.05
  );

  const badgesAndPlateMaterial = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      map: texBundle.badgesAtlas,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.42,
      envMapIntensity: 0.78,
      side: THREE.FrontSide,
    }),
    'cad_car_badges_v2',
    0.42,
    0.18
  );

  const frontLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.frontOpticsMap,
    emissiveMap: texBundle.frontOpticsMap,
    color: 0xffffff,
    emissive: 0xfff0d4,
    emissiveIntensity: 2.2,
    roughness: 0.14,
    metalness: 0.18,
    envMapIntensity: 0.85,
    side: THREE.FrontSide,
  });

  const rearLightMat = new THREE.MeshStandardMaterial({
    map: texBundle.rearOpticsMap,
    emissiveMap: texBundle.rearOpticsEmissiveMap,
    color: 0xffffff,
    emissive: 0xff2233,
    emissiveIntensity: 2.2,
    roughness: 0.14,
    metalness: 0.12,
    envMapIntensity: 0.75,
    side: THREE.FrontSide,
  });

  // Referência lógica de ré (compatível com estado sem adicionar draw call extra)
  const reverseLightMat = rearLightMat;

  const wheelAssemblyMat = applyCarWorldLightmapBath(
    new THREE.MeshStandardMaterial({
      map: texBundle.wheelMap,
      roughnessMap: texBundle.wheelRoughMap,
      metalnessMap: texBundle.wheelMetalMap,
      color: 0xffffff,
      roughness: 1.0, // multiplicado pelo roughnessMap [0.22..0.78] -> sempre >= 0.22 >= 0.09!
      metalness: 1.0, // multiplicado pelo metalnessMap [0.00..0.84]
      envMapIntensity: 0.90,
      side: THREE.FrontSide,
    }),
    'cad_car_wheel_orbital_v2',
    0.52,
    0.30
  );

  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c, // pinça esportiva vermelha metálica visível atrás da Orbital 14"!
    roughness: 0.30,
    metalness: 0.74,
    envMapIntensity: 0.80,
    side: THREE.FrontSide,
  });

  // ==========================================================================
  // 6A. CONSTRUÇÃO DA CARROÇARIA PINTADA (LOFT BX + RECORTES DE ARCO + DOBRA)
  // ==========================================================================
  const paintParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];
  const badgeParts: THREE.BufferGeometry[] = [];
  const frontOpticsParts: THREE.BufferGeometry[] = [];
  const rearOpticsParts: THREE.BufferGeometry[] = [];

  // 1. Gera estações longitudinais densas em torno dos 2 arcos de roda (recorte curvo de 14 segmentos por arco!)
  const stationSet = new Set<number>([
    zNose,
    zHoodFront,
    zCowl,
    zRoofFront,
    0.20,
    zRoofRear,
    zTailTop,
    zTailBelt,
  ]);
  const addArchStations = (zAxle: number) => {
    const segs = 14;
    stationSet.add(zAxle - arch.archRadiusM - 0.015);
    stationSet.add(zAxle + arch.archRadiusM + 0.015);
    for (let k = 0; k <= segs; k++) {
      const ang = (k / segs) * Math.PI;
      const zS = zAxle - Math.cos(ang) * arch.archRadiusM;
      stationSet.add(Number(zS.toFixed(5)));
    }
  };
  addArchStations(arch.zFrontAxle);
  addArchStations(arch.zRearAxle);
  const zStations = Array.from(stationSet).sort((a, b) => a - b);

  // Função de largura da carroçaria em cada estação Z (leve afunilamento frontal chinesinha & traseiro)
  const evalHalfWAtZ = (z: number): number => {
    if (z < arch.zFrontAxle - arch.archRadiusM) {
      const t = THREE.MathUtils.clamp((arch.zFrontAxle - arch.archRadiusM - z) / 0.45, 0, 1);
      return halfW * (1 - 0.032 * t * t);
    }
    if (z > arch.zRearAxle + arch.archRadiusM) {
      const t = THREE.MathUtils.clamp((z - (arch.zRearAxle + arch.archRadiusM)) / 0.35, 0, 1);
      return halfW * (1 - 0.025 * t * t);
    }
    return halfW;
  };

  // Função da altura do ombro/cintura ao longo do carro (frente baixa chinesinha -> cintura reta 54% H)
  const evalBeltYAtZ = (z: number): number => {
    if (z < zCowl) {
      const t = THREE.MathUtils.clamp((z - zNose) / (zCowl - zNose), 0, 1);
      return 0.655 + (yBelt + 0.018 - 0.655) * t;
    }
    if (z > zTailTop) {
      const t = THREE.MathUtils.clamp((z - zTailTop) / (zTailBelt - zTailTop), 0, 1);
      return yBelt + 0.018 - 0.024 * t;
    }
    return yBelt + 0.018;
  };

  // 2. Painéis laterais lofted (esquerdo & direito) com recorte real nos arcos + dobra interna + vinco lateral BX!
  for (const side of [-1, 1] as const) {
    const sideRows: Array<Array<readonly [number, number, number]>> = [];
    for (let i = 0; i < zStations.length; i++) {
      const z = zStations[i];
      const hw = evalHalfWAtZ(z);
      const yTop = evalBeltYAtZ(z);
      const yBot = evalArchCutoutY(z, arch, sillY);
      const yMidLow = Math.max(yBot + 0.012, Math.min(yTop - 0.14, 0.465));
      const yCrease = Math.max(yMidLow + 0.012, yTop - 0.075);
      // Perfil transversal com ombro chanfrado e vinco clássico VW BX!
      sideRows.push([
        [side * (hw - 0.042), yBot, z],        // dobra inferior/arco
        [side * (hw - 0.008), yBot + 0.012, z],// borda do arco/soleira
        [side * hw, yMidLow, z],               // lateral principal (abaixo do borrachão)
        [side * (hw + 0.004), yCrease, z],     // vinco de caráter BX
        [side * (hw - 0.018), yTop, z],        // borda superior da cintura
      ]);
    }
    // Winding CCW externo: side = +1 precisa flip=true para normal +X; side = -1 precisa flip=false para normal -X
    paintParts.push(buildOrientedQuadStrip(sideRows, side > 0));

    // Dobra interna (sheet-metal return flange 0.036 m para dentro) nos 2 arcos de roda!
    for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
      const lipRows: Array<Array<readonly [number, number, number]>> = [];
      const lipSegs = 14;
      for (let k = 0; k <= lipSegs; k++) {
        const ang = (k / lipSegs) * Math.PI;
        const z = zAxle - Math.cos(ang) * arch.archRadiusM;
        const y = arch.archCenterY + Math.sin(ang) * arch.archRadiusM;
        const hw = evalHalfWAtZ(z);
        lipRows.push([
          [side * (hw - 0.006), y, z],
          [side * (hw - 0.044), y, z],
        ]);
      }
      paintParts.push(buildOrientedQuadStrip(lipRows, side < 0));
    }
  }

  // 3. Capô dianteiro esculpido (~29% L, dois vincos de força clássicos VW Gol GTI)
  {
    const hoodZ = [zNose, zHoodFront, zHoodFront + 0.36, zCowl - 0.25, zCowl];
    const hoodRows: Array<Array<readonly [number, number, number]>> = [];
    for (let i = 0; i < hoodZ.length; i++) {
      const z = hoodZ[i];
      const t = (z - zNose) / (zCowl - zNose);
      const hw = evalHalfWAtZ(z) - 0.018;
      const yEdge = evalBeltYAtZ(z);
      const crown = 0.022 + 0.014 * Math.sin(t * Math.PI);
      const bulge = 0.009 * Math.sin(t * Math.PI);
      hoodRows.push([
        [-hw, yEdge, z],
        [-hw * 0.62, yEdge + crown * 0.72 + bulge, z],
        [-hw * 0.28, yEdge + crown + bulge, z],
        [0, yEdge + crown * 0.96, z],
        [hw * 0.28, yEdge + crown + bulge, z],
        [hw * 0.62, yEdge + crown * 0.72 + bulge, z],
        [hw, yEdge, z],
      ]);
    }
    paintParts.push(buildOrientedQuadStrip(hoodRows, false));
  }

  // 4. Painel frontal abaixo do capô (borda chinesinha entre faróis/grade) & tampa traseira (entre lanternas)
  {
    const hwNose = evalHalfWAtZ(zNose) - 0.018;
    // Pequena travessa pintada acima da grade/faróis
    paintParts.push(makeBoxBounds(-hwNose, hwNose, 0.635, 0.665, zNose - 0.006, zHoodFront + 0.01));
    // Painel traseiro pintado da tampa do porta-malas (entre farolins e abaixo do vidro traseiro)
    const hwTail = evalHalfWAtZ(zTailBelt) - 0.018;
    paintParts.push(
      makeTrapezoidBlock(
        zTailTop - 0.02,
        zTailBelt,
        0.445,
        yBelt + 0.022,
        hwTail,
        hwTail,
        0.445,
        yBelt - 0.002,
        hwTail,
        hwTail
      )
    );
    // Saia traseira pintada abaixo do para-choque (entre para-choque e vão livre)
    paintParts.push(makeBoxBounds(-hwTail * 0.96, hwTail * 0.96, sillY, 0.285, zTailBelt - 0.14, zTailBelt - 0.02));
  }

  // 5. Teto largo & reto BX (W_roof / W === 0.850!) + colunas A (50°), B e C (espessa 58°)
  {
    const roofZ = [zRoofFront, zRoofFront + 0.35, 0.45, zRoofRear - 0.25, zRoofRear];
    const roofRows: Array<Array<readonly [number, number, number]>> = [];
    for (let i = 0; i < roofZ.length; i++) {
      const z = roofZ[i];
      const t = (z - zRoofFront) / (zRoofRear - zRoofFront);
      const ySide = yRoof - 0.014 - 0.006 * (1 - Math.sin(t * Math.PI));
      const yMid = yRoof - 0.004 * Math.pow(t - 0.45, 2);
      roofRows.push([
        [-halfWRoof, ySide, z],
        [-halfWRoof * 0.55, yMid - 0.003, z],
        [0, yMid, z],
        [halfWRoof * 0.55, yMid - 0.003, z],
        [halfWRoof, ySide, z],
      ]);
    }
    paintParts.push(buildOrientedQuadStrip(roofRows, false));

    // Cabeceiras frontal e traseira do teto + colunas A (50°), B e C (espessa) em ambos os lados
    const addSlantedPillar = (
      side: -1 | 1,
      zBot: number,
      zTop: number,
      yBot: number,
      yTop: number,
      xBotOuter: number,
      xTopOuter: number,
      zWidthBot: number,
      zWidthTop: number,
      target: THREE.BufferGeometry[]
    ) => {
      const thickX = 0.055;
      const xB0 = side > 0 ? xBotOuter - thickX : -xBotOuter;
      const xB1 = side > 0 ? xBotOuter : -(xBotOuter - thickX);
      const xT0 = side > 0 ? xTopOuter - thickX : -xTopOuter;
      const xT1 = side > 0 ? xTopOuter : -(xTopOuter - thickX);
      // Outer side face
      target.push(
        buildOrientedQuadStrip(
          [
            [
              [side > 0 ? xB1 : xB0, yBot, zBot - zWidthBot * 0.5],
              [side > 0 ? xB1 : xB0, yBot, zBot + zWidthBot * 0.5],
            ],
            [
              [side > 0 ? xT1 : xT0, yTop, zTop - zWidthTop * 0.5],
              [side > 0 ? xT1 : xT0, yTop, zTop + zWidthTop * 0.5],
            ],
          ],
          side < 0
        )
      );
      // Front face of pillar
      target.push(
        buildOrientedQuadStrip(
          [
            [
              [xB0, yBot, zBot - zWidthBot * 0.5],
              [xB1, yBot, zBot - zWidthBot * 0.5],
            ],
            [
              [xT0, yTop, zTop - zWidthTop * 0.5],
              [xT1, yTop, zTop - zWidthTop * 0.5],
            ],
          ],
          false
        )
      );
      // Rear face of pillar
      target.push(
        buildOrientedQuadStrip(
          [
            [
              [xB0, yBot, zBot + zWidthBot * 0.5],
              [xB1, yBot, zBot + zWidthBot * 0.5],
            ],
            [
              [xT0, yTop, zTop + zWidthTop * 0.5],
              [xT1, yTop, zTop + zWidthTop * 0.5],
            ],
          ],
          true
        )
      );
    };

    for (const side of [-1, 1] as const) {
      // Coluna A pintada (~50°)
      addSlantedPillar(side, zCowl + 0.04, zRoofFront + 0.03, yBelt + 0.01, yRoof - 0.014, halfW - 0.022, halfWRoof, 0.072, 0.068, paintParts);
      // Coluna C espessa característica do VW Gol Quadrado (~58°)
      addSlantedPillar(side, zTailTop - 0.14, zRoofRear - 0.12, yBelt + 0.01, yRoof - 0.014, halfW - 0.022, halfWRoof, 0.28, 0.25, paintParts);
      // Longarina lateral do teto (calha de chuva BX)
      paintParts.push(
        makeBoxBounds(
          side > 0 ? halfWRoof - 0.042 : -halfWRoof,
          side > 0 ? halfWRoof : -(halfWRoof - 0.042),
          yRoof - 0.048,
          yRoof - 0.012,
          zRoofFront,
          zRoofRear
        )
      );
      // Coluna B em preto fosco (estilo GTI original)
      const bPillarList: THREE.BufferGeometry[] = [];
      addSlantedPillar(side, 0.34, 0.42, yBelt + 0.01, yRoof - 0.02, halfW - 0.026, halfWRoof - 0.006, 0.086, 0.080, bPillarList);
      for (const g of bPillarList) trimParts.push(paintGeometryColor(g, 0x171a20));
    }

    // 6. Espelhos retrovisores quadrados pintados na cor da carroçaria (atingindo Wm = 1.795 m!)
    const halfWm = spec.Wm * 0.5; // 0.8975 m
    for (const side of [-1, 1] as const) {
      const mx0 = side > 0 ? halfW - 0.025 : -halfWm;
      const mx1 = side > 0 ? halfWm : -(halfW - 0.025);
      // Haste preta do retrovisor
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? halfW - 0.04 : -(halfW + 0.01),
            side > 0 ? halfW + 0.01 : -(halfW - 0.04),
            yBelt + 0.01,
            yBelt + 0.065,
            zCowl + 0.16,
            zCowl + 0.25
          ),
          0x191d24
        )
      );
      // Capa quadrada pintada do retrovisor GTI
      paintParts.push(makeBoxBounds(mx0, mx1, yBelt + 0.028, yBelt + 0.118, zCowl + 0.15, zCowl + 0.24));
    }
  }

  // ==========================================================================
  // 6B. VIDROS ESCUROS REFLEXIVOS MOBILE (transmission: 0, roughness: 0.11)
  // ==========================================================================
  {
    const xGlassBot = halfW - 0.036;
    const xGlassTop = halfWRoof - 0.026;
    const yGlassBot = yBelt + 0.018;
    const yGlassTop = yRoof - 0.032;

    // Para-brisa dianteiro (~50° rake)
    glassParts.push(
      buildOrientedQuadStrip(
        [
          [
            [-xGlassBot + 0.02, yGlassBot, zCowl + 0.02],
            [0, yGlassBot + 0.012, zCowl + 0.005],
            [xGlassBot - 0.02, yGlassBot, zCowl + 0.02],
          ],
          [
            [-xGlassTop + 0.02, yGlassTop, zRoofFront + 0.01],
            [0, yGlassTop + 0.008, zRoofFront - 0.005],
            [xGlassTop - 0.02, yGlassTop, zRoofFront + 0.01],
          ],
        ],
        false
      )
    );

    // Vidro traseiro hatch (~58° rake)
    glassParts.push(
      buildOrientedQuadStrip(
        [
          [
            [-xGlassTop + 0.04, yGlassTop, zRoofRear - 0.01],
            [0, yGlassTop + 0.006, zRoofRear + 0.004],
            [xGlassTop - 0.04, yGlassTop, zRoofRear - 0.01],
          ],
          [
            [-xGlassBot + 0.05, yGlassBot + 0.015, zTailTop - 0.01],
            [0, yGlassBot + 0.022, zTailTop + 0.005],
            [xGlassBot - 0.05, yGlassBot + 0.015, zTailTop - 0.01],
          ],
        ],
        false
      )
    );

    // Vidros laterais (porta + vigia lateral traseiro) em ambos os lados
    for (const side of [-1, 1] as const) {
      glassParts.push(
        buildOrientedQuadStrip(
          [
            [
              [side * xGlassBot, yGlassBot, zCowl + 0.06],
              [side * xGlassBot, yGlassBot, 0.34],
              [side * xGlassBot, yGlassBot, zTailTop - 0.24],
            ],
            [
              [side * xGlassTop, yGlassTop, zRoofFront + 0.05],
              [side * xGlassTop, yGlassTop, 0.42],
              [side * xGlassTop, yGlassTop, zRoofRear - 0.20],
            ],
          ],
          side < 0
        )
      );
    }

    // Cabine interna escura (com faces dianteira e traseira inclinadas acompanhando exatamente o para-brisa 50° e vigia 58°,
    // recuada 0.06 m para dentro dos vidros — ZERO protrusão através do vidro!)
    const cabXBot = halfW - 0.085;
    const cabXTop = halfWRoof - 0.068;
    const cabYBot = yBelt - 0.05;
    const cabYTop = yRoof - 0.068;
    const cabZFrontBot = zCowl + 0.12;
    const cabZFrontTop = zRoofFront + 0.09;
    const cabZRearTop = zRoofRear - 0.09;
    const cabZRearBot = zTailTop - 0.12;
    const cabParts: THREE.BufferGeometry[] = [
      // Topo interno
      buildOrientedQuadStrip(
        [
          [[-cabXTop, cabYTop, cabZFrontTop], [cabXTop, cabYTop, cabZFrontTop]],
          [[-cabXTop, cabYTop, cabZRearTop], [cabXTop, cabYTop, cabZRearTop]],
        ],
        false
      ),
      // Frente interna inclinada (paralela e atrás do para-brisa!)
      buildOrientedQuadStrip(
        [
          [[-cabXBot, cabYBot, cabZFrontBot], [cabXBot, cabYBot, cabZFrontBot]],
          [[-cabXTop, cabYTop, cabZFrontTop], [cabXTop, cabYTop, cabZFrontTop]],
        ],
        false
      ),
      // Traseira interna inclinada (paralela e à frente do vidro traseiro!)
      buildOrientedQuadStrip(
        [
          [[-cabXTop, cabYTop, cabZRearTop], [cabXTop, cabYTop, cabZRearTop]],
          [[-cabXBot, cabYBot, cabZRearBot], [cabXBot, cabYBot, cabZRearBot]],
        ],
        false
      ),
      // Laterais internas (esquerda e direita)
      buildOrientedQuadStrip(
        [
          [[-cabXBot, cabYBot, cabZFrontBot], [-cabXBot, cabYBot, cabZRearBot]],
          [[-cabXTop, cabYTop, cabZFrontTop], [-cabXTop, cabYTop, cabZRearTop]],
        ],
        true
      ),
      buildOrientedQuadStrip(
        [
          [[cabXBot, cabYBot, cabZFrontBot], [cabXBot, cabYBot, cabZRearBot]],
          [[cabXTop, cabYTop, cabZFrontTop], [cabXTop, cabYTop, cabZRearTop]],
        ],
        false
      ),
    ];
    for (const cp of cabParts) trimParts.push(paintGeometryColor(cp, 0x0b0e14));

    // Cabeceira pintada superior do para-brisa e da tampa traseira (emoldura o topo dos vidros!)
    paintParts.push(
      makeBoxBounds(-(halfWRoof - 0.015), halfWRoof - 0.015, yRoof - 0.044, yRoof - 0.010, zRoofFront - 0.008, zRoofFront + 0.055),
      makeBoxBounds(-(halfWRoof - 0.015), halfWRoof - 0.015, yRoof - 0.044, yRoof - 0.010, zRoofRear - 0.055, zRoofRear + 0.008)
    );
  }

  // ==========================================================================
  // 6C. PLÁSTICOS, PARA-CHOQUES, BORRACHÕES GTI, FILETE VERMELHO, CAIXAS DE RODA,
  //     GRADE CHINESINHA, AEROFÓLIO TRASEIRO & LIMPADORES
  // ==========================================================================
  {
    const xBumper = halfW + 0.016;

    // 1. Para-choque dianteiro envolvente cinza-grafite + spoiler inferior + filete vermelho GTI contínuo
    const zFrontBump0 = zFront; // -1.9245 m (extremo frontal exato!)
    const zFrontBump1 = arch.zFrontAxle - arch.archRadiusM - 0.016; // para estritamente antes do arco!
    trimParts.push(paintGeometryColor(makeBoxBounds(-xBumper, xBumper, 0.285, 0.465, zFrontBump0, zNose + 0.06), claddingHex));
    // Abas laterais do para-choque dianteiro até a frente do arco de roda
    for (const side of [-1, 1] as const) {
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? halfW - 0.035 : -xBumper,
            side > 0 ? xBumper : -(halfW - 0.035),
            0.285,
            0.465,
            zFrontBump0 + 0.03,
            zFrontBump1
          ),
          claddingHex
        )
      );
    }
    // Spoiler dianteiro inferior (queixo GTI com tomada de ar central escura)
    trimParts.push(paintGeometryColor(makeBoxBounds(-halfW + 0.02, halfW - 0.02, spec.GC + 0.015, 0.29, zFrontBump0 + 0.035, zNose + 0.14), 0x1e2228));
    // Filete vermelho GTI contínuo no para-choque dianteiro (frente + cantos)
    trimParts.push(paintGeometryColor(makeBoxBounds(-(xBumper + 0.004), xBumper + 0.004, 0.428, 0.448, zFrontBump0 - 0.003, zNose + 0.04), accentHex));
    for (const side of [-1, 1] as const) {
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? xBumper - 0.012 : -(xBumper + 0.004),
            side > 0 ? xBumper + 0.004 : -(xBumper - 0.012),
            0.428,
            0.448,
            zFrontBump0 + 0.02,
            zFrontBump1
          ),
          accentHex
        )
      );
    }

    // 2. Grade frontal preta horizontal "chinesinha" (entre os faróis dianteiros)
    const grilleHalfW = 0.36;
    trimParts.push(paintGeometryColor(makeBoxBounds(-grilleHalfW, grilleHalfW, 0.475, 0.632, zNose - 0.004, zNose + 0.045), 0x13161b));
    for (let s = 0; s < 4; s++) {
      const sy = 0.495 + s * 0.036;
      trimParts.push(paintGeometryColor(makeBoxBounds(-grilleHalfW, grilleHalfW, sy, sy + 0.012, zNose - 0.012, zNose + 0.006), 0x262b33));
    }

    // 3. Apliques laterais largos GTI ("borrachões" + molduras dos 4 arcos + filete vermelho contínuo)
    const zSideClad0 = arch.zFrontAxle + arch.archRadiusM + 0.003;
    const zSideClad1 = arch.zRearAxle - arch.archRadiusM - 0.003;
    for (const side of [-1, 1] as const) {
      // Borrachão lateral largo entre os arcos (y = 0.175..0.465)
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? halfW - 0.012 : -(halfW + 0.016),
            side > 0 ? halfW + 0.016 : -(halfW - 0.012),
            sillY,
            0.465,
            zSideClad0,
            zSideClad1
          ),
          claddingHex
        )
      );
      // Filete vermelho GTI fino no topo do borrachão lateral
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? halfW + 0.004 : -(halfW + 0.020),
            side > 0 ? halfW + 0.020 : -(halfW + 0.004),
            0.432,
            0.452,
            zSideClad0,
            zSideClad1
          ),
          accentHex
        )
      );
      // Maçaneta preta clássica VW (porta esquerda/direita)
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? halfW - 0.005 : -(halfW + 0.018),
            side > 0 ? halfW + 0.018 : -(halfW - 0.005),
            yBelt - 0.115,
            yBelt - 0.082,
            0.14,
            0.27
          ),
          0x15181e
        )
      );

      // Moldura plástica GTI ao redor de cada arco de roda (estritamente FORA de R_arch -> ZERO invasão do vão!)
      for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
        const fSegs = 14;
        const flareRows: Array<Array<readonly [number, number, number]>> = [];
        const rInner = arch.archRadiusM + 0.003;
        const rOuter = arch.archRadiusM + 0.046;
        for (let k = 0; k <= fSegs; k++) {
          const ang = (k / fSegs) * Math.PI;
          const ca = -Math.cos(ang);
          const sa = Math.sin(ang);
          flareRows.push([
            [side * (halfW + 0.016), arch.archCenterY + sa * rInner, zAxle + ca * rInner],
            [side * (halfW + 0.016), arch.archCenterY + sa * rOuter, zAxle + ca * rOuter],
          ]);
        }
        trimParts.push(paintGeometryColor(buildOrientedQuadStrip(flareRows, side > 0), claddingHex));
      }

      // 4. Caixas internas de roda foscas escuras (#0b0d10) fechando 100% do vão contra vazamento do asfalto!
      //    Posição estritamente fora do envelope varrido a ±28° + 35 mm compressão (x = ±xWellInner, r = archRadiusM + 0.004)
      for (const zAxle of [arch.zFrontAxle, arch.zRearAxle]) {
        const tubSegs = 14;
        const rTub = arch.archRadiusM + 0.004;
        const xIn = side * arch.xWellInner;
        const xOut = side * (halfW - 0.036);
        const tubRows: Array<Array<readonly [number, number, number]>> = [];
        for (let k = 0; k <= tubSegs; k++) {
          const ang = (k / tubSegs) * Math.PI;
          const z = zAxle - Math.cos(ang) * rTub;
          const y = arch.archCenterY + Math.sin(ang) * rTub;
          tubRows.push([
            [xOut, y, z],
            [xIn, y, z],
          ]);
        }
        // Normal aponta para dentro da caixa (visível olhando de fora para a roda)
        trimParts.push(paintGeometryColor(buildOrientedQuadStrip(tubRows, side < 0), 0x0b0d10));
        // Parede vertical interna do cofre de roda (em x = ±xWellInner)
        trimParts.push(
          paintGeometryColor(
            makeBoxBounds(
              side > 0 ? arch.xWellInner - 0.015 : -arch.xWellInner,
              side > 0 ? arch.xWellInner : -(arch.xWellInner - 0.015),
              sillY,
              arch.archCenterY + rTub,
              zAxle - rTub,
              zAxle + rTub
            ),
            0x0b0d10
          )
        );
      }
    }

    // 5. Assoalho estrutural (chassisCore) estritamente entre xWellInner para ZERO vazamento de luz sob o carro
    trimParts.push(
      paintGeometryColor(
        makeBoxBounds(-arch.xWellInner, arch.xWellInner, spec.GC + 0.008, spec.GC + 0.068, zNose + 0.14, zTailBelt - 0.08),
        0x0d0f13
      )
    );

    // 6. Para-choque traseiro reto cinza-grafite + filete vermelho GTI contínuo (extremo traseiro em zRear = +1.9245 m!)
    const zRearBump0 = arch.zRearAxle + arch.archRadiusM + 0.016;
    const zRearBump1 = zRear; // +1.9245 m exato!
    trimParts.push(paintGeometryColor(makeBoxBounds(-xBumper, xBumper, 0.275, 0.455, zTailBelt - 0.06, zRearBump1), claddingHex));
    for (const side of [-1, 1] as const) {
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? halfW - 0.035 : -xBumper,
            side > 0 ? xBumper : -(halfW - 0.035),
            0.275,
            0.455,
            zRearBump0,
            zRearBump1 - 0.02
          ),
          claddingHex
        )
      );
    }
    // Filete vermelho GTI contínuo no para-choque traseiro
    trimParts.push(paintGeometryColor(makeBoxBounds(-(xBumper + 0.004), xBumper + 0.004, 0.418, 0.438, zTailBelt - 0.02, zRearBump1 + 0.003), accentHex));
    for (const side of [-1, 1] as const) {
      trimParts.push(
        paintGeometryColor(
          makeBoxBounds(
            side > 0 ? xBumper - 0.012 : -(xBumper + 0.004),
            side > 0 ? xBumper + 0.004 : -(xBumper - 0.012),
            0.418,
            0.438,
            zRearBump0,
            zRearBump1 - 0.01
          ),
          accentHex
        )
      );
    }

    // 7. Aerofólio traseiro preto fosco icônico do VW Gol GTI (abraçando a base do vidro traseiro!)
    if (spec.antiClone.hasRearSpoiler) {
      const spHalfW = halfW - 0.055;
      // Lâmina principal horizontal
      trimParts.push(paintGeometryColor(makeBoxBounds(-spHalfW, spHalfW, yBelt + 0.042, yBelt + 0.095, zTailTop - 0.05, zTailTop + 0.075), 0x16191f));
      // Abas laterais subindo discretamente pelas bordas do vidro traseiro
      for (const side of [-1, 1] as const) {
        trimParts.push(
          paintGeometryColor(
            makeBoxBounds(
              side > 0 ? spHalfW - 0.055 : -spHalfW,
              side > 0 ? spHalfW : -(spHalfW - 0.055),
              yBelt + 0.045,
              yBelt + 0.24,
              zTailTop - 0.16,
              zTailTop + 0.03
            ),
            0x16191f
          )
        );
      }
    }

    // 8. Limpadores de para-brisa discretos (frente) + limpador traseiro
    trimParts.push(
      paintGeometryColor(makeBoxBounds(-0.46, -0.04, yBelt + 0.042, yBelt + 0.056, zCowl + 0.01, zCowl + 0.028), 0x12151a),
      paintGeometryColor(makeBoxBounds(0.06, 0.48, yBelt + 0.042, yBelt + 0.056, zCowl + 0.01, zCowl + 0.028), 0x12151a),
      paintGeometryColor(makeBoxBounds(-0.22, 0.14, yBelt + 0.095, yBelt + 0.110, zTailTop - 0.03, zTailTop - 0.01), 0x12151a)
    );

    // 9. Moldura preta das lanternas traseiras (faixa de contraste ao redor das ópticas fumê)
    trimParts.push(
      paintGeometryColor(makeBoxBounds(-0.755, -0.325, 0.505, 0.688, zTailBelt - 0.012, zTailBelt + 0.008), 0x111419),
      paintGeometryColor(makeBoxBounds(0.325, 0.755, 0.505, 0.688, zTailBelt - 0.012, zTailBelt + 0.008), 0x111419)
    );
  }

  // ==========================================================================
  // 6D. MATRÍCULA BRASILEIRA CENTRALIZADA ENTRE OS FAROLINS (GTI-1993),
  //     EMBLEMA VW CIRCULAR, BADGE GTI & PONTEIRA DE ESCAPE À ESQUERDA
  // ==========================================================================
  {
    // 1. Placa brasileira traseira centralizada DIRETAMENTE na tampa entre os farolins (x ∈ [-0.21, +0.21], y ∈ [0.53, 0.66])
    const platePlane = new THREE.PlaneGeometry(0.41, 0.135);
    platePlane.translate(0, 0.595, zTailBelt + 0.010);
    badgeParts.push(setGeometryUvRect(platePlane, 0.0, 0.50, 0.718, 1.0));

    // Placa dianteira centralizada no para-choque dianteiro
    const frontPlate = new THREE.PlaneGeometry(0.38, 0.125);
    frontPlate.rotateY(Math.PI);
    frontPlate.translate(0, 0.355, zFront - 0.005);
    badgeParts.push(setGeometryUvRect(frontPlate, 0.0, 0.50, 0.718, 1.0));

    // 2. Emblema circular VW central na grade chinesinha dianteira
    const vwFront = new THREE.PlaneGeometry(0.115, 0.115);
    vwFront.rotateY(Math.PI);
    vwFront.translate(0, 0.555, zNose - 0.015);
    badgeParts.push(setGeometryUvRect(vwFront, 0.725, 0.52, 0.995, 0.98));

    // 3. Emblema vermelho/cromado "GTI" na grade dianteira e na tampa traseira
    const gtiFront = new THREE.PlaneGeometry(0.11, 0.048);
    gtiFront.rotateY(Math.PI);
    gtiFront.translate(0.22, 0.528, zNose - 0.015);
    badgeParts.push(setGeometryUvRect(gtiFront, 0.02, 0.02, 0.48, 0.48));

    const gtiRear = new THREE.PlaneGeometry(0.13, 0.052);
    gtiRear.translate(0.56, 0.708, zTailBelt + 0.006);
    badgeParts.push(setGeometryUvRect(gtiRear, 0.02, 0.02, 0.48, 0.48));

    // 4. Ponteira de escape cromada discreta à esquerda (x = -0.46 m, y = 0.215 m)
    const pipe = new THREE.CylinderGeometry(0.032, 0.034, 0.22, 12);
    pipe.rotateX(Math.PI * 0.5);
    pipe.translate(-0.46, 0.215, zRear - 0.07);
    badgeParts.push(setGeometryUvRect(pipe, 0.54, 0.06, 0.96, 0.44));
  }

  // ==========================================================================
  // 6E. ÓPTICA DIANTEIRA ("CHINESINHA" + MILHAS + PISCAS DE CANTO + NEBLINA)
  // ==========================================================================
  {
    for (const side of [-1, 1] as const) {
      // Farol principal retangular estreito "chinesinha" + farol de milha integrado na altura da grade
      const mainX0 = side > 0 ? 0.365 : -0.665;
      const mainX1 = side > 0 ? 0.665 : -0.365;
      const headBox = makeBoxBounds(mainX0, mainX1, 0.488, 0.624, zNose - 0.012, zNose + 0.032);
      frontOpticsParts.push(setGeometryUvRect(headBox, 0.02, 0.04, 0.53, 0.96));

      // Pisca de canto âmbar/cristal (envolve o canto do para-lama dianteiro!)
      const turnX0 = side > 0 ? 0.668 : -(halfW - 0.012);
      const turnX1 = side > 0 ? halfW - 0.012 : -0.668;
      const turnBox = makeBoxBounds(turnX0, turnX1, 0.492, 0.620, zNose - 0.006, zNose + 0.088);
      frontOpticsParts.push(setGeometryUvRect(turnBox, 0.56, 0.04, 0.78, 0.96));

      // Farol de neblina retangular embutido no spoiler dianteiro inferior
      const fogX0 = side > 0 ? 0.42 : -0.58;
      const fogX1 = side > 0 ? 0.58 : -0.42;
      const fogBox = makeBoxBounds(fogX0, fogX1, 0.210, 0.275, zFront + 0.024, zFront + 0.068);
      frontOpticsParts.push(setGeometryUvRect(fogBox, 0.81, 0.06, 0.98, 0.94));
    }
  }

  // ==========================================================================
  // 6F. ÓPTICA TRASEIRA (FAROLINS HORIZONTAIS FUMÊ DO GOL GTI 1993)
  // ==========================================================================
  {
    // Faixa superior fumê (ré/seta) + base rubi iluminada (acende forte ao travar!)
    for (const side of [-1, 1] as const) {
      const lampPlane = new THREE.PlaneGeometry(0.41, 0.165);
      lampPlane.translate(side * 0.54, 0.596, zTailBelt + 0.011);
      // Espelha horizontalmente o lado esquerdo para que o âmbar fique sempre no canto externo!
      if (side < 0) {
        const uv = lampPlane.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
      }
      rearOpticsParts.push(ensureIndexedUint16(lampPlane));
    }
  }

  // ==========================================================================
  // 7. MONTAGEM DOS 6 MESHES DA CARROÇARIA + ATRIBUTOS DAMAGE-READY (7 ZONAS)
  // ==========================================================================
  const bodyGroup = new THREE.Group();
  bodyGroup.name = `cadBody_${spec.id}`;

  const restPositionsByMesh = new Map<string, Float32Array>();
  const zoneVertexCounts: Record<CarDamageZoneName, number> = {
    chassisCore: 0,
    frontBumper: 0,
    rearBumper: 0,
    hood: 0,
    roof: 0,
    leftSide: 0,
    rightSide: 0,
  };
  let archLockedVertexCount = 0;

  const paintGeom = mergeGeometriesUint16(paintParts, false);
  archLockedVertexCount += attachDamageZoneAttributes(
    paintGeom,
    spec,
    arch,
    'cad_paintBody',
    restPositionsByMesh,
    zoneVertexCounts
  );
  const paintMesh = new THREE.Mesh(paintGeom, paintMaterial);
  paintMesh.name = 'cad_paintBody';

  const glassGeom = mergeGeometriesUint16(glassParts, false);
  const glassMesh = new THREE.Mesh(glassGeom, glassMaterial);
  glassMesh.name = 'cad_glass';

  const trimGeom = mergeGeometriesUint16(trimParts, true);
  archLockedVertexCount += attachDamageZoneAttributes(
    trimGeom,
    spec,
    arch,
    'cad_trimMatte',
    restPositionsByMesh,
    zoneVertexCounts
  );
  const trimMesh = new THREE.Mesh(trimGeom, trimMatteMaterial);
  trimMesh.name = 'cad_trimMatte';

  const badgesGeom = mergeGeometriesUint16(badgeParts, false);
  const badgesMesh = new THREE.Mesh(badgesGeom, badgesAndPlateMaterial);
  badgesMesh.name = 'cad_badgesAndPlate';

  const frontOpticsGeom = mergeGeometriesUint16(frontOpticsParts, false);
  const frontOpticsMesh = new THREE.Mesh(frontOpticsGeom, frontLightMat);
  frontOpticsMesh.name = 'cad_frontOptics';

  const rearOpticsGeom = mergeGeometriesUint16(rearOpticsParts, false);
  const rearOpticsMesh = new THREE.Mesh(rearOpticsGeom, rearLightMat);
  rearOpticsMesh.name = 'cad_rearOptics';

  bodyGroup.add(paintMesh, glassMesh, trimMesh, badgesMesh, frontOpticsMesh, rearOpticsMesh);

  // ==========================================================================
  // 8. CONJUNTO PNEU-PRIMEIRO DAS 4 RODAS + 2 PINÇAS DIANTEIRAS FIXAS
  // ==========================================================================
  const wheelsGroup = new THREE.Group();
  wheelsGroup.name = `cadWheels_${spec.id}`;

  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinPivots: THREE.Group[] = [];
  const frontCalipers: THREE.Mesh[] = [];
  const wheelFootprints: CadWheelFootprintSpec[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [
    paintGeom,
    glassGeom,
    trimGeom,
    badgesGeom,
    frontOpticsGeom,
    rearOpticsGeom,
  ];

  // Geometrias compartilhadas por lado/eixo (4 rodas = 4 draw calls, 2 pinças fixas = 2 draw calls)
  const wheelFrontLeftGeo = buildOrbitalWheelAssemblyGeom(spec, -1, true);
  const wheelFrontRightGeo = buildOrbitalWheelAssemblyGeom(spec, 1, true);
  const wheelRearLeftGeo = buildOrbitalWheelAssemblyGeom(spec, -1, false);
  const wheelRearRightGeo = buildOrbitalWheelAssemblyGeom(spec, 1, false);
  const caliperLeftGeo = buildFixedBrakeCaliperGeom(spec, -1);
  const caliperRightGeo = buildFixedBrakeCaliperGeom(spec, 1);
  disposableGeos.push(
    wheelFrontLeftGeo,
    wheelFrontRightGeo,
    wheelRearLeftGeo,
    wheelRearRightGeo,
    caliperLeftGeo,
    caliperRightGeo
  );

  const wheelDefs: ReadonlyArray<{
    name: string;
    x: number;
    z: number;
    isFront: boolean;
    side: -1 | 1;
    wheelGeo: THREE.BufferGeometry;
    caliperGeo: THREE.BufferGeometry | null;
  }> = [
    {
      name: 'FL',
      x: -spec.TrF * 0.5,
      z: arch.zFrontAxle,
      isFront: true,
      side: -1,
      wheelGeo: wheelFrontLeftGeo,
      caliperGeo: caliperLeftGeo,
    },
    {
      name: 'FR',
      x: spec.TrF * 0.5,
      z: arch.zFrontAxle,
      isFront: true,
      side: 1,
      wheelGeo: wheelFrontRightGeo,
      caliperGeo: caliperRightGeo,
    },
    {
      name: 'RL',
      x: -spec.TrR * 0.5,
      z: arch.zRearAxle,
      isFront: false,
      side: -1,
      wheelGeo: wheelRearLeftGeo,
      caliperGeo: null,
    },
    {
      name: 'RR',
      x: spec.TrR * 0.5,
      z: arch.zRearAxle,
      isFront: false,
      side: 1,
      wheelGeo: wheelRearRightGeo,
      caliperGeo: null,
    },
  ];

  for (let i = 0; i < wheelDefs.length; i++) {
    const wd = wheelDefs[i];
    const hubGroup = new THREE.Group();
    hubGroup.name = `cadWheelHub_${wd.name}`;
    hubGroup.position.set(wd.x, spec.yHub, wd.z);

    const spinPivot = new THREE.Group();
    spinPivot.name = `cadWheelSpin_${wd.name}`;
    const wheelMesh = new THREE.Mesh(wd.wheelGeo, wheelAssemblyMat);
    wheelMesh.name = `cadWheelMesh_${wd.name}`;
    spinPivot.add(wheelMesh);

    if (wd.isFront) {
      const steerPivot = new THREE.Group();
      steerPivot.name = `cadWheelSteer_${wd.name}`;
      if (wd.caliperGeo) {
        const caliperMesh = new THREE.Mesh(wd.caliperGeo, caliperMat);
        caliperMesh.name = `cadBrakeCaliper_${wd.name}`;
        // Pinça presa ao steerPivot (FORA do spinPivot): esterça em ±28°, NUNCA gira!
        steerPivot.add(caliperMesh);
        frontCalipers.push(caliperMesh);
      }
      steerPivot.add(spinPivot);
      hubGroup.add(steerPivot);
      frontSteerPivots.push(steerPivot);
    } else {
      hubGroup.add(spinPivot);
    }

    wheelSpinPivots.push(spinPivot);
    wheelsGroup.add(hubGroup);
    wheelFootprints.push({
      x: wd.x,
      z: wd.z,
      width: spec.Wt,
      radius: spec.Rw,
    });
  }

  // Contagem exata de draw calls e triângulos do carro completo
  let drawCallCount = 0;
  let totalTriangles = 0;
  const countSubtree = (root: THREE.Object3D) => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        drawCallCount++;
        const g = obj.geometry;
        totalTriangles += g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
      }
    });
  };
  countSubtree(bodyGroup);
  countSubtree(wheelsGroup);

  const disposableMats: THREE.Material[] = [
    paintMaterial,
    glassMaterial,
    trimMatteMaterial,
    badgesAndPlateMaterial,
    frontLightMat,
    rearLightMat,
    wheelAssemblyMat,
    caliperMat,
  ];

  const damageRig: CadDamageRig = {
    zones: ['chassisCore', 'frontBumper', 'rearBumper', 'hood', 'roof', 'leftSide', 'rightSide'],
    restPositionsByMesh,
    zoneVertexCounts,
    archLockedVertexCount,
  };

  const metrics: CadCarBuildMetrics = {
    roofWidthRatio: (halfWRoof * 2) / W,
    archRadiusM: arch.archRadiusM,
    archCenterYM: arch.archCenterY,
    frontAxleZ: arch.zFrontAxle,
    rearAxleZ: arch.zRearAxle,
    drawCallCount,
    totalTriangles: Math.round(totalTriangles),
  };

  const taillightAnchors: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.54, 0.57, zTailBelt + 0.04),
    new THREE.Vector3(0.54, 0.57, zTailBelt + 0.04),
  ];

  const exhaustAnchors: THREE.Vector3[] = [
    new THREE.Vector3(-0.46, 0.215, zRear + 0.02),
  ];

  let reverseWasActive = false;

  return {
    spec,
    bodyGroup,
    wheelsGroup,
    frontSteerPivots,
    wheelSpinPivots,
    frontCalipers,
    wheelRadius: spec.Rw,
    rearHalfTrack: spec.TrR * 0.5,
    rearAxleZ: arch.zRearAxle,
    wheelFootprints: [
      wheelFootprints[0],
      wheelFootprints[1],
      wheelFootprints[2],
      wheelFootprints[3],
    ],
    bounds: {
      width: W,
      height: H,
      length: L,
      minZ: zFront,
      maxZ: zRear,
    },
    frontLightMat,
    rearLightMat,
    reverseLightMat,
    taillightEmissiveMats: [rearLightMat],
    taillightMats: [],
    taillightAnchors,
    exhaustAnchors,
    paintMaterial,
    damageRig,
    metrics,
    setReverseLightActive(active: boolean) {
      if (active === reverseWasActive) return;
      reverseWasActive = active;
      rearLightMat.emissive.setHex(active ? 0xffe4d6 : 0xff2233);
    },
    dispose() {
      // Regra obrigatória: remover da cena antes de chamar .dispose()!
      if (bodyGroup.parent) bodyGroup.parent.remove(bodyGroup);
      if (wheelsGroup.parent) wheelsGroup.parent.remove(wheelsGroup);
      bodyGroup.clear();
      wheelsGroup.clear();
      for (let i = 0; i < disposableGeos.length; i++) {
        disposableGeos[i].dispose();
      }
      for (let i = 0; i < disposableMats.length; i++) {
        disposableMats[i].dispose();
      }
      texBundle.dispose();
    },
  };
}
