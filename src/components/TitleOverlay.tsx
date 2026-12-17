import React, { useCallback, useMemo, useRef } from 'react';
import { Lock, Maximize2, Minimize2, Play, Volume2, VolumeX } from 'lucide-react';
import { computeCareerRank } from '../game/carDossier';
import {
  PLAYABLE_VEHICLES,
  PlayableVehicleId,
  PlayableVehicleSpec,
  getPlayableVehicle,
} from '../game/playableCars';
import { loadCareerStats } from '../game/stats';
import { loadUnlockState } from '../game/unlocks';

interface TitleOverlayProps {
  highScore: number;
  credits: number;
  scrap: number;
  unlockedLegendaryCount: number;
  tutorialEnabled: boolean;
  isLandscape: boolean;
  bgmMuted: boolean;
  isFullscreen: boolean;
  selectedVehicleId: PlayableVehicleId;
  onSelectVehicle: (vehicleId: PlayableVehicleId) => void;
  onQuickRace: () => void;
  onPressStart: () => void;
  onToggleBgm: () => void;
  onToggleFullscreen: () => void;
  onToggleTutorial: () => void;
  onUiToggleSound: () => void;
  onResetCareerStats: () => void;
  onRotateShowroom?: (deltaRad: number) => void;
  onShowroomDraggingChange?: (dragging: boolean) => void;
}

const STAT_ROWS: Array<{
  key: keyof PlayableVehicleSpec['stats'];
  label: string;
}> = [
  { key: 'speed', label: 'VELOCIDADE' },
  { key: 'accel', label: 'ACELERAÇÃO' },
  { key: 'handling', label: 'CURVA' },
  { key: 'armor', label: 'BLINDAGEM' },
];

const SEGMENT_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const PilotHelmetSvg: React.FC = () => (
  <svg
    viewBox="0 0 64 64"
    className="h-11 w-11 sm:h-12 sm:w-12 drop-shadow-[0_2px_6px_rgba(56,189,248,0.45)]"
    aria-hidden="true"
  >
    {/* Outer Helmet Shell */}
    <path
      d="M12 37 C12 20, 22 11, 35 11 C46 11, 53 19, 53 31 L55 39 C55 44, 50 48, 43 49 L22 49 C15 49, 12 44, 12 37 Z"
      fill="#e2e8f0"
      stroke="#0f172a"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
    {/* Racing Top Stripe */}
    <path
      d="M27 12 C34 11, 41 13, 46 18 L41 21 C37 17, 32 16, 26 16 Z"
      fill="#38bdf8"
    />
    {/* Dark Tinted Visor */}
    <path
      d="M31 24 L51 24 C53 28, 53 33, 50 37 L33 37 C29 34, 29 27, 31 24 Z"
      fill="#0b1324"
      stroke="#38bdf8"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    {/* Visor Specular Reflection */}
    <path
      d="M35 27 L47 27 L45 30 L34 30 Z"
      fill="#7dd3fc"
      opacity="0.72"
    />
    {/* Chin Guard Vent & Ear Pivot */}
    <circle cx="24" cy="35" r="4.2" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />
    <rect x="37" y="42" width="11" height="3" rx="1.5" fill="#1e293b" />
    {/* Collar Base */}
    <path
      d="M17 48 L47 48 L45 53 L19 53 Z"
      fill="#1e293b"
      stroke="#0f172a"
      strokeWidth="1.6"
    />
  </svg>
);

