import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Sparkles, Shield, Flame, Wrench } from 'lucide-react';
import { drawCarExclusiveOverlay, DROP_SHADOW_OFFSET_X, DROP_SHADOW_OFFSET_Y } from '../game/artDirection';
import { computeCareerRank } from '../game/carDossier';
import { computeEffectiveCarStats, getEquippedPartsForCar, PART_FAMILY_BY_ID } from '../game/economy';
import {
  ensureSharedFleetSpritesLoaded,
  GameSettingsWithSprite,
  getFleetSpriteCellForCar,
  getSharedFleetSpriteByCell,
  saveSelectedCarSprite,
  SelectedCarSpriteState,
  subscribeSharedFleetSprites,
} from '../game/engine';
import { getSpriteBank } from '../game/sprites';
import {
  ALL_CARS,
  CAR_ROSTER,
  CAR_SPECS,
  LEGENDARY_CAR_ROSTER,
  NEON_BY_ID,
  NEON_OPTIONS,
} from '../game/stages';
import { formatPtNumber, loadCareerStats } from '../game/stats';
import { CarId, EconomyState, GameSettings, LegendaryCarId, NeonColor } from '../game/types';
import { loadUnlockState } from '../game/unlocks';
import { PixelHelmetIcon, TricolorIdentityStripe } from './ArcadeHeader';
import { BoostedStatBar, GarageWorkshopPanel } from './GarageWorkshopPanel';

interface GarageOverlayProps {
  settings: GameSettings;
  unlockedCars: LegendaryCarId[];
  economy: EconomyState;
  initialWorkshopOpen?: boolean;
  isLandscape?: boolean;
  onChangeSettings: (partial: Partial<GameSettings>) => void;
  onUpdateEconomy: (next: EconomyState) => void;
  onUiSound?: (kind: 'toggle' | 'confirm') => void;
  onBack: () => void;
  onNextTrackSelect: () => void;
}

function useSharedFleetVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    ensureSharedFleetSpritesLoaded();
    return subscribeSharedFleetSprites(() => {
      setVersion((v) => v + 1);
    });
  }, []);
  return version;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return `rgba(0, 139, 94, ${alpha})`;
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return `rgba(0, 139, 94, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const CarTopDownThumb: React.FC<{ carId: CarId; locked: boolean }> = ({ carId, locked }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fleetVersion = useSharedFleetVersion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cell = getFleetSpriteCellForCar(carId);
    const fleetSprite = getSharedFleetSpriteByCell(cell);
    const bank = getSpriteBank();
    const sprite = fleetSprite ?? bank.playerCars[carId]?.normal ?? bank.playerCars.apex_gt96.normal;

    let drawW = 22;
    let drawH = 44;
    if (fleetSprite && fleetSprite.height > 0) {
      const aspect = fleetSprite.width / fleetSprite.height;
      drawH = 44;
      drawW = Math.round(drawH * aspect);
      if (drawW > 28) {
        drawW = 28;
        drawH = Math.max(20, Math.round(drawW / Math.max(aspect, 0.25)));
      }
    }
    const dx = Math.round((w - drawW) / 2);
    const dy = Math.round((h - drawH) / 2);

    if (fleetSprite) {
      ctx.save();
      ctx.fillStyle = 'rgba(5, 8, 13, 0.55)';
      ctx.beginPath();
      ctx.ellipse(w / 2 + 1.5, h / 2 + 2.5, drawW * 0.44, drawH * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    } else {
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = 'rgba(5, 8, 13, 0.55)';
      ctx.fillRect(dx + 2, dy + 3, drawW, drawH);
    }

    if (locked) {
      ctx.save();
      ctx.globalAlpha = 0.4;
      ctx.drawImage(sprite, dx, dy, drawW, drawH);
      ctx.restore();
    } else {
      ctx.drawImage(sprite, dx, dy, drawW, drawH);
    }
  }, [carId, locked, fleetVersion]);

  return (
    <canvas
      ref={canvasRef}
      width={34}
      height={50}
      aria-hidden="true"
      className="pixel-canvas h-[50px] w-[34px] shrink-0"
    />
  );
};

const GarageStageCanvas: React.FC<{
  carId: CarId;
  accentColor: string;
  neonColor: NeonColor;
  locked?: boolean;
  compact?: boolean;
}> = ({ carId, neonColor, locked = false, compact = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fleetVersion = useSharedFleetVersion();
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
    w: 340,
    h: compact ? 168 : 196,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.max(200, Math.round(rect.width));
      const nextH = Math.max(148, Math.round(rect.height));
      setBoxSize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cell = getFleetSpriteCellForCar(carId);
    const fleetSprite = getSharedFleetSpriteByCell(cell);
    const sprite =
      fleetSprite ??
      getSpriteBank().playerCars[carId]?.normal ??
      getSpriteBank().playerCars.apex_gt96.normal;

    let rafId = 0;
    const startMs = performance.now();

    const draw = (nowMs: number) => {
      const t = (nowMs - startMs) / 1000;
      const w = canvas.width;
      const h = canvas.height;
      const cx = Math.round(w / 2);
      const cy = Math.round(h / 2) + 2;

      ctx.clearRect(0, 0, w, h);

      const neonOpt = NEON_BY_ID[neonColor];
      const ringColorHex =
        !locked && neonOpt && neonOpt.id !== 'off'
          ? neonOpt.hex
          : locked
          ? '#8A1538'
          : '#008B5E';

      const ambientGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.max(w, h) * 0.6);
      ambientGrad.addColorStop(0, hexToRgba(ringColorHex, 0.16));
      ambientGrad.addColorStop(0.58, 'rgba(17, 23, 31, 0.35)');
      ambientGrad.addColorStop(1, 'rgba(11, 15, 20, 0)');
      ctx.fillStyle = ambientGrad;
      ctx.fillRect(0, 0, w, h);

      const outerR = Math.floor(Math.min(w * 0.42, h * 0.45));
      const innerR = outerR - 8;

      // Subtle overhead studio spots
      for (const side of [-1, 1]) {
        const sx = cx + side * Math.round(outerR * 1.15);
        const sy = Math.max(4, cy - Math.round(outerR * 1.05));
        const spotGrad = ctx.createLinearGradient(sx, sy, cx, cy);
        spotGrad.addColorStop(0, 'rgba(245, 247, 250, 0.12)');
        spotGrad.addColorStop(0.6, 'rgba(245, 247, 250, 0.04)');
        spotGrad.addColorStop(1, 'rgba(245, 247, 250, 0)');
        ctx.fillStyle = spotGrad;
        ctx.beginPath();
        ctx.moveTo(sx - 10, sy);
        ctx.lineTo(sx + 10, sy);
        ctx.lineTo(cx + 36, cy + 16);
        ctx.lineTo(cx - 36, cy + 16);
        ctx.closePath();
        ctx.fill();
      }

      // Circular carbon showroom turntable
      ctx.save();
      const rimHalo = ctx.createRadialGradient(cx, cy, outerR - 4, cx, cy, outerR + 12);
      rimHalo.addColorStop(0, hexToRgba(ringColorHex, 0.25));
      rimHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rimHalo;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR + 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#141c26';
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fill();

      const deckGrad = ctx.createRadialGradient(cx, cy - 10, 6, cx, cy, innerR);
      deckGrad.addColorStop(0, '#2a3444');
      deckGrad.addColorStop(0.68, '#17202b');
      deckGrad.addColorStop(1, '#0b0f14');
      ctx.fillStyle = deckGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(11, 15, 20, 0.72)';
      ctx.lineWidth = 1.5;
      const rot = t * 0.22;
      for (let i = 0; i < 4; i++) {
        const ang = rot + (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * 14, cy + Math.sin(ang) * 14);
        ctx.lineTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(ringColorHex, 0.75);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR - 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const intScale = h >= 184 ? 3 : 2;
      const drawW = Math.min(Math.round(outerR * 0.74), 24 * intScale);
      let lockedW = Math.max(42, Math.floor(drawW / 2) * 2);
      let lockedH = lockedW * 2;
      if (fleetSprite && fleetSprite.height > 0) {
        const aspect = fleetSprite.width / fleetSprite.height;
        lockedH = Math.min(Math.round(outerR * 1.46), h >= 184 ? 132 : 98);
        lockedW = Math.max(36, Math.round(lockedH * aspect));
        const maxTurntableW = Math.round(outerR * 0.9);
        if (lockedW > maxTurntableW) {
          lockedW = maxTurntableW;
          lockedH = Math.max(48, Math.round(lockedW / Math.max(aspect, 0.25)));
        }
      }
      const bobY = locked ? 0 : Math.round(Math.sin(t * 3.6) * 1);
      const dx = Math.round(cx - lockedW / 2);
      const dy = Math.round(cy - lockedH / 2 + bobY);

      if (!locked && neonOpt && neonOpt.id !== 'off') {
        const pulse = 0.78 + Math.sin(t * 4.4) * 0.16;
        ctx.save();
        ctx.translate(cx, cy + bobY + 1);
        ctx.scale(1, 1.82);
        const glowRadius = lockedW * 0.85;
        const neonGrad = ctx.createRadialGradient(0, 0, lockedW * 0.08, 0, 0, glowRadius);
        neonGrad.addColorStop(0, hexToRgba(neonOpt.hex, 0.72 * pulse));
        neonGrad.addColorStop(0.45, hexToRgba(neonOpt.hex, 0.38 * pulse));
        neonGrad.addColorStop(0.75, hexToRgba(neonOpt.hex, 0.14 * pulse));
        neonGrad.addColorStop(1, hexToRgba(neonOpt.hex, 0));
        ctx.fillStyle = neonGrad;
        ctx.beginPath();
        ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (sprite) {
        ctx.save();
        ctx.fillStyle = 'rgba(5, 8, 13, 0.5)';
        if (fleetSprite) {
          ctx.beginPath();
          ctx.ellipse(
            cx + DROP_SHADOW_OFFSET_X,
            cy + bobY + DROP_SHADOW_OFFSET_Y,
            lockedW * 0.45,
            lockedH * 0.47,
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
        } else {
          ctx.fillRect(
            dx + DROP_SHADOW_OFFSET_X - 1,
            dy + DROP_SHADOW_OFFSET_Y - 1,
            lockedW + 2,
            lockedH + 2
          );
        }
        ctx.restore();

        if (!locked) {
          const headGrad = ctx.createLinearGradient(cx, dy, cx, Math.max(0, dy - 36));
          headGrad.addColorStop(0, 'rgba(245, 247, 250, 0.22)');
          headGrad.addColorStop(1, 'rgba(245, 247, 250, 0)');
          ctx.fillStyle = headGrad;
          ctx.beginPath();
          ctx.moveTo(cx - Math.round(lockedW * 0.34), dy + 3);
          ctx.lineTo(cx - Math.round(lockedW * 0.7), Math.max(0, dy - 36));
          ctx.lineTo(cx + Math.round(lockedW * 0.7), Math.max(0, dy - 36));
          ctx.lineTo(cx + Math.round(lockedW * 0.34), dy + 3);
          ctx.closePath();
          ctx.fill();
        }

        ctx.save();
        if (locked) {
          ctx.globalAlpha = 0.38;
        }
        if (fleetSprite) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
        } else {
          ctx.imageSmoothingEnabled = false;
        }
        ctx.drawImage(sprite, dx, dy, lockedW, lockedH);

        if (!locked && !fleetSprite) {
          ctx.save();
          ctx.translate(cx, cy + bobY);
          ctx.scale(lockedW / sprite.width, lockedH / sprite.height);
          drawCarExclusiveOverlay(ctx, carId, t, sprite.width, sprite.height, 0.72);
          ctx.restore();
        }
        ctx.restore();
      }

      if (locked) {
        ctx.fillStyle = 'rgba(11, 15, 20, 0.45)';
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(11, 15, 20, 0.94)';
        ctx.fillRect(cx - 17, cy - 15, 34, 30);
        ctx.strokeStyle = '#8A1538';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx - 16, cy - 14, 32, 28);
        ctx.strokeStyle = '#F5F7FA';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - 5, cy - 10, 10, 8);
        ctx.fillStyle = '#8A1538';
        ctx.fillRect(cx - 8, cy - 2, 16, 11);
        ctx.fillStyle = '#F5F7FA';
        ctx.fillRect(cx - 1.5, cy + 1, 3, 5);
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [carId, neonColor, locked, boxSize, fleetVersion]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden rounded-lg border bg-[#11171F] transition-colors ${
        locked ? 'border-[#8A1538]/70' : 'border-slate-800/90'
      } ${compact ? 'min-h-[164px]' : 'min-h-[172px] sm:min-h-[192px]'}`}
    >
      <canvas
        ref={canvasRef}
        width={boxSize.w}
        height={boxSize.h}
        data-testid="garage-stage-canvas"
        className="pixel-canvas block h-full w-full"
      />
    </div>
  );
};

