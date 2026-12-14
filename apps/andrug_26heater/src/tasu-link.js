'use strict';

// Read-only InternalTasu link. This module only creates the SOME/IP proxy,
// subscribes to availability and listens for responses. It NEVER sends UDS.
const fs = require('fs');
const path = require('path');

const IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';
const CONFIG = IFACE.replace(/\\./g, '_') + '.json';

let someip = null;
try { someip = require('someip'); } catch (e) { /* unavailable outside MGU */ }

let chain = Promise.resolve();
function nativeTick(fn) {
  const run = () => new Promise((resolve, reject) => {
    setImmediate(() => {
      try { Promise.resolve(fn()).then(resolve, reject); }
      catch (e) { reject(e); }
    });
  });
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

function findConfig() {
  const dirs = [
    path.join(process.cwd(), 'someipInterfaces'),
    path.resolve(__dirname, '..', 'someipInterfaces'),
    path.resolve(__dirname, '..', '..', 'someipInterfaces'),
    path.resolve(__dirname, '..', '..', '..', 'someipInterfaces')
  ];
  for (const dir of dirs) {
    const file = path.join(dir, CONFIG);
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* try next */ }
  }
  throw new Error('SOME/IP config not generated: ' + CONFIG);
}

class TasuLink {
  constructor(log) {
    this.log = log;
    this.proxy = null;
    this.available = false;
    this.error = null;
    this._availabilityHandler = null;
    this._responseHandler = null;
  }

  async init() {
    if (!someip) {
      this.error = 'native someip module unavailable';
      return this;
    }
    try {
      const cfg = findConfig();
      this.proxy = await nativeTick(() =>
        someip.buildProxy(cfg, String(INSTANCE)).then(p => p.init().then(() => p))
      );
      this._responseHandler = value => {
        // No requests are issued in this phase; ignore unsolicited events.
        if (this.log && value && value.errorCode !== undefined &&
            value.errorCode !== 'NO_ERROR' && value.errorCode !== 0) {
          this.log.warn('InternalTasu event error: ' + value.errorCode);
        }
      };
      await nativeTick(() => this.proxy.subscribe({
        name: 'sendTasuResponse',
        onReceive: this._responseHandler
      }));
      this._availabilityHandler = value => {
        this.available = !!value;
        if (this.log) this.log.info('InternalTasu provider ' + (this.available ? 'available' : 'unavailable'));
      };
      await nativeTick(() => {
        try { this.proxy.subscribeToAvailability(this._availabilityHandler); }
        catch (e) { if (this.log) this.log.warn('InternalTasu availability subscription: ' + e); }
      });
      if (this.proxy.isAvailable && this.proxy.isAvailable()) this._availabilityHandler(true);
      if (this.log) this.log.info('InternalTasu proxy initialized; no UDS request sent');
    } catch (e) {
      this.error = String(e && (e.stack || e.message) || e);
      if (this.log) this.log.warn('InternalTasu init failed: ' + this.error);
    }
    return this;
  }

  statusText() {
    if (this.available) return 'InternalTasu: сервис доступен (UDS не отправлялся)';
    if (this.error) return 'InternalTasu: нет связи / ' + this.error.split('\\n')[0];
    return 'InternalTasu: ожидание доступности сервиса';
  }

  async shutdown() {
    const p = this.proxy;
    this.proxy = null;
    if (p && p.shutdown) {
      try { await Promise.resolve(p.shutdown()); } catch (e) { /* ignore shutdown errors */ }
    }
  }
}

module.exports = TasuLink;
