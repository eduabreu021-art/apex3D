import { getActForStage, getTrackConfig, isBonusTrackId } from './stages';
import { getTrackTacticalSpec } from './tacticalCampaign';
import {
  AnyTrackId,
  BonusTrackId,
  CampaignGoalSnapshot,
  CampaignObjectiveSnapshot,
  GameMode,
  HudSnapshot,
  StageId,
} from './types';

export type ManualTabId = 'driving' | 'campaign' | 'police' | 'specials';

export type ManualItemTone = 'emerald' | 'grena' | 'neutral';

export type ManualIconKey =
  | 'gears'
  | 'drift'
  | 'nearmiss'
  | 'slipstream'
  | 'jump'
  | 'target'
  | 'goals'
  | 'trophy'
  | 'record'
  | 'wanted'
  | 'jammer'
  | 'evade'
  | 'tanker'
  | 'pitstop'
  | 'special'
  | 'legendary'
  | 'garage';

export interface TacticalManualItem {
  id: string;
  badge: string;
  title: string;
  description: string;
  tone: ManualItemTone;
  icon: ManualIconKey;
}

export interface TacticalManualTabSpec {
  id: ManualTabId;
  label: string;
  shortLabel: string;
  subtitle: string;
  items: readonly TacticalManualItem[];
}

export const TACTICAL_MANUAL_TABS: readonly TacticalManualTabSpec[] = [
  {
    id: 'driving',
    label: 'PILOTAGEM',
    shortLabel: 'PILOTAR',
    subtitle: 'Ritmo arcade, fluxo de ar e manobras de precisão',
    items: [
      {
        id: 'gears',
        badge: 'LO / HI',
        title: 'CÂMBIO DE 2 MARCHAS',
        description:
          'Arranque em LO até ~215 km/h e suba para HI para romper 450 km/h com torque limpo.',
        tone: 'neutral',
        icon: 'gears',
      },
      {
        id: 'drift',
        badge: 'DRIFT',
        title: 'DRIFT CONTROLADO',
        description:
          'Freie leve na entrada da curva e contra-esterce na saída para preservar velocidade.',
        tone: 'neutral',
        icon: 'drift',
      },
      {
        id: 'nearmiss',
        badge: 'FINA +NOS',
        title: 'FINA LIMPA vs. EXTREMA',
        description:
          'Ultrapassar rente (≤19px) gera +NOS; passar a ≤6,5px ativa FINA EXTREMA com bônus máximo.',
        tone: 'emerald',
        icon: 'nearmiss',
      },
      {
        id: 'slipstream',
        badge: 'ESTILINGUE',
        title: 'VÁCUO + ESTILINGUE',
        description:
          'Fique atrás de carros por 0,35s para carregar +NOS e saia de lado para ganhar aceleração extra.',
        tone: 'emerald',
        icon: 'slipstream',
      },
      {
        id: 'jumps',
        badge: 'SALTO',
        title: 'NITRO NO AR & POUSO LIMPO',
        description:
          'Ative NITRO no salto para Stunt Flip (+1500) e evite raspões ao tocar o chão para +NOS.',
        tone: 'emerald',
        icon: 'jump',
      },
    ],
  },
  {
    id: 'campaign',
    label: 'METAS & CAMPANHA',
    shortLabel: 'CAMPANHA',
    subtitle: 'Objetivos por circuito e domínio dos 5 Atos',
    items: [
      {
        id: 'primary',
        badge: 'OBJETIVO #100→#1',
        title: 'RANKING GERAL & CHECKPOINTS',
        description:
          'Escale de #100 a #1 nas 25 pistas ultrapassando rivais no tempo-alvo, guiado por Checkpoints de Split em 33% e 66%.',
        tone: 'emerald',
        icon: 'target',
      },
      {
        id: 'goals',
        badge: '2 METAS',
        title: 'METAS TÁTICAS DA FASE',
        description:
          'Cumpra os 2 desafios secundários (Finas, Vácuo, Saltos, K.O.s) para registrar maestria.',
        tone: 'neutral',
        icon: 'goals',
      },
      {
        id: 'act_champ',
        badge: 'ATO 5/5',
        title: 'CAMPEONATO DE ATO',
        description:
          'Vença todas as 5 pistas de um Ato para conquistar o título completo e o selo do Ato.',
        tone: 'emerald',
        icon: 'trophy',
      },
      {
        id: 'rec',
        badge: 'REC PTS',
        title: 'RECORDE ARCADE (REC)',
        description:
          'Sua maior pontuação por circuito fica salva no Dossiê — encadeie Finas e K.O.s sem bater.',
        tone: 'grena',
        icon: 'record',
      },
    ],
  },
  {
    id: 'police',
    label: 'POLÍCIA & PISTA',
    shortLabel: 'POLÍCIA',
    subtitle: 'Cerco policial, contramedidas EMP e recursos de via',
    items: [
      {
        id: 'wanted',
        badge: '★1 – ★5',
        title: 'NÍVEL DE PROCURADO',
        description:
          'Velocidade e colisões escalam estrelas. ★4–★5 liberam bloqueios pesados, fura-pneus e EMP.',
        tone: 'grena',
        icon: 'wanted',
      },
      {
        id: 'jammer',
        badge: 'PULSO EMP',
        title: 'PULSO / JAMMER',
        description:
          'Dispare para repelir ou neutralizar viaturas próximas e cortar a trava do Helicóptero EMP.',
        tone: 'emerald',
        icon: 'jammer',
      },
      {
        id: 'evade',
        badge: 'DESPISTE',
        title: 'DESPISTE & RESPIRO',
        description:
          'Segure o volante limpo sem bloqueios até encher a barra de Despiste e ganhar respiro policial.',
        tone: 'neutral',
        icon: 'evade',
      },
      {
        id: 'tanker',
        badge: 'TANQUE',
        title: 'CAMINHÕES-TANQUE EXPLOSIVOS',
        description:
          'Tanques detonam em área no impacto — desvie a tempo ou empurre rivais contra a explosão.',
        tone: 'grena',
        icon: 'tanker',
      },
      {
        id: 'pitstop',
        badge: 'DRIVE-THRU',
        title: 'POSTO NA FAIXA DIREITA',
        description:
          'Em pistas médias e longas (33% e 66%), entre na baia direita para encher 100% GAS e +HP.',
        tone: 'emerald',
        icon: 'pitstop',
      },
    ],
  },
  {
    id: 'specials',
    label: 'ESPECIAIS & GARAGEM',
    shortLabel: 'ESPECIAIS',
    subtitle: 'Duelos Nêmesis 1x1 e evolução dos 31 carros',
    items: [
      {
        id: 'special_tracks',
        badge: '5 ESPECIAIS',
        title: 'DUELO NÊMESIS (★2 MÁX)',
        description:
          'As 5 pistas Especiais colocam você 1x1 contra um Nêmesis blindado com cerco limitado a ★2.',
        tone: 'grena',
        icon: 'special',
      },
      {
        id: 'apex_tricolor',
        badge: 'LENDÁRIO',
        title: 'RECOMPENSAS DE 1ª VITÓRIA',
        description:
          'Vencer cada Especial pela 1ª vez desbloqueia lendários exclusivos, incluindo o APEX Tricolor Edition.',
        tone: 'emerald',
        icon: 'legendary',
      },
      {
        id: 'garage31',
        badge: '31 CARROS',
        title: 'PROGRESSÃO DA GARAGEM',
        description:
          '6 carros base + 25 lendários liberados por maestria, Time Attack, velocidade, fugas ★5 e Especiais.',
        tone: 'neutral',
        icon: 'garage',
      },
    ],
  },
];

