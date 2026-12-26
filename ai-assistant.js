(function(window){
'use strict';
const getApp = () => window.APP || {};
const AI = window.SM_FOODS_AI_STATE || {
  history: [],
  pending: null,
  busy: false,
  open: false,
  voice: null,
  confirm: null,
  lastEntity: null,
  lastSelection: null,
  draft: null
};
window.SM_FOODS_AI_STATE = AI;

const NUM = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,ek:1,aik:1,ایک:1,do:2,dou:2,دو:2,teen:3,تین:3,chaar:4,چار:4,paanch:5,پانچ:5,che:6,چھ:6,saat:7,سات:7,aath:8,آٹھ:8,nau:9,نو:9,das:10,دس:10};
const STOP = new Set(['the','a','an','ka','ke','ki','kay','k','par','per','wala','wali','waale','mein','main','me','ma','se','ko','hai','hain','ha','do','de','den','kar','karo','karein','bhi','please','pls','mujhe','mujhy','mujh','mere','mera','meri','for','customer','name','naam','par','aur','and','with','plus','order','create','make','place','bana','banao','bana','den','lagao','laga','cart','mein','main','takeaway','take','away','delivery','dine','in','cash','paid','pending','later','udhaar','address','pata','location','table','tbl','phone','number','ka','ki','ke','on','at','ko']);
const QWORDS = new Set(Object.keys(NUM));

function aiNorm(s){return String(s||'').toLowerCase().replace(/[،،،]/g,' ').replace(/[؟?!,;:()[\]{}]/g,' ').replace(/[\u064B-\u065F]/g,'').replace(/\s+/g,' ').trim();}
function aiMoney(n){return window.money?window.money(n):Number(n||0).toLocaleString('en-PK');}
function esc(s){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function num(v){const n=Number(v);return Number.isFinite(n)&&n>0?n:(NUM[aiNorm(v)]||null);}
function words(s){return aiNorm(s).split(/\s+/).filter(Boolean);}
function singular(w){w=String(w||'');if(w.length>3&&w.endsWith('ies'))return w.slice(0,-3)+'y';if(w.length>3&&w.endsWith('s')&&!w.endsWith('ss'))return w.slice(0,-1);return w;}
function tokenKey(w){w=singular(w);if(/^\d+(?:\.\d+)?$/.test(w))return w;return w.replace(/[^a-z0-9.\u0600-\u06ff]/g,'');}
function cleanTokens(s){return words(s).map(tokenKey).filter(Boolean);}
function money(n){return aiMoney(Number(n)||0);}
function has(s,arr){const x=aiNorm(s);return arr.some(a=>x===a||x.includes(a));}
function hasWord(s,arr){const x=aiNorm(s);return arr.some(a=>new RegExp('(?:^|\\s)'+a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:$|\\s)','i').test(x));}
function levenshtein(a,b){const d=Array.from({length:b.length+1},(_,i)=>i);for(let i=0;i<a.length;i++){let prev=d[0];d[0]=i+1;for(let j=0;j<b.length;j++){const cur=d[j+1],cost=a[i]===b[j]?0:1;d[j+1]=Math.min(d[j+1]+1,d[j]+1,prev+cost);prev=cur;}}return d[b.length];}
function tokenScore(a,b){if(a===b)return 1;if(a.includes(b)||b.includes(a))return .9;const m=Math.max(a.length,b.length);return m?Math.max(0,1-levenshtein(a,b)/m):0;}
function textScore(q,t){const a=cleanTokens(q),b=cleanTokens(t);if(!a.length||!b.length)return 0;let total=0,used=0;for(const x of a){let best=0;for(const y of b)best=Math.max(best,tokenScore(x,y));if(best>=.55){total+=best;used++;}}const coverage=used/a.length;const reverse=used/b.length;return Math.min(1,total/Math.max(a.length,1)*.72+coverage*.18+Math.min(reverse,1)*.10);}

function allItems(){const APP=getApp();const out=[];(APP.menu||[]).forEach((cat,ci)=>(cat.items||[]).forEach((it,ii)=>out.push({name:it.name||'',size:it.size||'',price:Number(it.price)||0,category:cat.category||'',categoryIndex:ci,index:ii,isDeal:false,type:it.type||'Regular',raw:it})));(APP.deals||[]).forEach((it,ii)=>out.push({name:it.name||it.title||'',size:it.size||'',price:Number(it.price||it.total)||0,category:'Deals',categoryIndex:-1,index:ii,isDeal:true,type:'Deal',raw:it}));return out.filter(x=>x.name);}
function itemLabel(x){return `${x.name}${x.size?' '+x.size:''}`.trim();}
function itemVariants(){return allItems().map(x=>({...x,tokens:cleanTokens(itemLabel(x)),baseTokens:cleanTokens(x.name)}));}
function itemMatches(q){const arr=itemVariants();const qq=cleanTokens(q);return arr.map(x=>({...x,score:textScore(q,itemLabel(x))+(qq.join(' ')===x.tokens.join(' ')?0.35:0)})).sort((a,b)=>b.score-a.score);}
function findItem(q){const r=itemMatches(q);return r[0]&&r[0].score>=.72?r[0]:null;}
function categories(){const APP=getApp();return (APP.menu||[]).map((x,i)=>({name:x.category||'',index:i,items:x.items||[]})).filter(x=>x.name);}
function categoryMatch(q){const r=categories().map(c=>({...c,score:textScore(q,c.name)})).sort((a,b)=>b.score-a.score);return r[0]&&r[0].score>=.72?r[0]:null;}
function qtyAt(tokens,i){if(i<0)return null;const a=tokens[i];if(/^\d+(?:\.\d+)?$/.test(a))return Number(a);if(QWORDS.has(a))return NUM[a];return null;}

function stripMeta(s){let x=aiNorm(s);x=x.replace(/(?:phone|number|mobile|mob|فون|نمبر)\s*[:=]?\s*(?:03\d{9}|\+92\d{10}|\d{10,12})/gi,' ');x=x.replace(/(?:customer|name|naam|نام)\s*(?:(?:ka|ke|ki|se|sa|par|per)\s*)?[:=]?\s*[\p{L}][\p{L} .'-]{0,40}(?=\s+(?:phone|number|order|bana|make|create|for|takeaway|delivery|dine|address|pata)\b|$)/giu,' ');x=x.replace(/[\p{L}][\p{L} .'-]{0,30}\s+(?:ka|ke|ki)\s+naam\s+(?:se|sa|par|pe)\b/giu,' ');x=x.replace(/\b(?:order|create|make|place|bana do|bana den|banao|bana|kar do|karo|tayyar karo|tayyar kar|lagao|laga do|add|cart|basket|remove|delete|hatao|hata do|nikal do|for|customer|name|naam|ke naam par|kay naam par|par|mein|main|me|mujhe|mujhy|mujh|please|pls|takeaway|take away|delivery|deliver|dine in|dine-in|dinein|cash|paid|pending|later|udhaar|online|card|credit card|debit card|account|bank|jazzcash|easypaisa|address|pata|location|table|tbl|phone|number|discount|off)\b/gi,' ');return x.replace(/\s+/g,' ').trim();}

function extractItems(text){
  const toks=cleanTokens(stripMeta(text)),variants=itemVariants(),results=[];
  const used=new Set();
  function candidateFor(v){
    const want=v.baseTokens.length?v.baseTokens:v.tokens;
    let positions=[],last=-1,total=0;
    for(const w of want){let best={score:0,index:-1};for(let i=0;i<toks.length;i++){if(used.has(i)||positions.includes(i)||i<last)continue;const sc=tokenScore(w,toks[i]);if(sc>best.score&&sc>=.55)best={score:sc,index:i};}if(best.index>=0){positions.push(best.index);last=best.index;total+=best.score;}}
    if(!positions.length)return null;
    let sizeIndex=-1,sizeScore=0;
    if(v.size){const sw=tokenKey(v.size);for(let i=0;i<toks.length;i++){if(used.has(i)||positions.includes(i))continue;const sc=tokenScore(sw,toks[i]);if(sc>sizeScore&&sc>=.70){sizeScore=sc;sizeIndex=i;}}}
    const coverage=positions.length/want.length,sim=total/Math.max(want.length,1),span=positions.length?positions[positions.length-1]-positions[0]+1:99,gaps=Math.max(0,span-positions.length);
    let score=coverage*.62+sim*.38-gaps*.035;
    if(sizeIndex>=0)score+=.16;
    if(want.every((w,i)=>positions[i]>=0&&toks[positions[i]]===w))score+=.22;
    if(score<.64||coverage<.66)return null;
    return{v,positions,sizeIndex,score};
  }
  let guard=0;
  while(guard++<variants.length*2){let best=null;for(const v of variants){const c=candidateFor(v);if(c&&(!best||c.score>best.score||(Math.abs(c.score-best.score)<.02&&c.positions.length>best.positions.length)))best=c;}if(!best)break;const v=best.v,positions=best.positions,allPos=best.sizeIndex>=0?positions.concat(best.sizeIndex):positions;let q=1;const minPos=Math.min(...allPos),maxPos=Math.max(...allPos),before=minPos-1,after=maxPos+1;if(before>=0){const n=qtyAt(toks,before);if(n){q=n;used.add(before);}}if(after<toks.length){const n=qtyAt(toks,after);if(n){q=n;used.add(after);}}allPos.forEach(i=>used.add(i));const sameName=variants.filter(x=>x.name===v.name&&x.size);const sizeMatched=best.sizeIndex>=0;if(!sizeMatched&&sameName.length>1){results.push({item:{...v,size:''},qty:q,score:best.score,ambiguousCandidates:sameName});}else{const ex=results.find(x=>!x.ambiguousCandidates&&x.item.name===v.name&&String(x.item.size||'')===String(v.size||''));if(ex)ex.qty+=q;else results.push({item:v,qty:q,score:best.score});}}
  const ambiguous=results.filter(x=>x.ambiguousCandidates).map(x=>({qty:x.qty,query:x.item.name,candidates:x.ambiguousCandidates}));return{found:results.filter(x=>!x.ambiguousCandidates),ambiguous};
}

function intent(s){const x=aiNorm(s);if(has(x,['delete all orders','delete all order','sab orders delete','sare order delete','all orders clear','all order clear']))return'delete_all_orders';if(/\border\s*(?:[-#]?\d+|\d+)\s*(?:delete|remove|hatao)\b/i.test(x)||/\b(?:delete|remove|hatao)\s+order\s*(?:[-#]?\d+|\d+)\b/i.test(x))return'order_delete';if(has(x,['delete order','remove order','order delete','order hatao']))return'order_delete';if(has(x,['add','cart mein','cart me','cart main','basket']))return'add';if(has(x,['remove item','delete item','hatao item','hata do item','item nikalo']))return'remove_item';if(has(x,['order','bana do','bana den','banao','make order','create order','place order','order bana','order kar','lagao','laga do','tayyar karo']))return'order';return'query';}
function orderType(t){const s=aiNorm(t);if(has(s,['delivery','deliver','home delivery','ghar bhejo','گھر بھیجو']))return'Delivery';if(has(s,['dine in','dine-in','dinein','table','restaurant mein','restaurant me']))return'Dine In';return'Take Away';}
function payment(t){const s=aiNorm(t);if(has(s,['cash','paid cash','cash paid','نقد']))return{timing:'now',method:'Cash'};if(has(s,['card','debit card','credit card']))return{timing:'now',method:'Card'};if(has(s,['online','account','bank','jazzcash','easypaisa']))return{timing:'now',method:'Online'};return{timing:'later',method:null};}
function customer(t){const s=String(t||'');let phone='';const pm=s.match(/(?:phone|number|mobile|mob|فون|نمبر)\s*[:=]?\s*(03\d{9}|\+92\d{10}|\d{10,12})/i);if(pm)phone=pm[1];let name='';let m=s.match(/\b([\p{L}][\p{L}'-]*)\s+(?:ka|ke|ki)\s+naam\s+(?:se|sa|par|pe)\b/iu);if(m)name=m[1].trim();if(!name){m=s.match(/(?:customer|name|naam|نام)\s*(?:(?:ka|ke|ki|se|sa|par|per)\s*)?[:=]?\s*([\p{L}][\p{L} .'-]{0,40}?)(?=\s+(?:phone|number|mobile|order|bana|make|create|for|par|ke|ka|ki|takeaway|delivery|dine|address|pata)\b|$)/iu);if(m)name=m[1].trim();}if(!name){m=s.match(/(?:for|par|ke naam par|kay naam par|naam se|naam sa)\s+([\p{L}][\p{L} .'-]{1,40}?)(?=\s+(?:order|bana|make|create|takeaway|delivery|dine|address|phone|number|and|aur|with)\b|$)/iu);if(m)name=m[1].trim();}return{name,phone};}
function address(t){const m=String(t||'').match(/(?:address|pata|location|address hai|پتہ)\s*[:=]?\s*(.+?)(?=\s+(?:phone|number|payment|cash|pending|delivery|dine|take away|takeaway|table)\b|$)/iu);return m?m[1].trim():'';}
function tableNo(t){const m=aiNorm(t).match(/(?:table|tbl|table number|mesa)\s*#?\s*(\d+)/i);return m?m[1]:'';}
function dateFromText(t){const s=aiNorm(t);let base=window.today?window.today():new Date().toISOString().slice(0,10);let d=new Date(base+'T12:00:00');if(has(s,['tomorrow','kal','کل']))d.setDate(d.getDate()+1);else if(has(s,['day after tomorrow','parson','پرسوں']))d.setDate(d.getDate()+2);return d.toISOString().slice(0,10);}
function timeFromText(t){const s=aiNorm(t);let m=s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);if(!m)m=s.match(/\b(?:at|time|baje|bajay)\s*(\d{1,2})(?::(\d{2}))?\b/i);if(!m)return'';let h=Number(m[1]),mi=Number(m[2]||0),ap=(m[3]||'').toLowerCase();if(ap==='pm'&&h<12)h+=12;if(ap==='am'&&h===12)h=0;if(!ap&&h>=1&&h<=7)h+=12;return`${String(h).padStart(2,'0')}:${String(mi).padStart(2,'0')}`;}

function todayOrders(){const APP=getApp();const day=window.currentBusinessDay?window.currentBusinessDay():(new Date()).toISOString().slice(0,10);return(APP.orders||[]).filter(o=>window.businessDateOf?window.businessDateOf(o.timestamp)===day:String(o.timestamp||'').slice(0,10)===day);}
function refresh(){try{window.saveToLocalStorage?.();}catch(e){}}
async function save(key,data,lines=false){if(window.saveFile)return window.saveFile(key,data,lines);refresh();return true;}
function rerender(){try{window.renderOrdersList?.();window.renderPendingOrders?.();window.renderKDS?.();window.renderTables?.();window.renderReservations?.();window.renderSalary?.();window.renderAdvance?.();window.renderCustomers?.();window.renderExpensesList?.();}catch(e){}}
function navigate(page){if(window.navigateTo)window.navigateTo(page);}

function optionHtml(title,items){return `<div><b>${esc(title)}</b><div class="sm-ai-options">${items.slice(0,10).map((x,i)=>`<button type="button" onclick="smAiChoose(${i})"><span>${i+1}</span><div><b>${esc(itemLabel(x))}</b><small>${esc(x.category||'')} · Rs. ${money(x.price||0)}</small></div></button>`).join('')}</div><small class="sm-ai-hint">Number select karo, example: 1</small></div>`;}
function askItems(candidates,ctx){AI.pending={type:'items',context:ctx,candidates:candidates.slice(0,10)};aiSay(optionHtml('Mujhe in mein se kaunsa item chahiye?',AI.pending.candidates),true);}
function askCategory(cat,ctx){const items=(cat.items||[]).map((it,index)=>({name:it.name||'',size:it.size||'',price:Number(it.price)||0,category:cat.name,index,categoryIndex:cat.index,isDeal:false,raw:it}));AI.pending={type:'category',context:ctx,items};aiSay(optionHtml(`${cat.name} mein se select karo:`,items),true);}

function aiRenderMessage(role,text,html=false){
  const box=document.getElementById('smAiMessages');
  if(box){
    const row=document.createElement('div');
    row.className='sm-ai-msg '+(role==='user'?'user':'bot');
    row.innerHTML=`<div class="sm-ai-avatar">${role==='user'?'U':'🤖'}</div><div class="sm-ai-bubble">${html?text:esc(text).replace(/\n/g,'<br>')}</div>`;
    box.appendChild(row);
    box.scrollTop=box.scrollHeight;
  }
  const pageBox=document.getElementById('aiChatBody');
  if(pageBox){
    const row=document.createElement('div');
    row.className='ai-msg '+(role==='user'?'ai-user':'ai-assistant');
    row.innerHTML=`<div class="ai-bubble">${html?text:esc(text).replace(/\n/g,'<br>')}</div>`;
    pageBox.appendChild(row);
    pageBox.scrollTop=pageBox.scrollHeight;
  }
}

function aiSay(text,html=false){AI.history.push({role:'assistant',text});aiRenderMessage('assistant',text,html);}
function aiBusy(v){
  AI.busy=v;
  const b=document.getElementById('smAiSend');
  if(b){b.disabled=v;b.innerHTML=v?'<i class="fas fa-spinner fa-spin"></i>':'<i class="fas fa-paper-plane"></i>';}
}

async function addItems(found){
  for(const x of found){
    for(let i=0;i<x.qty;i++){
      if(x.item.isDeal)window.addDealToCart?.(x.item.index);
      else window.addToCart?.(x.item.category,x.item.index);
    }
  }
  window.renderCart?.();
}

function cartSummary(){
  const APP=getApp();
  if(!APP.cart||!APP.cart.length)return'Cart empty hai.';
  const lines=APP.cart.map((c,i)=>`${i+1}. ${c.qty}× ${c.name}${c.size?' ('+c.size+')':''} — Rs. ${money((Number(c.price)||0)*(Number(c.qty)||0))}`);
  const total=window.cartTotal?window.cartTotal():APP.cart.reduce((a,c)=>a+(Number(c.price)||0)*(Number(c.qty)||0),0);
  return`Cart:\n${lines.join('\n')}\nTotal: Rs. ${money(total)}`;
}

function saveDraftFromText(text){
  const c=customer(text),addr=address(text),type=orderType(text),pay=payment(text),table=tableNo(text);
  if(c.name||c.phone||addr||table||/\b(?:delivery|takeaway|dine\s*in|table)\b/i.test(aiNorm(text))) {
    AI.draft={...(AI.draft||{}),customer:c.name||AI.draft?.customer||'',phone:c.phone||AI.draft?.phone||'',address:addr||AI.draft?.address||'',orderType:/\bdelivery\b/i.test(aiNorm(text))?'Delivery':/\bdine\s*in\b/i.test(aiNorm(text))?'Dine In':AI.draft?.orderType||type,payment:pay,table:table||AI.draft?.table||''};
  }
}

async function checkoutCart(text){
  if(typeof window.completeOrder !== 'function') return { ok:false, message:'app.js did not load — fix the syntax error first.' };
  if(typeof window.saveFile !== 'function') return { ok:false, message:'app.js did not load — fix the syntax error first.' };
  const APP=getApp();
  if(!APP.cart||!APP.cart.length)return{ok:false,message:'Cart empty hai. Pehle item add karo.'};
  saveDraftFromText(text);
  const d=AI.draft||{},type=d.orderType||orderType(text),pay=d.payment||payment(text),c=customer(text),addr=address(text)||d.address||'';
  if(type==='Delivery'&&!addr)return{ok:false,message:'Delivery order ke liye address chahiye. Example: "Ali ke naam par delivery address Bhutto Colony"'};
  APP.orderType=type;APP.payTiming=pay.timing;APP.paymentMethod=pay.method||'Cash';APP.currentDeliveryCharge=0;
  const n=document.getElementById('payCustomer'),p=document.getElementById('payPhone'),a=document.getElementById('payAddress'),disc=document.getElementById('payDiscount');
  if(n)n.value=c.name||d.customer||'Walk-in Customer';
  if(p)p.value=c.phone||d.phone||'';
  if(a)a.value=addr;
  if(disc)disc.value=0;
  window.refreshCheckoutSummary?.();
  const before=APP.orders.length;
  await window.completeOrder?.();
  const o=APP.orders.length>before?APP.orders[APP.orders.length-1]:null;
  if(!o)return{ok:false,message:'Order create nahi ho saka. Cart aur checkout fields check karo.'};
  const table=d.table||tableNo(text);
  if(table){
    const t=(APP.tables||[]).find(x=>String(x.number)===String(table));
    if(t){
      o.tableId=t.id;t.status='occupied';t.currentOrderId=o.id;t.occupiedAt=new Date().toISOString();
      await save('orders',APP.orders,true);await save('tables',APP.tables);
    }
  }
  AI.lastEntity={type:'order',id:o.id};AI.draft=null;AI.lastSelection=null;
  return{ok:true,order:o};
}

async function placeOrder(text,found){
  if(found&&found.length){
    await addItems(found);
    AI.lastSelection=found[found.length-1];
    saveDraftFromText(text);
  }
  return checkoutCart(text);
}

function findOrder(ref){
  const APP=getApp();
  const s=aiNorm(ref);
  const idm=s.match(/ord(?:er)?\s*[-#]?\s*(\d+)/i)||s.match(/#\s*(\d+)/);
  if(idm){
    const id='ORD-'+idm[1];
    const exact=(APP.orders||[]).find(o=>String(o.id).toLowerCase()===id.toLowerCase());
    if(exact)return exact;
  }
  const n=s.match(/\b(\d{2,6})\b/);
  if(n){
    const id='ORD-'+n[1];
    const exact=(APP.orders||[]).find(o=>String(o.id).toLowerCase()===id.toLowerCase());
    if(exact)return exact;
  }
  return null;
}

function matchPeople(q,list){
  const s=aiNorm(q);
  return [...list].map(x=>({...x,score:textScore(s,x.name||'')})).filter(x=>x.score>=.62).sort((a,b)=>b.score-a.score);
}

function personQuery(t){
  return aiNorm(t).replace(/\b(?:hisab|account|batao|kar|karo|generate|salary|advance|adwance|peshgi|do|de|den|ki|ka|ke|ko|all|employees|employee|customer|customer account|pay|paid|salary|amount|rupees|rs|delete|remove|order|serve|ready|preparing|kds|mein|main|me|se|sare|sari|sab|orders|order|please|pls)\b/gi,' ').replace(/\b\d+(?:\.\d+)?\b/g,' ').replace(/\s+/g,' ').trim();
}

function employeeFromText(t){
  const APP=getApp();
  const q=personQuery(t);
  const ranked=matchPeople(q,APP.employees||[]);
  return ranked[0]||null;
}

function customerFromText(t){
  const APP=getApp();
  const q=personQuery(t);
  const ranked=matchPeople(q,APP.customers||[]);
  return ranked[0]||null;
}

function orderPeopleMatch(t){
  const APP=getApp();
  const s=aiNorm(t);
  return (APP.orders||[]).filter(o=>o.customer&&s.includes(aiNorm(o.customer))).sort((a,b)=>new Date(b.timestamp)-new Date(a.timestamp));
}

async function deleteAllOrders(){
  const APP=getApp();
  const count=APP.orders.length;
  APP.orders=[];
  await save('orders',APP.orders,true);
  if(APP.shifts){
    for(const sh of APP.shifts){try{window.refreshShiftStats?.(sh.id);}catch(e){}}
    await save('shifts',APP.shifts);
  }
  rerender();
  return count;
}

async function deleteOneOrder(o){
  const APP=getApp();
  const i=APP.orders.findIndex(x=>x.id===o.id);
  if(i<0)return false;
  APP.orders.splice(i,1);
  await save('orders',APP.orders,true);
  rerender();
  return true;
}

function customerHisab(name){
  const APP=getApp();
  const c=customerFromText(name),e=employeeFromText(name),parts=[];
  if(c){
    const orders=(APP.orders||[]).filter(o=>String(o.customer||'').toLowerCase()===String(c.name||'').toLowerCase());
    const total=orders.reduce((s,o)=>s+(Number(o.total)||0),0),paid=orders.reduce((s,o)=>s+(Number(o.paid)||0),0),pending=Math.max(0,total-paid);
    parts.push(`${c.name} customer hisab:\nOrders: ${orders.length}\nTotal: Rs. ${money(total)}\nReceived: Rs. ${money(paid)}\nPending: Rs. ${money(pending)}\nPoints: ${c.points||0}`);
  }
  if(e){
    const adv=(APP.advances||[]).filter(a=>a.empId===e.id&&!a.deducted).reduce((s,a)=>s+(Number(a.amount)||0),0),month=salaryMonth(''),sal=(APP.salaries||[]).find(x=>x.empId===e.id&&x.month===month);
    parts.push(`${e.name} employee hisab:\nSalary: Rs. ${money(e.salary||0)}\nCurrent month salary: ${sal?`Paid Rs. ${money(sal.net)}`:'Pending'}\nPending advance: Rs. ${money(adv)}`);
  }
  return parts.length?parts.join('\n\n'):`${name} ka record nahi mila.`;
}

async function addAdvance(text){
  const APP=getApp();
  let m=aiNorm(text).match(/(?:advance|adwance|peshgi)\s*(?:of|ka|ki|mein)?\s*(\d+(?:\.\d+)?)|(?:\b(\d+(?:\.\d+)?)\b)\s*(?:advance|adwance|peshgi)/i);
  const amount=Number(m?.[1]||m?.[2]||0);
  if(!amount)return{ok:false,message:'Advance amount batao. Example: "Ali ko 5000 advance do"'};
  const e=employeeFromText(text.replace(String(amount),''));
  if(!e)return{ok:false,message:'Employee ka naam clear nahi mila.'};
  APP.advances.push({id:window.uid?window.uid('ADV'):'ADV-'+Date.now(),empId:e.id,amount,date:window.today?window.today():new Date().toISOString().slice(0,10),reason:'AI command',deducted:false,createdAt:new Date().toISOString()});
  await save('advances',APP.advances);
  window.renderAdvance?.();
  AI.lastEntity={type:'employee',id:e.id};
  return{ok:true,message:`${e.name} ko Rs. ${money(amount)} advance record kar diya.`};
}

function salaryMonth(text){
  const m=aiNorm(text).match(/(20\d{2})[-\/]?(0?[1-9]|1[0-2])/);
  if(m)return `${m[1]}-${String(Number(m[2])).padStart(2,'0')}`;
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}

async function generateSalary(text){
  const APP=getApp();
  const month=salaryMonth(text);
  const wantsAll=has(text,['all employees','sab employees','sari salary','sab ki salary','all salary']);
  const emps=wantsAll?(APP.employees||[]).filter(e=>e.status==='active'):[employeeFromText(text)].filter(Boolean);
  if(!emps.length)return{ok:false,message:'Employee ka naam batao ya "sab employees ki salary generate karo" likho.'};
  const done=[],failed=[];
  for(const e of emps){
    if((APP.salaries||[]).some(s=>s.empId===e.id&&s.month===month)){failed.push(`${e.name}: already paid`);continue;}
    const base=Number(e.salary)||0;
    const adv=(APP.advances||[]).filter(a=>a.empId===e.id&&!a.deducted).reduce((s,a)=>s+(Number(a.amount)||0),0);
    const abs=window.calcAbsentDeduction?window.calcAbsentDeduction(e.id,month,base):{deduction:0,absentDays:0};
    const net=Math.max(0,base-(Number(abs.deduction)||0)-adv);
    const record={id:window.uid?window.uid('SAL'):'SAL-'+Date.now(),empId:e.id,empName:e.name,empRole:e.role,month,base,bonus:0,deduction:0,advance:adv,net,absentDays:abs.absentDays||0,absentDeduction:abs.deduction||0,method:'Cash',notes:'AI generated',timestamp:new Date().toISOString()};
    APP.salaries.push(record);
    if(adv>0){
      let rem=adv;
      APP.advances.filter(a=>a.empId===e.id&&!a.deducted).forEach(a=>{
        if(rem<=0)return;
        const amt=Number(a.amount)||0;
        if(amt<=rem){a.deducted=true;a.deductedAt=new Date().toISOString();rem-=amt;}
      });
    }
    done.push(`${e.name}: Rs. ${money(net)}`);
  }
  await save('advances',APP.advances);
  await save('salaries',APP.salaries);
  window.renderSalary?.();
  window.renderAdvance?.();
  return{ok:true,message:`Salary generate ho gayi (${month}):\n${done.join('\n')}${failed.length?'\n\nSkip:\n'+failed.join('\n'):''}`};
}

async function reserveTable(text){
  const APP=getApp();
  const tno=tableNo(text);
  const t=(APP.tables||[]).find(x=>String(x.number)===String(tno));
  if(!t)return{ok:false,message:'Table number nahi mila. Example: "aaj 8 baje table 3 reserve kar do"'};
  const date=dateFromText(text),time=timeFromText(text);
  if(!time)return{ok:false,message:'Reservation ka time batao. Example: "table 3 ko 8 pm reserve karo"'};
  const c=customer(text);
  const name=c.name||'Walk-in Customer',phone=c.phone||'-';
  const conflict=(APP.reservations||[]).find(r=>r.tableId===t.id&&r.date===date&&r.time===time&&r.status!=='cancelled');
  if(conflict)return{ok:false,message:`Table ${t.number} is time par already reserved hai.`};
  const r={id:window.uid?window.uid('RES'):'RES-'+Date.now(),customerName:name,phone,date,time,size:2,tableId:t.id,notes:'AI reservation',status:'pending',createdAt:new Date().toISOString()};
  APP.reservations.push(r);
  if(t.status==='available'){t.status='reserved';}
  await save('tables',APP.tables);
  await save('reservations',APP.reservations);
  window.renderTables?.();
  window.renderReservations?.();
  AI.lastEntity={type:'reservation',id:r.id};
  return{ok:true,message:`Table ${t.number} ${date} ${time} ke liye ${name} ke naam reserve kar di.`};
}

function scopeKds(text){
  const APP=getApp();
  const s=aiNorm(text);
  if(has(s,['all','sare','sari','sab','all orders','sare orders']))return todayOrders();
  const o=findOrder(text);
  if(o)return[o];
  const orderPeople=orderPeopleMatch(text);
  if(orderPeople.length)return orderPeople.filter(x=>todayOrders().includes(x));
  const cm=customerFromText(text);
  if(cm)return todayOrders().filter(x=>aiNorm(x.customer)===aiNorm(cm.name));
  const m=s.match(/(?:table|tbl)\s*#?\s*(\d+)/);
  if(m)return todayOrders().filter(x=>{const t=(APP.tables||[]).find(y=>y.id===x.tableId);return t&&String(t.number)===m[1];});
  return todayOrders();
}

async function kdsSet(text,status){
  const APP=getApp();
  const list=scopeKds(text);
  if(!list.length)return{ok:false,message:'KDS mein matching orders nahi mile.'};
  for(const o of list){o.kdsStatus=status;o.kdsUpdatedAt=new Date().toISOString();}
  await save('orders',APP.orders,true);
  window.renderKDS?.();
  return{ok:true,message:`${list.length} order(s) ko ${status} kar diya.`};
}

async function removeItemFromOrder(text){
  const APP=getApp();
  const o=findOrder(text);
  if(!o)return{ok:false,message:'Order ID batao. Example: "Order 105 se Coke hata do"'};
  const px=extractItems(text);
  if(px.ambiguous.length){
    const a=px.ambiguous[0];
    askItems(a.candidates,{intent:'order_edit_remove',text,qty:a.qty,order:o.id});
    return{ok:true,message:''};
  }
  const ex=px.found;
  if(!ex.length)return{ok:false,message:'Kaunsa item remove karna hai batao.'};
  for(const x of ex){
    let idx=o.items.findIndex(i=>textScore(itemLabel(x.item),itemLabel(i))>=.72);
    if(idx<0)continue;
    o.items[idx].qty=Math.max(0,(Number(o.items[idx].qty)||1)-x.qty);
    if(o.items[idx].qty<=0)o.items.splice(idx,1);
  }
  if(!o.items.length)return{ok:false,message:'Order mein kam az kam 1 item rehna chahiye. Agar poora order delete karna hai to "order delete" bolo.'};
  recalcOrder(o);
  await save('orders',APP.orders,true);
  rerender();
  return{ok:true,message:`${o.id} update kar diya.`};
}

async function addItemToOrder(text){
  const APP=getApp();
  const o=findOrder(text);
  if(!o)return{ok:false,message:'Order ID batao. Example: "Order 105 mein ek Coke add kar do"'};
  const px=extractItems(text);
  if(px.ambiguous.length){
    const a=px.ambiguous[0];
    askItems(a.candidates,{intent:'order_edit_add',text,qty:a.qty,order:o.id});
    return{ok:true,message:''};
  }
  const ex=px.found;
  if(!ex.length)return{ok:false,message:'Kaunsa item add karna hai batao.'};
  for(const x of ex){
    let it=o.items.find(i=>textScore(itemLabel(x.item),itemLabel(i))>=.80);
    if(it)it.qty=(Number(it.qty)||0)+x.qty;
    else o.items.push({name:x.item.name,size:x.item.size||'',price:x.item.price,qty:x.qty,category:x.item.category,isDeal:x.item.isDeal||false,type:x.item.type||''});
  }
  recalcOrder(o);
  await save('orders',APP.orders,true);
  rerender();
  return{ok:true,message:`${o.id} mein item add kar diya.`};
}

function recalcOrder(o){
  const APP=getApp();
  o.subtotal=(o.items||[]).reduce((s,i)=>s+(Number(i.price)||0)*(Number(i.qty)||0),0);
  const taxRate=Number(APP.settings?.taxRate||0);
  o.tax=o.subtotal*taxRate/100;
  o.discount=Number(o.discount)||0;
  o.deliveryCharge=Number(o.deliveryCharge)||0;
  o.total=Math.max(0,o.subtotal+o.tax+o.deliveryCharge-o.discount-(Number(o.loyaltyDiscount)||0));
  o.paid=Math.min(Number(o.paid)||0,o.total);
  o.change=Math.max(0,(Number(o.paid)||0)-o.total);
}

async function orderInfo(text){
  const o=findOrder(text);
  if(o)return `${o.id}\nCustomer: ${o.customer||'-'}\nType: ${o.orderType||'-'}\nTotal: Rs. ${money(o.total)}\nStatus: ${o.status}\nKDS: ${o.kdsStatus||'pending'}\nItems: ${(o.items||[]).map(i=>`${i.qty}× ${i.name}${i.size?' ('+i.size+')':''}`).join(', ')}`;
  return null;
}

function salesInfo(){
  const os=todayOrders(),paid=os.filter(o=>o.status==='paid'||o.status==='completed'),pending=os.filter(o=>o.status==='pending'),sales=paid.reduce((s,o)=>s+(Number(o.total)||0),0),received=os.reduce((s,o)=>s+(Number(o.paid)||0),0),p=pending.reduce((s,o)=>s+(Number(o.total)||0),0);
  return `Aaj ki sale: Rs. ${money(sales)}\nReceived: Rs. ${money(received)}\nPending: Rs. ${money(p)}\nOrders: ${os.length}`;
}

function stockInfo(text){
  const APP=getApp();
  const q=aiNorm(text).replace(/.*?\b(?:stock|inventory|remaining|remaining stock|baqi|bacha hua)\b/,'').trim();
  if(!q)return`Inventory mein ${(APP.inventory||[]).length} items hain. Item ka naam bolo.`;
  const ranked=(APP.inventory||[]).map(x=>({...x,score:textScore(q,`${x.name||''} ${x.unit||''}`)})).sort((a,b)=>b.score-a.score);
  if(!ranked[0]||ranked[0].score<.58)return'Is naam ka stock item nahi mila.';
  const top=ranked[0],near=ranked.filter(x=>x.score>=top.score-.08).slice(0,5);
  if(near.length>1&&top.score<.9)return'In stock items mein se select karo:\n'+near.map((x,i)=>`${i+1}. ${x.name} — ${x.stock??x.qty??x.quantity??0} ${x.unit||''}`).join('\n');
  return`${top.name}: ${top.stock??top.qty??top.quantity??0} ${top.unit||''}`;
}

function nav(text){
  const s=aiNorm(text);
  const map=[['pageOrder',['pos','order page','new order','naya order']],['pagePending',['pending page','pending orders','pending order']],['pageOrders',['all orders','orders list','all order']],['pageMenu',['menu page','menu']],['pageDeals',['deals','deal']],['pageInventory',['inventory page','stock page','inventory']],['pageExpenses',['expenses','expense']],['pageCustomers',['customers','customer page']],['pageBirthdays',['birthdays','birthday']],['pageEmployees',['employees','employee']],['pageAttendance',['attendance']],['pageSalary',['salary','salaries']],['pageAdvances',['advances','advance']],['pageTables',['tables','table page']],['pageKDS',['kds','kitchen']],['pageDelivery',['delivery page','deliveries']],['pageReservations',['reservations','reservation']],['pageReports',['reports','analytics','analytics page']],['pageSettings',['settings','setting']],['pageAiAssistant',['ai assistant','ai page']]];
  for(const [p,a] of map)if(has(s,a))return p;
  return'';
}

function help(){
  return `Main SM Foods POS ke saath natural language mein kaam kar sakta hoon. Aap normal Roman Urdu/English mein bolo.\n\nOrders:\n• "2 zinger burger 2 loaded fries ka order bana do"\n• "zinger burger 2 make order"\n• "Ali ke naam par 2 zinger burger takeaway bana do"\n• "Order 105 mein ek Coke add kar do"\n• "Order 105 se fries hata do"\n• "Order 105 delete kar do"\n\nBusiness:\n• "Aaj ki sale batao"\n• "Ali ka hisab karo"\n• "Coke 1.5L stock batao"\n• "Ali ko 5000 advance do"\n• "Ali ki salary generate karo"\n• "Sab employees ki salary generate karo"\n\nKDS/Tables:\n• "Sare KDS orders ready kar do"\n• "Order 105 serve kar do"\n• "Ali ke sare orders ready kar do"\n• "Aaj 8 pm table 3 reserve kar do"\n\nManagement:\n• "Analytics kholo"\n• "Customers kholo"\n• "Sare orders delete kar do" — is par confirmation li jayegi.`;
}

async function handleSelection(n){
  const p=AI.pending;
  if(!p){
    aiSay('No pending selection. Please type your command again.');
    return;
  }
  const idx=Number(n);
  if(!Number.isInteger(idx)||idx<0)return;

  const APP=getApp();
  if(p.type==='items-sequence'){
    const x=p.context.ambiguities[p.context.index]?.candidates?.[idx];
    if(!x)return;
    p.context.found.push({item:x,qty:p.context.ambiguities[p.context.index].qty});
    p.context.index++;
    if(p.context.index<p.context.ambiguities.length){
      const a=p.context.ambiguities[p.context.index];
      p.candidates=a.candidates;
      aiSay(optionHtml('Next item ke liye size/item select karo:',a.candidates),true);
      return;
    }
    AI.pending=null;
    const f=p.context.found;
    if(p.context.intent==='order'){
      const r=await placeOrder(p.context.text,f);
      aiSay(r.ok?`Order ${r.order?.id||''} bana diya. Total: Rs. ${money(r.order?.total||0)}.`:r.message);
    } else {
      await addItems(f);
      aiSay(f.map(z=>`${z.qty}× ${itemLabel(z.item)}`).join(', ')+' cart mein add kar diya.');
    }
    return;
  }
  if(p.type==='items'){
    const x=p.candidates[idx];
    if(!x)return;
    AI.pending=null;
    const f=[{item:x,qty:p.context.qty||1}];
    AI.lastSelection=f[0];
    if(p.context.intent==='order'){
      const r=await placeOrder(p.context.text,f);
      aiSay(r.ok?`Order ${r.order?.id||''} bana diya. Total: Rs. ${money(r.order?.total||0)}.`:r.message);
    } else if(p.context.intent==='order_edit_add'){
      const o=(APP.orders||[]).find(z=>z.id===p.context.order);
      if(o){
        o.items.push({name:x.name,size:x.size||'',price:x.price,qty:p.context.qty||1,category:x.category,isDeal:x.isDeal||false,type:x.type||''});
        recalcOrder(o);await save('orders',APP.orders,true);rerender();
        aiSay(`${o.id} mein ${p.context.qty||1}× ${itemLabel(x)} add kar diya.`);
      }
    } else if(p.context.intent==='order_edit_remove'){
      const o=(APP.orders||[]).find(z=>z.id===p.context.order);
      if(o){
        const it=o.items.find(z=>textScore(itemLabel(x),itemLabel(z))>=.72);
        if(it){
          it.qty=Math.max(0,(Number(it.qty)||1)-(p.context.qty||1));
          if(it.qty<=0)o.items=o.items.filter(z=>z!==it);
          recalcOrder(o);await save('orders',APP.orders,true);rerender();
          aiSay(`${o.id} se ${p.context.qty||1}× ${itemLabel(x)} remove kar diya.`);
        }
      }
    } else {
      await addItems(f);
      aiSay(`${p.context.qty||1}× ${itemLabel(x)} cart mein add kar diya.`);
    }
    return;
  }
  if(p.type==='category'){
    const x=p.items[idx];
    if(!x)return;
    AI.pending=null;
    const f=[{item:x,qty:p.context.qty||1}];
    AI.lastSelection=f[0];
    saveDraftFromText(p.context.text);
    if(p.context.intent==='order'){
      const r=await placeOrder(p.context.text,f);
      aiSay(r.ok?`Order ${r.order?.id||''} bana diya. Total: Rs. ${money(r.order?.total||0)}.`:r.message);
    } else {
      await addItems(f);
      aiSay(`${p.context.qty||1}× ${itemLabel(x)} cart mein add kar diya.`);
    }
  }
}

function employeeList(text){
  const APP=getApp();
  const q=aiNorm(text);
  let list=APP.employees||[];
  if(/\bwaiter|waiters|waiter list|waiter ki list|waiter ki list do\b/i.test(q))list=list.filter(e=>/waiter|waitress/i.test(String(e.role||'')));
  if(!list.length)return'Employee/waiter list mein koi record nahi mila.';
  return list.map((e,i)=>`${i+1}. ${e.name}${e.role?' — '+e.role:''}${e.phone?' — '+e.phone:''}`).join('\n');
}

async function command(text){
  if(!window.APP) return { message: 'app.js did not load — fix the syntax error first.' };
  const APP=getApp();
  const raw=String(text||'').trim(),s=aiNorm(raw);
  if(!s)return{message:'Command likho.'};
  if(AI.confirm){
    if(has(s,['yes','haan','han','ji','confirm','confirmed','theek hai','kar do'])){
      const fn=AI.confirm;AI.confirm=null;return await fn();
    }
    if(has(s,['no','nahi','nahin','cancel','cancel karo'])){
      AI.confirm=null;return{message:'Theek hai, cancel kar diya.'};
    }
    return{message:'Is action ki confirmation chahiye. "Haan" ya "Nahi" bolo.'};
  }
  if(/^\d+$/.test(s)&&AI.pending){await handleSelection(Number(s)-1);return{message:null};}
  if(AI.pending&&has(s,['cancel','cancel karo','nahi','no','back','wapas'])){
    AI.pending=null;return{message:'Selection cancel kar di.'};
  }
  if(has(s,['help','what can you do','kya kar sakte','commands','madad']))return{message:help()};
  if(has(s,['waiter list','waiter ki list','waiter','waiters','staff list','employees list']))return{message:employeeList(raw)};
  if(/^(?:cart|show cart|cart dikhao|cart kholo)$/i.test(s))return{message:cartSummary()};
  if(/^(?:make order|make|order bana do|order banao|checkout|checkout kar do)$/i.test(s)){
    const r=await checkoutCart('');
    return{message:r.ok?`Order ${r.order.id} bana diya.\nCustomer: ${r.order.customer||'-'}\nType: ${r.order.orderType||'-'}\nTotal: Rs. ${money(r.order.total||0)}\nPayment: ${r.order.status==='paid'?'Paid':'Pending'}`:r.message};
  }
  if(/^(?:cart mein add karo|cart main add karo|add karo)$/i.test(s)&&AI.lastSelection){
    await addItems([AI.lastSelection]);
    return{message:`${AI.lastSelection.qty}× ${itemLabel(AI.lastSelection.item)} cart mein add kar diya.`};
  }
  if(hasWord(s,['ready','tayyar'])){const r=await kdsSet(raw,'ready');return{message:r.message};}
  if(hasWord(s,['serve','served','serve kar','khila do'])){const r=await kdsSet(raw,'served');return{message:r.message};}
  if(hasWord(s,['preparing','start','shuru'])){const r=await kdsSet(raw,'preparing');return{message:r.message};}
  if(has(s,['reserve','reservation','reserve kar','reserve karo'])){const r=await reserveTable(raw);return{message:r.message};}
  if(has(s,['advance','adwance','peshgi'])){const r=await addAdvance(raw);return{message:r.message};}
  if(has(s,['salary generate','salary bana','salary banao','salary pay','salary de do','salary nikalo'])){const r=await generateSalary(raw);return{message:r.message};}
  if(has(s,['hisab','account batao','customer account','kitna dena hai','pending hisab']))return{message:customerHisab(raw)};
  if(has(s,['delete all orders','delete all order','sab orders delete','sare orders delete','sari orders delete','all orders clear','sare order clear'])||/\b(?:sab|sare|sari|all)\s+orders?\s+(?:delete|clear|hatao|hata do|remove)\b/i.test(s)){
    AI.confirm=async()=>{const n=await deleteAllOrders();return{message:`${n} orders delete kar diye.`};};
    return{message:`Aap tamam ${APP.orders?.length || 0} orders delete karna chahte hain. Yeh action undo nahi hoga. "Haan" bolo.`};
  }
  if(has(s,['today sale','aaj ki sale','aaj sale','total sale','sales batao','sale batao']))return{message:salesInfo()};
  if(has(s,['pending orders','pending order','kitne pending','pending kitne'])){
    const p=(APP.orders||[]).filter(o=>o.status==='pending'),total=p.reduce((x,o)=>x+(Number(o.total)||0),0);
    return{message:`${p.length} pending orders hain. Total Rs. ${money(total)}.`};
  }
  if(has(s,['best selling','top selling','sab se zyada','most sold','top items'])){
    const map={};(APP.orders||[]).filter(o=>o.status==='paid'||o.status==='completed').forEach(o=>(o.items||[]).forEach(i=>{const k=itemLabel(i);map[k]=(map[k]||0)+(Number(i.qty)||0);}));
    const top=Object.entries(map).sort((a,b)=>b[1]-a[1]).slice(0,5);
    return{message:top.length?'Top selling:\n'+top.map((x,i)=>`${i+1}. ${x[0]} — ${x[1]} qty`).join('\n'):'Paid orders ka item data nahi mila.'};
  }

  const page=nav(s);
  if(page){navigate(page);return{message:`${page.replace('page','')} page khol di.`};}
  const oi=await orderInfo(raw);
  if(oi&&!has(s,['add','remove','delete','hatao','hata do','nikalo','serve','ready','preparing']))return{message:oi};
  if(has(s,['stock','inventory','remaining stock','stock batao','baqi stock','kitna remaining']))return{message:stockInfo(raw)};

  if(intent(raw)==='order_delete'){
    const o=findOrder(raw);
    if(!o)return{message:'Order ID batao, example: "Order 105 delete kar do"'};
    AI.confirm=async()=>{await deleteOneOrder(o);return{message:`${o.id} delete kar diya.`};};
    return{message:`${o.id} delete karna hai? "Haan" bolo.`};
  }
  if(has(s,['mein add','me add','mein ek','me ek'])&&findOrder(raw)){const r=await addItemToOrder(raw);return{message:r.message};}
  if(has(s,['se hata','se remove','se delete','item hata','item remove'])&&findOrder(raw)){const r=await removeItemFromOrder(raw);return{message:r.message};}

  const inx=intent(raw);
  const parsed=extractItems(raw);
  if(parsed.ambiguous.length){
    AI.pending={type:'items-sequence',context:{intent:inx,text:raw,found:[...parsed.found],ambiguities:parsed.ambiguous,index:0},candidates:parsed.ambiguous[0].candidates};
    aiSay(optionHtml('Mujhe is item ka size/variant select karna hai:',parsed.ambiguous[0].candidates),true);
    return{message:null};
  }
  if(inx==='order'&&parsed.found.length){
    const r=await placeOrder(raw,parsed.found);
    return{message:r.ok?`Order ${r.order?.id||''} bana diya.\nCustomer: ${r.order?.customer||'-'}\nType: ${r.order?.orderType||'-'}\nTotal: Rs. ${money(r.order?.total||0)}\nPayment: ${r.order?.status==='paid'?'Paid':'Pending'}`:r.message};
  }
  if(inx==='add'&&parsed.found.length){
    await addItems(parsed.found);
    AI.lastSelection=parsed.found[parsed.found.length-1];
    saveDraftFromText(raw);
    return{message:parsed.found.map(x=>`${x.qty}× ${itemLabel(x.item)}`).join(', ')+' cart mein add kar diya.'};
  }
  if(inx==='remove_item'&&parsed.found.length){
    for(const x of parsed.found){
      let remaining=x.qty;
      for(let i=APP.cart.length-1;i>=0&&remaining>0;i--){
        const c=APP.cart[i];
        if(textScore(itemLabel(x.item),`${c.name} ${c.size||''}`)>=.78){
          const take=Math.min(remaining,Number(c.qty)||0);
          c.qty-=take;remaining-=take;
          if(c.qty<=0)APP.cart.splice(i,1);
        }
      }
    }
    window.renderCart?.();
    return{message:'Item cart se remove kar diya.'};
  }
  if(parsed.found.length){
    AI.lastSelection=parsed.found[parsed.found.length-1];
    saveDraftFromText(raw);
    if(/\b(?:naam|name|customer|phone|number)\b/i.test(raw)){
      await addItems(parsed.found);
      return{message:parsed.found.map(x=>`${x.qty}× ${itemLabel(x.item)}`).join(', ')+' cart mein add kar diya. Customer details save kar li hain. Ab "make order" ya "checkout kar do" bolo.'};
    }
    const x=parsed.found[0];
    return{message:`${itemLabel(x.item)} mil gaya. Aap keh sakte ho: "cart mein add karo" ya "order bana do".`};
  }
  const cat=categoryMatch(stripMeta(raw));
  if(cat){
    askCategory(cat,{intent:inx,text:raw,qty:num(cleanTokens(stripMeta(raw))[0])||1});
    return{message:null};
  }
  const exact=findItem(raw);
  if(exact){
    return{message:`${itemLabel(exact)} mil gaya. "cart mein add karo" ya "order bana do" bol dein.`};
  }
  return{message:'Command samajh nahi aayi. Item/category, order ID, employee/customer name ya action thora clear likho. "Help" likh kar examples dekh sakte ho.'};
}

async function loadAIStatus(){
  const banner = document.getElementById('aiStatusBanner');
  if(!banner) return;
  try {
    if(window.SM_SECURE && typeof window.SM_SECURE.aiStatus === 'function'){
      const res = await window.SM_SECURE.aiStatus();
      if(res && res.ok){
        if(res.configured){
          banner.className = 'info-banner success';
          banner.innerHTML = `<i class="fas fa-check-circle"></i> AI ready — provider: <b>${esc(res.provider || 'AI')}</b>, model: <b>${esc(res.model || 'active')}</b>`;
          return;
        } else {
          banner.className = 'info-banner warn';
          banner.innerHTML = `<i class="fas fa-triangle-exclamation"></i> AI not configured — open the Google Sheet menu → Configure AI assistant`;
          return;
        }
      }
    }
  } catch(e) {
    console.warn('loadAIStatus check error:', e);
  }
  banner.className = 'info-banner warn';
  banner.innerHTML = `<i class="fas fa-info-circle"></i> Not connected — answers will be based on local data only`;
}

async function askAiAssistant(){
  const input = document.getElementById('aiQuestionInput');
  const text = input?.value?.trim() || '';
  if(!text) return;
  if(input) input.value = '';
  aiRenderMessage('user', text);
  AI.history.push({ role: 'user', text });
  aiBusy(true);
  try {
    if(window.SM_SECURE && typeof window.SM_SECURE.aiAsk === 'function' && window.SM_SECURE.isSessionValid()){
      try {
        const ctx = {
          ranges: (typeof window.businessRanges_ === 'function') ? window.businessRanges_() : null,
          sync: (window.SM_SECURE.syncInfo) ? window.SM_SECURE.syncInfo() : null
        };
        const r = await window.SM_SECURE.aiAsk(text, ctx);
        if(r && r.ok && r.answer){
          aiSay(r.answer);
          return;
        }
      } catch(err) {
        console.warn('aiAsk fallback to command:', err);
      }
    }
    const r = await command(text);
    if(r && r.message) aiSay(r.message);
  } catch(e) {
    console.error(e);
    aiSay('Command execute karte waqt error aaya: ' + (e.message || e));
  } finally {
    aiBusy(false);
  }
}

async function smAiSend(){
  if(AI.busy) return;
  const input = document.getElementById('smAiInput');
  const text = input?.value?.trim() || '';
  if(!text) return;
  if(input) input.value = '';
  aiRenderMessage('user', text);
  AI.history.push({ role: 'user', text });
  aiBusy(true);
  try {
    if(window.SM_SECURE && typeof window.SM_SECURE.aiAsk === 'function' && window.SM_SECURE.isSessionValid()){
      try {
        const ctx = {
          ranges: (typeof window.businessRanges_ === 'function') ? window.businessRanges_() : null,
          sync: (window.SM_SECURE.syncInfo) ? window.SM_SECURE.syncInfo() : null
        };
        const r = await window.SM_SECURE.aiAsk(text, ctx);
        if(r && r.ok && r.answer){
          aiSay(r.answer);
          return;
        }
      } catch(err) {
        console.warn('smAiSend aiAsk fallback:', err);
      }
    }
    const r = await command(text);
    if(r && r.message) aiSay(r.message);
  } catch(e) {
    console.error(e);
    aiSay('Command execute karte waqt error aaya: ' + (e.message || e));
  } finally {
    aiBusy(false);
  }
}

function smAiChoose(n){
  if(AI.busy) return;
  handleSelection(Number(n)).catch(e=>{
    console.error(e);
    aiSay('Selection execute karte waqt error aa gaya.');
  });
}

function smAiToggle(){
  const panel=document.getElementById('smAiPanel'),btn=document.getElementById('smAiFab');
  if(!panel)return;
  AI.open=!AI.open;
  panel.classList.toggle('show',AI.open);
  btn?.classList.toggle('active',AI.open);
  if(AI.open)setTimeout(()=>document.getElementById('smAiInput')?.focus(),100);
}

function smAiVoice(){
  const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Speech){aiSay('Is browser mein voice recognition available nahi hai. Chrome use karo.');return;}
  if(AI.voice){try{AI.voice.stop();}catch(e){}AI.voice=null;return;}
  const r=new Speech();
  AI.voice=r;
  r.lang='en-PK';
  r.interimResults=false;
  r.maxAlternatives=1;
  const b=document.getElementById('smAiMic');
  if(b)b.classList.add('recording');
  r.onresult=e=>{
    const i=document.getElementById('smAiInput');
    if(i)i.value=e.results[0][0].transcript;
    smAiSend();
  };
  r.onerror=()=>aiSay('Voice input nahi samjha gaya. Dobara try karo.');
  r.onend=()=>{AI.voice=null;if(b)b.classList.remove('recording');};
  r.start();
}

function smAiExample(t){
  const i=document.getElementById('smAiInput');
  if(i){i.value=t;i.focus();}
}

function hookAiNavigation(){
  const prev = window.navigateTo;
  if(typeof prev !== 'function' || prev.__aiHooked) return;
  function wrapped(pageId){
    const r = prev.apply(this, arguments);
    if(pageId === 'pageAiAssistant'){
      loadAIStatus();
      const pageBox = document.getElementById('aiChatBody');
      if(pageBox && !pageBox.children.length){
        aiRenderMessage('assistant', 'Assalam-o-Alaikum! Main SM Foods AI hoon. Order status, sales, deleted orders ya kisi bhi activity ke baare mein sawal poochein.');
      }
    }
    return r;
  }
  wrapped.__aiHooked = true;
  window.navigateTo = wrapped;
}

function init(){
  if(document.getElementById('smAiFab')) return;
  const wrap=document.createElement('div');
  wrap.id='smAiWrap';
  wrap.innerHTML=`<button id="smAiFab" class="sm-ai-fab" onclick="smAiToggle()" title="SM Foods AI Assistant"><i class="fas fa-robot"></i></button><div id="smAiPanel" class="sm-ai-panel"><div class="sm-ai-head"><div><b>SM Foods AI</b><small>POS Assistant</small></div><button onclick="smAiToggle()"><i class="fas fa-xmark"></i></button></div><div id="smAiMessages" class="sm-ai-messages"><div class="sm-ai-msg bot"><div class="sm-ai-avatar">🤖</div><div class="sm-ai-bubble">Assalam-o-Alaikum! Main SM Foods AI hoon. Aap jis tarah normal baat karte ho usi tarah command dein.</div></div></div><div class="sm-ai-examples"><button onclick="smAiExample('Aaj ki sale batao')">Sales</button><button onclick="smAiExample('Sare KDS orders ready kar do')">KDS</button><button onclick="smAiExample('burger')">Burger</button><button onclick="smAiExample('Help')">Help</button></div><div class="sm-ai-input"><button id="smAiMic" onclick="smAiVoice()" title="Voice"><i class="fas fa-microphone"></i></button><input id="smAiInput" autocomplete="off" placeholder="Command likho ya bolo..." onkeydown="if(event.key==='Enter')smAiSend()"><button id="smAiSend" onclick="smAiSend()"><i class="fas fa-paper-plane"></i></button></div></div>`;
  document.body.appendChild(wrap);
  hookAiNavigation();
  loadAIStatus();
}

window.askAiAssistant = askAiAssistant;
window.loadAIStatus = loadAIStatus;
window.smAiSend = smAiSend;
window.smAiToggle = smAiToggle;
window.smAiVoice = smAiVoice;
window.smAiExample = smAiExample;
window.smAiChoose = smAiChoose;
window.smAiCommand = command;

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', init);
else init();
})(window);
