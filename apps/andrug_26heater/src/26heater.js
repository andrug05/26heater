'use strict';

const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const logger = logging.getSDKLogger();

const STATE = 'ST_OnlineApps_26Heater';
const ENTRY_UUID = 'b1c6a9c2-7f4e-4e8a-a2c7-26a7e4a10004';

class HeaterApp extends OnlineApp {
  constructor() {
    super();
    this._state = null;
    this._parts = {};
    this._timer = null;
    this._deadline = 0;
    this._remaining = 0;
    this._mode = 'idle';
    this.on('initialized', () => {
      this._appInitialized().catch(err =>
        logger.error('26HT init failed: ' + (err && (err.stack || err.message) || err)));
    });
    this.on('entryPointExecute', uuid => {
      this._openEntry(uuid).catch(err =>
        logger.warn('26HT entry execution failed: ' + (err && err.message || err)));
    });
    this.on('shutdown', () => this._stopTimer());
    this.on('error', err => logger.warn('26HT OnlineApp error: ' + (err && err.message || err)));
  }

  _withTimeout(promise, stage, ms) {
    let timer;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error(stage + ' timed out after ' + ms + ' ms')), ms);
      })
    ]).then(value => {
      clearTimeout(timer);
      logger.info('26HT stage complete: ' + stage);
      return value;
    }, err => {
      clearTimeout(timer);
      throw err;
    });
  }

  _startedForeground() {
    const data = typeof this.getVisibilityData === 'function' ? this.getVisibilityData() : null;
    const reason = (data && data.reason) || this.startReason;
    return ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'].indexOf(reason) >= 0;
  }

  _appInitialized() {
    logger.info('26HT startup: initialized event received; test-only mode, vehicle transport disabled.');
    if (!this.rhmiApplication) {
      logger.warn('26HT startup: no RHMI application supplied; completing headless initialization.');
      return this.initialized();
    }

    try {
      logger.info('26HT stage: resolving RHMI state ' + STATE);
      this._state = this.rhmiApplication.getByName(STATE);
      if (!this._state) throw new Error('RHMI state not found: ' + STATE);
    } catch (err) {
      logger.error('26HT state lookup failed: ' + (err && err.stack || err));
      return this.initialized();
    }

    // Do not leave App Manager's loading screen active forever if RHMI entry
    // registration stalls. A failed stage is logged and initialized() is
    // still acknowledged so diagnostics can be collected from the running app.
    return this._withTimeout(this._registerEntryPoint(), 'entry point registration', 6500)
      .then(() => {
        const foreground = this._startedForeground();
        if (foreground && typeof this.registerActive === 'function') {
          return Promise.resolve(this.registerActive()).then(() => {
            logger.info('26HT foreground app registered as active');
          });
        }
        logger.info('26HT active registration skipped (not foreground or API unavailable)');
      })
      .then(() => {
        this._bindUi();
        this._render();
      })
      .catch(err => {
        logger.error('26HT startup stage failed; acknowledging initialization: ' +
          (err && (err.stack || err.message) || err));
      })
      .then(() => {
        logger.info('26HT acknowledging initialization to App Manager');
        return this.initialized();
      })
      .then(() => {
        logger.info('26HT initialized acknowledgement completed');
        // Opening is deliberately outside the App Manager startup handshake.
        return this._withTimeout(this._openLastEntryPoint(), 'last entry point restore', 2500)
          .catch(err => logger.warn('26HT screen restore skipped: ' + (err && err.message || err)));
      });
  }

  _registerEntryPoint() {
    const descriptions = (this.appDescription && this.appDescription.application &&
      this.appDescription.application.entryPoints) || [];
    const entry = this.getEntryPoints().find(ep => {
      const d = ep.getDescription && ep.getDescription();
      return d && descriptions.some(desc => desc.uuid === d.uuid);
    });
    if (!entry) return Promise.reject(new Error('App Manager did not hand over entry point ' + ENTRY_UUID));

    const desc = entry.getDescription();
    logger.info('26HT entry point: initializing ' + desc.uuid);
    return this._withTimeout(entry.init(), 'entry.init()', 3000)
      .then(() => {
        logger.info('26HT entry point: mapping state ' + STATE);
        return this._withTimeout(this.rhmiApplication.mapEntryState(desc.uuid, this._state), 'mapEntryState()', 3000);
      })
      .then(() => {
        logger.info('26HT entry point: enabling tile');
        return this._withTimeout(entry.setAvailability('ENABLED'), 'setAvailability()', 2000);
      })
      .then(() => logger.info('26HT entry point: ENABLED'));
  }

  _bindUi() {
    const rhmi = this.rhmiApplication;
    ['mode', 'state', 'timer', 'info', 'open', 'close'].forEach(key => {
      const name = key === 'mode' ? 'heaterMode' :
        key === 'state' ? 'heaterState' :
        key === 'timer' ? 'heaterTimer' :
        key === 'info' ? 'heaterInfo' :
        key === 'open' ? 'heaterOpen' : 'heaterClose';
      this._parts[key] = rhmi.getByName(name);
      if (!this._parts[key]) logger.warn('26HT UI component missing: ' + name);
    });

    if (typeof rhmi.on === 'function') {
      rhmi.on('userEvent', ev => {
        if (!ev || ev.eventType !== 'ACTION') return;
        const openId = this._parts.open && this._parts.open.getId();
        const closeId = this._parts.close && this._parts.close.getId();
        if (openId !== undefined && Number(ev.sourceId) === Number(openId)) this._startTest();
        if (closeId !== undefined && Number(ev.sourceId) === Number(closeId)) this._stopTest();
      });
    }
    if (this._state && typeof this._state.on === 'function') {
      this._state.on('visible', ev => {
        if (ev && (ev.visible === true || ev.visible === 1)) this._render();
      });
    }
  }

  _openLastEntryPoint() {
    if (typeof this.getLastExecutedEntryPointUuid !== 'function') return Promise.resolve();
    let uuid;
    try {
      uuid = this.getLastExecutedEntryPointUuid();
    } catch (err) {
      logger.warn('26HT last entry point lookup failed: ' + err.message);
      return Promise.resolve();
    }
    if (!uuid) return Promise.resolve();
    logger.info('26HT restoring last entry point ' + uuid);
    return this._openEntry(uuid);
  }

  _openEntry(uuid) {
    if (!this.rhmiApplication || !uuid) return Promise.resolve();
    if (typeof this.rhmiApplication.openEntryState !== 'function') {
      logger.warn('26HT RHMI has no openEntryState method');
      return Promise.resolve();
    }
    logger.info('26HT opening entry point ' + uuid);
    return Promise.resolve(this.rhmiApplication.openEntryState(uuid))
      .then(() => logger.info('26HT entry point open request completed'))
      .catch(err => {
        logger.warn('26HT openEntryState failed: ' + (err && err.message || err));
        throw err;
      });
  }

  _set(key, value) {
    const c = this._parts[key];
    if (!c || typeof c.setValue !== 'function') return;
    Promise.resolve(c.setValue(0, 'Text', String(value), 'Text'))
      .catch(err => logger.warn('26HT RHMI update ' + key + ': ' + (err && err.message || err)));
  }

  _startTest() {
    // UI-only simulation. No CAN, DoIP, UDS or BDC request is sent.
    this._stopTimer();
    this._mode = 'simulated-open';
    this._deadline = Date.now() + 300000;
    this._render();
    this._timer = setInterval(() => {
      this._remaining = Math.max(0, Math.ceil((this._deadline - Date.now()) / 1000));
      if (this._remaining <= 0) {
        this._mode = 'idle';
        this._stopTimer();
      }
      this._render();
    }, 1000);
  }

  _stopTimer() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  _stopTest() {
    this._stopTimer();
    this._mode = 'idle';
    this._remaining = 0;
    this._deadline = 0;
    this._render();
  }

  _render() {
    this._set('mode', 'РЕЖИМ: ТЕСТ — КЛАПАН НЕ УПРАВЛЯЕТСЯ');
    if (this._mode === 'simulated-open') {
      this._remaining = Math.max(0, Math.ceil((this._deadline - Date.now()) / 1000));
      const mm = Math.floor(this._remaining / 60);
      const ss = this._remaining % 60;
      this._set('state', 'Симуляция: команда «ОТКРЫТЬ» (без отправки в авто)');
      this._set('timer', 'Тестовый таймер: ' + mm + ':' + (ss < 10 ? '0' : '') + ss);
    } else {
      this._set('state', 'Состояние: ожидание · реальный клапан не опрашивается');
      this._set('timer', 'Таймер: —');
    }
    this._set('info', 'TASU: транспорт не подключён · BDC 0x40 · DID D8DA · команды отключены');
  }
}

const app = new HeaterApp();
app.start().catch(err => logger.error('26HT start failed: ' + (err && (err.stack || err.message) || err)));
module.exports = HeaterApp;
