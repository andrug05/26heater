'use strict';

// 26heater — built on the same MGU App Kit runtime and lifecycle as wheelh.
// IMPORTANT: this is a UI simulation. No SOME/IP, TASU, UDS, CAN or BDC
// request is sent. Vehicle control remains deliberately disabled.

const mgu = require('./kit/mgu');

let mode = 'idle';
let deadline = 0;
let remaining = 0;

function draw(ctx) {
  const cv = ctx.canvas(1600, 520).clear('#080d16');
  const active = mode === 'simulated-open';

  cv.text('КЛАПАН ОТОПИТЕЛЯ Y26a', 76, 72, 32, '#f2f6ff', { font: 'bold' });
  cv.text('BMW G05 · MGU ID7 · ТЕСТОВЫЙ РЕЖИМ', 78, 106, 17, '#8294ad');
  cv.roundRect(76, 128, 1448, 2, 1, '#26354b');

  cv.card(76, 158, 1448, 270, 22, [[0, '#17263a'], [1, '#0e1725']]);
  cv.strokeRoundRect(76, 158, 1448, 270, 22, 2, '#2b405b');

  cv.text('СОСТОЯНИЕ', 124, 220, 20, '#a9bbd4');
  cv.text(active ? 'ТЕСТ: ОТКРЫТИЕ' : 'ОЖИДАНИЕ', 124, 286, 44,
    active ? '#ffbd68' : '#e8eef8', { font: 'bold' });

  if (active) {
    remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (remaining <= 0) {
      mode = 'idle';
      deadline = 0;
      remaining = 0;
    }
  }

  const mm = Math.floor(remaining / 60);
  const ss = remaining % 60;
  cv.text(active ? ('Тестовый отсчёт: ' + mm + ':' + (ss < 10 ? '0' : '') + ss) :
    'Таймер не запущен', 126, 334, 24, '#c5d2e5');

  cv.roundRect(124, 368, 520, 42, 21, active ? '#53351d' : '#1c2a3d');
  cv.circle(148, 389, 6, active ? '#ffb34f' : '#8192a8');
  cv.text('КОМАНДЫ В АВТОМОБИЛЬ НЕ ОТПРАВЛЯЮТСЯ', 168, 396, 16,
    active ? '#ffd49a' : '#c1cde0', { font: 'bold' });

  cv.text('DID D8DA', 1260, 222, 18, '#8294ad');
  cv.text('Y26a', 1260, 292, 54, '#e8eef8', { font: 'bold' });
  cv.text('BDC · диагностический тест', 1260, 334, 17, '#a9bbd4');
  cv.text('Кнопки ниже пока меняют только экранный таймер.', 78, 482, 18, '#8496af');
  return ctx.ui.image('MAIN_GFX', cv);
}

mgu.run({
  async start(ctx) {
    const startSimulation = () => {
      mode = 'simulated-open';
      deadline = Date.now() + 300000;
      remaining = 300;
      ctx.log.info('26HT: 5-minute UI simulation started; no vehicle request sent');
    };

    const stopSimulation = () => {
      mode = 'idle';
      deadline = 0;
      remaining = 0;
      ctx.log.info('26HT: UI simulation stopped; no vehicle request sent');
    };

    ctx.ui.onClick('BTN_OPEN', startSimulation);
    ctx.ui.onClick('BTN_CLOSE', stopSimulation);

    const loop = ctx.loop('MAIN', 10, () => draw(ctx));
    ctx.log.info('26HT: wheelh-based MGU screen started; vehicle transport disabled');

    return {
      stop() {
        if (loop && typeof loop.stop === 'function') loop.stop();
        stopSimulation();
      }
    };
  }
});
