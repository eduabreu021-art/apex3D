import assert from 'node:assert/strict';
import test from 'node:test';
import { getHpIndicatorStyle } from '../components/GameHud';
import {
  CANVAS_FONT_FAMILY,
  classifyEventWarning,
  computeLowHpVignetteAlpha,
  computeWarningRowTopY,
  computeWarningSlotOpacity,
  createWarningQueueState,
  enqueueWarningToQueue,
  fitCanvasWarningText,
  formatCanvasFont,
  stepWarningQueue,
  WARNING_COLOR_DAMAGE,
  WARNING_COLOR_GAIN,
  WARNING_COLOR_GENERAL,
  WARNING_DISPLAY_DURATION_SEC,
  WARNING_FONT_MAX_PX,
  WARNING_FONT_MIN_PX,
  WARNING_LINE_GAP_PX,
  WARNING_MAX_OPACITY,
  WARNING_QUEUE_EXPIRY_SEC,
  WARNING_VISIBLE_MAX,
} from './engine';

test('Warning classification enforces priority order and 3 semantic colors', () => {
  const hpDmg = classifyEventWarning('-28 HP!');
  const wrecked = classifyEventWarning('CARRO DESTRUÍDO!');
  const takedown = classifyEventWarning('TAKEDOWN! +1000');
  const jet = classifyEventWarning('JATO SUPERSÔNICO!');
  const bonus = classifyEventWarning('BÔNUS SECRETO +3000');
  const nearMiss = classifyEventWarning('FINA! +150');
  const nosGain = classifyEventWarning('+25% NOS');
  const simplePts = classifyEventWarning('+100');

  assert.equal(hpDmg.priority, 3);
  assert.equal(hpDmg.color, WARNING_COLOR_DAMAGE);
  assert.equal(hpDmg.slot, 0);
  assert.equal(wrecked.priority, 3);
  assert.equal(wrecked.color, WARNING_COLOR_DAMAGE);
  assert.equal(wrecked.slot, 0);

  assert.equal(takedown.priority, 2);
  assert.equal(takedown.color, WARNING_COLOR_GAIN);
  assert.equal(takedown.slot, 1);
  assert.equal(jet.priority, 2);
  assert.equal(jet.slot, 1);
  assert.equal(bonus.priority, 2);
  assert.equal(bonus.slot, 1);

  assert.equal(nearMiss.priority, 1);
  assert.equal(nearMiss.color, WARNING_COLOR_GAIN);
  assert.equal(nearMiss.slot, 1);
  assert.equal(nosGain.priority, 1);
  assert.equal(nosGain.slot, 1);

  assert.equal(simplePts.priority, 0);
  assert.equal(simplePts.slot, 1);
  assert.ok(
    [WARNING_COLOR_GENERAL, WARNING_COLOR_GAIN, WARNING_COLOR_DAMAGE].includes(simplePts.color)
  );
  assert.ok(hpDmg.priority > takedown.priority);
  assert.ok(takedown.priority > nearMiss.priority);
  assert.ok(nearMiss.priority > simplePts.priority);

  // Verify key danger/status alerts route to Slot 0 and bonus/combo alerts route to Slot 1
  assert.equal(classifyEventWarning('! ESTREITAMENTO !').slot, 0);
  assert.equal(classifyEventWarning('PANE EMP! 2.5s').slot, 0);
  assert.equal(classifyEventWarning('MURETA! -18% VEL').slot, 0);
  assert.equal(classifyEventWarning('IMPACTO! -18 HP').slot, 0);
  assert.equal(classifyEventWarning('BAIXO TORQUE EM HI! USE LO').slot, 0);
  assert.equal(classifyEventWarning('NITRO NOS!').slot, 1);
  assert.equal(classifyEventWarning('STUNT FLIP! +1500').slot, 1);
  assert.equal(classifyEventWarning('VIATURA NEUTRALIZADA! +1000').slot, 1);
  assert.equal(classifyEventWarning('PIT STOP! +100% GAS +HP').slot, 1);
});

