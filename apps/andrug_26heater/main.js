'use strict';
const mgu=require('./kit/mgu');
const {ReadOnlyDiag}=require('./kit/readonly-diag');
const {ValveDiag}=require('./valve-diag');
const CYCLE_SECONDS=50,REPEAT_MS=40000,OPEN_DURATION_MS=20*60*1000;
let readDiag=null,writeDiag=null,busy=false,repeating=false;
let nextRepeatAt=0,cycleEndsAt=0,closePending=false,status='ОЖИДАНИЕ',detail='BDC 0x40 · Y26a';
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
 if(repeating){
  const remain=Math.max(0,Math.ceil((cycleEndsAt-Date.now())/1000));
  const repeat=Math.max(0,Math.ceil((nextRepeatAt-Date.now())/1000));
  cv.text('До закрытия '+Math.floor(remain/60)+':'+String(remain%60).padStart(2,'0')+' · Повтор через '+repeat+' с',126,284,18,'#c5d2e5');
 }else cv.text('Подробности операции',126,284,18,'#c5d2e5');
 const failed=status.indexOf('ОШИБКА')===0||status.indexOf('ОСТАНОВЛЕН')===0;
 cv.card(76,326,990,116,16,failed?'#321d25':'#17263a');
 cv.text(failed?'ОТВЕТ BDC / ПРИЧИНА ОШИБКИ':'СООБЩЕНИЕ',108,358,16,failed?'#ff9b9b':'#a9bbd4');
 const msg=String(detail||'').slice(0,150), lines=[];
 for(let i=0;i<msg.length;i+=72)lines.push(msg.slice(i,i+72));
 if(!lines.length)lines.push('—');
 for(let i=0;i<Math.min(lines.length,2);i++)cv.text(lines[i],108,392+i*28,19,failed?'#ffe1e1':'#e8eef8',{font:'bold'});
 cv.roundRect(1120,166,352,116,18,'#1c2a3d');
 cv.text('Y26a',1160,224,46,'#e8eef8',{font:'bold'});
 cv.text('ФАКТИЧЕСКИЙ СТАТУС D8DA',1160,258,15,'#8294ad');
 cv.card(1120,326,352,116,16,'#17263a');
 cv.text(valveValue,1160,392,34,'#ffbd68',{font:'bold'});
 cv.text('00 — открыт · 01 — закрыт',1160,424,15,'#8496af');
 cv.text('Команда: 00 открыть · 01 закрыть',78,492,16,'#8496af');
 return ctx.ui.image('MAIN_GFX',cv);
}
async function ensureDiag(ctx){
 if(!readDiag){readDiag=new ReadOnlyDiag(ctx.signals,ctx.log);await readDiag.init();if(!readDiag.ready)throw new Error(readDiag.error||'TASU чтения недоступен');}
 if(!writeDiag){writeDiag=new ValveDiag(ctx.signals,ctx.log);await writeDiag.init();if(!writeDiag.ready)throw new Error('TASU записи недоступен');}
}
async function readState(){
 valveValue='НЕИЗВЕСТНО';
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
  ctx.log.info('26HT UDS: 2E D8 DA '+hex(action)+' 32; response '+r.uds.map(hex).join(' '));
  if(!closePending){await new Promise(resolve=>setTimeout(resolve,250));if(!closePending)await readState();}
  return r;
 }finally{busy=false;flushPendingClose(ctx);}
}
function halt(){repeating=false;nextRepeatAt=0;cycleEndsAt=0;}
async function open(ctx){
 if(busy||repeating)return;
 status='ОТПРАВКА ОТКРЫТИЯ…';detail='Открытие на 50 секунд с повтором в течение 20 минут';
 try{
  await sendAction(ctx,0);
  if(closePending){halt();status='ЗАКРЫТИЕ ЗАПРОШЕНО';detail='Открытие не будет продлено';return;}
  repeating=true;cycleEndsAt=Date.now()+OPEN_DURATION_MS;nextRepeatAt=Date.now()+REPEAT_MS;
  status='КОМАНДА ОТКРЫТИЯ ПРИНЯТА';detail='Автоматическое закрытие через 20 минут';
 }catch(e){halt();status='ОШИБКА ОТКРЫТИЯ';detail=String(e.message||e).slice(0,100);ctx.log.warn('26HT open: '+detail);}
 finally{flushPendingClose(ctx);}
}
async function close(ctx){
 halt();
 if(busy){closePending=true;status='ЗАПРОС ПРИНУДИТЕЛЬНОГО ЗАКРЫТИЯ';detail='Текущая операция завершится, затем будет отправлена команда закрытия';return;}
 status='ОТПРАВКА ЗАКРЫТИЯ…';detail='Принудительное закрытие · 2E D8 DA 01 32';
 try{
  await sendAction(ctx,1);status='ЗАКРЫТИЕ ПРИНЯТО';detail='Статус клапана обновлён чтением D8DA';
 }catch(e){
  try{if(readDiag)await readState();else valveValue='НЕИЗВЕСТНО';}catch(_){valveValue='НЕИЗВЕСТНО';}
  status='ОШИБКА ЗАКРЫТИЯ';detail=String(e.message||e).slice(0,100)+' · статус: '+valveValue;ctx.log.warn('26HT close: '+detail);
 }
 finally{flushPendingClose(ctx);}
}
mgu.run({
 async start(ctx){
  ctx.ui.onClick('BTN_OPEN',()=>open(ctx));ctx.ui.onClick('BTN_CLOSE',()=>close(ctx));
  ctx.ui.onClick('BTN_D8DA',async()=>{
   if(busy)return;busy=true;
   try{await ensureDiag(ctx);await readState();status='СТАТУС ОБНОВЛЁН';detail='DID D8DA прочитан';}
   catch(e){valveValue='НЕИЗВЕСТНО';status='ОШИБКА ЧТЕНИЯ';detail=String(e.message||e).slice(0,100);}
   finally{busy=false;flushPendingClose(ctx);}
  });
  loop=ctx.loop('MAIN',10,()=>{
   const now=Date.now();
   if(repeating&&now>=cycleEndsAt){
    halt();status='20 МИНУТ ИСТЕКЛИ · ЗАКРЫТИЕ';detail='Отправляется принудительная команда закрытия';
    close(ctx);
   }else if(repeating&&now>=nextRepeatAt&&!busy){
    nextRepeatAt=now+REPEAT_MS;
    sendAction(ctx,0).then(()=>{if(!closePending&&repeating){status='ПОВТОР ПРИНЯТ BDC';detail='Автозакрытие по окончании 20 минут';}})
     .catch(e=>{halt();status='ПОВТОР ОСТАНОВЛЕН';detail=String(e.message||e).slice(0,100);ctx.log.warn('26HT repeat: '+detail);});
   }
   draw(ctx);
  });
  ctx.log.info('26HT: Y26a; 50 s UDS pulse, repeat every 40 s, forced close after 20 min');
  return{stop(){halt();if(closeTimer)clearTimeout(closeTimer);if(loop&&typeof loop.stop==='function')loop.stop();if(readDiag)readDiag.cancel();if(writeDiag)writeDiag.close();}};
 }
});