export const RACE_BRIEFING_DURATION_SEC = 3.5;

export function shouldEnqueueCallout(isTutorial: boolean, tutorialEnabled: boolean): boolean {
  return !isTutorial || tutorialEnabled;
}

export function purgeTutorialWarnings<
  TActive extends { isTutorial?: boolean },
  TPending extends { isTutorial?: boolean },
>(state: { active: TActive[]; pending: TPending[] }): number {
  const beforeActive = state.active.length;
  const beforePending = state.pending.length;
  state.active = state.active.filter((w) => !w.isTutorial);
  state.pending = state.pending.filter((w) => !w.isTutorial);
  return beforeActive - state.active.length + (beforePending - state.pending.length);
}

export interface TrackTipInput {
  trackId: AnyTrackId;
  mode: GameMode;
  bonusTrackId?: BonusTrackId | null;
  tutorialEnabled: boolean;
}

export function getContextualTrackTip(input: TrackTipInput): string | null {
  if (!input.tutorialEnabled) return null;

  const track = getTrackConfig(input.trackId);
  const isSpecial = Boolean(input.bonusTrackId) || isBonusTrackId(input.trackId);

  if (input.mode === 'time_attack') {
    return 'Solo no relógio: encaixe HI aos 215 km/h e use Nitro nas retas.';
  }
  if (isSpecial) {
    return 'Duelo Nêmesis (★2 máx): use o Pulso Jammer e acerte a traseira do alvo.';
  }
  if (input.mode === 'takedown') {
    return 'Duelo Rival: jogue o rival nas muretas/tanques ou vença na chegada.';
  }
  if (input.mode === 'endless') {
    return 'Fuga infinita: entre no Posto pela faixa direita e guarde o Pulso para cercos.';
  }
  if (track.hasJumpRamps) {
    return 'Pista com saltos: ative Nitro no ar e pouse limpo para ganhar +NOS.';
  }
  if (Boolean(track.narrowRange)) {
    return 'Atenção aos estreitamentos: antecipe a faixa e faça Finas nas curvas.';
  }
  if (track.hasRain || track.hasLightning) {
    return 'Asfalto molhado: controle o drift nas curvas e use o Vácuo para Estilingue.';
  }
  if (track.isTunnel) {
    return 'Túnel veloz: mantenha marcha HI embalada e desvie dos caminhões-tanque.';
  }
  if (track.maxStars >= 4) {
    return 'Cerco pesado (★4–★5): guarde o Pulso Jammer para cortar o Helicóptero EMP.';
  }
  if (!isBonusTrackId(input.trackId)) {
    const spec = getTrackTacticalSpec(input.trackId as StageId);
    if (spec.primary.kind === 'target_time') {
      return 'Contra o tempo: cole no Vácuo para Estilingue e economize Nitro nas retas.';
    }
  }
  return 'Em pelotão: faça Finas no trânsito e saia do Vácuo para Estilingue.';
}

