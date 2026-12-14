'use strict';
const EventEmitter = require('events');
const IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';
const hex = n => Number(n).toString(16).toUpperCase().padStart(2, '0');
function bytes(v) {
  if (!v) return [];
  if (Buffer.isBuffer(v) || v instanceof Uint8Array || Array.isArray(v)) return Array.from(v);
  if (v.data) return bytes(v.data);
  if (typeof v === 'object' && typeof v.length === 'number') return Array.from(v);
  return [];
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
class ValveDiag extends EventEmitter {
  constructor(signals, log) { super(); this.signals=signals; this.log=log; this.proxy=null; this.ready=false; this.error=null; this.busy=false; }
  async init() {
    this.proxy=await this.signals.proxy(IFACE, INSTANCE);
    await this.signals.on(this.proxy, 'sendTasuResponse', v => this.onResponse(v), this.log);
    await this.signals.onAvailable(this.proxy, a => { this.ready=!!a; });
    return this;
  }
  onResponse(v) {
    const err=v && v.errorCode;
    if (err!==undefined && err!=='NO_ERROR' && err!==0) { this.emit('transportError', String(err)); return; }
    const b=bytes(v && (v.udsResponse!==undefined ? v.udsResponse : v));
    if (b.length>=5 && b[2]===0x7F) { this.emit('transportError','TASU reject '+hex(b[4])); return; }
    if (b.length>=10) this.emit('frame',{ecu:b[6],uds:b.slice(9)});
  }
  async writeDid(target,did,data,timeoutMs) {
    return this.physical(target,0x2E,[(did>>8)&255,did&255,...data],timeoutMs);
  }
  async physical(target,sid,data,timeoutMs) {
    if (!this.proxy || !this.ready) return {ok:false,reason:'TASU недоступен'};
    if (this.busy) return {ok:false,reason:'Диагностический канал занят'};
    this.busy=true;
    try {
      let resolveReply, timer, pendingTimer;
      const replyPromise=new Promise(resolve=>{resolveReply=resolve;});
      const onFrame=f=>{
        if (f.ecu!==target || !f.uds || !f.uds.length) return;
        const u=f.uds;
        if (u[0]===0x7F && u[1]===sid && u[2]===0x78) {
          clearTimeout(timer);
          pendingTimer=setTimeout(()=>resolveReply(null),12000);
          return;
        }
        if (u[0]===sid+0x40 && u[1]===data[0] && u[2]===data[1]) resolveReply(u);
        else if (u[0]===0x7F && u[1]===sid) resolveReply(u);
      };
      this.on('frame',onFrame);
      try {
        const response=await this.signals.call(this.proxy,'sendTasuRequest',{
          sourceAddress:0xF2,targetAddress:target,serviceID:sid,subroutineID:0,
          udsDataLength:data.length,udsData:Buffer.from(data),deadlockTime:0
        },8000);
        const verdict=response && typeof response==='object'
          ? (response.TasuErrorEnum || Object.keys(response).map(k=>response[k]).find(x=>typeof x==='string'))
          : response;
        const v=verdict===undefined?'NO_ERROR':String(verdict);
        if (!['NO_ERROR','REQUEST_PENDING','0','1'].includes(v)) throw new Error('TASU: '+v);
        timer=setTimeout(()=>resolveReply(null),timeoutMs||8000);
        const u=await replyPromise;
        if (!u) return {ok:false,reason:'Тайм-аут ответа BDC'};
        if (u[0]===0x7F) return {ok:false,nrc:u[2],reason:'BDC NRC '+hex(u[2])};
        return {ok:true,uds:u};
      } finally {
        clearTimeout(timer); clearTimeout(pendingTimer); this.removeListener('frame',onFrame);
      }
    } catch(e) { return {ok:false,reason:String(e && e.message || e)}; }
    finally { this.busy=false; }
  }
  close() { this.ready=false; this.removeAllListeners(); }
}
module.exports={ValveDiag};
