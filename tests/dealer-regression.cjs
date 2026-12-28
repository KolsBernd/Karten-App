const assert=require('node:assert/strict');
const d=require('../dealer-rotation.js');
const {boot,initial,tick}=require('./app-fixture.cjs');
const q=(w,s)=>w.document.querySelector(s), sel=w=>q(w,'.score-dock .hh-is-dealer')?.dataset.dealerPlayer;
const trigger=(w,id)=>[...w.document.querySelectorAll('.score-dock [data-dealer-player]')].find(x=>x.dataset.dealerPlayer===String(id));
const open=(w,id)=>{const a=trigger(w,id);assert(a,'active avatar '+id);a.click();assert(q(w,'#profileDialog').open);return q(w,'#hhProfileChooseDealer');};
const choose=async(w,id)=>{const b=open(w,id);assert(b,'active-player dealer action');assert.equal(b.textContent,'Als Geber auswählen');assert(!b.disabled);b.click();await tick();await tick();assert(!q(w,'#profileDialog').open);};
const ids=[1798453513806.125,1798453513806.375,1798453513806.625,1798453513806.875,1798453513807.125,1798453513807.375];
function payload(type='Bierkopf'){const p=initial();p.people.forEach((v,i)=>v.id=ids[i]);p.sessions[0].gameType=type;p.sessions[0].members=type==='Schleifer'?[ids.slice(0,3),ids.slice(3)]:[ids.slice(0,2),ids.slice(2,4)];return p;}
for(const v of [0,-1,'1',NaN,Infinity,Number.MAX_SAFE_INTEGER+1,null])assert(!d.validId(v));
const seats=[ids[0],ids[2],ids[1],ids[3]],st={rounds:[]};d.choose(st,seats,ids[2]);
for(const [i,want]of [ids[1],ids[3],ids[0],ids[2]].entries()){st.rounds.push({date:'test'+i,points:0});assert.equal(d.current(st,seats),want);}
(async()=>{
 const f=await boot({initialPayload:payload()}),w=f.w;await q(w,'.hh-room-card').onclick();await tick();await tick();
 assert(!q(w,'.hh-dealer-bar select'));await choose(w,ids[0]);assert.equal(sel(w),String(ids[0]));
 const stale=open(w,ids[2]);assert(stale&&!stale.disabled);const writes=f.calls.filter(c=>c.name==='hh_update_state').length;
 f.peerState(p=>{p.sessions[0].current.rounds.push({winner:0,base:1,mult:1,points:1,date:'peer-confirmed'});p.sessions[0].current.scores[0]+=1;});
 await tick();await tick();assert(stale.disabled);assert.equal(sel(w),String(ids[2]),'peer confirmed revision immediately updates dealer');
 stale.click();await tick();assert.equal(f.calls.filter(c=>c.name==='hh_update_state').length,writes);q(w,'#profileDialog').close();
 await choose(w,ids[3]);assert.equal(sel(w),String(ids[3]));const before=f.getPayload().sessions[0].current.rounds.length;
 w.URL.createObjectURL=()=> 'blob:synthetic-conflict';w.URL.revokeObjectURL=()=>{};w.HTMLAnchorElement.prototype.click=()=>{};
 f.rejectNextState();w.addRound();assert.equal(sel(w),String(ids[3]));await tick();await tick();assert.equal(sel(w),String(ids[3]));assert.equal(f.getPayload().sessions[0].current.rounds.length,before);
 f.failNextFollowupRead();w.addRound();assert.equal(sel(w),String(ids[3]));await tick();await tick();assert.equal(sel(w),String(ids[0]));
 let undo=w.undo();await tick();q(w,'#hhConfirmYes').click();await undo;await tick();await tick();assert.equal(sel(w),String(ids[3]));
 w.tab('history');w.openPlayerStats(ids[3]);assert(!q(w,'#hhProfileChooseDealer'));q(w,'#profileDialog').close();w.tab('play');
 w.openPlayerStats(ids[3]);assert(!q(w,'#hhProfileChooseDealer'),'programmatic/history call without active avatar cannot select');q(w,'#profileDialog').close();
 w.confirm=()=>true;w.abortCurrentGame();await tick();await tick();assert.equal(sel(w),String(ids[3]));w.close();
 console.log('PASS profile dealer: real active avatar, peer immediate revision, stale dialog rejects, accepted and rejected score writes, undo, historical stats blocked, abort');
 for(const type of ['Schniffelkopf','Klopfer','21 rückwärts','Schafkopf','Krawallo','Schleifer']){
  const x=await boot({initialPayload:payload(type==='Schleifer'?type:'Bierkopf')}),v=x.w;await q(v,'.hh-room-card').onclick();await tick();if(type!=='Schleifer')v.changeGameType(type);await tick();await tick();
  await choose(v,ids[0]);assert.equal(sel(v),String(ids[0]),type);assert(!q(v,'.hh-dealer-bar select'));v.close();
 }
 // Actual guest and registered-member addition use fractional IDs.
 const a=await boot(),v=a.w;await q(v,'.hh-room-card').onclick();await tick();await tick();v.tab('people');const dateNow=v.Date.now,rand=v.Math.random;v.Date.now=()=>1798453513900;v.Math.random=()=>.375;
 q(v,'#newPerson').value='Anonymer Testgast';await v.addPerson();await tick();await tick();const guest=a.getPayload().people.find(p=>p.name==='Anonymer Testgast');assert.equal(guest.id,1798453513900.375);
 v.Math.random=()=>.625;[...v.document.querySelectorAll('#hhMemberList button')].find(b=>!b.disabled).click();await tick();await tick();const member=a.getPayload().people.find(p=>p.authUserId==='user-1');assert.equal(member.id,1798453513900.625);v.Date.now=dateNow;v.Math.random=rand;
 const desired=[[guest.id,2],[member.id,4]];for(const input of v.document.querySelectorAll('input[data-team]'))input.checked=desired[Number(input.dataset.team)].includes(Number(input.value));v.saveTeams();await tick();await tick();v.tab('play');await choose(v,guest.id);assert.equal(sel(v),String(guest.id));v.close();
 const e=await boot({initialPayload:payload(),canonicalUsername:'tester',resetAdmin:true,euroWriter:true}),u=e.w;await q(u,'.hh-room-card').onclick();await tick();await tick();await q(u,'#hhEuroDummy').onclick();await tick();
 const root=q(u,'#hhEuroRoom').shadowRoot;assert(!root.querySelector('.hh-dealer-bar select'));const avatar=[...root.querySelectorAll('.score-players [data-dealer-player]')].find(b=>b.dataset.dealerPlayer===String(ids[0]));avatar.click();assert(root.querySelector('.hh-euro-player-stats').open);
 const action=root.querySelector('#hhEuroProfileChooseDealer');assert(action);action.click();await tick();await tick();assert.equal(root.querySelector('.hh-is-dealer').dataset.dealerPlayer,String(ids[0]));
 const euroBefore=JSON.stringify(e.getPayload());await [...root.querySelectorAll('button')].find(b=>b.textContent.trim()==='Partie eintragen').onclick();await tick();assert.equal(root.querySelector('.hh-is-dealer').dataset.dealerPlayer,String(ids[1]));assert.equal(JSON.stringify(e.getPayload()),euroBefore);assert(!e.calls.some(c=>c.name==='hh_update_state'));u.close();
 console.log('PASS profile dealer: all ordinary modes, exact newly created IDs and isolated Euro UI');
})().catch(err=>{console.error(err);process.exit(1)});
