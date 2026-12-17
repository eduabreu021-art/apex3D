import * as THREE from 'three';
import {
  RIO_LAP_LENGTH_METERS,
  RioSectorSample,
  sampleRioSectorInto,
  wrapRioLapMeters,
} from './rioCircuit';

export interface RioScenerySpineInput {
  spineCount: number;
  spineStepZ: number;
  spineZ: Float32Array;
  spineX: Float32Array;
  spineY: Float32Array;
  spineHalfW: Float32Array;
  spineHeading: Float32Array;
  distanceMeters: number;
  playerElevationY: number;
  cameraX: number;
  cameraY: number;
  cameraZ: number;
  elapsedSec: number;
}

const PALM_POOL_SIZE = 68;
const ZONA_SUL_BLDG_POOL = 48;
const FOREST_TREE_POOL = 148;
const LAMP_POST_POOL = 30;
const BARRA_BLDG_POOL = 38;

const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// ============================================================================
// PROCEDURAL SRGB TEXTURES (COPACABANA WAVES, STONE RAIL, BIKE LANE, FACADES)
// ============================================================================

function createCopacabanaWaveTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, 256, 256);

    // Classic Copacabana black & white wave bands (pedra portuguesa)
    ctx.fillStyle = '#0f172a';
    const bands = 4;
    const bandH = 256 / bands;
    for (let b = 0; b < bands; b++) {
      const yCenter = b * bandH + bandH * 0.5;
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 4) {
        const y = yCenter + Math.sin((x / 256) * Math.PI * 2) * (bandH * 0.24) - bandH * 0.21;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let x = 256; x >= 0; x -= 4) {
        const y = yCenter + Math.sin((x / 256) * Math.PI * 2) * (bandH * 0.24) + bandH * 0.21;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Subtle cobblestone grain
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    for (let i = 0; i < 420; i++) {
      const gx = Math.floor(hash01(i * 3.1) * 256);
      const gy = Math.floor(hash01(i * 7.7) * 256);
      ctx.fillRect(gx, gy, 3, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createStoneGuardrailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, 256, 128);
    const rows = 4;
    const rowH = 128 / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * 32;
      for (let x = -32; x < 288; x += 64) {
        const shade = 92 + Math.floor(hash01(r * 19 + x * 0.37) * 28);
        ctx.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 18})`;
        ctx.fillRect(x + offset + 2, r * rowH + 2, 60, rowH - 4);
      }
    }
    // Mortar lines & moss hints at base
    ctx.fillStyle = 'rgba(20, 83, 45, 0.26)';
    ctx.fillRect(0, 96, 256, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createBarraBikeLaneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Sand outer band + red Barra bike lane (#b91c1c) + crisp white borders
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, 256, 256);

    // Side concrete/curb trim
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 14, 256);
    ctx.fillRect(190, 0, 12, 256);

    // Outer sand fringe (#fde68a)
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(202, 0, 54, 256);

    // Center dashed white bike lane line
    ctx.fillStyle = '#f8fafc';
    for (let y = 16; y < 256; y += 64) {
      ctx.fillRect(98, y, 8, 34);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCoastalBuildingTexture(modern: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = modern ? '#dbeafe' : '#f1ede4';
    ctx.fillRect(0, 0, 256, 512);

    const cols = modern ? 6 : 5;
    const rows = modern ? 16 : 12;
    const padX = 12;
    const padY = 14;
    const cellW = (256 - padX * 2) / cols;
    const cellH = (512 - padY * 2) / rows;

    for (let r = 0; r < rows; r++) {
      // Balcony slab band
      ctx.fillStyle = modern ? '#cbd5e1' : '#e2ddd2';
      ctx.fillRect(0, padY + r * cellH + cellH - 5, 256, 4);

      for (let c = 0; c < cols; c++) {
        const wx = padX + c * cellW + 4;
        const wy = padY + r * cellH + 4;
        const ww = cellW - 8;
        const wh = cellH - 11;
        const lit = hash01(r * 31 + c * 17 + (modern ? 11 : 3)) > 0.72;
        if (modern) {
          ctx.fillStyle = lit ? '#fef08a' : '#334155';
        } else {
          ctx.fillStyle = lit ? '#fde68a' : '#475569';
        }
        ctx.fillRect(wx, wy, ww, wh);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createStartFinishBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 96);

    // Checkered borders top and bottom
    for (let x = 0; x < 512; x += 16) {
      const alt = (x / 16) % 2 === 0;
      ctx.fillStyle = alt ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, 0, 16, 14);
      ctx.fillStyle = alt ? '#0f172a' : '#f8fafc';
      ctx.fillRect(x, 82, 16, 14);
    }

    // Accent bars (golden yellow + tropical green)
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(0, 14, 512, 4);
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(0, 78, 512, 4);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 34px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RIO DE JANEIRO · 7.500m', 256, 49);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// RIBBON GEOMETRY HELPER (PRE-ALLOCATED, ZERO PER-FRAME ALLOCATION)
// ============================================================================

interface DynamicRibbon {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  uvs: Float32Array;
}

function createDynamicRibbon(
  spineCount: number,
  material: THREE.Material,
  renderOrder = 0
): DynamicRibbon {
  const vertCount = spineCount * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint16Array((spineCount - 1) * 6);
  let idx = 0;
  for (let i = 0; i < spineCount - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices[idx++] = a;
    indices[idx++] = c;
    indices[idx++] = b;
    indices[idx++] = b;
    indices[idx++] = c;
    indices[idx++] = d;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = renderOrder;
  return { mesh, geometry, positions, uvs };
}

// ============================================================================
// CUSTOM GEOMETRIES FOR COCONUT PALMS, TROPICAL TREES & RIO LANDMARKS
// ============================================================================

function createPalmTrunkGeometry(): THREE.BufferGeometry {
  // Gently curved slender coconut palm trunk
  const geom = new THREE.CylinderGeometry(0.16, 0.28, 7.6, 7, 6);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 3.8; // shift base to y = 0
    const t = y / 7.6;
    const bend = Math.sin(t * Math.PI * 0.62) * 0.85;
    pos.setX(i, pos.getX(i) + bend);
    pos.setY(i, y);
  }
  geom.computeVertexNormals();
  return geom;
}

function createPalmFrondsGeometry(): THREE.BufferGeometry {
  // Star-burst tropical palm crown built from 6 arching frond blades merged cleanly
  const bladeCount = 6;
  const positions: number[] = [];
  const indices: number[] = [];
  let vBase = 0;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const perpX = -sinA;
    const perpZ = cosA;

    const segs = 4;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const dist = t * 3.15;
      const droop = 0.65 * Math.sin(t * Math.PI * 0.7) - t * t * 1.15;
      const halfW = (1 - Math.abs(t - 0.35)) * 0.58 * (1 - t * 0.65);

      const cx = 0.78 + cosA * dist;
      const cy = 7.45 + droop;
      const cz = sinA * dist;

      positions.push(cx - perpX * halfW, cy, cz - perpZ * halfW);
      positions.push(cx + perpX * halfW, cy, cz + perpZ * halfW);
    }

    for (let s = 0; s < segs; s++) {
      const a = vBase + s * 2;
      const bIdx = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, bIdx, bIdx, c, d);
    }
    vBase += (segs + 1) * 2;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function createMorroDoisIrmaosGroup(): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
    fog: true,
  });

  // Main taller peak (Irmão Maior)
  const peakA = new THREE.ConeGeometry(42, 74, 7);
  peakA.scale(1.15, 1.0, 0.72);
  const meshA = new THREE.Mesh(peakA, mat);
  meshA.position.set(0, 32, 0);
  group.add(meshA);

  // Twin peak (Irmão Menor)
  const peakB = new THREE.ConeGeometry(34, 62, 7);
  peakB.scale(1.05, 1.0, 0.72);
  const meshB = new THREE.Mesh(peakB, mat);
  meshB.position.set(38, 27, 8);
  group.add(meshB);

  // Connecting coastal ridge saddle
  const ridge = new THREE.CylinderGeometry(18, 52, 26, 7);
  ridge.scale(1.9, 1.0, 0.75);
  const meshRidge = new THREE.Mesh(ridge, mat);
  meshRidge.position.set(16, 10, 4);
  group.add(meshRidge);

  return group;
}

function createPaoDeAcucarGroup(): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x3f4c5e,
    roughness: 0.88,
    metalness: 0.05,
    flatShading: true,
    fog: true,
  });

  // Iconic rounded granite monolith (Pão de Açúcar)
  const sugarloaf = new THREE.SphereGeometry(28, 9, 7);
  sugarloaf.scale(0.85, 2.35, 0.78);
  const meshMain = new THREE.Mesh(sugarloaf, mat);
  meshMain.position.set(0, 36, 0);
  group.add(meshMain);

  // Neighboring Morro da Urca
  const urca = new THREE.ConeGeometry(28, 42, 7);
  urca.scale(1.2, 0.95, 0.8);
  const meshUrca = new THREE.Mesh(urca, mat);
  meshUrca.position.set(-34, 18, 12);
  group.add(meshUrca);

  return group;
}

function createPedraDaGaveaGroup(): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2d243b,
    roughness: 0.9,
    metalness: 0.05,
    flatShading: true,
    fog: true,
  });

  // Iconic flat-topped massive granite block of Pedra da Gávea
  const crown = new THREE.CylinderGeometry(36, 52, 68, 7);
  crown.scale(1.45, 1.0, 0.88);
  const meshCrown = new THREE.Mesh(crown, mat);
  meshCrown.position.set(0, 48, 0);
  group.add(meshCrown);

  // Broad forested base skirt
  const base = new THREE.ConeGeometry(88, 56, 8);
  base.scale(1.4, 1.0, 0.95);
  const meshBase = new THREE.Mesh(base, mat);
  meshBase.position.set(6, 22, 4);
  group.add(meshBase);

  return group;
}

// ============================================================================
// MAIN MODULAR RIO DE JANEIRO 3D SCENERY CONTROLLER
// ============================================================================

export class RioScenery3D {
  public readonly root = new THREE.Group();

  private readonly spineCount: number;
  private readonly sectorScratch: RioSectorSample = {
    sectorId: 1,
    sectorName: 'ZONA SUL',
    lapMeters: 0,
    lapProgress: 0,
    w1: 1,
    w2: 0,
    w3: 0,
    roadWidthMeters: 14,
    miranteFactor: 0,
  };
  private readonly playerSectorScratch: RioSectorSample = {
    sectorId: 1,
    sectorName: 'ZONA SUL',
    lapMeters: 0,
    lapProgress: 0,
    w1: 1,
    w2: 0,
    w3: 0,
    roadWidthMeters: 14,
    miranteFactor: 0,
  };
  private readonly dummy = new THREE.Object3D();
  private readonly tempColor = new THREE.Color();

  // Procedural textures
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Dynamic ribbons
  private readonly leftPromenadeRibbon: DynamicRibbon;
  private readonly rightPromenadeRibbon: DynamicRibbon;
  private readonly barraBikeRibbon: DynamicRibbon;
  private readonly leftTerrainRibbon: DynamicRibbon;
  private readonly rightTerrainRibbon: DynamicRibbon;
  private readonly leftStoneWallRibbon: DynamicRibbon;
  private readonly rightStoneWallRibbon: DynamicRibbon;
  private readonly leftStoneTopRibbon: DynamicRibbon;
  private readonly rightStoneTopRibbon: DynamicRibbon;

  // Materials requiring smooth opacity/color updates
  private readonly promenadeMat: THREE.MeshStandardMaterial;
  private readonly bikeLaneMat: THREE.MeshStandardMaterial;
  private readonly leftTerrainMat: THREE.MeshStandardMaterial;
  private readonly rightTerrainMat: THREE.MeshStandardMaterial;
  private readonly stoneWallMat: THREE.MeshStandardMaterial;
  private readonly oceanMat: THREE.MeshStandardMaterial;
  private readonly oceanPlane: THREE.Mesh;

  // Instanced pools
  private readonly palmTrunkInst: THREE.InstancedMesh;
  private readonly palmFrondsInst: THREE.InstancedMesh;
  private readonly zonaSulBldgInst: THREE.InstancedMesh;
  private readonly forestTrunkInst: THREE.InstancedMesh;
  private readonly forestCanopyInst: THREE.InstancedMesh;
  private readonly forestCanopyUpperInst: THREE.InstancedMesh;
  private readonly lampPoleInst: THREE.InstancedMesh;
  private readonly lampGlowInst: THREE.InstancedMesh;
  private readonly barraBldgInst: THREE.InstancedMesh;

  // Horizon landmarks & Start/Finish Gantry
  private readonly horizonGroup = new THREE.Group();
  private readonly doisIrmaosGroup: THREE.Group;
  private readonly paoDeAcucarGroup: THREE.Group;
  private readonly pedraDaGaveaGroup: THREE.Group;
  private readonly startGantryGroup = new THREE.Group();

  // Per-row cached weights to avoid redundant sampling
  private readonly rowW1: Float32Array;
  private readonly rowW2: Float32Array;
  private readonly rowW3: Float32Array;
  private readonly rowMirante: Float32Array;
  private readonly rowLapMeters: Float32Array;

  constructor(spineCount: number) {
    this.spineCount = spineCount;
    this.root.visible = false;

    this.rowW1 = new Float32Array(spineCount);
    this.rowW2 = new Float32Array(spineCount);
    this.rowW3 = new Float32Array(spineCount);
    this.rowMirante = new Float32Array(spineCount);
    this.rowLapMeters = new Float32Array(spineCount);

    // 1. Procedural textures
    const copaTex = createCopacabanaWaveTexture();
    const stoneTex = createStoneGuardrailTexture();
    const bikeTex = createBarraBikeLaneTexture();
    const zonaSulTex = createCoastalBuildingTexture(false);
    const barraTex = createCoastalBuildingTexture(true);
    const gantryTex = createStartFinishBannerTexture();
    this.textures.push(copaTex, stoneTex, bikeTex, zonaSulTex, barraTex, gantryTex);

    // 2. Dynamic spine-following ribbons
    this.promenadeMat = new THREE.MeshStandardMaterial({
      map: copaTex,
      roughness: 0.78,
      metalness: 0.04,
      transparent: true,
      opacity: 1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.bikeLaneMat = new THREE.MeshStandardMaterial({
      map: bikeTex,
      roughness: 0.72,
      metalness: 0.06,
      transparent: true,
      opacity: 1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.leftTerrainMat = new THREE.MeshStandardMaterial({
      color: 0xe2d4b7,
      roughness: 0.94,
      metalness: 0.02,
    });
    this.rightTerrainMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.stoneWallMat = new THREE.MeshStandardMaterial({
      map: stoneTex,
      color: 0x94a3b8,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.materials.push(
      this.promenadeMat,
      this.bikeLaneMat,
      this.leftTerrainMat,
      this.rightTerrainMat,
      this.stoneWallMat
    );

    this.leftPromenadeRibbon = createDynamicRibbon(spineCount, this.promenadeMat, 1);
    this.rightPromenadeRibbon = createDynamicRibbon(spineCount, this.promenadeMat, 1);
    this.barraBikeRibbon = createDynamicRibbon(spineCount, this.bikeLaneMat, 2);
    this.leftTerrainRibbon = createDynamicRibbon(spineCount, this.leftTerrainMat, 0);
    this.rightTerrainRibbon = createDynamicRibbon(spineCount, this.rightTerrainMat, 0);
    this.leftStoneWallRibbon = createDynamicRibbon(spineCount, this.stoneWallMat, 3);
    this.rightStoneWallRibbon = createDynamicRibbon(spineCount, this.stoneWallMat, 3);
    this.leftStoneTopRibbon = createDynamicRibbon(spineCount, this.stoneWallMat, 3);
    this.rightStoneTopRibbon = createDynamicRibbon(spineCount, this.stoneWallMat, 3);

    const ribbons = [
      this.leftPromenadeRibbon,
      this.rightPromenadeRibbon,
      this.barraBikeRibbon,
      this.leftTerrainRibbon,
      this.rightTerrainRibbon,
      this.leftStoneWallRibbon,
      this.rightStoneWallRibbon,
      this.leftStoneTopRibbon,
      this.rightStoneTopRibbon,
    ];
    for (const r of ribbons) {
      this.geometries.push(r.geometry);
      this.root.add(r.mesh);
    }

    // 3. Ocean plane strictly on the RIGHT (+X)
    const oceanGeom = new THREE.PlaneGeometry(720, 1200, 1, 1);
    oceanGeom.rotateX(-Math.PI / 2);
    this.oceanMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.24,
      metalness: 0.36,
      emissive: 0x0369a1,
      emissiveIntensity: 0.16,
    });
    this.oceanPlane = new THREE.Mesh(oceanGeom, this.oceanMat);
    this.oceanPlane.frustumCulled = false;
    this.geometries.push(oceanGeom);
    this.materials.push(this.oceanMat);
    this.root.add(this.oceanPlane);

    // 4. InstancedMesh recyclable pools
    const palmTrunkGeom = createPalmTrunkGeometry();
    const palmTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x78563c,
      roughness: 0.92,
      metalness: 0.02,
    });
    const palmFrondsGeom = createPalmFrondsGeometry();
    const palmFrondsMat = new THREE.MeshStandardMaterial({
      color: 0x15803d,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeom, palmTrunkMat, PALM_POOL_SIZE);
    this.palmFrondsInst = new THREE.InstancedMesh(palmFrondsGeom, palmFrondsMat, PALM_POOL_SIZE);
    this.palmTrunkInst.frustumCulled = false;
    this.palmFrondsInst.frustumCulled = false;

    const bldgGeom = new THREE.BoxGeometry(1, 1, 1);
    const zonaSulMat = new THREE.MeshStandardMaterial({
      map: zonaSulTex,
      color: 0xf8fafc,
      roughness: 0.74,
      metalness: 0.08,
    });
    this.zonaSulBldgInst = new THREE.InstancedMesh(bldgGeom, zonaSulMat, ZONA_SUL_BLDG_POOL);
    this.zonaSulBldgInst.frustumCulled = false;

    const barraMat = new THREE.MeshStandardMaterial({
      map: barraTex,
      color: 0xf1f5f9,
      roughness: 0.42,
      metalness: 0.32,
    });
    this.barraBldgInst = new THREE.InstancedMesh(bldgGeom, barraMat, BARRA_BLDG_POOL);
    this.barraBldgInst.frustumCulled = false;

    // Dense Tropical Trees for Sector 2 Floresta da Tijuca (#14532d, #166534)
    const fTrunkGeom = new THREE.CylinderGeometry(0.28, 0.44, 6.2, 6);
    fTrunkGeom.translate(0, 3.1, 0);
    const fTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x3b2718,
      roughness: 0.95,
      metalness: 0.02,
    });
    const fCanopyGeom = new THREE.DodecahedronGeometry(3.4, 1);
    fCanopyGeom.scale(1.18, 0.92, 1.12);
    const fCanopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });
    const fCanopyUpperGeom = new THREE.DodecahedronGeometry(2.55, 1);
    fCanopyUpperGeom.scale(1.12, 0.84, 1.08);
    const fCanopyUpperMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.02,
      flatShading: true,
    });

    this.forestTrunkInst = new THREE.InstancedMesh(fTrunkGeom, fTrunkMat, FOREST_TREE_POOL);
    this.forestCanopyInst = new THREE.InstancedMesh(fCanopyGeom, fCanopyMat, FOREST_TREE_POOL);
    this.forestCanopyUpperInst = new THREE.InstancedMesh(
      fCanopyUpperGeom,
      fCanopyUpperMat,
      FOREST_TREE_POOL
    );
    this.forestTrunkInst.frustumCulled = false;
    this.forestCanopyInst.frustumCulled = false;
    this.forestCanopyUpperInst.frustumCulled = false;

    // Pre-tint tropical foliage with deep Tijuca greens (#14532d / #166534)
    for (let i = 0; i < FOREST_TREE_POOL; i++) {
      const pick = hash01(i * 11.3);
      this.tempColor.setHex(pick < 0.5 ? 0x14532d : 0x166534);
      this.forestCanopyInst.setColorAt(i, this.tempColor);
      this.tempColor.setHex(pick < 0.45 ? 0x166534 : 0x15803d);
      this.forestCanopyUpperInst.setColorAt(i, this.tempColor);
    }
    if (this.forestCanopyInst.instanceColor) this.forestCanopyInst.instanceColor.needsUpdate = true;
    if (this.forestCanopyUpperInst.instanceColor) {
      this.forestCanopyUpperInst.instanceColor.needsUpdate = true;
    }

    // Sparse lamp posts in Sector 2 Tijuca
    const poleGeom = new THREE.CylinderGeometry(0.09, 0.14, 7.2, 6);
    poleGeom.translate(0, 3.6, 0);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.52,
    });
    const glowGeom = new THREE.SphereGeometry(0.42, 8, 6);
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
    });
    this.lampPoleInst = new THREE.InstancedMesh(poleGeom, poleMat, LAMP_POST_POOL);
    this.lampGlowInst = new THREE.InstancedMesh(glowGeom, glowMat, LAMP_POST_POOL);
    this.lampPoleInst.frustumCulled = false;
    this.lampGlowInst.frustumCulled = false;

    this.geometries.push(
      palmTrunkGeom,
      palmFrondsGeom,
      bldgGeom,
      fTrunkGeom,
      fCanopyGeom,
      fCanopyUpperGeom,
      poleGeom,
      glowGeom
    );
    this.materials.push(
      palmTrunkMat,
      palmFrondsMat,
      zonaSulMat,
      barraMat,
      fTrunkMat,
      fCanopyMat,
      fCanopyUpperMat,
      poleMat,
      glowMat
    );

    this.root.add(
      this.palmTrunkInst,
      this.palmFrondsInst,
      this.zonaSulBldgInst,
      this.barraBldgInst,
      this.forestTrunkInst,
      this.forestCanopyInst,
      this.forestCanopyUpperInst,
      this.lampPoleInst,
      this.lampGlowInst
    );

    // 5. Low-poly horizon silhouettes
    this.doisIrmaosGroup = createMorroDoisIrmaosGroup();
    this.paoDeAcucarGroup = createPaoDeAcucarGroup();
    this.pedraDaGaveaGroup = createPedraDaGaveaGroup();
    this.horizonGroup.add(this.doisIrmaosGroup, this.paoDeAcucarGroup, this.pedraDaGaveaGroup);
    this.root.add(this.horizonGroup);

    // 6. Start/Finish Rio Gantry Arch
    const pillarGeom = new THREE.BoxGeometry(0.65, 7.6, 0.65);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.65,
    });
    const beamGeom = new THREE.BoxGeometry(17.8, 1.55, 0.72);
    const beamMat = new THREE.MeshStandardMaterial({
      map: gantryTex,
      roughness: 0.4,
      metalness: 0.25,
      emissive: 0x334155,
      emissiveIntensity: 0.35,
    });
    const leftPillar = new THREE.Mesh(pillarGeom, pillarMat);
    leftPillar.position.set(-8.6, 3.8, 0);
    const rightPillar = new THREE.Mesh(pillarGeom, pillarMat);
    rightPillar.position.set(8.6, 3.8, 0);
    const topBeam = new THREE.Mesh(beamGeom, beamMat);
    topBeam.position.set(0, 7.1, 0);
    this.startGantryGroup.add(leftPillar, rightPillar, topBeam);
    this.startGantryGroup.visible = false;
    this.geometries.push(pillarGeom, beamGeom);
    this.materials.push(pillarMat, beamMat);
    this.root.add(this.startGantryGroup);
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  public update(input: RioScenerySpineInput): void {
    if (!this.root.visible) return;
    const {
      spineCount,
      spineZ,
      spineX,
      spineY,
      spineHalfW,
      spineHeading,
      distanceMeters,
      playerElevationY,
      cameraX,
      cameraZ,
      elapsedSec,
    } = input;

    sampleRioSectorInto(this.playerSectorScratch, distanceMeters);
    const pW1 = this.playerSectorScratch.w1;
    const pW2 = this.playerSectorScratch.w2;
    const pW3 = this.playerSectorScratch.w3;
    const pMirante = this.playerSectorScratch.miranteFactor;

    // 1. Pre-sample sector weights along every spine row
    for (let i = 0; i < spineCount; i++) {
      const aheadM = -spineZ[i];
      const worldM = distanceMeters + aheadM;
      sampleRioSectorInto(this.sectorScratch, worldM);
      this.rowW1[i] = this.sectorScratch.w1;
      this.rowW2[i] = this.sectorScratch.w2;
      this.rowW3[i] = this.sectorScratch.w3;
      this.rowMirante[i] = this.sectorScratch.miranteFactor;
      this.rowLapMeters[i] = this.sectorScratch.lapMeters;
    }

    // 2. Update spine-following ribbons in-place (zero allocations)
    const lpPos = this.leftPromenadeRibbon.positions;
    const lpUv = this.leftPromenadeRibbon.uvs;
    const rpPos = this.rightPromenadeRibbon.positions;
    const rpUv = this.rightPromenadeRibbon.uvs;
    const bkPos = this.barraBikeRibbon.positions;
    const bkUv = this.barraBikeRibbon.uvs;
    const ltPos = this.leftTerrainRibbon.positions;
    const ltUv = this.leftTerrainRibbon.uvs;
    const rtPos = this.rightTerrainRibbon.positions;
    const rtUv = this.rightTerrainRibbon.uvs;
    const lwPos = this.leftStoneWallRibbon.positions;
    const lwUv = this.leftStoneWallRibbon.uvs;
    const rwPos = this.rightStoneWallRibbon.positions;
    const rwUv = this.rightStoneWallRibbon.uvs;
    const lwtPos = this.leftStoneTopRibbon.positions;
    const lwtUv = this.leftStoneTopRibbon.uvs;
    const rwtPos = this.rightStoneTopRibbon.positions;
    const rwtUv = this.rightStoneTopRibbon.uvs;

    for (let i = 0; i < spineCount; i++) {
      const cx = spineX[i];
      const cy = spineY[i];
      const cz = spineZ[i];
      const hw = spineHalfW[i];
      const heading = spineHeading[i];
      const cosH = Math.cos(heading);
      const sinH = Math.sin(heading);

      const w1 = this.rowW1[i];
      const w2 = this.rowW2[i];
      const w3 = this.rowW3[i];
      const mir = this.rowMirante[i];
      const worldM = distanceMeters - cz;
      const vCoord = worldM * 0.24;

      const vIdx = i * 6;
      const uvIdx = i * 4;

      // Helper lateral offset along road normal: (cosH * lat, 0, sinH * lat)
      // Copacabana B&W Promenade (Sector 1): visible cleanly in S1, tucked below asphalt elsewhere
      const copaLift = w1 > 0.04 ? 0.03 : -0.35;
      const copaW = 4.2 * Math.max(0.15, w1);

      // Left promenade
      const lpIn = -(hw + 0.12);
      const lpOut = -(hw + 0.12 + copaW);
      lpPos[vIdx] = cx + cosH * lpOut;
      lpPos[vIdx + 1] = cy + copaLift;
      lpPos[vIdx + 2] = cz + sinH * lpOut;
      lpPos[vIdx + 3] = cx + cosH * lpIn;
      lpPos[vIdx + 4] = cy + copaLift;
      lpPos[vIdx + 5] = cz + sinH * lpIn;
      lpUv[uvIdx] = 0;
      lpUv[uvIdx + 1] = vCoord;
      lpUv[uvIdx + 2] = 1.5;
      lpUv[uvIdx + 3] = vCoord;

      // Right promenade (between asphalt and Copacabana beach)
      const rpIn = hw + 0.12;
      const rpOut = hw + 0.12 + copaW * 1.15;
      rpPos[vIdx] = cx + cosH * rpIn;
      rpPos[vIdx + 1] = cy + copaLift;
      rpPos[vIdx + 2] = cz + sinH * rpIn;
      rpPos[vIdx + 3] = cx + cosH * rpOut;
      rpPos[vIdx + 4] = cy + copaLift;
      rpPos[vIdx + 5] = cz + sinH * rpOut;
      rpUv[uvIdx] = 0;
      rpUv[uvIdx + 1] = vCoord;
      rpUv[uvIdx + 2] = 1.7;
      rpUv[uvIdx + 3] = vCoord;

      // Sector 3 Barra Red Bike Lane (#b91c1c) + restinga sand edge on right
      const bikeLift = w3 > 0.04 ? 0.04 : -0.45;
      const bikeIn = hw + 0.25;
      const bikeOut = hw + 0.25 + 4.4 * Math.max(0.1, w3);
      bkPos[vIdx] = cx + cosH * bikeIn;
      bkPos[vIdx + 1] = cy + bikeLift;
      bkPos[vIdx + 2] = cz + sinH * bikeIn;
      bkPos[vIdx + 3] = cx + cosH * bikeOut;
      bkPos[vIdx + 4] = cy + bikeLift;
      bkPos[vIdx + 5] = cz + sinH * bikeOut;
      bkUv[uvIdx] = 0;
      bkUv[uvIdx + 1] = worldM * 0.14;
      bkUv[uvIdx + 2] = 1;
      bkUv[uvIdx + 3] = worldM * 0.14;

      // Left ground/embankment (sidewalk/city base in S1/S3, green mountain slope in S2)
      const ltIn = -(hw + 0.15);
      const ltOut = -(hw + 52);
      const leftSlopeRise = w2 * 8.5;
      ltPos[vIdx] = cx + cosH * ltOut;
      ltPos[vIdx + 1] = cy - 0.18 + leftSlopeRise;
      ltPos[vIdx + 2] = cz + sinH * ltOut;
      ltPos[vIdx + 3] = cx + cosH * ltIn;
      ltPos[vIdx + 4] = cy - 0.12;
      ltPos[vIdx + 5] = cz + sinH * ltIn;
      ltUv[uvIdx] = 0;
      ltUv[uvIdx + 1] = worldM * 0.06;
      ltUv[uvIdx + 2] = 4;
      ltUv[uvIdx + 3] = worldM * 0.06;

      // Right ground/sand beach / cliff embankment
      // In S1/S3 slopes gently to sand beach; in S2 drops into forest valley (even steeper at Mirante!)
      const rtIn = hw + 0.15;
      const rtOut = hw + (w1 > 0.5 ? 24 : w3 > 0.5 ? 36 : 44);
      const rightDrop = w2 * (4.2 + mir * 18.0) + (1 - w2) * 1.15;
      rtPos[vIdx] = cx + cosH * rtIn;
      rtPos[vIdx + 1] = cy - 0.12;
      rtPos[vIdx + 2] = cz + sinH * rtIn;
      rtPos[vIdx + 3] = cx + cosH * rtOut;
      rtPos[vIdx + 4] = cy - rightDrop;
      rtPos[vIdx + 5] = cz + sinH * rtOut;
      rtUv[uvIdx] = 0;
      rtUv[uvIdx + 1] = worldM * 0.06;
      rtUv[uvIdx + 2] = 4;
      rtUv[uvIdx + 3] = worldM * 0.06;

      // Low Gray Stone Guard-Rails (#64748b) in Sector 2 (and low coastal curb in S1/S3)
      const leftWallH = 0.22 + w2 * 0.64;
      // Right wall opens cleanly at the Mirante (drops to a low 0.36m scenic parapet)
      const rightWallH = 0.22 + w2 * (0.64 - mir * 0.34);

      const lwLat = -(hw + 0.36);
      const rwLat = hw + 0.36;

      // Left vertical stone wall inner face
      lwPos[vIdx] = cx + cosH * lwLat;
      lwPos[vIdx + 1] = cy - 0.15;
      lwPos[vIdx + 2] = cz + sinH * lwLat;
      lwPos[vIdx + 3] = cx + cosH * lwLat;
      lwPos[vIdx + 4] = cy + leftWallH;
      lwPos[vIdx + 5] = cz + sinH * lwLat;
      lwUv[uvIdx] = 0;
      lwUv[uvIdx + 1] = worldM * 0.32;
      lwUv[uvIdx + 2] = 1;
      lwUv[uvIdx + 3] = worldM * 0.32;

      // Right vertical stone wall inner face
      rwPos[vIdx] = cx + cosH * rwLat;
      rwPos[vIdx + 1] = cy + rightWallH;
      rwPos[vIdx + 2] = cz + sinH * rwLat;
      rwPos[vIdx + 3] = cx + cosH * rwLat;
      rwPos[vIdx + 4] = cy - 0.15;
      rwPos[vIdx + 5] = cz + sinH * rwLat;
      rwUv[uvIdx] = 0;
      rwUv[uvIdx + 1] = worldM * 0.32;
      rwUv[uvIdx + 2] = 1;
      rwUv[uvIdx + 3] = worldM * 0.32;

      // Stone wall top cap (0.45m wide coping stone)
      const lwCapOut = lwLat - 0.45;
      lwtPos[vIdx] = cx + cosH * lwCapOut;
      lwtPos[vIdx + 1] = cy + leftWallH;
      lwtPos[vIdx + 2] = cz + sinH * lwCapOut;
      lwtPos[vIdx + 3] = cx + cosH * lwLat;
      lwtPos[vIdx + 4] = cy + leftWallH;
      lwtPos[vIdx + 5] = cz + sinH * lwLat;
      lwtUv[uvIdx] = 0;
      lwtUv[uvIdx + 1] = worldM * 0.32;
      lwtUv[uvIdx + 2] = 0.5;
      lwtUv[uvIdx + 3] = worldM * 0.32;

      const rwCapOut = rwLat + 0.45;
      rwtPos[vIdx] = cx + cosH * rwLat;
      rwtPos[vIdx + 1] = cy + rightWallH;
      rwtPos[vIdx + 2] = cz + sinH * rwLat;
      rwtPos[vIdx + 3] = cx + cosH * rwCapOut;
      rwtPos[vIdx + 4] = cy + rightWallH;
      rwtPos[vIdx + 5] = cz + sinH * rwCapOut;
      rwtUv[uvIdx] = 0;
      rwtUv[uvIdx + 1] = worldM * 0.32;
      rwtUv[uvIdx + 2] = 0.5;
      rwtUv[uvIdx + 3] = worldM * 0.32;
    }

    // Mark ribbon attributes dirty
    const allRibbons = [
      this.leftPromenadeRibbon,
      this.rightPromenadeRibbon,
      this.barraBikeRibbon,
      this.leftTerrainRibbon,
      this.rightTerrainRibbon,
      this.leftStoneWallRibbon,
      this.rightStoneWallRibbon,
      this.leftStoneTopRibbon,
      this.rightStoneTopRibbon,
    ];
    for (const r of allRibbons) {
      (r.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (r.geometry.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
      r.geometry.computeVertexNormals();
    }

    // Smooth terrain & shoulder material blending by active player sector
    this.promenadeMat.opacity = Math.min(1, pW1 * 1.45 + 0.05);
    this.bikeLaneMat.opacity = Math.min(1, pW3 * 1.45 + 0.05);

    // Left terrain: light concrete in S1 (#d8d2c5), deep Tijuca green in S2 (#14532d), sandy restinga in S3 (#e5d5a6)
    this.leftTerrainMat.color.setRGB(
      pW1 * 0.82 + pW2 * 0.08 + pW3 * 0.84,
      pW1 * 0.80 + pW2 * 0.31 + pW3 * 0.78,
      pW1 * 0.75 + pW2 * 0.18 + pW3 * 0.62
    );
    // Right terrain: beach sand #fde68a in S1/S3, lush mountain green #166534 in S2
    this.rightTerrainMat.color.setRGB(
      pW1 * 0.99 + pW2 * 0.09 + pW3 * 0.99,
      pW1 * 0.90 + pW2 * 0.38 + pW3 * 0.89,
      pW1 * 0.54 + pW2 * 0.21 + pW3 * 0.54
    );

    // 3. Ocean on the RIGHT (+X), stays at real sea level (-playerElevationY - 1.3m)
    // so climbing Floresta da Tijuca puts the ocean authentically ~45m below the Mirante!
    const oceanSideOffset = 385 + (pW1 > 0.3 ? 0 : pW3 > 0.3 ? 16 : 28);
    this.oceanPlane.position.set(
      cameraX + oceanSideOffset,
      -playerElevationY - 1.35,
      cameraZ - 260
    );
    // Ocean color shifts subtly with golden afternoon vs. vibrant sunset reflections
    this.oceanMat.color.setRGB(
      pW1 * 0.01 + pW2 * 0.02 + pW3 * 0.14,
      pW1 * 0.52 + pW2 * 0.42 + pW3 * 0.38,
      pW1 * 0.78 + pW2 * 0.64 + pW3 * 0.68
    );
    this.oceanMat.emissiveIntensity = 0.14 + 0.04 * Math.sin(elapsedSec * 1.6);

    // 4. Populate InstancedMesh recyclable pools along deterministic world slots
    // Note: spineZ is non-uniformly spaced and strictly monotonically decreasing (spineZ[0] > 0 behind, spineZ[N-1] < 0 ahead)
    const firstZ = spineZ[0];
    const lastZ = spineZ[spineCount - 1];
    const visibleMinM = distanceMeters - firstZ;
    const visibleMaxM = distanceMeters - lastZ;

    // Helper: binary-search & interpolate spine pose at any world distance M
    const sampleSpineAt = (
      worldM: number,
      out: { x: number; y: number; z: number; hw: number; heading: number; w1: number; w2: number; w3: number; mir: number }
    ): boolean => {
      const targetZ = -(worldM - distanceMeters);
      if (targetZ > firstZ || targetZ < lastZ) return false;
      let lo = 0;
      let hi = spineCount - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (spineZ[mid] >= targetZ) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const z0 = spineZ[lo];
      const z1 = spineZ[hi];
      const denom = z1 - z0;
      const frac = Math.abs(denom) > 1e-5 ? (targetZ - z0) / denom : 0;
      out.x = spineX[lo] + (spineX[hi] - spineX[lo]) * frac;
      out.y = spineY[lo] + (spineY[hi] - spineY[lo]) * frac;
      out.z = targetZ;
      out.hw = spineHalfW[lo] + (spineHalfW[hi] - spineHalfW[lo]) * frac;
      out.heading = spineHeading[lo] + (spineHeading[hi] - spineHeading[lo]) * frac;
      out.w1 = this.rowW1[lo] + (this.rowW1[hi] - this.rowW1[lo]) * frac;
      out.w2 = this.rowW2[lo] + (this.rowW2[hi] - this.rowW2[lo]) * frac;
      out.w3 = this.rowW3[lo] + (this.rowW3[hi] - this.rowW3[lo]) * frac;
      out.mir = this.rowMirante[lo] + (this.rowMirante[hi] - this.rowMirante[lo]) * frac;
      return true;
    };

    const sp = { x: 0, y: 0, z: 0, hw: 7, heading: 0, w1: 1, w2: 0, w3: 0, mir: 0 };

    // 4a. Coconut Palms (Zona Sul promenade + sparse Barra restinga)
    let palmCount = 0;
    const palmStep = 18;
    const firstPalmSlot = Math.floor(visibleMinM / palmStep);
    const lastPalmSlot = Math.ceil(visibleMaxM / palmStep);
    for (let slot = firstPalmSlot; slot <= lastPalmSlot && palmCount < PALM_POOL_SIZE; slot++) {
      const worldM = slot * palmStep;
      if (!sampleSpineAt(worldM, sp)) continue;
      const coastalWeight = sp.w1 + sp.w3 * 0.65;
      if (coastalWeight < 0.25) continue;

      const cosH = Math.cos(sp.heading);
      const sinH = Math.sin(sp.heading);

      // Right-side coconut palm lining the beach promenade
      const scaleR = (0.85 + hash01(slot * 5.1) * 0.38) * Math.min(1, coastalWeight * 1.4);
      const latR = sp.hw + (sp.w1 >= sp.w3 ? 3.8 : 5.4);
      this.dummy.position.set(sp.x + cosH * latR, sp.y - 0.08, sp.z + sinH * latR);
      this.dummy.rotation.set(0, hash01(slot * 9.3) * Math.PI * 2, 0);
      this.dummy.scale.set(scaleR, scaleR, scaleR);
      this.dummy.updateMatrix();
      this.palmTrunkInst.setMatrixAt(palmCount, this.dummy.matrix);
      this.palmFrondsInst.setMatrixAt(palmCount, this.dummy.matrix);
      palmCount++;

      // Occasional left-side palm in Zona Sul
      if (sp.w1 > 0.45 && (slot & 1) === 0 && palmCount < PALM_POOL_SIZE) {
        const scaleL = (0.82 + hash01(slot * 7.4) * 0.34) * Math.min(1, sp.w1 * 1.4);
        const latL = -(sp.hw + 3.6);
        this.dummy.position.set(sp.x + cosH * latL, sp.y - 0.08, sp.z + sinH * latL);
        this.dummy.rotation.set(0, hash01(slot * 13.7) * Math.PI * 2, 0);
        this.dummy.scale.set(scaleL, scaleL, scaleL);
        this.dummy.updateMatrix();
        this.palmTrunkInst.setMatrixAt(palmCount, this.dummy.matrix);
        this.palmFrondsInst.setMatrixAt(palmCount, this.dummy.matrix);
        palmCount++;
      }
    }
    for (let i = palmCount; i < PALM_POOL_SIZE; i++) {
      this.palmTrunkInst.setMatrixAt(i, ZERO_MATRIX);
      this.palmFrondsInst.setMatrixAt(i, ZERO_MATRIX);
    }
    this.palmTrunkInst.instanceMatrix.needsUpdate = true;
    this.palmFrondsInst.instanceMatrix.needsUpdate = true;

    // 4b. Stylized Light Buildings on the LEFT of Sector 1 (Zona Sul)
    let zsCount = 0;
    const zsStep = 22;
    const firstZs = Math.floor(visibleMinM / zsStep);
    const lastZs = Math.ceil(visibleMaxM / zsStep);
    for (let slot = firstZs; slot <= lastZs && zsCount < ZONA_SUL_BLDG_POOL; slot++) {
      const worldM = slot * zsStep;
      if (!sampleSpineAt(worldM, sp) || sp.w1 < 0.25) continue;
      const cosH = Math.cos(sp.heading);
      const sinH = Math.sin(sp.heading);
      const bW = 11.5 + hash01(slot * 3.3) * 6.5;
      const bD = 15.0 + hash01(slot * 5.7) * 5.0;
      const bH = (22 + hash01(slot * 9.1) * 26) * Math.min(1, sp.w1 * 1.35);
      const latL = -(sp.hw + 12.5 + bW * 0.5);
      this.dummy.position.set(sp.x + cosH * latL, sp.y + bH * 0.5 - 0.4, sp.z + sinH * latL);
      this.dummy.rotation.set(0, -sp.heading, 0);
      this.dummy.scale.set(bW, bH, bD);
      this.dummy.updateMatrix();
      this.zonaSulBldgInst.setMatrixAt(zsCount, this.dummy.matrix);
      zsCount++;
    }
    for (let i = zsCount; i < ZONA_SUL_BLDG_POOL; i++) {
      this.zonaSulBldgInst.setMatrixAt(i, ZERO_MATRIX);
    }
    this.zonaSulBldgInst.instanceMatrix.needsUpdate = true;

    // 4c. Dense Tropical Trees enclosing Sector 2 (Floresta da Tijuca)
    let treeCount = 0;
    const treeStep = 10;
    const firstTree = Math.floor(visibleMinM / treeStep);
    const lastTree = Math.ceil(visibleMaxM / treeStep);
    for (let slot = firstTree; slot <= lastTree && treeCount < FOREST_TREE_POOL; slot++) {
      const worldM = slot * treeStep;
      if (!sampleSpineAt(worldM, sp) || sp.w2 < 0.14) continue;
      const cosH = Math.cos(sp.heading);
      const sinH = Math.sin(sp.heading);
      const grow = Math.min(1, sp.w2 * 1.45);

      // Left forest wall (2 layers deep for lush rainforest enclosure)
      for (let layer = 0; layer < 2 && treeCount < FOREST_TREE_POOL; layer++) {
        const s = (0.88 + hash01(slot * 7.3 + layer * 19.1) * 0.62) * grow;
        const latL = -(sp.hw + 3.8 + layer * 6.4 + hash01(slot * 4.1 + layer) * 2.2);
        const yBase = sp.y - 0.3 + layer * 1.45;
        const tx = sp.x + cosH * latL;
        const tz = sp.z + sinH * latL;

        this.dummy.position.set(tx, yBase, tz);
        this.dummy.rotation.set(0, hash01(slot * 11.7 + layer) * Math.PI * 2, 0);
        this.dummy.scale.set(s, s * 1.15, s);
        this.dummy.updateMatrix();
        this.forestTrunkInst.setMatrixAt(treeCount, this.dummy.matrix);

        this.dummy.position.set(tx, yBase + 6.4 * s, tz);
        this.dummy.scale.set(s * 1.15, s * 1.05, s * 1.15);
        this.dummy.updateMatrix();
        this.forestCanopyInst.setMatrixAt(treeCount, this.dummy.matrix);

        this.dummy.position.set(tx + cosH * (1.2 * s), yBase + 9.2 * s, tz + sinH * (1.2 * s));
        this.dummy.scale.set(s * 1.05, s * 0.92, s * 1.05);
        this.dummy.updateMatrix();
        this.forestCanopyUpperInst.setMatrixAt(treeCount, this.dummy.matrix);
        treeCount++;
      }

      // Right forest wall — OPENS CLEANLY at the panoramic Mirante!
      if (sp.mir < 0.16 && treeCount < FOREST_TREE_POOL) {
        const rightFade = Math.min(1, (0.16 - sp.mir) / 0.16) * grow;
        const s = (0.86 + hash01(slot * 13.1) * 0.58) * rightFade;
        const latR = sp.hw + 3.9 + hash01(slot * 6.9) * 2.6;
        const yBase = sp.y - 0.5;
        const tx = sp.x + cosH * latR;
        const tz = sp.z + sinH * latR;

        this.dummy.position.set(tx, yBase, tz);
        this.dummy.rotation.set(0, hash01(slot * 17.3) * Math.PI * 2, 0);
        this.dummy.scale.set(s, s * 1.12, s);
        this.dummy.updateMatrix();
        this.forestTrunkInst.setMatrixAt(treeCount, this.dummy.matrix);

        this.dummy.position.set(tx, yBase + 6.2 * s, tz);
        this.dummy.scale.set(s * 1.15, s * 1.02, s * 1.15);
        this.dummy.updateMatrix();
        this.forestCanopyInst.setMatrixAt(treeCount, this.dummy.matrix);

        this.dummy.position.set(tx - cosH * (1.1 * s), yBase + 8.9 * s, tz - sinH * (1.1 * s));
        this.dummy.scale.set(s * 1.0, s * 0.9, s * 1.0);
        this.dummy.updateMatrix();
        this.forestCanopyUpperInst.setMatrixAt(treeCount, this.dummy.matrix);
        treeCount++;
      }
    }
    for (let i = treeCount; i < FOREST_TREE_POOL; i++) {
      this.forestTrunkInst.setMatrixAt(i, ZERO_MATRIX);
      this.forestCanopyInst.setMatrixAt(i, ZERO_MATRIX);
      this.forestCanopyUpperInst.setMatrixAt(i, ZERO_MATRIX);
    }
    this.forestTrunkInst.instanceMatrix.needsUpdate = true;
    this.forestCanopyInst.instanceMatrix.needsUpdate = true;
    this.forestCanopyUpperInst.instanceMatrix.needsUpdate = true;

    // 4d. Sparse Lamp Posts in Sector 2 Floresta da Tijuca
    let lampCount = 0;
    const lampStep = 44;
    const firstLamp = Math.floor(visibleMinM / lampStep);
    const lastLamp = Math.ceil(visibleMaxM / lampStep);
    for (let slot = firstLamp; slot <= lastLamp && lampCount < LAMP_POST_POOL; slot++) {
      const worldM = slot * lampStep;
      if (!sampleSpineAt(worldM, sp) || sp.w2 < 0.25) continue;
      const cosH = Math.cos(sp.heading);
      const sinH = Math.sin(sp.heading);
      // Place on left inside Mirante, alternating otherwise
      const side = sp.mir > 0.1 ? -1 : slot % 2 === 0 ? -1 : 1;
      const lat = side * (sp.hw + 1.05);
      const px = sp.x + cosH * lat;
      const pz = sp.z + sinH * lat;

      this.dummy.position.set(px, sp.y - 0.1, pz);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.lampPoleInst.setMatrixAt(lampCount, this.dummy.matrix);

      // Warm lantern bulb reaching slightly inward over the dark mountain road
      const inward = -side * 0.95;
      this.dummy.position.set(px + cosH * inward, sp.y + 7.1, pz + sinH * inward);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.lampGlowInst.setMatrixAt(lampCount, this.dummy.matrix);
      lampCount++;
    }
    for (let i = lampCount; i < LAMP_POST_POOL; i++) {
      this.lampPoleInst.setMatrixAt(i, ZERO_MATRIX);
      this.lampGlowInst.setMatrixAt(i, ZERO_MATRIX);
    }
    this.lampPoleInst.instanceMatrix.needsUpdate = true;
    this.lampGlowInst.instanceMatrix.needsUpdate = true;

    // 4e. Set-Back Modern Buildings in Sector 3 (Barra da Tijuca)
    let barraCount = 0;
    const barraStep = 34;
    const firstBarra = Math.floor(visibleMinM / barraStep);
    const lastBarra = Math.ceil(visibleMaxM / barraStep);
    for (let slot = firstBarra; slot <= lastBarra && barraCount < BARRA_BLDG_POOL; slot++) {
      const worldM = slot * barraStep;
      if (!sampleSpineAt(worldM, sp) || sp.w3 < 0.25) continue;
      const cosH = Math.cos(sp.heading);
      const sinH = Math.sin(sp.heading);
      const bW = 14 + hash01(slot * 8.1) * 8;
      const bD = 16 + hash01(slot * 4.9) * 8;
      const bH = (32 + hash01(slot * 12.3) * 34) * Math.min(1, sp.w3 * 1.35);
      // Set back comfortably from the wide 16m Barra speedway
      const latL = -(sp.hw + 26 + bW * 0.5);
      this.dummy.position.set(sp.x + cosH * latL, sp.y + bH * 0.5 - 0.5, sp.z + sinH * latL);
      this.dummy.rotation.set(0, -sp.heading, 0);
      this.dummy.scale.set(bW, bH, bD);
      this.dummy.updateMatrix();
      this.barraBldgInst.setMatrixAt(barraCount, this.dummy.matrix);
      barraCount++;
    }
    for (let i = barraCount; i < BARRA_BLDG_POOL; i++) {
      this.barraBldgInst.setMatrixAt(i, ZERO_MATRIX);
    }
    this.barraBldgInst.instanceMatrix.needsUpdate = true;

    // 5. Horizon Landmarks (Morro Dois Irmãos + Pão de Açúcar in S1/Mirante; Pedra da Gávea in S3)
    this.horizonGroup.position.set(cameraX, -playerElevationY * 0.72, cameraZ);

    const showZonaSulPeaks = pW1 > 0.08 || pMirante > 0.08;
    this.doisIrmaosGroup.visible = showZonaSulPeaks;
    this.paoDeAcucarGroup.visible = showZonaSulPeaks;
    if (showZonaSulPeaks) {
      // Morro Dois Irmãos ahead-right along the coastline
      this.doisIrmaosGroup.position.set(95, -4, -310);
      this.doisIrmaosGroup.rotation.y = -0.35;
      // Pão de Açúcar further over the ocean bay to the right
      this.paoDeAcucarGroup.position.set(215, -6, -245);
      this.paoDeAcucarGroup.rotation.y = -0.55;
    }

    const showPedraGavea = pW3 > 0.12;
    this.pedraDaGaveaGroup.visible = showPedraGavea;
    if (showPedraGavea) {
      // Iconic Pedra da Gávea flat-topped monolith ahead-left on Barra horizon
      this.pedraDaGaveaGroup.position.set(-145, -2, -320);
      this.pedraDaGaveaGroup.rotation.y = 0.28;
    }

    // 6. Start/Finish Rio Gantry Arch positioned whenever lap wrap (0m / 7500m) is in view
    const lapM = wrapRioLapMeters(distanceMeters);
    let distToLine = -lapM;
    if (distToLine < -30) distToLine += RIO_LAP_LENGTH_METERS;
    const gantryWorldM = distanceMeters + distToLine;
    if (distToLine >= -firstZ && distToLine <= -lastZ && sampleSpineAt(gantryWorldM, sp)) {
      this.startGantryGroup.visible = true;
      this.startGantryGroup.position.set(sp.x, sp.y, sp.z);
      this.startGantryGroup.rotation.set(0, -sp.heading, 0);
    } else {
      this.startGantryGroup.visible = false;
    }
  }

  public dispose(): void {
    for (const tex of this.textures) tex.dispose();
    for (const geom of this.geometries) geom.dispose();
    for (const mat of this.materials) mat.dispose();
    this.horizonGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
