'use strict';

// MGU App Kit entry point. This first installable build is deliberately read-only:
// it initializes the InternalTasu diagnostic link but never sends UDS requests.
const mgu = require('./kit/mgu');
const { Diag } = require('./kit/diag');

mgu.run({
    async start(ctx) {
        const { ui, log } = ctx;
        const diag = await new Diag(ctx.signals, log).init();

        let mode = 'IDLE - VALVE NOT CONTROLLED';
        let deadline = 0;
        let remaining = 0;
        let timer = null;
        let changed = true;

        const stopTest = () => {
            if (timer) clearInterval(timer);
            timer = null;
            deadline = 0;
            remaining = 0;
            mode = 'IDLE - VALVE NOT CONTROLLED';
            changed = true;
        };

        ui.onClick('BTN_OPEN', () => {
            // UI simulation only. This does not call diag.send() or sendTasuRequest.
            stopTest();
            mode = 'SIMULATION ONLY - NO UDS WRITE';
            deadline = Date.now() + 300000;
            remaining = 300;
            timer = setInterval(() => {
                remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
                if (remaining <= 0) stopTest();
                changed = true;
            }, 1000);
            changed = true;
        });
        ui.onClick('BTN_CLOSE', () => stopTest());

        diag.on('available', () => { changed = true; });
        diag.on('tasError', (e) => { log.warn('InternalTasu event error: ' + e); changed = true; });
        process.on('SIGTERM', stopTest);
        process.on('exit', stopTest);

        const render = async () => {
            if (!changed) return;
            changed = false;
            const t = ctx.theme();
            const cv = ctx.canvas(1600, 520).clear(t.bg);
            cv.text('26 HEATER', 64, 82, 42, t.text, { font: 'bold', spacing: 2 });
            cv.text('Y26a / BDC 0x40 / DID D8DA', 64, 132, 25, t.dim);
            cv.roundRect(48, 170, 1504, 110, 12, t.panel || t.track);
            cv.text(mode, 82, 225, 30, mode.indexOf('SIMULATION') >= 0 ? t.warn : t.text, { font: 'bold' });
            const mm = Math.floor(remaining / 60);
            const ss = remaining % 60;
            cv.text(remaining ? ('TEST TIMER ' + mm + ':' + String(ss).padStart(2, '0')) : 'TEST TIMER --:--',
                82, 330, 32, t.text, { font: 'num' });
            cv.roundRect(48, 372, 1504, 90, 12, t.panel || t.track);
            cv.text('InternalTasu: ' + (diag.available ? 'AVAILABLE' : (diag.error ? 'ERROR / UNAVAILABLE' : 'WAITING')),
                82, 428, 28, diag.available ? '#2fd27a' : t.dim, { font: 'bold' });
            cv.text('READ-ONLY LINK - NO DIAGNOSTIC REQUESTS ARE SENT', 1550, 492, 19, t.dim, { align: 'right' });
            await ui.image('MAIN_GFX', cv);
        };

        const loop = ctx.loop('MAIN', 2, render);
        diag.on('available', () => { changed = true; loop.kick(); });
        render().catch((e) => log.error('26 Heater render: ' + e));
        log.info('26 Heater 0.1.1 initialized; InternalTasu availability only, no UDS request');
    }
});
