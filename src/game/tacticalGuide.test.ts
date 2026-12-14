import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createWarningQueueState,
  enqueueWarningToQueue,
  stepWarningQueue,
} from './engine';
import {
  buildRaceBriefing,
  getContextualTrackTip,
  purgeTutorialWarnings,
  shouldEnqueueCallout,
  TACTICAL_MANUAL_TABS,
} from './tacticalGuide';

test('Tactical manual contains all 4 concise Cockpit sections with required game topics', () => {
  assert.equal(TACTICAL_MANUAL_TABS.length, 4);
  const ids = TACTICAL_MANUAL_TABS.map((t) => t.id);
  assert.deepEqual(ids, ['driving', 'campaign', 'police', 'specials']);

  const allText = TACTICAL_MANUAL_TABS.flatMap((t) =>
    t.items.map((i) => `${i.badge} ${i.title} ${i.description}`)
  ).join(' ');

  for (const keyword of [
    'LO',
    'HI',
    'DRIFT',
    'FINA',
    'ESTILINGUE',
    'POUSO LIMPO',
    'OBJETIVO',
    'METAS',
    'ATO',
    'REC',
    'PULSO',
    'DESPISTE',
    'TANQUE',
    'POSTO',
    'NÊMESIS',
    'APEX Tricolor Edition',
    '31',
  ]) {
    assert.ok(
      allText.toLowerCase().includes(keyword.toLowerCase()),
      `Manual should cover "${keyword}"`
    );
  }
});

test('shouldEnqueueCallout and purgeTutorialWarnings suppress tips immediately without hiding dry telemetry', () => {
  assert.equal(shouldEnqueueCallout(true, true), true);
  assert.equal(shouldEnqueueCallout(true, false), false);
  assert.equal(shouldEnqueueCallout(false, false), true);
  assert.equal(shouldEnqueueCallout(false, true), true);

  const q = createWarningQueueState();
  // Enqueue dry gameplay telemetry + instructive tips in both slots and pending
  enqueueWarningToQueue(q, 'VÁCUO → SAIA P/ ESTILINGUE', true);
  enqueueWarningToQueue(q, 'EMP DETECTADO — USE PULSO', true);
  enqueueWarningToQueue(q, 'ESTILINGUE! +VEL', false);
  enqueueWarningToQueue(q, 'FINA EXTREMA! +450', false);

  assert.ok(
    q.active.some((w) => w.isTutorial) || q.pending.some((w) => w.isTutorial),
    'Tutorial warnings should be present when queued'
  );

  // Toggling tutorial OFF mid-hint immediately purges all active/pending tutorial warnings
  const removed = purgeTutorialWarnings(q);
  assert.equal(removed, 2);
  assert.equal(
    q.active.some((w) => w.isTutorial),
    false
  );
  assert.equal(
    q.pending.some((w) => w.isTutorial),
    false
  );

  // Dry telemetry confirmations remain intact and step normally
  stepWarningQueue(q, 0.05);
  const remainingTexts = [...q.active, ...q.pending].map((w) => w.text);
  assert.ok(remainingTexts.includes('ESTILINGUE! +VEL'));
  assert.ok(remainingTexts.includes('FINA EXTREMA! +450'));
});

test('stepWarningQueue preserves isTutorial metadata when promoting pending warnings', () => {
  const q = createWarningQueueState();
  // Priority 1 occupies Slot 1 with dry confirmation, then low-prio or equal-prio tutorial waits in pending
  enqueueWarningToQueue(q, 'POUSO LIMPO! +NOS', false);
  enqueueWarningToQueue(q, 'VÁCUO → SAIA P/ ESTILINGUE', true);

  assert.equal(q.active.find((w) => w.row === 1)?.text, 'POUSO LIMPO! +NOS');
  assert.equal(q.pending.find((w) => w.text === 'VÁCUO → SAIA P/ ESTILINGUE')?.isTutorial, true);

  // Advance enough for Slot 1 active to expire so pending tutorial promotes with isTutorial=true intact
  stepWarningQueue(q, 1.15);
  const promoted = q.active.find((w) => w.text === 'VÁCUO → SAIA P/ ESTILINGUE');
  assert.ok(promoted);
  assert.equal(promoted?.isTutorial, true);

  // Live toggle OFF purges promoted warning right away
  assert.equal(purgeTutorialWarnings(q), 1);
  assert.equal(q.active.length, 0);
});

test('getContextualTrackTip and buildRaceBriefing respect tutorialEnabled and track profiles', () => {
  // Disabled tutorial suppresses contextual tip in every mode
  assert.equal(
    getContextualTrackTip({ trackId: 1, mode: 'arcade', tutorialEnabled: false }),
    null
  );
  assert.equal(
    getContextualTrackTip({
      trackId: 'b1',
      mode: 'arcade',
      bonusTrackId: 'b1',
      tutorialEnabled: false,
    }),
    null
  );

  // Enabled tutorial selects contextual tip matching track features
  const s01Tip = getContextualTrackTip({ trackId: 1, mode: 'arcade', tutorialEnabled: true });
  assert.ok(s01Tip && s01Tip.length > 10);

  const jumpTip = getContextualTrackTip({ trackId: 10, mode: 'arcade', tutorialEnabled: true });
  assert.ok(jumpTip && /nitro|salto|pouso/i.test(jumpTip));

  const specialTip = getContextualTrackTip({
    trackId: 'b1',
    mode: 'arcade',
    bonusTrackId: 'b1',
    tutorialEnabled: true,
  });
  assert.ok(specialTip && /nêmesis|pulso/i.test(specialTip));

  // Race Briefing builds primary + 2 tactical goals for Campaign and suppresses tip when OFF
  const briefingOn = buildRaceBriefing(
    {
      stageId: 1,
      bonusTrackId: null,
      stageName: "Ocean Drive '86",
      mode: 'arcade',
      rival: null,
      nemesisHud: null,
    },
    true
  );
  assert.equal(briefingOn.code, 'S01');
  assert.equal(briefingOn.primaryLabel, 'VENÇA EM 1º LUGAR');
  assert.equal(briefingOn.goals.length, 2);
  assert.ok(briefingOn.contextualTip);

  const briefingTargetOff = buildRaceBriefing(
    {
      stageId: 3,
      bonusTrackId: null,
      stageName: 'Estrada da Neblina',
      mode: 'arcade',
      rival: null,
      nemesisHud: null,
    },
    false
  );
  assert.ok(briefingTargetOff.primaryLabel.includes('BATA O TEMPO'));
  assert.equal(briefingTargetOff.goals.length, 2);
  assert.equal(briefingTargetOff.contextualTip, null);

  const briefingSpecial = buildRaceBriefing(
    {
      stageId: 1,
      bonusTrackId: 'b5',
      stageName: 'APEX Tricolor Finale',
      mode: 'arcade',
      rival: null,
      nemesisHud: null,
    },
    true
  );
  assert.ok(briefingSpecial.primaryLabel.includes('NÊMESIS'));
  assert.equal(briefingSpecial.goals.length, 0);
  assert.ok(briefingSpecial.contextualTip);
});