export interface RaceBriefingGoalItem {
  id: string;
  label: string;
  completed: boolean;
}

export interface RaceBriefingData {
  code: string;
  trackName: string;
  subtitle: string;
  primaryLabel: string;
  primaryTone: 'emerald' | 'grena' | 'neutral';
  goals: RaceBriefingGoalItem[];
  contextualTip: string | null;
}

export function buildRaceBriefing(
  hud: Pick<
    HudSnapshot,
    | 'stageId'
    | 'bonusTrackId'
    | 'stageName'
    | 'mode'
    | 'rival'
    | 'nemesisHud'
    | 'campaignObjective'
    | 'campaignGoalResults'
  >,
  tutorialEnabled: boolean
): RaceBriefingData {
  const trackId: AnyTrackId = hud.bonusTrackId ?? hud.stageId;
  const track = getTrackConfig(trackId);
  const isSpecial = Boolean(hud.bonusTrackId);

  const code = isSpecial
    ? `E${String(track.trackNumber).padStart(2, '0')}`
    : `S${String(track.campaignOrder ?? hud.stageId).padStart(2, '0')}`;

  const actLabel = !isSpecial ? getActForStage(hud.stageId).label : 'ESPECIAL';
  const subtitle =
    hud.mode === 'time_attack'
      ? `TIME ATTACK · ${track.location.toUpperCase()}`
      : hud.mode === 'endless'
      ? `FUGA INFINITA · ★${track.maxStars}`
      : hud.mode === 'takedown' && !isSpecial
      ? `DUELO RIVAL · ★${track.maxStars}`
      : isSpecial
      ? `1x1 NÊMESIS · ★${track.maxStars} MÁX`
      : `${actLabel} · ★${track.maxStars}`;

  let primaryLabel = 'VENÇA EM 1º LUGAR';
  let primaryTone: 'emerald' | 'grena' | 'neutral' = 'emerald';
  let goals: RaceBriefingGoalItem[] = [];

  if (hud.mode === 'time_attack') {
    primaryLabel = 'BATA O MELHOR TEMPO';
    primaryTone = 'neutral';
  } else if (isSpecial) {
    primaryLabel = 'CHEGUE À FRENTE DO NÊMESIS';
    primaryTone = 'grena';
  } else if (hud.mode === 'takedown') {
    primaryLabel = hud.rival?.name
      ? `DERRUBE OU VENÇA ${hud.rival.name.toUpperCase()}`
      : 'DERRUBE O RIVAL OU VENÇA A ETAPA';
    primaryTone = 'grena';
  } else if (hud.mode === 'endless') {
    primaryLabel = 'SOBREVIVA E MAXIMIZE A FUGA';
    primaryTone = 'emerald';
  } else {
    const spec = getTrackTacticalSpec(hud.stageId);
    const obj = hud.campaignObjective;
    if (obj) {
      primaryLabel =
        obj.kind === 'finish_1st'
          ? 'VENÇA EM 1º LUGAR'
          : `BATA O TEMPO (${obj.shortLabel})`;
      primaryTone = obj.kind === 'target_time' ? 'grena' : 'emerald';
    } else {
      primaryLabel =
        spec.primary.kind === 'finish_1st'
          ? 'VENÇA EM 1º LUGAR'
          : `BATA O TEMPO (${spec.primary.shortLabel})`;
      primaryTone = spec.primary.kind === 'target_time' ? 'grena' : 'emerald';
    }

    const goalSource = hud.campaignGoalResults;
    goals = goalSource
      ? goalSource.slice(0, 2).map((g) => ({
          id: g.id,
          label: g.shortLabel,
          completed: g.completed,
        }))
      : spec.goals.map((g) => ({
          id: g.id,
          label: g.shortLabel,
          completed: false,
        }));
  }

  return {
    code,
    trackName: hud.stageName || track.name,
    subtitle,
    primaryLabel,
    primaryTone,
    goals,
    contextualTip: getContextualTrackTip({
      trackId,
      mode: hud.mode,
      bonusTrackId: hud.bonusTrackId,
      tutorialEnabled,
    }),
  };
}
