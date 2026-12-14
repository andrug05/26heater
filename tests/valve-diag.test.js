'use strict';
const assert=require('assert');
const EventEmitter=require('events');
const {ValveDiag}=require('../apps/andrug_26heater/valve-diag');
function frame(uds){return [0,0,0,0,0,0,0x40,0,0].concat(uds);}
async function testCase(call,expected){
 const bus=new EventEmitter();
 const signals={proxy:async()=>({}),on:async(p,n,fn)=>bus.on(n,fn),onAvailable:async(p,fn)=>fn(true),call};
 const d=await new ValveDiag(signals,{info(){},warn(){}}).init();
 const r=await d.writeDid(0x40,0xD8DA,[0,250],100);
 expected(r);d.close();
}
async function run(){
 await testCase(async(p,m,a)=>{setTimeout(()=>busNever(),0);return'NO_ERROR';},()=>{});
}
function busNever(){}
async function main(){
 {
  const bus=new EventEmitter();const signals={proxy:async()=>({}),on:async(p,n,fn)=>bus.on(n,fn),onAvailable:async(p,fn)=>fn(true),call:async()=>{setTimeout(()=>bus.emit('sendTasuResponse',{errorCode:'NO_ERROR',udsResponse:frame([0x6E,0xD8,0xDA])}),5);return'NO_ERROR';}};
  const d=await new ValveDiag(signals,{info(){},warn(){}}).init();const r=await d.writeDid(0x40,0xD8DA,[0,250],100);assert.strictEqual(r.ok,true);assert.deepStrictEqual(r.uds,[0x6E,0xD8,0xDA]);d.close();
 }
 {
  const bus=new EventEmitter();const signals={proxy:async()=>({}),on:async(p,n,fn)=>bus.on(n,fn),onAvailable:async(p,fn)=>fn(true),call:async()=>{setTimeout(()=>bus.emit('sendTasuResponse',{errorCode:'NO_ERROR',udsResponse:frame([0x7F,0x2E,0x78])}),5);setTimeout(()=>bus.emit('sendTasuResponse',{errorCode:'NO_ERROR',udsResponse:frame([0x6E,0xD8,0xDA])}),35);return'REQUEST_PENDING';}};
  const d=await new ValveDiag(signals,{info(){},warn(){}}).init();const r=await d.writeDid(0x40,0xD8DA,[1,250],100);assert.strictEqual(r.ok,true,'pending must not cause premature timeout');d.close();
 }
 {
  const bus=new EventEmitter();const signals={proxy:async()=>({}),on:async(p,n,fn)=>bus.on(n,fn),onAvailable:async(p,fn)=>fn(true),call:async()=>{setTimeout(()=>bus.emit('sendTasuResponse',{errorCode:'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED'}),5);return'NO_ERROR';}};
  const d=await new ValveDiag(signals,{info(){},warn(){}}).init();const r=await d.writeDid(0x40,0xD8DA,[0,250],100);assert.strictEqual(r.ok,false);assert.match(r.reason,/APP_REQUEST_TEMPORARILY_NOT_ACCEPTED/);d.close();
 }
 {
  const bus=new EventEmitter();const signals={proxy:async()=>({}),on:async(p,n,fn)=>bus.on(n,fn),onAvailable:async(p,fn)=>fn(true),call:async()=>{setTimeout(()=>bus.emit('sendTasuResponse',{errorCode:'NO_ERROR',udsResponse:frame([0x7F,0x2E,0x22])}),5);return'NO_ERROR';}};
  const d=await new ValveDiag(signals,{info(){},warn(){}}).init();const r=await d.writeDid(0x40,0xD8DA,[0,250],100);assert.strictEqual(r.ok,false);assert.strictEqual(r.nrc,0x22);d.close();
 }
 {
  const bus=new EventEmitter();const signals={proxy:async()=>({}),on:async(p,n,fn)=>bus.on(n,fn),onAvailable:async(p,fn)=>fn(true),call:async()=> 'NO_ERROR'};
  const d=await new ValveDiag(signals,{info(){},warn(){}}).init();const r=await d.writeDid(0x40,0xD8DA,[0,250],25);assert.strictEqual(r.ok,false);assert.match(r.reason,/Тайм-аут/);d.close();
 }
 console.log('ValveDiag regression tests passed');
}
main().catch(e=>{console.error(e);process.exit(1);});
