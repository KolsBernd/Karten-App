/* Owner-initiated Kartabend -> private Live handoff. No token in URL/storage. */
(function(root){
 'use strict';
 const LIVE='https://kartabend-bierkopf-online-privattest.lovelylyric1025.chatgpt.site';
 const SOURCE='https://kolsbernd.github.io';
 const tag='kartabend-live-v1',nonceRx=/^[0-9a-f]{32}$/;
 const jwtRx=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
 const validJwt=t=>typeof t==='string'&&t.length>=24&&t.length<=2300&&jwtRx.test(t);
 const rand=win=>Array.from(win.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 function launch({win=root,readOwnerToken,onStatus=()=>{},timeoutMs=45000}){
  if(win.location.origin!==SOURCE||typeof readOwnerToken!=='function')return {started:false,close(){}};
  const nonce=rand(win);if(!nonceRx.test(nonce))return {started:false,close(){}};
  let child,timer,closed=false,sent=false;const close=()=>{if(closed)return;closed=true;win.removeEventListener('message',onMessage);if(timer)win.clearTimeout(timer)};
  async function onMessage(e){
   if(closed||!child||e.origin!==LIVE||e.source!==child||!e.data||e.data.protocol!==tag||e.data.nonce!==nonce)return;
   if(e.data.type==='done'){close();onStatus(e.data.ok===true?'Livemodus geöffnet.':'Anmeldung im Livemodus erforderlich.');return}
   if(e.data.type!=='ready'||sent)return;sent=true;
   try{
    // The callback rechecks the owner through the existing authenticated server RPC.
    const token=await readOwnerToken();if(closed)return;
    if(!validJwt(token))throw Error('owner session unavailable');
    child.postMessage({protocol:tag,type:'session',nonce,accessToken:token},LIVE);
   }catch{if(!closed)child.postMessage({protocol:tag,type:'cancel',nonce},LIVE);close();onStatus('Anmeldung im Livemodus erforderlich.')}
  }
  win.addEventListener('message',onMessage);
  // Opener is used solely for an exact-origin, one-use handshake. The target drops it after completion.
  child=win.open(LIVE+'/#kartabend-live='+nonce,'_blank');
  if(!child){close();return {started:false,close}}
  timer=win.setTimeout(()=>{close();onStatus('Livemodus öffnen: Falls nötig einmal anmelden.')},timeoutMs);
  return {started:true,close};
 }
 const api={launch,LIVE,SOURCE};if(typeof module!=='undefined')module.exports=api;if(root)root.HHLiveHandoff=api;
})(typeof window!=='undefined'?window:null);
