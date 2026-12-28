/* Public spectator/capture views: only after the authorized result is visible. */
(() => {
 'use strict';
 const ids=['viewContent','scorePanel'];
 const matches=()=>document.body.getAttribute('data-hh-score-active')==='true'||ids.some(id=>{const el=document.getElementById(id);return !!el&&!el.hidden});
 const awake=window.HHScreenAwake?.install(matches);
 if(!awake)return;
 const observer=new MutationObserver(()=>awake.refresh());
 const main=document.querySelector('main');
 if(main)observer.observe(main,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
 observer.observe(document.body,{attributes:true,attributeFilter:['data-hh-score-active']});
})();
