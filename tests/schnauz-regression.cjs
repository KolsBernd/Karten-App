const assert=require('node:assert/strict'),rules=require('../schnauz.js'),dealer=require('../dealer-rotation.js'),{boot,tick,initial}=require('./app-fixture.cjs');
const ids=[1,2,3],rounds=[];
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++},ok=x=>{assert.ok(x);checks++},reject=f=>{assert.throws(f);checks++};
eq(rules.lives(ids,[]).map(p=>p.points),[3,3,3]);ok(rules.roster(ids));ok(!rules.roster([1,2]));ok(rules.roster([1,2,3,4,5,6,7,8,9]));ok(!rules.roster(Array.from({length:10},(_,i)=>i+1)));ok(!rules.roster([1,1,2]));
reject(()=>rules.nextRound(ids,[],[]));reject(()=>rules.nextRound(ids,[],[1,1]));reject(()=>rules.nextRound(ids,[],[99]));reject(()=>rules.nextRound([1,2],[],[1]));
let st={gameType:'Schnauz',players:ids,rounds,closed:false};
eq(dealer.current(st,ids),1);
dealer.choose(st,ids,3);eq(dealer.current(st,ids),3);
for(let i=0;i<3;i++){rounds.push(rules.nextRound(ids,rounds,[1,2,3]));eq(rounds.at(-1).results.map(x=>x.points),Array(3).fill(2-i))}
eq(rules.status(0),'Schwimmt');eq(rules.status(-1),'Ausgeschieden');eq(dealer.current(st,ids),3);
reject(()=>rules.nextRound(ids,rounds,[1,2,3]));eq(rounds.length,3);
rounds.push(rules.nextRound(ids,rounds,[1,2]));eq(rounds.at(-1).results.map(x=>x.points),[-1,-1,0]);eq(rules.winner(st),3);eq(rules.statistics(st),[{id:1,points:0,won:false},{id:2,points:0,won:false},{id:3,points:1,won:true}]);reject(()=>rules.nextRound(ids,rounds,[3]));reject(()=>dealer.choose(st,ids,1));eq(dealer.current(st,ids),3);
rounds.pop();dealer.prune(st);eq(rules.winner(st),null);eq(dealer.current(st,ids),3);eq(rules.lives(ids,rounds).map(p=>p.points),[0,0,0]);
// Four losses of a non-dealer, rotation skips the eliminated seat thereafter.
const rotation={gameType:'Schnauz',players:[1,2,3,4],rounds:[],closed:false};for(let i=0;i<4;i++)rotation.rounds.push(rules.nextRound(rotation.players,rotation.rounds,[2]));eq(dealer.current(rotation,rotation.players),1);rotation.rounds.push(rules.nextRound(rotation.players,rotation.rounds,[3]));eq(dealer.current(rotation,rotation.players),3);rotation.rounds.pop();eq(dealer.current(rotation,rotation.players),1);
(async()=>{
 const payload=initial();payload.people=payload.people.slice(0,3);payload.sessions[0].members=[[1,2],[3]];
 const {w,getPayload,calls,peerState}=await boot({initialPayload:payload});const d=w.document;const wait=async()=>{await tick();await tick();await tick()};const click=async selector=>{const el=d.querySelector(selector);ok(el);el.click();await wait()};const mode=()=>getPayload().sessions[0].extraGames?.Schnauz;
 await d.querySelector('.hh-room-card').onclick();await wait();
 await click('#gameSegments [data-game="Schnauz"]');eq(getPayload().sessions[0].gameType,'Schnauz');eq(mode().players,[1,2,3]);eq(mode().rounds.length,0);ok(!d.getElementById('hhExtraGame').classList.contains('hide'));
 eq(d.querySelectorAll('.snz-player').length,3);const panel=d.querySelector('#hhSchnauzPanel');ok(panel.querySelector('.snz-title-logo'));ok(!panel.textContent.includes('Drei Leben je Spieler'));ok(!panel.textContent.includes('bei Feuer'));for(const row of panel.querySelectorAll('.snz-player')){eq([...row.children].map(c=>c.className),['snz-face','snz-name','schnauz-life','snz-pick']);eq(row.querySelectorAll('.snz-dot').length,3);ok(!row.querySelector('.snz-label'));ok(row.querySelector('.snz-name').textContent.startsWith('Spieler'));}eq(d.querySelectorAll('#hhSoloScore .snz-dot').length,9);ok(d.getElementById('hhSchnauzSave').disabled);eq(w.HHDealer.current(mode(),[1,2,3]),1);
 // Selection is not a write; Fire multi-loss reduces each player once on Save.
 const before=calls.filter(c=>c.name==='hh_update_state').length;
 await click('.snz-player[data-player="1"]');await click('.snz-player[data-player="2"]');eq(calls.filter(c=>c.name==='hh_update_state').length,before);await click('#hhSchnauzSave');eq(mode().rounds.length,1);eq(mode().rounds[0].results.map(x=>x.points),[2,2,3]);eq(w.HHDealer.current(mode(),[1,2,3]),2);ok(d.querySelector('.game-switch').hidden);
 // Undo restores both lives and dealer; confirmation uses app's actual handler.
 const undo=()=>[...d.querySelectorAll('#hhSchnauzPanel button')].find(b=>b.textContent==='Letzte Runde zurücknehmen');
 undo().click();await wait();d.getElementById('hhConfirmYes').click();await wait();eq(mode().rounds.length,0);eq(w.HHDealer.current(mode(),[1,2,3]),1);
 // Everyone swims after three common losses; selecting every swimmer never writes.
 for(let i=0;i<3;i++){for(const id of ids)await click('.snz-player[data-player="'+id+'"]');await click('#hhSchnauzSave')}
 eq(mode().rounds.at(-1).results.map(x=>x.points),[0,0,0]);eq(d.querySelectorAll('.snz-player .snz-buoy').length,3);
 for(const id of ids)await click('.snz-player[data-player="'+id+'"]');ok(d.getElementById('hhSchnauzSave').disabled);ok(d.getElementById('hhSchnauzSelectionNote').textContent.includes('Gleichstand'));eq(mode().rounds.length,3);
 await click('.snz-player[data-player="3"]');ok(!d.getElementById('hhSchnauzSave').disabled);await click('#hhSchnauzSave');ok(mode().closed);ok(!d.getElementById('hhSchnauzAbort'));eq(mode().rounds.at(-1).results.map(x=>x.points),[-1,-1,0]);eq(getPayload().sessions[0].extraHistory.filter(e=>e.gameType==='Schnauz').length,1);ok(d.querySelector('.snz-winner').textContent.includes('Spieler 3'));eq(w.HHSchnauz.statistics(mode()).filter(e=>e.won).map(e=>e.id),[3]);
 // Closed undo follows existing authenticated RPC, then a loss can be logged again.
 undo().click();await wait();d.getElementById('hhConfirmYes').click();await wait();eq(mode().rounds.length,3);ok(!mode().closed);eq(getPayload().sessions[0].extraHistory.length,0);eq(w.HHDealer.current(mode(),[1,2,3]),1);
 await click('.snz-player[data-player="1"]');await click('.snz-player[data-player="2"]');await click('#hhSchnauzSave');ok(mode().closed);eq(getPayload().sessions[0].extraHistory.length,1);
 // New party preserves roster but resets lives; archive remains distinct.
 const next=[...d.querySelectorAll('#hhSchnauzPanel button')].find(b=>b.textContent==='Neue Partie');ok(next);next.click();await wait();eq(mode().rounds.length,0);eq(mode().players,[1,2,3]);eq(getPayload().sessions[0].extraHistory.length,1);
 eq(d.querySelectorAll('#hhSchnauzPanel .snz-player .snz-dot.filled').length,9);ok(d.querySelector('#hhStatsGame option[value="Schnauz"]'));
 // Abort applies only to a started, incomplete party. Cancellation writes nothing.
 ok(!d.getElementById('hhSchnauzAbort'));
 const history=structuredClone(getPayload().sessions[0].extraHistory);
 for(let i=0;i<2;i++){await click('.snz-player[data-player="1"]');await click('#hhSchnauzSave')}
 const existing=structuredClone(getPayload()),currentId=mode().id;
 const writeCount=()=>calls.filter(c=>c.name==='hh_update_state').length;
 const initialWrites=writeCount();
 await click('#hhSchnauzAbort');ok(d.getElementById('hhConfirmDialog').open);ok(d.getElementById('hhConfirmText').textContent.includes('Abgeschlossene Partien'));
 await click('#hhConfirmNo');eq(writeCount(),initialWrites);eq(getPayload(),existing);
 // A changed remote revision while the prompt is open cannot be aborted.
 await click('#hhSchnauzAbort');ok(d.getElementById('hhConfirmDialog').open);
 peerState(p=>{p.sessions[0].extraGames.Schnauz.rounds.push(rules.nextRound(ids,p.sessions[0].extraGames.Schnauz.rounds,[2]))});await wait();
 await click('#hhConfirmYes');eq(writeCount(),initialWrites);eq(mode().rounds.length,3);
 // Refresh expected snapshots after the deliberately changed peer revision.
 Object.assign(existing,structuredClone(getPayload()));
 // Confirm once: only this sheet changes, no completed history entry, all lives restored.
 await click('#hhSchnauzAbort');await click('#hhConfirmYes');eq(writeCount(),initialWrites+1);
 eq(mode().rounds,[]);eq(mode().players,[1,2,3]);ok(mode().id!==currentId);ok(!mode().closed);
 eq(w.HHDealer.current(mode(),[1,2,3]),w.HHDealer.current(existing.sessions[0].extraGames.Schnauz,[1,2,3]));eq(getPayload().sessions[0].extraHistory,history);
 const unchanged=structuredClone(getPayload());unchanged.sessions[0].extraGames.Schnauz=existing.sessions[0].extraGames.Schnauz;
 eq(unchanged,existing);ok(!d.getElementById('hhSchnauzAbort'));ok(!d.querySelector('.game-switch').hidden);
 eq(d.querySelectorAll('#hhSchnauzPanel .snz-player .snz-dot.filled').length,9);
 w.close();
 console.log('PASS',checks,'Schnauz checks: core, active dealer, all-out guard, actual app selector/UI/multi-loss/save/undo/archive/new party.');
})().catch(e=>{console.error(e);process.exit(1)});
