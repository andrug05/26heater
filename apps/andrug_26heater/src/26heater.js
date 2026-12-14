'use strict';

const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const logger = logging.getSDKLogger();
const TasuLink = require('./tasu-link.js');

const STATE = 'ST_OnlineApps_26Heater';
const ENTRY_UUID = 'b1c6a9c2-7f4e-4e8a-a2c7-26a7e4a10004';
const APP_UID = typeof process.getuid === 'function' ? process.getuid() : 12224;

class HeaterApp extends OnlineApp {
  constructor() {
    super();
    this._state = null;
    this._parts = {};
    this._timer = null;
    this._deadline = 0;
    this._remaining = 0;
    this._mode = 'idle';
    this._tasu = null;
    this.on('initialized', () => this._initialize().catch(err =>
      logger.error('26 Heater init failed: ' + (err.stack || err.message))));
    this.on('entryPointExecute', uuid => this._openEntry(uuid));
    this.on('shutdown', () => {
      this._stopTimer();
      if (this._tasu) this._tasu.shutdown().catch(err => logger.warn('TASU shutdown: ' + err));
    });
    this.on('error', err => logger.warn('26 Heater OnlineApp error: ' + (err && err.message)));
  }

  _initialize() {
    logger.info('26 Heater test UI started, UID ' + APP_UID + '. Actuator transport is disabled.');
    if (!this.rhmiApplication) return this.initialized();
    this._state = this.rhmiApplication.getByName(STATE);
    if (!this._state) throw new Error('Missing RHMI state ' + STATE);
    this._parts.mode = this.rhmiApplication.getByName('heaterMode');
    this._parts.state = this.rhmiApplication.getByName('heaterState');
    this._parts.timer = this.rhmiApplication.getByName('heaterTimer');
    this._parts.info = this.rhmiApplication.getByName('heaterInfo');
    this._parts.open = this.rhmiApplication.getByName('heaterOpen');
    this._parts.close = this.rhmiApplication.getByName('heaterClose');
    Object.keys(this._parts).forEach(key => {
      if (!this._parts[key]) throw new Error('Missing RHMI component heater' + key);
    });
    this.rhmiApplication.on('userEvent', ev => {
      if (!ev || ev.eventType !== 'ACTION') return;
      if (Number(ev.sourceId) === Number(this._parts.open.getId())) this._startTest();
      if (Number(ev.sourceId) === Number(this._parts.close.getId())) this._stopTest();
    });
    this._state.on('visible', ev => {
      if (ev && (ev.visible === true || ev.visible === 1)) this._render();
    });
    return this._state.updateResources()
      .then(() => this._registerEntryPoint())
      .then(() => {
        // Create the InternalTasu proxy and watch service availability only.
        // No diagnostic/actuator request is sent during app startup.
        this._tasu = new TasuLink(logger);
        return this._tasu.init();
      })
      .then(() => {
        this._render();
        return this.initialized();
      });
  }

  _registerEntryPoint() {
    const descriptions = (this.appDescription && this.appDescription.application &&
      this.appDescription.application.entryPoints) || [];
    const entry = this.getEntryPoints().find(ep =>
      descriptions.some(desc => desc.uuid === ep.getDescription().uuid));
    if (!entry) return Promise.reject(new Error('No 26 Heater entry point from App Manager'));
    const desc = entry.getDescription();
    return entry.init()
      .then(() => this.rhmiApplication.mapEntryState(desc.uuid, this._state))
      .then(() => entry.setAvailability('ENABLED'));
  }

  _openEntry(uuid) {
    if (!this.rhmiApplication || !uuid) return Promise.resolve();
    return Promise.resolve(this.rhmiApplication.openEntryState(uuid))
      .catch(err => logger.warn('Cannot open 26 Heater state: ' + err.message));
  }

  _set(key, value) {
    const c = this._parts[key];
    if (!c) return;
    Promise.resolve(c.setValue(0, 'Text', String(value), 'Text'))
      .catch(err => logger.warn('RHMI update ' + key + ': ' + err.message));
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
    this._set('info', (this._tasu ? this._tasu.statusText() : 'InternalTasu: не инициализирован') + ' · BDC 0x40 · DID D8DA · команды отключены');
  }
}

const app = new HeaterApp();
app.start().catch(err => logger.error('26 Heater start failed: ' + (err.stack || err.message)));
module.exports = HeaterApp;
