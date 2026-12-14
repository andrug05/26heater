'use strict';

// 26heater — MGU App Kit runtime.
// Read-only BDC diagnostics: UDS 22 F1 50 and 22 D8 DA.
// No actuator writes (2E), I/O control (2F), routines (31), or valve commands.

const mgu = require('./kit/mgu');
const TASU = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const TASU_INSTANCE = 'SystemFunctionsInternalTasuInst1';

let mode = 'idle';
let deadline = 0;
let remaining = 0;
let diagState = 'Не проверено';
let diagDetail = 'Команды клапану отключены';
let diagBusy = false;
let pendingDid = null;
let tasuProxy = null;
let responseHandlerReady = false;

function bytes(value) {
  if (!value) return [];
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return Array.from(value);
  if (Array.isArray(value)) return value.slice();
  if (value.data) return bytes(value.data);
  if (typeof value === 'object' && typeof value.length === 'number') return Array.from(value);
  return [];
}
const hex = (v) => Number(v).toString(16).toUpperCase().padStart(2, '0');
const didHex = (did) => hex((did >> 8) & 0xFF) + ' ' + hex(did & 0xFF);

function draw(ctx) {
  const cv = ctx.canvas(1600, 520).clear('#080d16');
  const active = mode === 'simulated-open';

  cv.text('КЛАПАН ОТОПИТЕЛЯ Y26a', 76, 62, 32, '#f2f6ff', { font: 'bold' });
  cv.text('BMW G05 · MGU ID7 · ДИАГНОСТИКА BDC', 78, 96, 17, '#8294ad');
  cv.roundRect(76, 116, 1448, 2, 1, '#26354b');

  cv.card(76, 136, 1448, 190, 22, [[0, '#17263a'], [1, '#0e1725']]);
  cv.strokeRoundRect(76, 136, 1448, 190, 22, 2, '#2b405b');
  cv.text('РЕЖИМ КЛАПАНА', 124, 188, 18, '#a9bbd4');
  cv.text(active ? 'ТЕСТОВЫЙ ОТСЧЁТ' : 'ОЖИДАНИЕ', 124, 244, 38,
    active ? '#ffbd68' : '#e8eef8', { font: 'bold' });

  if (active) {
    remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (remaining <= 0) {
      mode = 'idle'; deadline = 0; remaining = 0;
    }
  }
  const mm = Math.floor(remaining / 60), ss = remaining % 60;
  cv.text(active ? ('Таймер интерфейса: ' + mm + ':' + (ss < 10 ? '0' : '') + ss) :
    'Таймер не запущен', 126, 286, 22, '#c5d2e5');

  cv.text('СВЯЗЬ С BDC · UDS READ ONLY', 124, 376, 18, '#a9bbd4');
  cv.text(diagState, 124, 416, 25, diagBusy ? '#ffbd68' : '#e8eef8', { font: 'bold' });
  cv.text(diagDetail, 124, 448, 17, '#a9bbd4');
  cv.roundRect(1120, 166, 352, 116, 18, '#1c2a3d');
  cv.text('Y26a', 1160, 224, 46, '#e8eef8', { font: 'bold' });
  cv.text('DID D8DA · ЧТЕНИЕ', 1160, 258, 17, '#8294ad');
  cv.text('Запись клапана отключена', 78, 492, 17, '#8496af');
  return ctx.ui.image('MAIN_GFX', cv);
}

