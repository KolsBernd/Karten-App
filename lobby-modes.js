/* Shared overview navigation; tournament permissions still come from the server.
 * Pointer gestures belong only to this switch, leaving card deletion gestures alone. */
(() => {
 'use strict';let context, start, suppressUntil=0;
 const byId=id=>document.getElementById(id);
 function allowed(){return !byId('hhNavTournaments').classList.contains('hide');}
 function sync(){if(!context)return;const page=context.page(),root=byId('hhLobbyModes'),tournament=page==='tournaments';root.classList.toggle('hide',!['rooms','tournaments'].includes(page));byId('hhModeTournaments').hidden=!allowed();byId('hhModeRooms').setAttribute('aria-pressed',String(!tournament));byId('hhModeTournaments').setAttribute('aria-pressed',String(tournament));if(tournament)byId('hhNavRooms').setAttribute('aria-current','page');}
 function choose(mode){if(mode==='tournaments'){if(!allowed())return;byId('hhNavTournaments').click();}else context.setPage('rooms');sync();}
 function bind(c){context=c;const root=byId('hhLobbyModes');byId('hhModeRooms').onclick=()=>{if(Date.now()>=suppressUntil)choose('rooms');};byId('hhModeTournaments').onclick=()=>{if(Date.now()>=suppressUntil)choose('tournaments');};root.onpointerdown=e=>{if(e.isPrimary&&e.button===0)start={x:e.clientX,y:e.clientY,id:e.pointerId};};root.onpointercancel=()=>{start=null;};root.onpointerleave=()=>{start=null;};root.onpointerup=e=>{if(!start||e.pointerId!==start.id)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;start=null;if(Math.abs(dx)>=40&&Math.abs(dx)>Math.abs(dy)*1.5){suppressUntil=Date.now()+500;choose(dx<0?'tournaments':'rooms');}};root.onkeydown=e=>{const mode=['ArrowRight','End'].includes(e.key)?'tournaments':['ArrowLeft','Home'].includes(e.key)?'rooms':null;if(!mode||(mode==='tournaments'&&!allowed()))return;e.preventDefault();choose(mode);byId(mode==='rooms'?'hhModeRooms':'hhModeTournaments').focus();};new MutationObserver(sync).observe(byId('hhNavTournaments'),{attributes:true,attributeFilter:['class']});sync();}
 window.HHLobbyModes={bind,sync};
})();
