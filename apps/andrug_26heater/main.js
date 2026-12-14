'use strict';
const mgu=require('./kit/mgu');
const {ReadOnlyDiag}=require('./kit/readonly-diag');
const {ValveDiag}=require('./valve-diag');
const CYCLE_SECONDS=250,REPEAT_MS=240000;
let readDiag=null,writeDiag=null,busy=false,repeating=false;
let nextRepeatAt=0,closePending=false,status='ОЖИДАНИЕ',detail='BDC 0x40 · Y26a';
let valveValue='—',loop=null,closeTimer=null;
const hex=v=>Number(v).toString(16).toUpperCase().padStart(2,'0');
function draw(ctx){
 const cv=ctx.canvas(1600,520).clear('#080d16');
 cv.text('КЛАПАН ОТОПИТЕЛЯ Y26a',76,62,32,'#f2f6ff',{font:'bold'});
 cv.text('BMW G05 · MGU ID7 · BDC UDS',78,96,17,'#8294ad');
 cv.roundRect(76,116,1448,2,1,'#26354b');
 cv.card(76,136,1448,174,22,[[0,'#17263a'],[1,'#0e1725']]);
 cv.strokeRoundRect(76,136,1448,174,22,2,'#2b405b');
 cv.text('РЕЖИМ КЛАПАНА',124,188,18,'#a9bbd4');
 cv.text(repeating?'ОТКРЫТИЕ · ПОВТОР АКТИВЕН':status,124,244,32,repeating?'#ffbd68':'#e8eef8',{font:'bold'});
 const left=repeating?Math.max(0,Math.ceil((nextRepeatAt-Date.now())/1000)):0;
 cv.text(repeating?('Следующий повтор через '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0')):'Подробности операции',126,284,18,'#c5d2e5');
 const failed=status.indexOf('ОШИБКА')===0||status.indexOf('ОСТАНОВЛЕН')===0;
 cv.card(76,326,990,116,16,failed?'#321d25':'#17263a');
 cv.text(failed?'ОТВЕТ BDC / ПРИЧИНА ОШИБКИ':'СООБЩЕНИЕ',108,358,16,failed?'#ff9b9b':'#a9bbd4');
 const msg=String(detail||'').slice(0,150), lines=[];
 for(let i=0;i<msg.length;i+=72)lines.push(msg.slice(i,i+72));
 if(!lines.length)lines.push('—');
 for(let i=0;i<Math.min(lines.length,2);i++)cv.text(lines[i],108,392+i*28,19,failed?'#ffe1e1':'#e8eef8',{font:'bold'});
 cv.roundRect(1120,166,352,116,18,'#1c2a3d');
 cv.text('Y26a',1160,224,46,'#e8eef8',{font:'bold'});
 cv.text('СТАТУС D8DA',1160,258,17,'#8294ad');
 cv.card(1120,326,352,116,16,'#17263a');
 cv.text(valveValue,1160,392,38,'#ffbd68',{font:'bold'});
 cv.text('00 — открыт · 01 — закрыт',1160,424,15,'#8496af');
 cv.text('Команда: 00 открыть · 01 закрыть',78,492,16,'#8496af');
 return ctx.ui.image('MAIN_GFX',cv);
}
async function ensureDiag(ctx){
 if(!readDiag){readDiag=new ReadOnlyDiag(ctx.signals,ctx.log);await readDiag.init();if(!readDiag.ready)throw new Error(readDiag.error||'TASU чтения недоступен');}
 if(!writeDiag){writeDiag=new ValveDiag(ctx.signals,ctx.log);await writeDiag.init();if(!writeDiag.ready)throw new Error('TASU записи недоступен');}
}
async function readState(){
 const u=await readDiag.read(0x40,0xD8DA,6000,{callTimeoutMs:8000,pendingTimeoutMs:12000,retryBaseMs:1000,maxRetries:3});
 if(u&&u[0]===0x62&&u[1]===0xD8&&u[2]===0xDA&&u.length>=4)valveValue=hex(u[3])+(u[3]===0?' · ОТКРЫТ':u[3]===1?' · ЗАКРЫТ':' · НЕИЗВЕСТНО');
 else valveValue='НЕИЗВЕСТНО';
 return u;
}
function flushPendingClose(ctx){
 if(!closePending||busy||closeTimer)return;
 closeTimer=setTimeout(()=>{closeTimer=null;if(!closePending||busy)return;closePending=false;close(ctx);},0);
}
async function sendAction(ctx,action){
 if(busy)throw new Error('Диагностика занята');busy=true;
 try{
  await ensureDiag(ctx);
  const r=await writeDiag.writeDid(0x40,0xD8DA,[action,CYCLE_SECONDS],10000);
  if(!r.ok)throw new Error(r.reason||'BDC отклонил команду');
  ctx.log.info('26HT UDS: 2E D8 DA '+hex(action)+' FA; response '+r.uds.map(hex).join(' '));
  if(!closePending){await new Promise(resolve=>setTimeout(resolve,250));if(!closePending)await readState();}
  return r;
 }finally{busy=false;flushPendingClose(ctx);}
}
function halt(){repeating=false;nextRepeatAt=0;}
async function open(ctx){
 if(busy||repeating)return;
 status='ОТПРАВКА ОТКРЫТИЯ…';detail='2E D8 DA 00 FA · 250 секунд';
 try{
  await sendAction(ctx,0);
  if(closePending){halt();status='ЗАКРЫТИЕ ЗАПРОШЕНО';detail='Открытие не будет продлено';return;}
  repeating=true;nextRepeatAt=Date.now()+REPEAT_MS;status='КОМАНДА ОТКРЫТИЯ ПРИНЯТА';detail='Повтор через 240 секунд';
 }catch(e){halt();status='ОШИБКА ОТКРЫТИЯ';detail=String(e.message||e).slice(0,100);ctx.log.warn('26HT open: '+detail);}
 finally{flushPendingClose(ctx);}
}
async function close(ctx){
 halt();
 if(busy){closePending=true;status='ЗАПРОС ЗАКРЫТИЯ';detail='Текущая операция завершится, затем будет отправлено закрытие';return;}
 status='ОТПРАВКА ЗАКРЫТИЯ…';detail='2E D8 DA 01 FA · 250 секунд';
 try{await sendAction(ctx,1);status='ЗАКРЫТИЕ ПРИНЯТО';detail='Проверь статус D8DA';}
 catch(e){status='ОШИБКА ЗАКРЫТИЯ';detail=String(e.message||e).slice(0,100);ctx.log.warn('26HT close: '+detail);}
 finally{flushPendingClose(ctx);}
}
mgu.run({
 async start(ctx){
  ctx.ui.onClick('BTN_OPEN',()=>open(ctx));ctx.ui.onClick('BTN_CLOSE',()=>close(ctx));
  ctx.ui.onClick('BTN_D8DA',async()=>{
   if(busy)return;busy=true;
   try{await ensureDiag(ctx);await readState();status='СТАТУС ОБНОВЛЁН';detail='DID D8DA прочитан';}
   catch(e){status='ОШИБКА ЧТЕНИЯ';detail=String(e.message||e).slice(0,100);}
   finally{busy=false;flushPendingClose(ctx);}
  });
  loop=ctx.loop('MAIN',10,()=>{
   if(repeating&&Date.now()>=nextRepeatAt&&!busy){
    nextRepeatAt=Date.now()+REPEAT_MS;
    sendAction(ctx,0).then(()=>{if(!closePending){status='ПОВТОР ПРИНЯТ BDC';detail='Следующий повтор через 240 секунд';}})
     .catch(e=>{halt();status='ПОВТОР ОСТАНОВЛЕН';detail=String(e.message||e).slice(0,100);ctx.log.warn('26HT repeat: '+detail);});
   }
   draw(ctx);
  });
  ctx.log.info('26HT: Y26a UDS write; 250 s command, 240 s repeat interval');
  return{stop(){halt();if(closeTimer)clearTimeout(closeTimer);if(loop&&typeof loop.stop==='function')loop.stop();if(readDiag)readDiag.cancel();if(writeDiag)writeDiag.close();}};
 }
});
