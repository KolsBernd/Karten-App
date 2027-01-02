/* Schnauz: manual loss recorder. No card input, no automatic life deduction.
   A score is remaining lives (3..0); -1 is an eliminated player.
   All state lives in the existing authenticated room payload. */
(() => {
 'use strict';
 const TYPE='Schnauz', START=3, OUT=-1;
 const validId=id=>typeof id==='number'&&Number.isFinite(id)&&id>0&&id<=Number.MAX_SAFE_INTEGER;
 const roster=ids=>Array.isArray(ids)&&ids.length>=3&&ids.length<=9&&ids.every(validId)&&new Set(ids).size===ids.length;
 function lives(players,rounds=[]){
  const map=new Map(players.map(id=>[id,START]));
  for(const round of rounds)for(const p of round.results||[])if(map.has(p.id))map.set(p.id,p.points);
  return players.map(id=>({id,points:map.get(id)}));
 }
 function nextRound(players,rounds,selected){
  if(!roster(players))throw Error('Bitte drei bis neun Spieler auswählen.');
  const prev=lives(players,rounds);
  if(prev.filter(p=>p.points>=0).length<2)throw Error('Diese Partie ist beendet.');
  if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length||selected.some(id=>!prev.some(p=>p.id===id&&p.points>=0)))throw Error('Markiere mindestens einen aktiven Verlierer.');
  const losers=players.filter(id=>selected.includes(id));
  const results=prev.map(p=>({id:p.id,points:p.points-(losers.includes(p.id)?1:0)}));
  if(!results.some(p=>p.points>=0))throw Error('Bei Gleichstand spielt ihr weiter. Es wird kein Leben abgezogen; mindestens ein Spieler muss übrig bleiben.');
  return {variant:TYPE,entry_format:'schnauz-v1',losers,results,date:new Date().toISOString()};
 }
 function winner(st){const active=lives(st.players||[],st.rounds||[]).filter(p=>p.points>=0);return active.length===1&&roster(st.players)?active[0].id:null}
 function statistics(record){
  // Separate completed game metrics, not deducted lives or gambling amounts.
  const won=winner(record);
  return (record.players||[]).map(id=>({id,points:won===id?1:0,won:won===id}));
 }
 function status(points){return points<0?'Ausgeschieden':points===0?'Schwimmt':points===1?'1 Leben':points+' Leben'}
 function create(c){
  let key='',selection=new Set();
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n};
  const button=(text,handler,cls='ghost')=>{const b=el('button',cls,text);b.type='button';b.onclick=async()=>{try{await handler()}catch(e){c.fail(e)}};return b};
  function badge(points,compact=false){
   const b=el('span','schnauz-life'+(points<0?' snz-out':points===0?' snz-swimmer':''));b.setAttribute('aria-label',status(points));
   if(points>0){const dots=el('span','snz-dots');dots.setAttribute('aria-hidden','true');for(let i=0;i<START;i++)dots.append(el('span',i<points?'snz-dot filled':'snz-dot'));b.append(dots)}
   else if(points===0){const buoy=el('span','snz-buoy');buoy.setAttribute('aria-hidden','true');b.append(buoy)}
   if(!compact||points<=0)b.append(el('span','snz-label',status(points)));
   return b;
  }
  function header(st){
   const holder=document.getElementById('hhSoloScore');holder.classList.remove('hide');document.querySelector('.dock-score').classList.add('hide');holder.replaceChildren();
   for(const p of lives(st.players,st.rounds)){const cell=el('div','hh-score-person schnauz-dock-person'+(p.points<0?' snz-out':''));cell.innerHTML=c.avatar(p.id,true);cell.append(el('span','',c.name(p.id)),badge(p.points,true));holder.append(cell)}
  }
  function render(st,root){
   header(st);root.replaceChildren();
   const panel=el('div','panel schnauz-panel');panel.id='hhSchnauzPanel';
   const current=st.rounds.length+1,done=st.closed===true,players=lives(st.players,st.rounds);
   const title=el('div','section snz-title');const heading=el('h2','snz-title-heading');const logo=el('img','snz-title-logo');logo.src='icon-192.png';logo.alt='';heading.append(logo,el('span','',TYPE));title.append(heading,el('span','small muted',done?'Partie beendet':'Runde '+current));
   panel.append(title);
   if(done){
    const who=winner(st),result=el('div','snz-winner');result.append(el('h3','','Gewonnen!'),el('strong','',c.name(who)));
    const face=el('div','snz-winner-face');face.innerHTML=c.avatar(who);result.prepend(face);panel.append(result);
    panel.append(button('Neue Partie',()=>c.newGame(st),'primary hh-wide-button'));
   }else if(roster(st.players)){
    const signature=c.room()+':'+st.id+':'+JSON.stringify(st.rounds.at(-1)||null)+':'+st.rounds.length+':'+st.players.join(',');
    if(signature!==key){key=signature;selection=new Set()}
    const list=el('div','snz-players');list.setAttribute('role','group');list.setAttribute('aria-label','Verlierer dieser Runde markieren');
    panel.append(el('h3','','Wer verliert ein Leben?'));
    for(const p of players){
     const b=button('',()=>{if(selection.has(p.id))selection.delete(p.id);else selection.add(p.id);refresh()},'ghost snz-player');
     b.setAttribute('aria-label',c.name(p.id)+' · '+status(p.points)+' · Leben verloren');
     b.dataset.player=String(p.id);b.disabled=p.points<0;b.setAttribute('aria-pressed',String(selection.has(p.id)));
     const face=el('span','snz-face');const portrait=c.people().find(x=>x.id===p.id);if(portrait){face.innerHTML=c.selection(portrait);face.querySelector('.hh-selection-face')?.nextElementSibling?.remove()}const name=el('span','snz-name',c.name(p.id));
     b.append(face,name,badge(p.points,true),el('span','snz-pick','✓'));
     list.append(b);
    }
    const note=el('p','small muted snz-selection-note');note.id='hhSchnauzSelectionNote';note.setAttribute('aria-live','polite');
    let busy=false;
    const save=button('Runde speichern',async()=>{
     if(busy)return;c.requireWrite();
     if(c.type()!==TYPE||c.session().extraGames?.[TYPE]!==st||st.closed)throw Error('Spielstand geändert. Bitte erneut erfassen.');
     const round=nextRound(st.players,st.rounds,[...selection]);busy=true;save.disabled=true;
     try{st.rounds.push(round);selection.clear();if(winner(st)!==null)c.finish(st);else c.save()}finally{busy=false}
    },'primary hh-wide-button');
    save.id='hhSchnauzSave';
    function refresh(){
     for(const b of list.children){const p=players.find(p=>String(p.id)===b.dataset.player);b.setAttribute('aria-pressed',String(selection.has(p.id)))}
     const allOut=players.filter(p=>p.points>=0).every(p=>p.points===0&&selection.has(p.id));
     note.textContent=allOut?'Bei Gleichstand wird weitergespielt – kein Leben wird abgezogen.':selection.size?selection.size+' Spieler markiert':'Noch kein Spieler markiert.';
     save.disabled=busy||!selection.size||allOut;
    }
    panel.append(list,note,save);refresh();
   }else panel.append(el('p','notice','Bitte drei bis neun Spieler auswählen.'));
   const undo=button('Letzte Runde zurücknehmen',()=>c.undo(),'ghost hh-wide-button');undo.disabled=!st.rounds.length;panel.append(undo);
   if(!st.closed&&st.rounds.length&&c.room()&&c.user()&&!c.isEnded?.()){
    const abort=button('Partie abbrechen',()=>c.abort(st),'abort-btn hh-wide-button');abort.id='hhSchnauzAbort';panel.append(abort);
   }

   if(st.rounds.length){const history=el('details','snz-history');history.open=true;history.append(el('summary','','Aktuelle Runden · '+st.rounds.length));
    for(const [i,r] of [...st.rounds.entries()].reverse()){const row=el('div','entry');row.append(el('span','',String(i+1)+'. Verlust: '+r.losers.map(c.name).join(' · ')),el('strong','',r.results.map(p=>p.points<0?'–':p.points===0?'○':p.points).join(' : ')));history.append(row)}panel.append(history)}
   if(!st.rounds.length||st.closed)panel.append(c.roster(st,true));
   root.append(panel);
  }
  return {render,clear(){key='';selection.clear()}};
 }
 const api={TYPE,START,OUT,roster,lives,nextRound,winner,statistics,status,create};
 if(typeof module!=='undefined')module.exports=api;
 if(typeof window!=='undefined')window.HHSchnauz=api;
})();
