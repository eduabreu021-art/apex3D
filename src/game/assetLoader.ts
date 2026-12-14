/**
 * Lightweight Hi-Bit & 16-bit Asset Loader
 * Base structure:
 * - /assets/hibit/scenery/
 * - /assets/hibit/vehicles/
 * - /assets/16bit/ (tiles/, scenery/, vehicles/, fx/)
 * Falls back silently to null when a PNG sprite is not present so Canvas 2D procedural rendering runs without console errors.
 */

export type Asset16BitCategory = 'tiles' | 'scenery' | 'vehicles' | 'fx';

export const ASSET_16BIT_BASE_PATH = '/assets/16bit';
export const ASSET_HIBIT_SCENERY_BASE_PATH = '/assets/hibit/scenery';
export const ASSET_HIBIT_VEHICLES_BASE_PATH = '/assets/hibit/vehicles';

/**
 * Default manifest mapping logical sprite keys to Hi-Bit and 16-bit paths.
 * Hi-Bit assets under /assets/hibit/ are checked first with silent automatic fallback.
 */
export const DEFAULT_16BIT_ASSET_MANIFEST: Record<string, string> = {
  // Hi-Bit 2x2 Biome Scenery Sheets (/assets/hibit/scenery/)
  tropical_hibit: `${ASSET_HIBIT_SCENERY_BASE_PATH}/tropical_hibit.png`,
  urban_hibit: `${ASSET_HIBIT_SCENERY_BASE_PATH}/urban_hibit.png`,
  desert_hibit: `${ASSET_HIBIT_SCENERY_BASE_PATH}/desert_hibit.png`,
  forest_hibit: `${ASSET_HIBIT_SCENERY_BASE_PATH}/forest_hibit.png`,
  alpine_hibit: `${ASSET_HIBIT_SCENERY_BASE_PATH}/alpine_hibit.png`,
  cyber_hibit: `${ASSET_HIBIT_SCENERY_BASE_PATH}/cyber_hibit.png`,
  // Hi-Bit Vehicle Sprites (/assets/hibit/vehicles/)
  player_car_hibit: `${ASSET_HIBIT_VEHICLES_BASE_PATH}/player_car_hibit.png`,
  'vehicles/player_car_hibit': `${ASSET_HIBIT_VEHICLES_BASE_PATH}/player_car_hibit.png`,
  // tiles/
  'tiles/asphalt_base': `${ASSET_16BIT_BASE_PATH}/tiles/asphalt_base.png`,
  'tiles/curb_strip': `${ASSET_16BIT_BASE_PATH}/tiles/curb_strip.png`,
  'tiles/shoulder_sand': `${ASSET_16BIT_BASE_PATH}/tiles/shoulder_sand.png`,
  'tiles/shoulder_grass': `${ASSET_16BIT_BASE_PATH}/tiles/shoulder_grass.png`,
  // scenery/ (primary lookup starts at /assets/hibit/scenery/tropical_hibit.png then falls back to tropical_props)
  tropical_props: `${ASSET_HIBIT_SCENERY_BASE_PATH}/tropical_hibit.png`,
  'scenery/tropical_props': `${ASSET_HIBIT_SCENERY_BASE_PATH}/tropical_hibit.png`,
  'scenery/palm_tree': `${ASSET_16BIT_BASE_PATH}/scenery/palm_tree.png`,
  'scenery/pine_tree': `${ASSET_16BIT_BASE_PATH}/scenery/pine_tree.png`,
  'scenery/billboard_frame': `${ASSET_16BIT_BASE_PATH}/scenery/billboard_frame.png`,
  'scenery/lamp_post': `${ASSET_16BIT_BASE_PATH}/scenery/lamp_post.png`,
  // vehicles/
  'vehicles/player_supercar': `${ASSET_16BIT_BASE_PATH}/vehicles/player_supercar.png`,
  'vehicles/police_interceptor': `${ASSET_16BIT_BASE_PATH}/vehicles/police_interceptor.png`,
  'vehicles/traffic_sedan': `${ASSET_16BIT_BASE_PATH}/vehicles/traffic_sedan.png`,
  'vehicles/rival_boss': `${ASSET_16BIT_BASE_PATH}/vehicles/rival_boss.png`,
  // fx/
  'fx/spark_strip': `${ASSET_16BIT_BASE_PATH}/fx/spark_strip.png`,
  'fx/explosion_sheet': `${ASSET_16BIT_BASE_PATH}/fx/explosion_sheet.png`,
  'fx/skid_tile': `${ASSET_16BIT_BASE_PATH}/fx/skid_tile.png`,
};