test('Dedicated 2-slot alert queue prevents overlap (Row 0 Danger/Status, Row 1 Bonus/Combos) and spaces pills cleanly', () => {
  const q = createWarningQueueState();

  // Danger/status goes strictly to Row 0, bonus/combo goes strictly to Row 1
  enqueueWarningToQueue(q, '! ESTREITAMENTO !');
  enqueueWarningToQueue(q, 'FINA! +100');
  assert.equal(q.active.length, WARNING_VISIBLE_MAX);
  const dangerSlot = q.active.find((w) => w.row === 0);
  const bonusSlot = q.active.find((w) => w.row === 1);
  assert.equal(dangerSlot?.text, '! ESTREITAMENTO !');
  assert.equal(bonusSlot?.text, 'FINA! +100');

  // Vertical spacing leaves clean gap even with pill padding
  const y0 = computeWarningRowTopY(30, 0);
  const y1 = computeWarningRowTopY(30, 1);
  assert.ok(y1 - (y0 + WARNING_FONT_MAX_PX) >= WARNING_LINE_GAP_PX + 6);

  // Higher priority danger preempts Slot 0 only (never touches Slot 1 bonus)
  enqueueWarningToQueue(q, '-32 HP!');
  assert.equal(q.active.length, 2);
  assert.equal(q.active.find((w) => w.row === 0)?.text, '-32 HP!');
  assert.equal(q.active.find((w) => w.row === 1)?.text, 'FINA! +100');

  // Another bonus alert of lower priority queues in pending for Slot 1, never spilling into Slot 0
  enqueueWarningToQueue(q, '+75');
  assert.equal(q.active.filter((w) => w.row === 1).length, 1);
  assert.equal(q.active.filter((w) => w.row === 0).length, 1);

  // Advance beyond 1.5s expiry so stale queued items drop cleanly
  stepWarningQueue(q, WARNING_QUEUE_EXPIRY_SEC + 0.1);
  assert.equal(q.pending.length, 0);
  assert.ok(q.active.length <= 2);

  // Opacity stays <= 0.85 and fades out cleanly near end of life
  assert.ok(computeWarningSlotOpacity(WARNING_DISPLAY_DURATION_SEC) <= WARNING_MAX_OPACITY + 1e-6);
  assert.ok(computeWarningSlotOpacity(0.15) < computeWarningSlotOpacity(0.5));
  assert.equal(computeWarningSlotOpacity(0), 0);
});

test('Canvas typography uses Chakra Petch and fits warning width cleanly without clipping', () => {
  assert.ok(CANVAS_FONT_FAMILY.includes('Chakra Petch'));
  const font = formatCanvasFont(14, true);
  assert.ok(font.includes('Chakra Petch'));
  assert.ok(!font.includes('Press Start 2P'));

  const fitted = fitCanvasWarningText(
    (f, txt) => {
      const match = /(\d+)px/.exec(f);
      const px = match ? Number(match[1]) : 14;
      return txt.length * px * 0.56;
    },
    'VIATURA NEUTRALIZADA! +1000',
    168
  );
  assert.ok(fitted.fontSize >= WARNING_FONT_MIN_PX && fitted.fontSize <= WARNING_FONT_MAX_PX);
  assert.ok(fitted.width <= 168);
});

test('HP indicator thresholds and low-HP red vignette stay within exact bounds', () => {
  const high = getHpIndicatorStyle(160, 200);
  assert.equal(high.isCritical, false);
  assert.equal(high.pct, 80);
  assert.ok(high.barClass.includes('emerald'));

  const mid = getHpIndicatorStyle(80, 200);
  assert.equal(mid.isCritical, false);
  assert.equal(mid.pct, 40);
  assert.ok(mid.barClass.includes('amber'));

  const low = getHpIndicatorStyle(40, 200);
  assert.equal(low.isCritical, true);
  assert.equal(low.pct, 20);
  assert.ok(low.barClass.includes('red'));

  assert.equal(computeLowHpVignetteAlpha(0.25, 0), 0);
  assert.equal(computeLowHpVignetteAlpha(0.6, 1.2), 0);
  for (let t = 0; t <= 2; t += 0.05) {
    const a = computeLowHpVignetteAlpha(0.2, t);
    assert.ok(a > 0 && a <= 0.12 + 1e-6, `Expected vignette alpha <= 0.12, got ${a}`);
  }
});
