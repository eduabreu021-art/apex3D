import React from 'react';
import { computeCareerRank } from '../game/carDossier';
import { ALL_CARS } from '../game/stages';
import { formatPtNumber, loadCareerStats } from '../game/stats';
import { loadUnlockState } from '../game/unlocks';
import { PixelHelmetIcon, TricolorIdentityStripe } from './ArcadeHeader';
import { DossierModal } from './DossierModal';
import { TacticalManualModal } from './TacticalManualModal';

interface TitleOverlayProps {
  highScore: number;
  credits?: number;
  scrap?: number;
  unlockedLegendaryCount?: number;
  tutorialEnabled?: boolean;
  isLandscape?: boolean;
  onPressStart: () => void;
  onToggleTutorial?: () => void;
  onUiToggleSound?: () => void;
  onResetCareerStats?: () => void;
}

export const ApexLogoSvg: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <svg
    viewBox="0 0 460 132"
    className={`${
      compact ? 'w-[244px] sm:w-[290px]' : 'w-[280px] sm:w-[360px]'
    } drop-shadow-[0_6px_0_#05080d] select-none overflow-visible`}
    role="img"
    aria-label="APEX '96 — World Arcade Edition"
  >
    <defs>
      {/* Brushed motorsport metallic silver/white for APEX */}
      <linearGradient id="apexCockpitSteel" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="34%" stopColor="#f5f7fa" />
        <stop offset="52%" stopColor="#cbd5e1" />
        <stop offset="72%" stopColor="#e2e8f0" />
        <stop offset="100%" stopColor="#94a3b8" />
      </linearGradient>

      {/* Rich Grená Motorsport Metallic for '96 */}
      <linearGradient id="apexGrena96" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fda4af" />
        <stop offset="28%" stopColor="#be185d" />
        <stop offset="54%" stopColor="#8a1538" />
        <stop offset="82%" stopColor="#9f1239" />
        <stop offset="100%" stopColor="#6b0f2a" />
      </linearGradient>
    </defs>

    {/* Subtle Tricolor speed accents on flanks */}
    <g opacity="0.95">
      <polygon points="14,32 54,32 50,36 10,36" fill="#8A1538" />
      <polygon points="6,42 46,42 42,46 2,46" fill="#F5F7FA" />
      <polygon points="16,52 50,52 46,56 12,56" fill="#008B5E" />

      <polygon points="406,32 446,32 442,36 402,36" fill="#008B5E" />
      <polygon points="414,42 454,42 450,46 410,46" fill="#F5F7FA" />
      <polygon points="408,52 444,52 440,56 404,56" fill="#8A1538" />
    </g>

    {/* Deep Carbon Extrusion */}
    <g transform="translate(6, 7) skewX(-12)">
      <text
        x="176"
        y="74"
        textAnchor="middle"
        fontFamily="'Chakra Petch', sans-serif"
        fontWeight="700"
        fontSize="74"
        letterSpacing="2"
        fill="#05080d"
        stroke="#05080d"
        strokeWidth="12"
        strokeLinejoin="miter"
      >
        APEX
      </text>
      <text
        x="354"
        y="74"
        textAnchor="middle"
        fontFamily="'Chakra Petch', sans-serif"
        fontWeight="700"
        fontSize="72"
        letterSpacing="-1"
        fill="#05080d"
        stroke="#05080d"
        strokeWidth="12"
        strokeLinejoin="miter"
      >
        &apos;96
      </text>
    </g>

    {/* Main Face: Metallic White APEX + Grená '96 */}
    <g transform="skewX(-12)">
      <text
        x="176"
        y="74"
        textAnchor="middle"
        fontFamily="'Chakra Petch', sans-serif"
        fontWeight="700"
        fontSize="74"
        letterSpacing="2"
        fill="url(#apexCockpitSteel)"
        stroke="#0b0f14"
        strokeWidth="5"
        strokeLinejoin="miter"
        paintOrder="stroke fill"
      >
        APEX
      </text>
      <text
        x="176"
        y="72.8"
        textAnchor="middle"
        fontFamily="'Chakra Petch', sans-serif"
        fontWeight="700"
        fontSize="74"
        letterSpacing="2"
        fill="none"
        stroke="#ffffff"
        strokeWidth="1"
        opacity="0.7"
      >
        APEX
      </text>

      <text
        x="354"
        y="74"
        textAnchor="middle"
        fontFamily="'Chakra Petch', sans-serif"
        fontWeight="700"
        fontSize="72"
        letterSpacing="-1"
        fill="url(#apexGrena96)"
        stroke="#0b0f14"
        strokeWidth="5"
        strokeLinejoin="miter"
        paintOrder="stroke fill"
      >
        &apos;96
      </text>
      <text
        x="354"
        y="72.8"
        textAnchor="middle"
        fontFamily="'Chakra Petch', sans-serif"
        fontWeight="700"
        fontSize="72"
        letterSpacing="-1"
        fill="none"
        stroke="#fda4af"
        strokeWidth="1"
        opacity="0.65"
      >
        &apos;96
      </text>
    </g>

    {/* Crisp Slanted Tricolor Racing Stripe */}
    <g transform="skewX(-12)">
      <rect x="86" y="86" width="102" height="4" fill="#8A1538" />
      <rect x="188" y="86" width="102" height="4" fill="#F5F7FA" />
      <rect x="290" y="86" width="102" height="4" fill="#008B5E" />
    </g>

    {/* Clean Carbon Sub-Ribbon: WORLD ARCADE EDITION */}
    <polygon
      points="76,97 400,97 390,123 66,123"
      fill="#0B0F14"
      stroke="#334155"
      strokeWidth="1.5"
    />
    <text
      x="233"
      y="115"
      textAnchor="middle"
      fontFamily="'Chakra Petch', sans-serif"
      fontWeight="700"
      fontSize="14.5"
      letterSpacing="3.2"
      fill="#F5F7FA"
    >
      WORLD ARCADE EDITION
    </text>
  </svg>
);

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  highScore,
  credits = 0,
  scrap = 0,
  unlockedLegendaryCount,
  tutorialEnabled = true,
  isLandscape = false,
  onPressStart,
  onToggleTutorial,
  onUiToggleSound,
  onResetCareerStats,
}) => {
  const [showHowToPlay, setShowHowToPlay] = React.useState(false);
  const [controlsTab, setControlsTab] = React.useState<'touch' | 'keyboard' | 'gamepad'>('touch');
  const [showDossier, setShowDossier] = React.useState(false);
  const [showManual, setShowManual] = React.useState(false);

  const { rank, totalCars } = React.useMemo(() => {
    const stats = loadCareerStats();
    const unlocks = loadUnlockState();
    const rp = computeCareerRank(stats, unlocks);
    const unlockedCount = unlockedLegendaryCount ?? unlocks.unlockedCars.length;
    return {
      rank: rp.rank,
      totalCars: 6 + unlockedCount,
    };
  }, [unlockedLegendaryCount]);

  React.useEffect(() => {
    if (!showHowToPlay && !showDossier) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.stopPropagation();
        setShowHowToPlay(false);
        setShowDossier(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [showHowToPlay, showDossier]);

  const handleOpenDossier = (e: React.MouseEvent) => {
    e.stopPropagation();
    onUiToggleSound?.();
    setShowHowToPlay(false);
    setShowDossier(true);
  };

  const handleCloseDossier = () => {
    onUiToggleSound?.();
    setShowDossier(false);
  };

  const activeControlItems: ReadonlyArray<{ badge: string; label: string }> =
    controlsTab === 'touch'
      ? [
          { badge: '<  >', label: 'Direção' },
          { badge: 'GÁS', label: 'Acelerar' },
          { badge: 'FREIO', label: 'Frear / Drift' },
          { badge: 'MARCHA', label: 'Trocar LO/HI' },
          { badge: 'NITRO', label: 'Turbo NOS' },
          { badge: 'PULSO', label: 'Jammer EMP' },
        ]
      : controlsTab === 'keyboard'
      ? [
          { badge: 'A/D · ◀▶', label: 'Direção' },
          { badge: 'W · ▲', label: 'Acelerar' },
          { badge: 'S · ▼', label: 'Frear / Drift' },
          { badge: 'ESPAÇO', label: 'Marcha LO/HI' },
          { badge: 'N · SHIFT', label: 'Turbo NOS' },
          { badge: 'E · J', label: 'Pulso EMP' },
        ]
      : [
          { badge: 'STICK', label: 'Direção' },
          { badge: 'R2 / RT', label: 'Acelerar' },
          { badge: 'L2 / LT', label: 'Frear / Drift' },
          { badge: 'X / A', label: 'Marcha LO/HI' },
          { badge: 'Y / R1', label: 'Turbo NOS' },
          { badge: 'START', label: 'Pausar' },
        ];

  const arcadeTechniques: ReadonlyArray<{ badge: string; text: string; tone: 'emerald' | 'grena' | 'neutral' }> = [
    {
      badge: 'FINA +NOS',
      text: 'Passe rente ao trânsito para recarregar o tanque de Nitro.',
      tone: 'emerald',
    },
    {
      badge: 'TAKEDOWN',
      text: 'Toque na traseira ou jogue rivais e viaturas nas muretas.',
      tone: 'grena',
    },
    {
      badge: 'MARCHA HI',
      text: 'Suba para HI perto de 215 km/h para superar 450 km/h.',
      tone: 'neutral',
    },
    {
      badge: 'PULSO EMP',
      text: 'Corta mira do helicóptero e afasta cercos policiais.',
      tone: 'emerald',
    },
  ];

  const howToPlayModal = showHowToPlay ? (
    <div
      data-testid="how-to-play-modal"
      onClick={(e) => {
        e.stopPropagation();
        onUiToggleSound?.();
        setShowHowToPlay(false);
      }}
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#06090e]/85 backdrop-blur-[4px] p-3"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="how-to-play-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[380px] overflow-hidden rounded-lg border border-slate-700/80 bg-[#0B0F14] text-left shadow-[0_24px_60px_rgba(0,0,0,0.88)]"
      >
        <TricolorIdentityStripe className="h-1.5 w-full" />

        <div className="p-4">
          <div className="flex items-center justify-between border-b border-slate-800/90 pb-2.5">
            <h2
              id="how-to-play-title"
              className="font-motorsport-title text-base uppercase tracking-wider text-[#F5F7FA]"
            >
              CONTROLES &amp; TÁTICAS
            </h2>
            <button
              type="button"
              onClick={() => {
                onUiToggleSound?.();
                setShowHowToPlay(false);
              }}
              aria-label="Fechar controles"
              className="cursor-pointer flex h-7 w-7 items-center justify-center rounded border border-slate-700/80 bg-[#11171F] font-arcade text-xs font-bold text-slate-300 transition-colors hover:border-slate-500 hover:bg-[#161e29] hover:text-white"
            >
              X
            </button>
          </div>

          <div className="mt-3">
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-800/90 bg-[#080c11] p-1">
              {(
                [
                  { id: 'touch', label: 'TOUCH' },
                  { id: 'keyboard', label: 'TECLADO' },
                  { id: 'gamepad', label: 'GAMEPAD' },
                ] as const
              ).map((tab) => {
                const active = controlsTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`controls-tab-${tab.id}`}
                    onClick={() => {
                      onUiToggleSound?.();
                      setControlsTab(tab.id);
                    }}
                    aria-selected={active}
                    className={`cursor-pointer rounded py-1.5 font-arcade text-xs font-bold uppercase tracking-wider transition-colors ${
                      active
                        ? 'bg-[#161e29] text-[#F5F7FA] border border-[#008B5E]/70'
                        : 'border border-transparent bg-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {activeControlItems.map((item) => (
                <div
                  key={item.badge}
                  className="flex items-center justify-between gap-2 rounded border border-slate-800/90 bg-[#11171F] px-2.5 py-2"
                >
                  <span className="shrink-0 rounded border border-slate-700/80 bg-[#0B0F14] px-1.5 py-0.5 font-arcade text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    {item.badge}
                  </span>
                  <span className="font-arcade text-xs font-medium text-slate-200 truncate">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3.5">
            <div className="mb-1.5 px-0.5 font-motorsport-title text-[11px] uppercase tracking-widest text-slate-400">
              TÉCNICAS DE PISTA
            </div>

            <div className="flex flex-col gap-1.5">
              {arcadeTechniques.map((tech) => (
                <div
                  key={tech.badge}
                  className="grid grid-cols-[86px_1fr] items-center gap-2.5 rounded border border-slate-800/90 bg-[#11171F] px-2.5 py-2"
                >
                  <span
                    className={`inline-flex items-center justify-center rounded border px-1.5 py-1 font-arcade text-[10px] font-bold uppercase tracking-wider text-center leading-none ${
                      tech.tone === 'emerald'
                        ? 'border-[#008B5E]/60 bg-[#008B5E]/15 text-emerald-300'
                        : tech.tone === 'grena'
                        ? 'border-[#8A1538]/70 bg-[#8A1538]/20 text-rose-200'
                        : 'border-slate-700/80 bg-[#0B0F14] text-[#F5F7FA]'
                    }`}
                  >
                    {tech.badge}
                  </span>
                  <span className="font-arcade text-xs font-medium leading-tight text-slate-200">
                    {tech.text}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onUiToggleSound?.();
              setShowHowToPlay(false);
            }}
            className="mt-4 w-full cursor-pointer rounded border border-emerald-400/35 bg-[#008B5E] py-2.5 font-motorsport-title text-sm uppercase tracking-[0.14em] text-white shadow-[0_4px_14px_rgba(0,139,94,0.35)] transition-colors hover:bg-[#00a36f] active:scale-[0.99]"
          >
            ENTENDIDO
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div
      data-testid="title-overlay"
      onClick={() => {
        if (!showHowToPlay && !showDossier && !showManual) {
          onPressStart();
        }
      }}
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col items-center justify-between px-3.5 py-3.5 sm:px-5 sm:py-4 cursor-pointer bg-[linear-gradient(180deg,rgba(6,9,14,0.58)_0%,rgba(6,9,14,0.12)_38%,rgba(6,9,14,0.14)_62%,rgba(6,9,14,0.72)_100%)]"
    >
      {/* Top Bar: Carbon HI-SCORE & Pilot Badge + Discreet ? Guide Button */}
      <div className="flex w-full flex-col items-center gap-2.5 sm:gap-3">
        <div className="flex w-full items-center justify-between gap-2">
          <div className="overflow-hidden rounded-lg border border-slate-700/80 bg-[#0B0F14]/88 backdrop-blur-md shadow-[0_6px_18px_rgba(0,0,0,0.5)]">
            <TricolorIdentityStripe className="h-[3px] w-full" />
            <div className="flex flex-col justify-center px-3 py-1.5">
              <div className="font-arcade text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400 leading-none">
                HI-SCORE
              </div>
              <div className="mt-1 font-score-mono text-xs sm:text-sm text-[#F5F7FA] tabular-nums leading-none">
                {highScore.toString().padStart(6, '0')}
              </div>
              <div
                data-testid="title-wallet-readout"
                className="mt-1 flex items-center gap-1.5 font-arcade text-[9.5px] font-bold tabular-nums leading-none"
              >
                <span className="text-emerald-300">{formatPtNumber(credits)} CR$</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-rose-200">{formatPtNumber(scrap)} SUC</span>
              </div>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-1.5 min-w-0"
          >
            <div
              data-testid="pilot-badge-compact"
              className="flex items-center gap-2 rounded-lg border border-slate-700/80 bg-[#0B0F14]/88 backdrop-blur-md px-3 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.5)]"
            >
              <PixelHelmetIcon className="h-6 w-6 shrink-0" />
              <div className="flex flex-col leading-none min-w-0">
                <span className="font-motorsport-title text-[11px] uppercase tracking-wider text-[#F5F7FA] truncate">
                  {rank}
                </span>
                <span className="mt-1 font-arcade text-[11px] font-bold text-emerald-300 tabular-nums whitespace-nowrap">
                  {totalCars}/{ALL_CARS.length} CARROS
                </span>
              </div>
            </div>

            <button
              type="button"
              data-testid="manual-btn-title"
              aria-label="Abrir Manual Tático"
              title="Manual Tático"
              onClick={(e) => {
                e.stopPropagation();
                onUiToggleSound?.();
                setShowHowToPlay(false);
                setShowDossier(false);
                setShowManual(true);
              }}
              className="cursor-pointer flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-700/85 bg-[#0B0F14]/90 backdrop-blur-md font-motorsport-title text-base text-emerald-300 shadow-[0_6px_18px_rgba(0,0,0,0.5)] transition-colors hover:border-[#008B5E] hover:bg-[#11171F] hover:text-white active:scale-[0.97]"
            >
              ?
            </button>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center text-center pt-1 sm:pt-2 px-5 py-2.5 rounded-2xl bg-[radial-gradient(ellipse_at_center,rgba(8,12,18,0.88)_0%,rgba(8,12,18,0.56)_62%,transparent_86%)]">
          <ApexLogoSvg compact={isLandscape} />
        </div>
      </div>

      {/* Bottom Cockpit Action Dock: Solid Emerald Primary CTA + Structured Graphite Secondary Row */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex flex-col items-center gap-2 pb-1 sm:pb-2 w-full max-w-[388px] rounded-2xl px-3 py-2.5 bg-[radial-gradient(ellipse_at_center,rgba(8,12,18,0.82)_0%,rgba(8,12,18,0.48)_68%,transparent_96%)]"
      >
        <button
          type="button"
          data-press-start="true"
          onClick={(e) => {
            e.stopPropagation();
            onPressStart();
          }}
          className="w-full cursor-pointer rounded-lg border border-emerald-400/40 bg-[#008B5E] px-5 py-3 font-motorsport-title text-base sm:text-lg uppercase tracking-[0.16em] text-white shadow-[0_8px_24px_rgba(0,139,94,0.38)] transition-colors duration-150 hover:bg-[#00a36f] active:scale-[0.99] whitespace-nowrap"
        >
          JOGAR
        </button>

        <div className="grid w-full grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="stats-btn"
            onClick={handleOpenDossier}
            className="cursor-pointer rounded-lg border border-slate-700/85 bg-[#11171F]/92 backdrop-blur-md px-3 py-2.5 font-arcade text-xs sm:text-sm font-bold uppercase tracking-wider text-[#F5F7FA] shadow-[0_4px_14px_rgba(0,0,0,0.45)] transition-colors duration-150 hover:border-[#8A1538]/85 hover:bg-[#161e29] active:scale-[0.98] whitespace-nowrap"
          >
            DOSSIÊ
          </button>

          <button
            type="button"
            data-testid="how-to-play-btn"
            onClick={(e) => {
              e.stopPropagation();
              onUiToggleSound?.();
              setShowDossier(false);
              setShowHowToPlay(true);
            }}
            className="cursor-pointer rounded-lg border border-slate-700/85 bg-[#11171F]/92 backdrop-blur-md px-3 py-2.5 font-arcade text-xs sm:text-sm font-bold uppercase tracking-wider text-[#F5F7FA] shadow-[0_4px_14px_rgba(0,0,0,0.45)] transition-colors duration-150 hover:border-[#8A1538]/85 hover:bg-[#161e29] active:scale-[0.98] whitespace-nowrap"
          >
            CONTROLES
          </button>
        </div>

        <button
          type="button"
          onClick={onPressStart}
          className="cursor-pointer mt-0.5 px-3 py-0.5 font-arcade text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-200/95 drop-shadow-[0_2px_4px_rgba(0,0,0,0.98)]"
        >
          TOQUE PARA INICIAR
        </button>
      </div>

      {howToPlayModal}
      <TacticalManualModal
        open={showManual}
        tutorialEnabled={tutorialEnabled}
        onToggleTutorial={() => {
          onUiToggleSound?.();
          onToggleTutorial?.();
        }}
        onClose={() => setShowManual(false)}
        onUiToggleSound={onUiToggleSound}
      />
      <DossierModal
        open={showDossier}
        tutorialEnabled={tutorialEnabled}
        onToggleTutorial={onToggleTutorial}
        onClose={handleCloseDossier}
        onUiToggleSound={onUiToggleSound}
        onResetAllData={onResetCareerStats}
      />
    </div>
  );
};
