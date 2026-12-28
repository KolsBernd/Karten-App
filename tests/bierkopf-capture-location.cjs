const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('assert/strict');
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{for(const game of ['Bierkopf','Schafkopf','unknown']){
 const table='00000000-0000-0000-0000-000000000001',d=new JSDOM(fs.readFileSync('erfassen.html','utf8'),{url:'https://example.test/erfassen.html#tisch='+table+'&code='+'a'.repeat(64)+'&spiel='+game,runScripts:'outside-only',pretendToBeVisual:true}),w=d.window;
 w.setInterval=()=>1;w.clearInterval=()=>{};w.HH_CONFIG={supabaseUrl:'https://example.test',supabaseAnonKey:'test'};
 const calls=[];w.supabase={createClient:()=>({rpc:async(name,a)=>{calls.push(a);return{error:{message:'synthetischer Test ohne echte Buchung'}}}})};
 for(const name of ['ui37.js','erfassen.js'])w.eval(fs.readFileSync(name,'utf8'));
 const loc=w.document.getElementById('town');assert.equal(loc.required,game!=='Bierkopf');
 w.document.getElementById('first').value='Test';w.document.getElementById('last').value='Gast';loc.value='';
 await w.document.getElementById('identity').onsubmit({preventDefault(){}});await tick();
 const claims=calls.filter(c=>c.p_action==='claim');if(game==='Bierkopf'){assert.equal(claims.length,1);assert.equal(claims[0].p_body.locality,'')}else assert.equal(claims.length,0);
 w.close();
}console.log('PASS V61 capture link: locality genuinely optional only for Bierkopf hint (server still authoritative).');})().catch(e=>{console.error(e);process.exit(1)});