/**
 * Ordered silent fallback chains: tries /assets/hibit/... first,
 * then falls back to the saved AI Studio attachments and 16-bit fallback assets.
 */
const FALLBACK_ASSET_CHAINS: Record<string, readonly string[]> = {
  tropical_hibit: [
    '/assets/aistudio/1796695291783_70a71686.png',
    '/assets/16bit/scenery/tropical_props.png',
    '/assets/aistudio/sunset1_5c90cf14.png',
  ],
  tropical_props: [
    '/assets/aistudio/1796695291783_70a71686.png',
    '/assets/16bit/scenery/tropical_props.png',
    '/assets/aistudio/sunset1_5c90cf14.png',
  ],
  'scenery/tropical_props': [
    '/assets/aistudio/1796695291783_70a71686.png',
    '/assets/16bit/scenery/tropical_props.png',
    '/assets/aistudio/sunset1_5c90cf14.png',
  ],
  player_car_hibit: [
    '/assets/aistudio/1796695308548_b06e8e72.png',
    '/assets/16bit/vehicles/player_supercar.png',
  ],
  'vehicles/player_car_hibit': [
    '/assets/aistudio/1796695308548_b06e8e72.png',
    '/assets/16bit/vehicles/player_supercar.png',
  ],
};

/**
 * Maps any of the 25 track profile IDs (S01..S25) to its corresponding Hi-Bit 2x2 scenery sheet key.
 */
export function resolveTrackHiBitSheetKey(profileId: string): string {
  switch (profileId) {
    case 'S01':
    case 'S05':
    case 'S07':
    case 'S10':
    case 'S17':
    case 'S20':
      return 'tropical_hibit';
    case 'S02':
    case 'S14':
    case 'S21':
      return 'desert_hibit';
    case 'S03':
    case 'S06':
    case 'S12':
    case 'S19':
      return 'forest_hibit';
    case 'S09':
    case 'S16':
    case 'S18':
    case 'S24':
      return 'alpine_hibit';
    case 'S11':
    case 'S13':
    case 'S25':
      return 'cyber_hibit';
    default:
      return 'urban_hibit';
  }
}

export const MAX_SPRITE_DIMENSION_PX = 256;

export type CachedSpriteImage = HTMLImageElement & {
  __offscreenCanvas?: HTMLCanvasElement;
};

const spriteCache = new Map<string, HTMLImageElement>();
const pendingLoads = new Map<string, Promise<HTMLImageElement | null>>();
const missingKeys = new Set<string>();
let autoPreloadStarted = false;

function resolveAssetUrl(keyOrPath: string): string {
  if (DEFAULT_16BIT_ASSET_MANIFEST[keyOrPath]) {
    return DEFAULT_16BIT_ASSET_MANIFEST[keyOrPath];
  }
  if (keyOrPath.startsWith('http://') || keyOrPath.startsWith('https://') || keyOrPath.startsWith('/')) {
    return keyOrPath;
  }
  if (keyOrPath === 'player_car_hibit' || keyOrPath === 'player_car_hibit.png') {
    return `${ASSET_HIBIT_VEHICLES_BASE_PATH}/player_car_hibit.png`;
  }
  if (keyOrPath.endsWith('_hibit') || keyOrPath.endsWith('_hibit.png')) {
    const file = keyOrPath.endsWith('.png') ? keyOrPath : `${keyOrPath}.png`;
    return `${ASSET_HIBIT_SCENERY_BASE_PATH}/${file}`;
  }
  const normalized = keyOrPath.endsWith('.png') ? keyOrPath : `${keyOrPath}.png`;
  return `${ASSET_16BIT_BASE_PATH}/${normalized}`;
}

/**
 * Converte um `<canvas>` offscreen pré-escalado em um recurso compatível com `HTMLImageElement`
 * para que `ctx.drawImage(sprite, ...)` e leituras de `.width`, `.height`, `.naturalWidth`, `.naturalHeight` e `.complete`
 * funcionem direto do buffer offscreen sem re-decodificar PNGs gigantes a cada frame.
 */
