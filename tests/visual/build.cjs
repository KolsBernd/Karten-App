// Render the production DOM with the existing regression-test adapters, then
// remove all executable content. The browser sees anonymous local documents
// only: no login, external request, telemetry, production key or state write.
const fs=require('node:fs'),path=require('node:path');
const {boot,tick}=require('../app-fixture.cjs');
const output=path.resolve('tests/visual/fixtures');fs.mkdirSync(output,{recursive:true});
async function snapshot(name,setup,options={}){
 const {w}=await boot(options);
 try{
  if(setup)await setup(w);await tick();await tick();
  const doc=w.document;doc.querySelectorAll('script').forEach(n=>n.remove());
  // The sandbox server is loopback HTTP, never the public deployment. WebKit
  // would otherwise upgrade local CSS/images to TLS. Keep every other policy
  // and add a stricter no-script/no-connect response policy on the test server.
  doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').forEach(n=>n.content=n.content.replace(/upgrade-insecure-requests;?/g,''));
  doc.querySelectorAll('link[rel=manifest]').forEach(n=>n.remove());
  doc.querySelectorAll('*').forEach(n=>{for(const a of [...n.attributes])if(a.name.startsWith('on'))n.removeAttribute(a.name)});
  // Production correctly forbids <base>. Root the local asset URLs explicitly
  // instead, so the unchanged CSP can remain active in these offline fixtures.
  doc.querySelectorAll('[src],[href]').forEach(n=>{for(const a of ['src','href']){const v=n.getAttribute(a);if(v&&!/^(?:[a-z]+:|\/|#)/i.test(v))n.setAttribute(a,'/'+v)}});
  // Freeze current control properties into attributes for script-free screenshots.
  doc.querySelectorAll('input').forEach(n=>{n.setAttribute('value',n.value);if(n.type==='checkbox'||n.type==='radio')n.toggleAttribute('checked',n.checked)});
  doc.querySelectorAll('option').forEach(n=>n.toggleAttribute('selected',n.selected));
  fs.writeFileSync(path.join(output,name+'.html'),'<!doctype html>\n'+doc.documentElement.outerHTML);
 }finally{w.close()}
}
(async()=>{
 await snapshot('login',null,{logged:false});
 await snapshot('lobby');await snapshot('lobby-owner',null,{resetAdmin:true});
 await snapshot('registration',async w=>{w.document.getElementById('hhRegisterEmail').closest('details').querySelector('summary').click()},{logged:false});
 await snapshot('settings',async w=>{w.document.getElementById('hhNavSettings').click()});
 await snapshot('profile',async w=>{w.document.getElementById('hhNavProfile').click()});
 await snapshot('request-form',async w=>{
  w.eval(fs.readFileSync('evenings.js','utf8'));
  await w.HHEvenings.refresh({user:{id:'test'},client:{rpc:async(name)=>({data:name==='hh_evening_preferences'?false:[]})},display:x=>x,confirm:async()=>true,fail:e=>{throw e},renderMessages(){},renderFriends(){},refreshSocial:async()=>{},refreshNotifications:async()=>{},refreshRooms:async()=>{}});
  w.document.getElementById('hhNewRoomPlus').click();const type=w.document.getElementById('evCreateType');type.value='plan';type.onchange();
 });
 for(const type of ['Bierkopf','Schleifer','Schniffelkopf','Klopfer','21 rückwärts','Schafkopf','Krawallo'])
  await snapshot('game-'+({'21 rückwärts':'backwards',Schafkopf:'schafkopf',Krawallo:'krawallo',Bierkopf:'bierkopf',Schleifer:'schleifer',Schniffelkopf:'schniffelkopf',Klopfer:'klopfer'})[type],async w=>{await w.document.querySelector('.hh-room-card').onclick();await tick();w.changeGameType(type)}, {longNames:type==='Krawallo'});
 await snapshot('game-schnauz',async w=>{
  await w.document.querySelector('.hh-room-card').onclick();await tick();w.changeGameType('Schnauz');await tick();await tick();
  // Anonymous losses: player 1 swims, player 2 has two lives.
  for(let i=0;i<3;i++){w.document.querySelector('.snz-player[data-player="1"]').click();if(i===0)w.document.querySelector('.snz-player[data-player="2"]').click();w.document.getElementById('hhSchnauzSave').click();await tick();await tick();}
  w.document.querySelector('.snz-player[data-player="2"]').click();await tick();
 });
 await snapshot('geber-bierkopf',async w=>{await w.document.querySelector('.hh-room-card').onclick();await tick();w.document.querySelector('.score-dock [data-dealer-player="1"]').click();w.document.querySelector('#hhProfileChooseDealer').click();await tick();await tick();});
 await snapshot('geber-profil',async w=>{await w.document.querySelector('.hh-room-card').onclick();await tick();w.document.querySelector('.score-dock [data-dealer-player="3"]').click();});
 // V61 uses real tournament rendering with only anonymous fixture results.
 async function tournamentFixture(w,kind){
  const frame=JSON.parse(fs.readFileSync('tests/table20-fixture.json'))[0];
  const detail={id:frame.tournament_id,title:'Bierkopf · Beispielturnier',status:kind==='ranking'?'running':'draft',stage:1,admin:true,settings:{game:'Bierkopf',target:3,stages:3},tables:[{id:frame.table_id,stage:1,table_no:1,players:frame.players,scores:[21,10],games:kind==='ranking'?[{winner:0,scores:[21,10],rounds:[]}]:[],rounds:[],done:false}],people:frame.players.map((id,i)=>({user_id:id,username:'Spieler '+(i+1),full_name:'Spieler '+(i+1),start_no:i+1,locality:''})),results:kind==='ranking'?[{players:frame.players,games:[{winner:0,scores:[21,10]}]}]:[]};
  const base=w.__tourneyContext,client={rpc:async(name,a={})=>({data:name==='hh_tournament_access'?true:name==='hh_tournament_lobby'||name==='hh_tournament_guest'?[]:a.p_action==='list'?[{...detail,tables:1,done:0}]:a.p_action==='detail'?detail:a.p_action==='directory'?detail.people:{id:detail.id}})};
  w.eval(fs.readFileSync('tournament.js','utf8'));await w.HHTournament.refresh({...base,client,admin:true,user:{id:frame.players[0]},renderRoomCards:()=>{},display:x=>x,fail:e=>{throw e}});base.setPage('tournaments');
  if(kind==='list'){w.document.getElementById('hhNavTournaments').click();await tick();await tick();return;}
  await w.HHTournament.resume(detail.id);await tick();
  if(kind==='settings'||kind==='guest'){const text=kind==='settings'?'Turniereinstellungen bearbeiten':'Turniergäste verwalten';[...w.document.querySelectorAll('button')].find(b=>b.textContent===text).click();await tick();await tick();}
 }
 await snapshot('v61-turnier-liste',w=>tournamentFixture(w,'list'));
 await snapshot('v61-bierkopf-rangliste',w=>tournamentFixture(w,'ranking'));
 await snapshot('v61-bierkopf-settings',w=>tournamentFixture(w,'settings'));
 await snapshot('v61-bierkopf-gast',w=>tournamentFixture(w,'guest'));
 await snapshot('krawallo-teams',async w=>{await w.document.querySelector('.hh-room-card').onclick();await tick();w.changeGameType('Krawallo');w.tab('people')},{longNames:true});
 await snapshot('schafkopf-settings',async w=>{await w.document.querySelector('.hh-room-card').onclick();await tick();w.tab('roomsettings')});
 await snapshot('euro-frame',async w=>{await w.document.querySelector('.hh-room-card').onclick();await tick();await w.document.getElementById('hhEuroDummy').onclick()},{resetAdmin:true});
 console.log('Built 23 anonymous production-DOM fixtures without executable scripts.');
})().catch(e=>{console.error(e);process.exit(1)});