const CarMiniThumbnail: React.FC<{ vehicle: PlayableVehicleSpec; selected: boolean }> = ({
  vehicle,
  selected,
}) => {
  const bodyColor = vehicle.paintHex;
  const accent = vehicle.accentColor;

  return (
    <svg
      viewBox="0 0 112 46"
      className="h-7 w-full max-w-[92px] sm:h-9 sm:max-w-[106px]"
      aria-hidden="true"
    >
      {/* Subtle Under-Car Shadow */}
      <ellipse cx="56" cy="39.5" rx="44" ry="4" fill="#020617" opacity="0.78" />

      {vehicle.id === 'torino' && (
        <>
          {/* Compact boxy widebody rally hatch + roof spoiler */}
          <path
            d="M14 29 L17 20 L29 18 L40 10 L71 10 L82 18 L97 21 L99 30 L95 34 L16 34 Z"
            fill={bodyColor}
            stroke="#090d16"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Roof spoiler */}
          <path d="M70 10 L81 7 L82 11 L73 12 Z" fill="#111827" />
          {/* Dark rally side stripe */}
          <rect x="20" y="25.5" width="72" height="3.2" fill="#111827" opacity="0.82" />
          {/* Cabin glass */}
          <path d="M41 12.5 L68 12.5 L76 19 L34 19 Z" fill="#0f172a" stroke="#64748b" strokeWidth="1" />
          <rect x="93" y="22.5" width="5" height="3.5" rx="0.8" fill="#fef08a" />
          <rect x="14" y="22.5" width="4" height="4" rx="0.8" fill="#ef4444" />
        </>
      )}

      {vehicle.id === 'blackbird' && (
        <>
          {/* BLUEBIRD V8 (#43 Petty Blue) NASCAR Aero Warrior — pointed nosecone + tall rear tower wing */}
          {/* Tall rear aerodynamic wing tower + airfoil blade with white/gold tip */}
          <path
            d="M17 20 L11 7 L15 7 L21 20 Z"
            fill={bodyColor}
            stroke="#0c4a6e"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <rect x="8.5" y="5.5" width="9.5" height="2.6" rx="1" fill="#f8fafc" stroke="#0c4a6e" strokeWidth="1" />
          <rect x="11" y="7.8" width="5.5" height="1" fill="#facc15" />
          {/* Long-hood Aero Warrior chassis with sculpted Superbird nosecone */}
          <path
            d="M11 29 L13 20 L34 19 L46 11.5 L70 11.5 L83 19 L97 21 L104 26 L102 31 L96 34 L14 34 Z"
            fill={bodyColor}
            stroke="#0c4a6e"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* White + Crimson Mopar rear tail-band */}
          <rect x="17" y="19.5" width="4.4" height="13.5" fill="#f8fafc" />
          <rect x="16.2" y="19.5" width="1.1" height="13.5" fill="#dc2626" />
          <rect x="21.1" y="19.5" width="1.1" height="13.5" fill="#dc2626" />
          {/* Dual horizontal white + gold side stripe */}
          <rect x="22" y="25.2" width="76" height="1.8" fill="#f8fafc" />
          <rect x="22" y="27.0" width="76" height="1.4" fill="#facc15" />
          {/* #43 crisp white door badge hint */}
          <rect x="51" y="21.5" width="11" height="6.8" rx="1" fill="#f8fafc" stroke="#0c4a6e" strokeWidth="0.9" />
          {/* Tinted NASCAR cabin glass */}
          <path d="M47 13.5 L68 13.5 L78 19.5 L40 19.5 Z" fill="#0c192c" stroke="#38bdf8" strokeWidth="0.9" />
          {/* Amber nosecone aux lamp & Mopar red taillight */}
          <rect x="98.5" y="27.2" width="4" height="2.4" rx="0.5" fill="#f59e0b" />
          <rect x="11.5" y="22.5" width="4" height="3.6" fill="#ef4444" />
        </>
      )}

      {vehicle.id === 'champs' && (
        <>
          {/* Rounded classic compact coupe with racing roundel */}
          <path
            d="M15 30 C16 21, 24 19, 34 18 C40 10, 52 8, 66 9 C78 10, 84 17, 94 21 C99 23, 100 29, 97 34 L17 34 Z"
            fill={bodyColor}
            stroke="#0f172a"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Classic blue/red twin stripe + roundel */}
          <rect x="18" y="26" width="76" height="2.4" fill="#ef4444" />
          <rect x="18" y="28.4" width="76" height="1.8" fill="#2563eb" />
          <circle cx="57" cy="24.5" r="5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" />
          <path d="M41 12.5 C50 10.5, 64 11, 74 14 L78 19 L37 19 Z" fill="#0f172a" stroke="#94a3b8" strokeWidth="1" />
          <circle cx="94" cy="23.5" r="2.2" fill="#fef08a" />
          <rect x="16" y="23.5" width="3.5" height="3.5" rx="1" fill="#ef4444" />
        </>
      )}

      {vehicle.id === 'chrono' && (
        <>
          {/* Ferrari F40 Competizione Rosso Corsa (#e61c24) + #0f172a aero trim + #40 roundel */}
          <path
            d="M11 22 L12.5 11.5 L20.5 11.5 L21.5 22 Z"
            fill={bodyColor}
            stroke={accent}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect x="10.2" y="10.2" width="11.5" height="2.4" rx="0.7" fill={bodyColor} stroke={accent} strokeWidth="1" />
          <rect x="9.8" y="9.4" width="2.4" height="1.4" fill={accent} />
          {/* Low wedge F40 Competizione silhouette */}
          <path
            d="M11 30 L13 21 C24 19.5, 36 18.5, 46 13 C55 10.5, 67 11, 76 16.5 L92 21.5 L103 26.5 L102 31.5 L96 34 L13 34 Z"
            fill={bodyColor}
            stroke={accent}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Carbon front splitter, side skirt & rear diffuser */}
          <rect x="89" y="32" width="15" height="2.2" rx="0.6" fill={accent} />
          <rect x="38" y="32.2" width="38" height="1.8" fill={accent} />
          <rect x="11" y="31" width="11" height="2.8" rx="0.6" fill={accent} />
          {/* Door #40 roundel & rear fender NACA duct */}
          <circle cx="57" cy="25.2" r="4.4" fill="#ffffff" stroke={accent} strokeWidth="1" />
          <path d="M31 22 L42 21 L41 24.8 L30 24.8 Z" fill={accent} />
          {/* Smoked cabin & slotted rear engine glass */}
          <path d="M47 13.5 C55 11.8, 66 12.2, 73 16.2 L81 20 L42 20 Z" fill={accent} stroke="#475569" strokeWidth="0.9" />
          <line x1="33" y1="18.2" x2="43" y2="15.2" stroke={accent} strokeWidth="1.6" />
          <line x1="27" y1="19.5" x2="36" y2="17" stroke={accent} strokeWidth="1.5" />
          {/* Lower recessed front lamp & classic round red taillight */}
          <rect x="96.5" y="26.5" width="5.4" height="2.6" rx="0.6" fill="#f8fafc" stroke={accent} strokeWidth="0.6" />
          <circle cx="14.5" cy="24.5" r="2.2" fill="#ef4444" stroke={accent} strokeWidth="0.7" />
        </>
      )}

      {vehicle.id === 'shadow' && (
        <>
          {/* Rounded 1964 Ford GT40 Le Mans — Silver (#cbd5e1) + Crimson (#dc2626) accent + #64 roundel */}
          <path
            d="M11 30 L14 21 C24 19, 36 18, 46 13 C55 10.5, 68 11, 77 15 L91 20 C98 22, 102 25, 102 30 L96 34 L14 34 Z"
            fill={bodyColor}
            stroke="#0f172a"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Graphite & crimson lower Le Mans sill stripe */}
          <rect x="20" y="27.2" width="72" height="2.2" fill="#11151d" />
          <rect x="20" y="29.4" width="72" height="1.2" fill={accent} />
          {/* Side intake scoop & white #64 door roundel */}
          <path d="M31 21.5 L42 20.5 L41 25.5 L30 25.5 Z" fill="#0f172a" />
          <circle cx="57" cy="24.2" r="4.6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.1" />
          {/* Low GT40 arched greenhouse glass */}
          <path d="M48 13.5 C56 12, 67 12.5, 74 15.5 L81 19.5 L43 19.5 Z" fill="#0f172a" stroke="#475569" strokeWidth="1" />
          {/* Covered acrylic headlight & crimson Kammback taillight */}
          <path d="M92 21.2 L99.5 23.6 L98 25.8 L90.8 23.4 Z" fill="#e0f2fe" stroke="#475569" strokeWidth="0.7" />
          <rect x="11.5" y="23" width="4.2" height="3.2" rx="0.8" fill={accent} />
        </>
      )}

      {vehicle.id === 'vulcan' && (
        <>
          {/* Cab-forward longtail XJ220 supercar in British Racing Green (#0d5c3e) + Champagne Gold (#d4af37) */}
          <path
            d="M8 29 L11 21 C22 19.5, 36 18.5, 47 13 C56 10.5, 69 11, 79 16.5 L94 21 C100 23, 104 26, 103 30.5 L97 34 L12 34 Z"
            fill={bodyColor}
            stroke="#0f172a"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Low integrated XJ220 rear wing */}
          <path d="M10 18.5 L20 18 L19 20.5 L11 21 Z" fill={bodyColor} stroke="#0f172a" strokeWidth="1.2" />
          {/* Champagne gold sill fillet (#d4af37) */}
          <rect x="20" y="29" width="72" height="1.8" fill={accent} opacity="0.95" />
          {/* 3D side intake with twin British Racing Green strakes */}
          <path d="M29 23.5 L46 22.8 L45 27.6 L28 27.6 Z" fill="#06080e" />
          <rect x="30" y="24.5" width="14" height="1" fill={bodyColor} />
          <rect x="30" y="26.1" width="14" height="1" fill={bodyColor} />
          {/* Continuous panoramic teardrop canopy */}
          <path d="M48 13.5 C57 11.8, 68 12.2, 76 16 L84 20 L42 20 Z" fill="#0c1420" stroke={accent} strokeWidth="0.85" />
          {/* Flush covered headlight & slatted crimson taillight */}
          <path d="M90 21.5 L98.5 24 L97 25.8 L89 23.3 Z" fill="#e0f2fe" opacity="0.92" />
          <rect x="9.5" y="22.5" width="4.5" height="3.2" fill="#ef4444" />
        </>
      )}

      {/* Grounded Front & Rear Alloy Wheels */}
      <circle cx="32" cy="34" r="6.8" fill="#0f172a" stroke="#020617" strokeWidth="1.5" />
      <circle cx="32" cy="34" r="3.4" fill={selected ? '#a7f3d0' : '#94a3b8'} />
      <circle cx="81" cy="34" r="6.8" fill="#0f172a" stroke="#020617" strokeWidth="1.5" />
      <circle cx="81" cy="34" r="3.4" fill={selected ? '#a7f3d0' : '#94a3b8'} />
    </svg>
  );
};

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  bgmMuted,
  isFullscreen,
  selectedVehicleId,
  onSelectVehicle,
  onQuickRace,
  onToggleBgm,
  onToggleFullscreen,
  onRotateShowroom,
  onShowroomDraggingChange,
}) => {
  const activeVehicle = getPlayableVehicle(selectedVehicleId);
  const unlockedCount = useMemo(
    () => PLAYABLE_VEHICLES.filter((v) => v.unlocked).length,
    []
  );

  const careerRank = useMemo(() => {
    const stats = loadCareerStats();
    const unlocks = loadUnlockState();
    return computeCareerRank(stats, unlocks);
  }, []);

  // Horizontal pointer drag on the open center showroom rotates the 3D turntable smoothly
  const dragPointerIdRef = useRef<number | null>(null);
  const dragLastXRef = useRef(0);

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragPointerIdRef.current = e.pointerId;
      dragLastXRef.current = e.clientX;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      onShowroomDraggingChange?.(true);
    },
    [onShowroomDraggingChange]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragPointerIdRef.current !== e.pointerId) return;
      const dx = e.clientX - dragLastXRef.current;
      dragLastXRef.current = e.clientX;
      if (dx !== 0) {
        onRotateShowroom?.(dx * 0.0085);
      }
    },
    [onRotateShowroom]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragPointerIdRef.current !== e.pointerId) return;
      dragPointerIdRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      onShowroomDraggingChange?.(false);
    },
    [onShowroomDraggingChange]
  );

  const stopStageDrag = useCallback((e: React.PointerEvent) => {
    e.stopPropagation();
  }, []);

  return (
    <div
      data-testid="title-overlay"
      className="absolute inset-0 z-20 flex h-full w-full flex-col justify-between overflow-hidden select-none text-white"
    >
      {/* Interactive transparent 3D turntable drag layer behind UI flanks */}
      <div
        data-testid="showroom-drag-surface"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        className="absolute inset-0 z-0 cursor-grab touch-none active:cursor-grabbing"
        aria-label="Arraste horizontalmente para girar o carro em 360 graus"
      />

      {/* TOP BAR: Centered GARAGEM SHOWROOM title + Compact Audio & Fullscreen buttons on right */}
      <header className="pointer-events-none relative z-10 flex w-full shrink-0 items-start justify-between px-3 pt-2 sm:px-5 sm:pt-3">
        {/* Left symmetry spacer */}
        <div className="w-[82px] shrink-0 sm:w-[116px]" aria-hidden="true" />

        {/* Centered Showroom Title */}
        <div className="flex flex-col items-center text-center">
          <h1 className="font-black italic tracking-[0.14em] uppercase text-white text-base sm:text-2xl md:text-[26px] leading-none drop-shadow-[0_2px_12px_rgba(34,211,238,0.45)]">
            GARAGEM SHOWROOM
          </h1>
          <div className="mt-1 flex items-center gap-2">
            <span className="h-[1.5px] w-5 bg-cyan-400/70 sm:w-8" />
            <p className="text-[9px] sm:text-[11px] font-bold tracking-[0.26em] uppercase text-cyan-300">
              SELECIONE SEU CARRO
            </p>
            <span className="h-[1.5px] w-5 bg-cyan-400/70 sm:w-8" />
          </div>
        </div>

        {/* Top-Right Compact Audio & Fullscreen Buttons */}
        <div
          onPointerDown={stopStageDrag}
          className="pointer-events-auto flex w-[82px] shrink-0 items-center justify-end gap-1.5 sm:w-[116px] sm:gap-2"
        >
          <button
            type="button"
            data-testid="title-bgm-toggle"
            onClick={onToggleBgm}
            aria-label={bgmMuted ? 'Ativar música e som' : 'Silenciar música e som'}
            title={bgmMuted ? 'Som desativado' : 'Som ativado'}
            className={`flex h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 items-center justify-center gap-1.5 rounded-lg border text-[10px] font-bold tracking-wider uppercase transition-colors cursor-pointer ${
              bgmMuted
                ? 'border-slate-600/80 bg-[#09111f]/90 text-slate-400 hover:border-slate-400 hover:text-slate-200'
                : 'border-cyan-400/60 bg-[#091526]/90 text-cyan-200 hover:border-cyan-300 hover:bg-[#0d1f38]'
            }`}
          >
            {bgmMuted ? <VolumeX className="h-4 w-4 shrink-0" /> : <Volume2 className="h-4 w-4 shrink-0" />}
            <span className="hidden sm:inline">{bgmMuted ? 'MUDO' : 'SOM'}</span>
          </button>

          <button
            type="button"
            data-testid="title-fullscreen-toggle"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-cyan-400/60 bg-[#091526]/90 text-cyan-200 transition-colors hover:border-cyan-300 hover:bg-[#0d1f38] cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* MIDDLE ROW: Left 4 Segmented Attribute Bars | Clear 3D Car Center | Right Driver Badge + CORRER CTA */}
      <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 items-center justify-between px-3 py-1 sm:px-5">
        {/* LEFT FLANK: 4 Segmented Attribute Bars (Cyan Frames + Green Segments) */}
        <aside
          onPointerDown={stopStageDrag}
          aria-label="Atributos do veículo selecionado"
          className="pointer-events-auto w-[148px] shrink-0 sm:w-[192px] md:w-[218px] rounded-xl border border-cyan-400/50 bg-[#08101e]/88 p-2 sm:p-3 shadow-[0_0_24px_rgba(8,145,178,0.2)]"
        >
          <div className="mb-1.5 sm:mb-2.5 flex items-baseline justify-between border-b border-cyan-400/25 pb-1">
            <span className="truncate text-[10px] sm:text-xs font-black italic tracking-wider uppercase text-white">
              {activeVehicle.name}
            </span>
            <span className="ml-1.5 shrink-0 text-[8px] sm:text-[9px] font-bold tracking-widest uppercase text-cyan-300/80">
              SPEC
            </span>
          </div>

          <div className="flex flex-col gap-1.5 sm:gap-2.5">
            {STAT_ROWS.map((row) => {
              const value = activeVehicle.stats[row.key];
              return (
                <div key={row.key} className="flex flex-col gap-0.5 sm:gap-1">
                  <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-extrabold tracking-[0.12em] uppercase">
                    <span className="text-cyan-200">{row.label}</span>
                    <span className="font-mono tabular-nums text-emerald-300">{value}/10</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={row.label}
                    aria-valuenow={value}
                    aria-valuemin={0}
                    aria-valuemax={10}
                    className="grid grid-cols-10 gap-[2px] rounded-[4px] border border-cyan-400/75 bg-[#040913] p-[2.5px] sm:p-[3px]"
                  >
                    {SEGMENT_INDICES.map((seg) => {
                      const filled = seg < value;
                      return (
                        <span
                          key={seg}
                          className={`h-2 sm:h-2.5 rounded-[1px] transition-colors duration-150 ${
                            filled
                              ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]'
                              : 'bg-slate-800/85'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* CENTER STAGE: 100% Unobstructed view of the 3D car on the glowing turntable */}
        <div className="pointer-events-none flex-1" aria-hidden="true" />

        {/* RIGHT FLANK: Stylized Pilot Badge (Crachá) + Prominent CORRER CTA */}
        <aside
          onPointerDown={stopStageDrag}
          className="pointer-events-auto flex w-[144px] shrink-0 flex-col gap-2 sm:w-[180px] sm:gap-2.5 md:w-[198px]"
        >
          {/* Crachá de Piloto com Presilha Superior */}
          <div className="relative pt-2.5">
            {/* Top Metallic Lanyard Clip (Presilha) */}
            <div
              className="absolute left-1/2 top-0 z-10 flex -translate-x-1/2 flex-col items-center"
              aria-hidden="true"
            >
              <div className="h-2 w-7 rounded-t-md border border-slate-400/80 bg-slate-600 shadow-sm" />
              <div className="-mt-0.5 h-2 w-10 rounded-b-sm border border-sky-300/60 bg-slate-800" />
            </div>

            {/* Badge Card Body */}
            <div
              data-testid="pilot-badge"
              className="flex flex-col items-center rounded-xl border-2 border-sky-400/80 bg-[#091426]/92 px-2 pb-2 pt-3 sm:px-3 sm:pb-2.5 sm:pt-3.5 text-center shadow-[0_0_22px_rgba(56,189,248,0.24)]"
            >
              {/* Punch Slot */}
              <div className="mb-1 h-1.5 w-8 rounded-full border border-sky-400/45 bg-[#030712]" />

              <span className="text-[8px] sm:text-[9px] font-bold tracking-[0.22em] uppercase text-sky-300/85">
                CRACHÁ DE PILOTO
              </span>

              {/* Stylized Racing Helmet Emblem */}
              <div className="my-1 sm:my-1.5 flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border border-sky-400/60 bg-[#0e1f3a]">
                <PilotHelmetSvg />
              </div>

              <div className="w-full rounded-md border border-sky-400/35 bg-[#050c19] px-1.5 py-1">
                <p className="truncate text-[9px] sm:text-[10px] font-black tracking-[0.08em] uppercase text-sky-200">
                  PATENTE: <span className="text-white">{careerRank.rank}</span>
                </p>
                <p className="mt-0.5 font-mono text-[9px] sm:text-[10px] font-bold tabular-nums tracking-wider text-cyan-300">
                  {unlockedCount}/{PLAYABLE_VEHICLES.length} CARROS
                </p>
              </div>
            </div>
          </div>

          {/* Primary CORRER CTA Button */}
          <button
            type="button"
            data-testid="title-start-btn"
            disabled={!activeVehicle.unlocked}
            onClick={onQuickRace}
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-emerald-200/85 bg-gradient-to-b from-emerald-400 to-emerald-600 px-3 py-2 sm:py-2.5 text-sm sm:text-base font-black italic tracking-[0.16em] uppercase text-slate-950 shadow-[0_0_24px_rgba(16,185,129,0.52)] transition-transform hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Play className="h-4 w-4 sm:h-5 sm:w-5 fill-slate-950 stroke-slate-950" />
            <span>CORRER</span>
          </button>
        </aside>
      </div>

      {/* BOTTOM HORIZONTAL SELECTION BAR: All 6 Cars in 1 Compact Row */}
      <footer
        onPointerDown={stopStageDrag}
        className="pointer-events-auto relative z-10 w-full shrink-0 px-3 pb-2 pt-1 sm:px-5 sm:pb-3"
      >
        <div
          role="listbox"
          aria-label="Lista de carros da garagem"
          className="mx-auto grid w-full max-w-[960px] grid-cols-6 gap-1.5 sm:gap-2"
        >
          {PLAYABLE_VEHICLES.map((vehicle) => {
            const isSelected = vehicle.id === activeVehicle.id;
            const isLocked = !vehicle.unlocked;
            return (
              <button
                key={vehicle.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-testid={`vehicle-card-${vehicle.id}`}
                onClick={() => onSelectVehicle(vehicle.id)}
                className={`relative flex flex-col items-center justify-between overflow-hidden rounded-lg px-1 py-1 sm:px-2 sm:py-1.5 transition-all cursor-pointer ${
                  isSelected
                    ? 'border-2 border-emerald-400 bg-[#0b1f27]/95 shadow-[0_0_18px_rgba(52,211,153,0.42)]'
                    : 'border border-cyan-500/35 bg-[#08101e]/90 hover:border-cyan-300/75 hover:bg-[#0d192d]/95'
                } ${isLocked ? 'opacity-70' : ''}`}
              >
                {/* Selected top neon-green bar accent */}
                {isSelected && (
                  <span
                    className="absolute inset-x-0 top-0 h-[2.5px] bg-emerald-400"
                    aria-hidden="true"
                  />
                )}

                {/* Discreet Lock Icon ONLY when unlocked === false */}
                {isLocked && (
                  <span
                    className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded bg-slate-950/90 text-amber-300"
                    title="Bloqueado"
                  >
                    <Lock className="h-2.5 w-2.5" />
                  </span>
                )}

                <CarMiniThumbnail vehicle={vehicle} selected={isSelected} />

                <span
                  className={`mt-0.5 w-full truncate text-center text-[8px] sm:text-[10px] md:text-[11px] font-black tracking-[0.06em] uppercase ${
                    isSelected ? 'text-emerald-300' : 'text-slate-200'
                  }`}
                >
                  {vehicle.name}
                </span>
              </button>
            );
          })}
        </div>
      </footer>
    </div>
  );
};