function wrapOffscreenCanvasAsSprite(canvas: HTMLCanvasElement): HTMLImageElement {
  const spriteLike = canvas as unknown as HTMLImageElement & {
    complete: boolean;
    naturalWidth: number;
    naturalHeight: number;
  };
  try {
    spriteLike.complete = true;
    spriteLike.naturalWidth = canvas.width;
    spriteLike.naturalHeight = canvas.height;
  } catch {
    // Caso alguma propriedade seja read-only no ambiente, ignora silenciosamente
  }
  return spriteLike;
}

/**
 * Pré-escala qualquer imagem PNG cujo maior lado ultrapasse `256px` (mantendo a proporção exata,
 * máximo `256px` no maior lado) em um `<canvas>` offscreen único no `onload` e, quando aplicável,
 * remove o fundo branco sólido conectado às bordas (`stripWhiteBackground`).
 */
export function stripWhiteBackground(
  sourceImg: HTMLImageElement,
  is2x2GridSheet = false,
  cleanWhiteBg = true
): Promise<HTMLImageElement> {
  if (typeof document === 'undefined') {
    return Promise.resolve(sourceImg);
  }
  try {
    const origW = sourceImg.naturalWidth || sourceImg.width;
    const origH = sourceImg.naturalHeight || sourceImg.height;
    if (origW <= 0 || origH <= 0) {
      return Promise.resolve(sourceImg);
    }

    const maxSide = Math.max(origW, origH);
    const scale = maxSide > MAX_SPRITE_DIMENSION_PX ? MAX_SPRITE_DIMENSION_PX / maxSide : 1;
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    // Se a imagem já for <= 256px e não precisar de limpeza de fundo branco, mantém direto
    if (scale === 1 && !cleanWhiteBg) {
      return Promise.resolve(sourceImg);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(sourceImg);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceImg, 0, 0, targetW, targetH);

    if (!cleanWhiteBg) {
      return Promise.resolve(wrapOffscreenCanvasAsSprite(canvas));
    }

    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const data = imgData.data;

    // Verifica os 4 cantos: se já tiver transparência real, retorna o canvas offscreen já pré-escalado (<= 256px)
    const cornerIndices = [
      0,
      (targetW - 1) * 4,
      (targetH - 1) * targetW * 4,
      ((targetH - 1) * targetW + (targetW - 1)) * 4,
    ];
    let hasSolidWhiteCorner = false;
    for (let i = 0; i < cornerIndices.length; i++) {
      const c = cornerIndices[i];
      if (data[c + 3] >= 245 && data[c] > 240 && data[c + 1] > 240 && data[c + 2] > 240) {
        hasSolidWhiteCorner = true;
        break;
      }
    }
    if (!hasSolidWhiteCorner) {
      return Promise.resolve(scale < 1 ? wrapOffscreenCanvasAsSprite(canvas) : sourceImg);
    }

    const totalPx = targetW * targetH;
    const visited = new Uint8Array(totalPx);
    const isBgMask = new Uint8Array(totalPx);
    const queue = new Int32Array(totalPx);
    let head = 0;
    let tail = 0;

    // Limiar R>242 && G>242 && B>242 conectado às bordas externas (nunca invade as faixas brancas internas do carro)
    const isConnectedWhiteBg = (idx: number): boolean => {
      const o = idx * 4;
      return data[o + 3] > 10 && data[o] > 242 && data[o + 1] > 242 && data[o + 2] > 242;
    };

    const enqueueIfWhite = (x: number, y: number) => {
      if (x < 0 || x >= targetW || y < 0 || y >= targetH) return;
      const idx = y * targetW + x;
      if (visited[idx] === 0 && isConnectedWhiteBg(idx)) {
        visited[idx] = 1;
        queue[tail++] = idx;
      }
    };

    // Semeia o flood-fill a partir das 4 bordas da imagem
    for (let x = 0; x < targetW; x++) {
      enqueueIfWhite(x, 0);
      enqueueIfWhite(x, targetH - 1);
    }
    for (let y = 0; y < targetH; y++) {
      enqueueIfWhite(0, y);
      enqueueIfWhite(targetW - 1, y);
    }

    // Se for um spritesheet 2x2 (cenário tropical), também semeia nas linhas divisórias centrais da grade 2x2
    if (is2x2GridSheet) {
      const midX = Math.floor(targetW / 2);
      const midY = Math.floor(targetH / 2);
      for (let x = 0; x < targetW; x++) {
        enqueueIfWhite(x, midY);
      }
      for (let y = 0; y < targetH; y++) {
        enqueueIfWhite(midX, y);
      }
    }

    while (head < tail) {
      const curr = queue[head++];
      isBgMask[curr] = 1;
      const o = curr * 4;
      data[o + 3] = 0; // Transparente

      const cx = curr % targetW;
      const cy = (curr - cx) / targetW;
      if (cx > 0) enqueueIfWhite(cx - 1, cy);
      if (cx + 1 < targetW) enqueueIfWhite(cx + 1, cy);
      if (cy > 0) enqueueIfWhite(cx, cy - 1);
      if (cy + 1 < targetH) enqueueIfWhite(cx, cy + 1);
    }

    // Passe leve de suavização de borda (feathering 1px nos pixels de contorno imediatamente adjacentes ao fundo removido)
    for (let y = 1; y < targetH - 1; y++) {
      const rowOffset = y * targetW;
      for (let x = 1; x < targetW - 1; x++) {
        const idx = rowOffset + x;
        if (isBgMask[idx] === 1) continue;

        const bgNeighbors =
          isBgMask[idx - 1] +
          isBgMask[idx + 1] +
          isBgMask[idx - targetW] +
          isBgMask[idx + targetW];

        if (bgNeighbors > 0) {
          const o = idx * 4;
          const r = data[o];
          const g = data[o + 1];
          const b = data[o + 2];
          const brightness = (r + g + b) / 3;
          // Se o pixel de borda for um halo claro de anti-aliasing (>205), suaviza o alpha proporcionalmente
          if (brightness > 205) {
            const fade = Math.max(0.18, Math.min(0.85, (255 - brightness) / 50));
            data[o + 3] = Math.round(data[o + 3] * fade);
          } else if (bgNeighbors >= 2) {
            data[o + 3] = Math.round(data[o + 3] * 0.88);
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return Promise.resolve(wrapOffscreenCanvasAsSprite(canvas));
  } catch {
    return Promise.resolve(sourceImg);
  }
}

function shouldCleanWhiteBackground(key: string): boolean {
  return (
    key === 'tropical_hibit' ||
    key === 'tropical_props' ||
    key === 'scenery/tropical_props' ||
    key === 'player_car_hibit' ||
    key === 'vehicles/player_car_hibit' ||
    key.endsWith('_hibit')
  );
}

function is2x2GridAssetKey(key: string): boolean {
  return (
    key !== 'player_car_hibit' &&
    key !== 'vehicles/player_car_hibit' &&
    (key === 'tropical_hibit' ||
      key === 'tropical_props' ||
      key === 'scenery/tropical_props' ||
      key.endsWith('_hibit'))
  );
}

function loadSingleSpriteSilently(
  key: string,
  url: string,
  fallbackIndex = 0
): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  const cached = spriteCache.get(key);
  if (cached && cached.complete && (cached.naturalWidth > 0 || cached.width > 0)) {
    return Promise.resolve(cached);
  }
  if (missingKeys.has(key)) {
    return Promise.resolve(null);
  }
  const existingPromise = pendingLoads.get(key);
  if (existingPromise && fallbackIndex === 0) {
    return existingPromise;
  }

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';

    img.onload = () => {
      pendingLoads.delete(key);
      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;
      if (origW > 0 && origH > 0) {
        const cleanWhite = shouldCleanWhiteBackground(key);
        const needsPrescale = origW > MAX_SPRITE_DIMENSION_PX || origH > MAX_SPRITE_DIMENSION_PX;
        if (cleanWhite || needsPrescale) {
          void stripWhiteBackground(img, is2x2GridAssetKey(key), cleanWhite).then((processed) => {
            spriteCache.set(key, processed);
            if (key === 'tropical_hibit' || key === 'tropical_props') {
              spriteCache.set('tropical_hibit', processed);
              spriteCache.set('tropical_props', processed);
            } else if (key === 'player_car_hibit' || key === 'vehicles/player_car_hibit') {
              spriteCache.set('player_car_hibit', processed);
              spriteCache.set('vehicles/player_car_hibit', processed);
            }
            resolve(processed);
          });
        } else {
          spriteCache.set(key, img);
          resolve(img);
        }
      } else {
        missingKeys.add(key);
        resolve(null);
      }
    };

    img.onerror = () => {
      pendingLoads.delete(key);
      const chain = FALLBACK_ASSET_CHAINS[key];
      if (chain && fallbackIndex < chain.length) {
        const nextUrl = chain[fallbackIndex];
        void loadSingleSpriteSilently(key, nextUrl, fallbackIndex + 1).then(resolve);
        return;
      }
      missingKeys.add(key);
      resolve(null);
    };

    img.src = url;
  });

  if (fallbackIndex === 0) {
    pendingLoads.set(key, promise);
  }
  return promise;
}

/**
 * Synchronously retrieves a preloaded Hi-Bit or 16-bit sprite from the in-memory cache.
 * For biome/scenery and vehicle keys, checks /assets/hibit/ first and falls back silently to existing sprites or null.
 */
export function getSprite(key: string): HTMLImageElement | null {
  if (!autoPreloadStarted && typeof window !== 'undefined') {
    autoPreloadStarted = true;
    void preload16BitAssets();
  }
  const cached = spriteCache.get(key);
  if (cached && cached.complete && (cached.naturalWidth > 0 || cached.width > 0)) {
    return cached;
  }
  if (key === 'tropical_props' || key === 'tropical_hibit') {
    const alias = spriteCache.get(key === 'tropical_props' ? 'tropical_hibit' : 'tropical_props');
    if (alias && alias.complete && (alias.naturalWidth > 0 || alias.width > 0)) {
      return alias;
    }
  }
  if (key === 'player_car_hibit' || key === 'vehicles/player_car_hibit') {
    const alias = spriteCache.get(
      key === 'player_car_hibit' ? 'vehicles/player_car_hibit' : 'player_car_hibit'
    );
    if (alias && alias.complete && (alias.naturalWidth > 0 || alias.width > 0)) {
      return alias;
    }
  }
  return null;
}

/**
 * Retrieves the Hi-Bit 2x2 spritesheet for a track profile or biome key (e.g. 'S01' -> 'tropical_hibit'),
 * falling back silently to existing sprites or null for procedural Hi-Bit rendering.
 */
export function getHiBitScenerySheet(profileIdOrKey: string): HTMLImageElement | null {
  if (
    profileIdOrKey === 'tropical_hibit' ||
    profileIdOrKey === 'S01' ||
    profileIdOrKey === 'S05' ||
    profileIdOrKey === 'S07' ||
    profileIdOrKey === 'S10' ||
    profileIdOrKey === 'S17' ||
    profileIdOrKey === 'S20'
  ) {
    return getSprite('tropical_hibit') ?? getSprite('tropical_props');
  }
  const sheetKey = profileIdOrKey.endsWith('_hibit')
    ? profileIdOrKey
    : resolveTrackHiBitSheetKey(profileIdOrKey);
  return getSprite(sheetKey);
}

/**
 * Asynchronously preloads Hi-Bit and 16-bit sprites into memory cache.
 * Registers 'tropical_hibit' (/assets/hibit/scenery/tropical_hibit.png) and 'player_car_hibit' (/assets/hibit/vehicles/player_car_hibit.png).
 */
export async function preload16BitAssets(
  manifest?: Record<string, string> | string[]
): Promise<Map<string, HTMLImageElement>> {
  autoPreloadStarted = true;

  const defaultPreloadEntries: Array<[string, string]> = [
    ['tropical_hibit', `${ASSET_HIBIT_SCENERY_BASE_PATH}/tropical_hibit.png`],
    ['player_car_hibit', `${ASSET_HIBIT_VEHICLES_BASE_PATH}/player_car_hibit.png`],
    ['tropical_props', `${ASSET_HIBIT_SCENERY_BASE_PATH}/tropical_hibit.png`],
  ];

  const customEntries: Array<[string, string]> = !manifest
    ? []
    : Array.isArray(manifest)
    ? manifest.map((key) => [key, resolveAssetUrl(key)])
    : Object.entries(manifest).map(([key, path]) => [key, path || resolveAssetUrl(key)]);

  const allEntries = [...defaultPreloadEntries, ...customEntries];
  await Promise.all(allEntries.map(([key, url]) => loadSingleSpriteSilently(key, url)));
  return spriteCache;
}

if (typeof window !== 'undefined') {
  void preload16BitAssets();
}