export const GarageOverlay: React.FC<GarageOverlayProps> = ({
  settings,
  unlockedCars,
  economy,
  initialWorkshopOpen = false,
  isLandscape = false,
  onChangeSettings,
  onUpdateEconomy,
  onUiSound,
  onBack,
  onNextTrackSelect,
}) => {
  const initialCategory: 'base' | 'legendary' | 'workshop' = initialWorkshopOpen
    ? 'workshop'
    : CAR_SPECS[settings.carId]?.isLegendary
    ? 'legendary'
    : 'base';
  const [tab, setTab] = useState<'base' | 'legendary' | 'workshop'>(initialCategory);
  const [lastCarTab, setLastCarTab] = useState<'base' | 'legendary'>(
    CAR_SPECS[settings.carId]?.isLegendary ? 'legendary' : 'base'
  );
  const [previewCarId, setPreviewCarId] = useState<CarId>(settings.carId);

  const { rank } = useMemo(() => {
    const stats = loadCareerStats();
    const unlocks = loadUnlockState();
    const rp = computeCareerRank(stats, unlocks);
    return {
      rank: rp.rank,
    };
  }, [unlockedCars.length]);

  const unlockedSet = new Set<string>(unlockedCars);
  const isUnlocked = (cid: CarId) =>
    !CAR_SPECS[cid]?.isLegendary || unlockedSet.has(cid);

  const buildCarSelectionUpdate = (carId: CarId): Partial<GameSettings> => {
    const cell = getFleetSpriteCellForCar(carId);
    const selection: SelectedCarSpriteState = {
      carId,
      sheet: cell.sheet,
      col: cell.col,
      row: cell.row,
    };
    saveSelectedCarSprite(selection);
    return {
      carId,
      selectedCarSprite: selection,
    } as Partial<GameSettingsWithSprite>;
  };

  useEffect(() => {
    const spec = CAR_SPECS[settings.carId];
    if (!spec) return;
    setPreviewCarId(settings.carId);
    const carCat = spec.isLegendary ? 'legendary' : 'base';
    setLastCarTab(carCat);
    setTab((prev) => (prev === 'workshop' ? 'workshop' : carCat));

    if (!spec.isLegendary || unlockedSet.has(settings.carId)) {
      const expected = getFleetSpriteCellForCar(settings.carId);
      const currentSaved = (settings as GameSettingsWithSprite).selectedCarSprite;
      if (
        !currentSaved ||
        currentSaved.carId !== settings.carId ||
        currentSaved.sheet !== expected.sheet ||
        currentSaved.col !== expected.col ||
        currentSaved.row !== expected.row
      ) {
        onChangeSettings(buildCarSelectionUpdate(settings.carId));
      }
    }
  }, [settings.carId]);

  useEffect(() => {
    if (initialWorkshopOpen) {
      setTab('workshop');
    }
  }, [initialWorkshopOpen]);

  const activeCarListTab = tab === 'workshop' ? lastCarTab : tab;
  const activeRoster = activeCarListTab === 'base' ? CAR_ROSTER : LEGENDARY_CAR_ROSTER;
  const currentIdx = Math.max(
    0,
    activeRoster.findIndex((c) => c.id === previewCarId)
  );
  const currentCar =
    CAR_SPECS[previewCarId] ?? activeRoster[currentIdx] ?? activeRoster[0];
  const currentUnlocked = isUnlocked(currentCar.id);
  const globalNumber = ALL_CARS.findIndex((c) => c.id === currentCar.id) + 1;
  const activeNeonOpt = NEON_BY_ID[settings.neonColor];

  const equippedParts = useMemo(
    () => getEquippedPartsForCar(economy, currentCar.id),
    [economy, currentCar.id]
  );
  const effectiveCar = useMemo(
    () => computeEffectiveCarStats(currentCar, equippedParts),
    [currentCar, equippedParts]
  );

  const selectCar = (carId: CarId) => {
    setPreviewCarId(carId);
    if (isUnlocked(carId)) {
      onChangeSettings(buildCarSelectionUpdate(carId));
    }
  };

  const handleSwitchTab = (nextTab: 'base' | 'legendary' | 'workshop') => {
    onUiSound?.('toggle');
    if (nextTab === 'workshop') {
      setTab('workshop');
      return;
    }
    setLastCarTab(nextTab);
    setTab(nextTab);
    const list = nextTab === 'base' ? CAR_ROSTER : LEGENDARY_CAR_ROSTER;
    const equippedInTab = list.find((c) => c.id === settings.carId);
    const target = equippedInTab ?? list[0];
    setPreviewCarId(target.id);
    if (isUnlocked(target.id)) {
      onChangeSettings(buildCarSelectionUpdate(target.id));
    }
  };

  const cycleCar = (delta: -1 | 1) => {
    const nextIdx = (currentIdx + delta + activeRoster.length) % activeRoster.length;
    selectCar(activeRoster[nextIdx].id);
  };

  const segmentedTabsBar = (
    <div className="grid grid-cols-3 gap-1.5">
      <button
        type="button"
        data-testid="garage-tab-base"
        onClick={() => handleSwitchTab('base')}
        aria-pressed={tab === 'base'}
        className={`cursor-pointer relative overflow-hidden rounded-lg border px-2 py-2 font-motorsport-title text-[11px] uppercase tracking-wider transition-colors ${
          tab === 'base'
            ? 'border-[#008B5E]/80 bg-[#11171F] text-[#F5F7FA]'
            : 'border-slate-800 bg-[#0d1219] text-slate-400 hover:border-slate-700 hover:text-slate-200'
        }`}
      >
        <span className="flex items-center justify-center gap-1 whitespace-nowrap">
          <Shield className={`h-3 w-3 shrink-0 ${tab === 'base' ? 'text-emerald-300' : 'text-slate-500'}`} />
          <span>BASE (6)</span>
        </span>
        {tab === 'base' && (
          <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#008B5E]" />
        )}
      </button>

      <button
        type="button"
        data-testid="garage-tab-legendary"
        onClick={() => handleSwitchTab('legendary')}
        aria-pressed={tab === 'legendary'}
        className={`cursor-pointer relative overflow-hidden rounded-lg border px-2 py-2 font-motorsport-title text-[11px] uppercase tracking-wider transition-colors ${
          tab === 'legendary'
            ? 'border-[#8A1538] bg-[#161015] text-[#F5F7FA]'
            : 'border-slate-800 bg-[#0d1219] text-slate-400 hover:border-slate-700 hover:text-slate-200'
        }`}
      >
        <span className="flex items-center justify-center gap-1 whitespace-nowrap tabular-nums">
          <Sparkles className={`h-3 w-3 shrink-0 ${tab === 'legendary' ? 'text-rose-200' : 'text-slate-500'}`} />
          <span>LEND. ({unlockedCars.length}/{LEGENDARY_CAR_ROSTER.length})</span>
        </span>
        {tab === 'legendary' && (
          <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#8A1538]" />
        )}
      </button>

      <button
        type="button"
        data-testid="garage-tab-workshop"
        onClick={() => handleSwitchTab('workshop')}
        aria-pressed={tab === 'workshop'}
        className={`cursor-pointer relative overflow-hidden rounded-lg border px-2 py-2 font-motorsport-title text-[11px] uppercase tracking-wider transition-colors ${
          tab === 'workshop'
            ? 'border-[#008B5E] bg-[#0e1b17] text-[#F5F7FA]'
            : 'border-slate-800 bg-[#0d1219] text-slate-400 hover:border-slate-700 hover:text-slate-200'
        }`}
      >
        <span className="flex items-center justify-center gap-1 whitespace-nowrap tabular-nums">
          <Wrench className={`h-3 w-3 shrink-0 ${tab === 'workshop' ? 'text-emerald-300' : 'text-slate-500'}`} />
          <span>OFICINA ({equippedParts.length}/4)</span>
        </span>
        {tab === 'workshop' && (
          <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#008B5E]" />
        )}
      </button>
    </div>
  );

  // Top header with live CR$ & Sucata economy readouts alongside compact Pilot Badge
  const topHeader = (
    <div className="relative z-10 shrink-0 border-b border-slate-800/90 bg-[#0B0F14]">
      <TricolorIdentityStripe className="h-1 w-full" />
      <header className="flex items-center justify-between gap-1.5 px-3 pt-2.5 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            data-menu-back="true"
            onClick={onBack}
            className="cursor-pointer shrink-0 rounded-lg border border-slate-700/80 bg-[#11171F] px-2 py-1.5 font-arcade text-[11px] font-bold uppercase tracking-wide text-[#F5F7FA] transition-colors hover:border-slate-500 hover:bg-[#161e29] active:scale-[0.98] whitespace-nowrap"
          >
            &lt; VOLTAR
          </button>

          <div className="flex items-baseline gap-1.5 min-w-0">
            <h2 className="font-motorsport-title text-sm sm:text-base uppercase tracking-wider text-[#F5F7FA] whitespace-nowrap">
              {tab === 'workshop' ? 'OFICINA' : 'GARAGEM'}
            </h2>
            <span className="hidden sm:inline font-arcade text-[11px] font-bold text-slate-400 tabular-nums shrink-0">
              #{String(globalNumber).padStart(2, '0')}/{ALL_CARS.length}
            </span>
          </div>
        </div>

        {/* Right Economy & Pilot Telemetry Slot */}
        <div
          data-testid="garage-header-economy-slot"
          className="flex items-center gap-1.5 shrink-0"
        >
          <div
            data-testid="garage-wallet-readout"
            className="flex items-center gap-2 rounded-lg border border-slate-700/80 bg-[#11171F] px-2.5 py-1 font-arcade text-[11px] font-bold tabular-nums"
          >
            <span className="text-emerald-300 whitespace-nowrap">
              {formatPtNumber(economy.credits)} <span className="text-[9.5px] text-slate-400">CR$</span>
            </span>
            <span className="h-3 w-[1px] bg-slate-700" aria-hidden="true" />
            <span className="text-[#F5F7FA] whitespace-nowrap">
              {formatPtNumber(economy.scrap)} <span className="text-[9.5px] text-rose-200">SUC</span>
            </span>
          </div>

          <div
            data-testid="pilot-badge-compact"
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-slate-700/75 bg-[#11171F] px-2 py-1"
          >
            <PixelHelmetIcon className="h-4 w-4 shrink-0" />
            <span className="font-arcade text-[10px] font-bold uppercase tracking-wide text-slate-300">
              {rank}
            </span>
          </div>
        </div>
      </header>

      <div className="px-3.5 pb-2.5">{segmentedTabsBar}</div>
    </div>
  );

  const showroomStageWithArrows = (compactStage = false) => (
    <div className="relative flex flex-1 min-h-[164px] items-stretch">
      <GarageStageCanvas
        carId={currentCar.id}
        accentColor={currentCar.accentColor}
        neonColor={settings.neonColor}
        locked={!currentUnlocked}
        compact={compactStage}
      />

      <button
        type="button"
        onClick={() => cycleCar(-1)}
        aria-label="Carro anterior"
        className="cursor-pointer absolute left-2.5 top-1/2 -translate-y-1/2 z-10 flex h-11 w-9 items-center justify-center rounded-lg border border-slate-700/85 bg-[#0B0F14]/88 font-arcade text-base font-bold text-[#F5F7FA] transition-colors hover:border-[#008B5E] hover:bg-[#161e29] active:scale-95"
      >
        &lt;
      </button>

      <button
        type="button"
        onClick={() => cycleCar(1)}
        aria-label="Próximo carro"
        className="cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 z-10 flex h-11 w-9 items-center justify-center rounded-lg border border-slate-700/85 bg-[#0B0F14]/88 font-arcade text-base font-bold text-[#F5F7FA] transition-colors hover:border-[#008B5E] hover:bg-[#161e29] active:scale-95"
      >
        &gt;
      </button>
    </div>
  );

  const unlockBanner = !currentUnlocked ? (
    <div
      data-testid="garage-lock-banner"
      className="flex items-center gap-2.5 rounded-lg border border-[#8A1538]/70 bg-[#8A1538]/18 px-3 py-2 text-left"
    >
      <Lock className="h-4 w-4 text-rose-200 shrink-0" />
      <div className="min-w-0">
        <div className="font-motorsport-title text-[10px] uppercase tracking-wider text-rose-200">
          LENDÁRIO BLOQUEADO
        </div>
        <div className="font-arcade text-xs font-medium text-[#F5F7FA] leading-snug">
          {currentCar.unlockRequirement}
        </div>
      </div>
    </div>
  ) : null;

  const neonSelectorRow = (
    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-800/90">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="font-arcade text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
          NEON
        </span>
        <span className="font-arcade text-[11px] font-bold uppercase tracking-wide text-[#F5F7FA] truncate">
          · {activeNeonOpt.label}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {NEON_OPTIONS.map((opt) => {
          const active = settings.neonColor === opt.id;
          const isOff = opt.id === 'off';
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeSettings({ neonColor: opt.id })}
              aria-pressed={active}
              aria-label={`Neon ${opt.label}`}
              title={`Neon ${opt.label}`}
              className={`cursor-pointer flex items-center gap-1.5 rounded border px-2 py-1 font-arcade text-[10.5px] font-bold uppercase tracking-wider transition-colors active:scale-95 ${
                active
                  ? 'border-[#008B5E] bg-[#101c1a] text-[#F5F7FA]'
                  : 'border-slate-700/80 bg-[#0B0F14] text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
            >
              <span
                className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                  isOff ? 'border border-slate-500 bg-slate-800' : ''
                }`}
                style={isOff ? undefined : { backgroundColor: opt.hex }}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{isOff ? 'OFF' : opt.label}</span>
              {isOff && <span className="sm:hidden text-[10px]">OFF</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  const carSpecSheetCard = (
    <div className="relative overflow-hidden flex flex-col gap-2.5 rounded-lg border border-slate-800/90 bg-[#11171F] p-3.5">
      <TricolorIdentityStripe className="absolute inset-x-0 top-0 h-[3px]" />

      <div className="flex flex-col gap-1 border-b border-slate-800/90 pb-2.5 pt-0.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-motorsport-title text-base sm:text-lg uppercase tracking-wide text-[#F5F7FA] truncate tabular-nums">
            {String(globalNumber).padStart(2, '0')}. {currentCar.name}
          </h3>
          <span className="rounded border border-slate-700/80 bg-[#0B0F14] px-2 py-0.5 font-arcade text-[10.5px] font-bold text-emerald-300 whitespace-nowrap shrink-0">
            {currentCar.drivetrain}
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-arcade text-xs font-medium text-slate-300 leading-snug">
          <Flame className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
          <span className="truncate">{currentCar.perkText}</span>
        </div>
      </div>

      {unlockBanner}

      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
        <BoostedStatBar
          label="VELOCIDADE"
          baseValue={currentCar.stats.speed}
          effectiveValue={effectiveCar.stats.speed}
        />
        <BoostedStatBar
          label="ACELERAÇÃO"
          baseValue={currentCar.stats.accel}
          effectiveValue={effectiveCar.stats.accel}
        />
        <BoostedStatBar
          label="CURVA"
          baseValue={currentCar.stats.grip}
          effectiveValue={effectiveCar.stats.grip}
        />
        <BoostedStatBar
          label="BLINDAGEM"
          baseValue={currentCar.stats.armor}
          effectiveValue={effectiveCar.stats.armor}
        />
      </div>

      {/* Equipped Parts & Active Set Bonus Summary Bar */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-800/90 pt-2">
        <div className="min-w-0 flex flex-col">
          <span className="font-arcade text-[10px] font-bold uppercase tracking-wider text-slate-400">
            PEÇAS ({equippedParts.length}/4)
            {effectiveCar.activeSets.length > 0 && (
              <span className="ml-1.5 text-emerald-300">
                · {effectiveCar.activeSets.map((s) => `${PART_FAMILY_BY_ID[s.family].shortName} ${s.count}/4`).join(' + ')}
              </span>
            )}
          </span>
          <span className="font-arcade text-[10.5px] font-medium text-slate-300 truncate">
            {equippedParts.length > 0
              ? equippedParts
                  .map((p) => `${PART_FAMILY_BY_ID[p.family].shortName} L${p.level}`)
                  .join(' · ')
              : 'Sem peças equipadas · Inventário compartilhado'}
          </span>
        </div>

        <button
          type="button"
          data-testid="garage-open-workshop-btn"
          onClick={() => handleSwitchTab('workshop')}
          className="cursor-pointer shrink-0 inline-flex items-center gap-1.5 rounded border border-[#008B5E]/70 bg-[#0e1b17] px-2.5 py-1.5 font-arcade text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 whitespace-nowrap transition-colors hover:bg-[#008B5E] hover:text-white active:scale-[0.98]"
        >
          <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>TUNAR</span>
        </button>
      </div>

      {neonSelectorRow}
    </div>
  );

  const topDownCarousel = (
    <div
      data-testid="garage-roster-strip"
      className="flex items-stretch gap-2 overflow-x-auto rounded-lg border border-slate-800/90 bg-[#0d1219] p-2"
    >
      {activeRoster.map((car) => {
        const num = ALL_CARS.findIndex((c) => c.id === car.id) + 1;
        const selected = car.id === currentCar.id;
        const unlocked = isUnlocked(car.id);
        return (
          <button
            key={car.id}
            type="button"
            title={`${String(num).padStart(2, '0')}. ${car.name}`}
            aria-label={`Selecionar ${car.name}${unlocked ? '' : ' bloqueado'}`}
            onClick={() => selectCar(car.id)}
            className={`relative overflow-hidden flex shrink-0 min-w-[110px] cursor-pointer flex-col items-center justify-between rounded-lg border px-2.5 py-1.5 transition-colors active:scale-[0.98] ${
              selected
                ? unlocked
                  ? 'border-[#008B5E] bg-[#101c1a] text-[#F5F7FA]'
                  : 'border-[#8A1538] bg-[#161015] text-rose-100'
                : unlocked
                ? 'border-slate-800 bg-[#11171F] text-slate-200 hover:border-slate-600'
                : 'border-slate-800/70 bg-[#0b0f14] text-slate-500 hover:border-slate-700'
            }`}
          >
            {selected && unlocked && (
              <TricolorIdentityStripe className="absolute inset-x-0 top-0 h-[2px]" />
            )}

            <div className="flex w-full items-center justify-between font-arcade text-[10px] font-bold leading-none tabular-nums">
              <span className={selected ? 'text-emerald-300' : 'text-slate-400'}>
                #{String(num).padStart(2, '0')}
              </span>
              {!unlocked ? (
                <Lock className="h-3 w-3 text-rose-300" />
              ) : selected ? (
                <span className="h-1.5 w-1.5 rounded-full bg-[#008B5E] shadow-[0_0_6px_rgba(0,139,94,0.9)]" />
              ) : null}
            </div>

            <CarTopDownThumb carId={car.id} locked={!unlocked} />

            <span className="w-full whitespace-nowrap text-center font-arcade text-[10.5px] font-bold uppercase tracking-wide leading-tight">
              {car.name}
            </span>
          </button>
        );
      })}
    </div>
  );

  const nextTrackButton = (
    <button
      type="button"
      data-menu-next="true"
      disabled={!currentUnlocked}
      onClick={onNextTrackSelect}
      className={`w-full rounded-lg border px-5 py-3 font-motorsport-title text-sm sm:text-base uppercase tracking-[0.14em] whitespace-nowrap transition-colors ${
        currentUnlocked
          ? 'cursor-pointer border-emerald-400/35 bg-[#008B5E] text-white shadow-[0_6px_18px_rgba(0,139,94,0.34)] hover:bg-[#00a36f] active:scale-[0.99]'
          : 'cursor-not-allowed border-slate-800 bg-[#11171F] text-slate-500'
      }`}
    >
      {currentUnlocked ? 'ESCOLHER PISTA ►' : 'BLOQUEADO · ESCOLHA OUTRO'}
    </button>
  );

  if (isLandscape) {
    return (
      <div
        data-testid="garage-overlay"
        className="pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between overflow-hidden bg-[#0B0F14]/96 backdrop-blur-md"
      >
        {topHeader}

        <div className="relative z-10 mx-auto flex w-full max-w-[920px] flex-1 min-h-0 flex-col justify-between gap-2.5 overflow-y-auto px-5 py-2.5">
          {tab === 'workshop' ? (
            <GarageWorkshopPanel
              car={currentCar}
              carLocked={!currentUnlocked}
              economy={economy}
              isLandscape
              onUpdateEconomy={onUpdateEconomy}
              onUiSound={onUiSound}
            />
          ) : (
            <>
              <div className="grid flex-1 min-h-0 grid-cols-[1.05fr_1fr] items-stretch gap-3">
                {showroomStageWithArrows(true)}
                {carSpecSheetCard}
              </div>
              {topDownCarousel}
            </>
          )}
        </div>

        <div className="relative z-10 mx-auto w-full max-w-[920px] border-t border-slate-800/90 bg-[#0B0F14] px-5 py-2.5 shrink-0">
          {nextTrackButton}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="garage-overlay"
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between overflow-hidden bg-[#0B0F14]/96 backdrop-blur-md"
    >
      {topHeader}

      <div className="relative z-10 flex flex-1 min-h-0 flex-col justify-between gap-2.5 overflow-y-auto px-3.5 py-2.5">
        {tab === 'workshop' ? (
          <GarageWorkshopPanel
            car={currentCar}
            carLocked={!currentUnlocked}
            economy={economy}
            isLandscape={false}
            onUpdateEconomy={onUpdateEconomy}
            onUiSound={onUiSound}
          />
        ) : (
          <>
            {showroomStageWithArrows(false)}
            {carSpecSheetCard}
            {topDownCarousel}
          </>
        )}
      </div>

      <div className="relative z-10 border-t border-slate-800/90 bg-[#0B0F14] px-3.5 py-2.5 shrink-0">
        {nextTrackButton}
      </div>
    </div>
  );
};