async function ensureTasu(ctx) {
  if (!tasuProxy) {
    tasuProxy = await ctx.signals.proxy(TASU, TASU_INSTANCE);
  }
  if (!responseHandlerReady) {
    await ctx.signals.on(tasuProxy, 'sendTasuResponse', (event) => {
      const frame = bytes(event && event.udsResponse !== undefined ? event.udsResponse : event);
      if (frame.length < 10 || frame[6] !== 0x40) return;
      const uds = frame.slice(9);
      if (uds[0] === 0x62 && uds.length >= 3) {
        const did = (uds[1] << 8) | uds[2];
        if (pendingDid !== null && did === pendingDid) {
          diagState = 'BDC ответил · DID ' + didHex(did);
          diagDetail = uds.map(hex).join(' ');
          ctx.log.info('26HT: DID ' + didHex(did) + ' reply ' + diagDetail);
        }
      } else if (uds[0] === 0x7F && uds[1] === 0x22) {
        diagState = 'BDC отклонил чтение';
        diagDetail = '7F 22 ' + hex(uds[2] || 0) + ' · NRC';
        ctx.log.warn('26HT: BDC refused read ' + uds.map(hex).join(' '));
      }
    }, ctx.log);
    responseHandlerReady = true;
  }
  let available = false;
  await ctx.signals.onAvailable(tasuProxy, (value) => { available = !!value; });
  if (!available && !(tasuProxy.isAvailable && tasuProxy.isAvailable())) {
    throw new Error('TASU service is not available');
  }
}

async function readBdcDid(ctx, did, label) {
  if (diagBusy) return;
  diagBusy = true;
  pendingDid = did;
  diagState = 'Подключение к TASU…';
  diagDetail = 'Чтение ' + label + ' · UDS 22 ' + didHex(did);
  ctx.log.info('26HT: starting read-only DID ' + didHex(did));
  try {
    await ensureTasu(ctx);
    diagState = 'Запрос отправлен…';
    const result = await ctx.signals.call(tasuProxy, 'sendTasuRequest', {
      sourceAddress: 0xF2,
      targetAddress: 0x40,
      serviceID: 0x22,
      subroutineID: 0,
      udsDataLength: 2,
      udsData: Buffer.from([(did >> 8) & 0xFF, did & 0xFF]),
      deadlockTime: 0
    }, 8000);

    const verdict = typeof result === 'string' ? result : result && (result.TasuErrorEnum || result.errorCode);
    if (verdict && verdict !== 'NO_ERROR' && verdict !== 0 && verdict !== '0') {
      throw new Error('TASU: ' + String(verdict));
    }
    await new Promise((resolve) => setTimeout(resolve, 2500));
    if (diagState === 'Запрос отправлен…') {
      diagState = 'Ответа нет';
      diagDetail = 'Транспорт принял запрос, BDC не ответил за 2,5 с';
    }
  } catch (e) {
    diagState = 'Ошибка диагностики';
    diagDetail = String(e && e.message ? e.message : e).slice(0, 90);
    ctx.log.warn('26HT: DID read failed: ' + diagDetail);
  } finally {
    pendingDid = null;
    diagBusy = false;
  }
}

mgu.run({
  async start(ctx) {
    const startSimulation = () => {
      mode = 'simulated-open';
      deadline = Date.now() + 300000;
      remaining = 300;
      ctx.log.info('26HT: UI-only 5-minute simulation; no vehicle request sent');
    };
    const stopSimulation = () => {
      mode = 'idle'; deadline = 0; remaining = 0;
      ctx.log.info('26HT: UI simulation stopped; no vehicle request sent');
    };

    ctx.ui.onClick('BTN_OPEN', startSimulation);
    ctx.ui.onClick('BTN_CLOSE', stopSimulation);
    ctx.ui.onClick('BTN_DIAG', () => { readBdcDid(ctx, 0xF150, 'идентификатора BDC'); });
    ctx.ui.onClick('BTN_D8DA', () => { readBdcDid(ctx, 0xD8DA, 'параметра Y26a'); });

    const loop = ctx.loop('MAIN', 10, () => draw(ctx));
    ctx.log.info('26HT: started; read-only BDC DID probes enabled, actuator writes disabled');
    return {
      stop() {
        if (loop && typeof loop.stop === 'function') loop.stop();
        stopSimulation();
      }
    };
  }
});
