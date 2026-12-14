'use strict';
const EventEmitter = require('events');
const IFACE='com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE='SystemFunctionsInternalTasuInst1';
const hex=n=>Number(n).toString(16).toUpperCase().padStart(2,'0');
function bytes(v){if(!v)return[];if(Buffer.isBuffer(v)||v instanceof Uint8Array||Array.isArray(v))return Array.from(v);if(v.data)return bytes(v.data);if(typeof v==='object'&&typeof v.length==='number')return Array.from(v);return[];}
class ValveDiag extends EventEmitter{
 constructor(signals,log){super();this.signals=signals;this.log=log;this.proxy=null;this.ready=false;this.error=null;this.busy=false;}
 async init(){try{this.proxy=await this.signals.proxy(IFACE,INSTANCE);await this.signals.on(this.proxy,'sendTasuResponse',v=>this.onResponse(v),this.log);await this.signals.onAvailable(this.proxy,a=>{this.ready=!!a;});return this;}catch(e){this.error=String(e&&e.message||e);this.ready=false;throw e;}}
 onResponse(v){
  const err=v&&v.errorCode;
  if(err!==undefined&&err!=='NO_ERROR'&&err!==0&&err!=='0'){this.emit('transportError',String(err));return;}
  const b=bytes(v&&(v.udsResponse!==undefined?v.udsResponse:v));
  if(b.length>=5&&b[2]===0x7F){this.emit('transportError','TASU reject '+hex(b[4]));return;}
  if(b.length>=10)this.emit('frame',{ecu:b[6],uds:b.slice(9)});
  else if(b.length)this.emit('transportError','Short TASU response ('+b.length+' bytes)');
 }
 async writeDid(target,did,data,timeoutMs){
  if(!Array.isArray(data)||data.some(x=>!Number.isInteger(x)||x<0||x>255))return{ok:false,reason:'Некорректные данные команды'};
  return this.physical(target,0x2E,[(did>>8)&255,did&255].concat(data),timeoutMs);
 }
 async physical(target,sid,data,timeoutMs){
  if(!this.proxy||!this.ready)return{ok:false,reason:this.error||'TASU недоступен'};
  if(this.busy)return{ok:false,reason:'Диагностический канал занят'};
  if(!Number.isInteger(target)||target<0||target>255||!Number.isInteger(sid)||sid<0||sid>255||!Array.isArray(data)||data.some(x=>!Number.isInteger(x)||x<0||x>255))return{ok:false,reason:'Некорректный UDS-запрос'};
  this.busy=true;
  const responseTimeout=timeoutMs||10000;
  let timer=null,settled=false,pendingSeen=false,resolveReply;
  const replyPromise=new Promise(resolve=>{resolveReply=resolve;});
  const finish=result=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);resolveReply(result);};
  const armTimeout=ms=>{if(timer)clearTimeout(timer);timer=setTimeout(()=>finish({timeout:true}),ms);};
  const onFrame=f=>{
   if(!f||f.ecu!==target||!Array.isArray(f.uds)||!f.uds.length)return;
   const u=f.uds;
   if(u[0]===0x7F&&u[1]===sid&&u[2]===0x78){pendingSeen=true;armTimeout(12000);return;}
   const echoLength=(sid===0x2E||sid===0x22)?2:1;
   const positive=u[0]===sid+0x40&&data.slice(0,echoLength).every((b,i)=>u[i+1]===b);
   const negative=u[0]===0x7F&&u[1]===sid;
   if(positive||negative)finish({uds:u});
  };
  const onTransportError=err=>finish({transportError:String(err)});
  this.on('frame',onFrame);this.on('transportError',onTransportError);
  try{
   armTimeout(20000);
   const response=await this.signals.call(this.proxy,'sendTasuRequest',{
    sourceAddress:0xF2,targetAddress:target,serviceID:sid,subroutineID:0,
    udsDataLength:data.length,udsData:Buffer.from(data),deadlockTime:0
   },8000);
   const verdict=response&&typeof response==='object'?(response.TasuErrorEnum||Object.keys(response).map(k=>response[k]).find(x=>typeof x==='string')):response;
   const v=verdict===undefined?'NO_ERROR':String(verdict);
   if(v!=='NO_ERROR'&&v!=='REQUEST_PENDING'&&v!=='0'&&v!=='1')finish({transportError:'TASU: '+v});
   else if(!settled&&!pendingSeen)armTimeout(responseTimeout);
   const result=await replyPromise;
   if(result.timeout)return{ok:false,reason:'Тайм-аут ответа BDC'};
   if(result.transportError)return{ok:false,reason:result.transportError};
   if(result.uds[0]===0x7F)return{ok:false,nrc:result.uds[2],reason:'BDC NRC '+hex(result.uds[2])};
   return{ok:true,uds:result.uds};
  }catch(e){finish({transportError:String(e&&e.message||e)});const result=await replyPromise;return{ok:false,reason:result.transportError||'Ошибка TASU'};}
  finally{if(timer)clearTimeout(timer);this.removeListener('frame',onFrame);this.removeListener('transportError',onTransportError);this.busy=false;}
 }
 close(){this.ready=false;this.removeAllListeners();}
}
module.exports={ValveDiag,bytes};
