const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const tick=()=>new Promise(r=>setImmediate(r));
const payload=marker=>({people:[],sessions:[{marker}]});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
(async()=>{
 let time=100000,nextTimer=0,intervals=new Map(),reads=[],writes=[],statuses=[],server={A:{revision:1,payload:payload('A1')},B:{revision:1,payload:payload('B1')}},hook=null,writeHook=null,exported=[];
 let channel;
 const document={hidden:false,querySelectorAll:()=>[]};
 const c={room:null,user:{id:'u'},rooms:[{id:'A',created_by:'u'},{id:'B',created_by:'u'}],rev:null,pending:false,dirty:false,
  validateGameData:x=>x,render(){},status:(x,b)=>statuses.push([x,b]),fail:e=>statuses.push([String(e),true]),gate:v=>c.locked=v,
  setupState(){},showEndedRoom(){},ensureSharingChoice:async()=>{},renderLobbyStatistics(){},updateElapsed(){},displayData:x=>x,renderMembers(){},refreshRooms:async()=>{},leaveView:async()=>{},$(){return {textContent:'',classList:{remove(){}}}},exportConflict:x=>exported.push(x),snapshot:()=>structuredClone(c.data),presenceSession:'p',
  client:{from:()=>({select:()=>({eq:(_,id)=>({single:async()=>{reads.push(id);const r=hook?await hook(id):structuredClone(server[id]);if(r?.error)return r;return {data:r}}})})}),rpc:async(name,args)=>{
   if(name!=='hh_update_state')return {data:[]};
   writes.push(args);
   if(writeHook)return writeHook(args);
   const st=server[args.p_room];
   if(st.revision!==args.p_revision)return {error:{message:'conflict'}};
   const rev=st.revision+1;server[args.p_room]={revision:rev,payload:structuredClone(args.p_payload)};return {data:rev};
  },channel:()=>channel={on(_,__,cb){this.event=cb;return this},subscribe(cb){this.state=cb;return this}},removeChannel:async()=>{}}
 };
 const w={},context={window:w,document,Date:{now:()=>time},navigator:{onLine:true},localStorage:{setItem(){}},structuredClone,queueMicrotask,alert(){},setInterval:(cb,ms)=>{let id=++nextTimer;intervals.set(id,{cb,ms});return id},clearInterval:id=>intervals.delete(id)};
 vm.runInNewContext(fs.readFileSync('room-state.js','utf8'),context);
 const api=w.HHRoomState.create(c),mark=()=>c.data.sessions[0].marker,refreshPoll=(delta=20000)=>{time+=delta;[...intervals.values()].find(x=>x.ms===4000).cb()};
 await api.loadRoom('A');await tick();assert.equal(mark(),'A1');
 server.A={revision:2,payload:payload('A2')};channel.state('SUBSCRIBED');await tick();assert.equal(mark(),'A2');
 server.A={revision:3,payload:payload('A3')};channel.event({new:{revision:3}});await tick();assert.equal(mark(),'A3');
 server.A={revision:4,payload:payload('A4')};refreshPoll(4000);await tick();assert.equal(mark(),'A3');refreshPoll(16000);await tick();assert.equal(mark(),'A4');
 server.A={revision:5,payload:payload('A5')};document.hidden=true;refreshPoll();await tick();assert.equal(mark(),'A4');document.hidden=false;c.locked=true;await api.reconnect();assert.equal(mark(),'A5');assert.equal(c.locked,false);
 const late=deferred();hook=id=>id==='A'?late.promise:structuredClone(server[id]);const oldRead=api.refreshLive();
 await api.loadRoom('B');await tick();assert.equal(mark(),'B1');late.resolve({revision:99,payload:payload('STALE A')});await oldRead;assert.equal(mark(),'B1');
 // Realtime read started before a local edit cannot overwrite that pending draft.
 hook=null;server.B={revision:2,payload:payload('B2')};const read=deferred();hook=()=>read.promise;const readTask=api.refreshLive();
 c.dirty=true;c.data=payload('local draft');read.resolve({revision:2,payload:payload('B2')});await readTask;assert.equal(mark(),'local draft');
 // Acknowledged write followed by failed read: one write, no false rejection or auto-retry.
 c.dirty=false;hook=null;await api.refreshLive();c.data=payload('B3 local');c.dirty=true;
 let rejectNext=true;hook=id=>{if(rejectNext){rejectNext=false;return {error:{message:'temporary read error'}}}return structuredClone(server[id])};
 const before=writes.length;await api.flush();await tick();assert.equal(writes.length,before+1);assert.equal(exported.length,0);assert.equal(c.rev,3);assert.equal(mark(),'B3 local');assert(statuses.some(([s])=>s.includes('Abgleich folgt')));
 // Concurrent local draft + foreign revision after own write: the later draft
 // must NOT be sent with the foreign revision as its optimistic baseline.
 hook=null;let followRead=deferred();c.data=payload('B4 local');c.dirty=true;
 let first=true;writeHook=async args=>{if(first){first=false;assert.equal(args.p_revision,3);server.B={revision:4,payload:payload('B4 local')};return {data:4}}assert.equal(args.p_revision,4);return {error:{message:'conflict'}}};
 hook=()=>followRead.promise;
 const write=api.flush();await tick();c.data=payload('B5 local draft');c.dirty=true;server.B={revision:5,payload:payload('B5 foreign')};
 hook=null;followRead.resolve(structuredClone(server.B));await write;await tick();await tick();
 assert.equal(writes.at(-1).p_revision,4);assert.equal(mark(),'B5 foreign');assert.equal(exported.at(-1).sessions[0].marker,'B5 local draft');
 api.stopPresence();assert.equal(intervals.size,0);
 console.log('PASS room live sync: subscribe race, realtime, fallback, resume, stale room, pending draft, acknowledged write/read error, foreign-revision write conflict');
})().catch(e=>{console.error(e);process.exitCode=1});
