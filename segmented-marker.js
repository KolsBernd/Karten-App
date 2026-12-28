/* Progressive enhancement: selection still comes exclusively from the existing
   aria-pressed state. No new click, keyboard or swipe handlers. */
(() => {
  'use strict';
  const bound=new WeakMap();
  function bind(root) {
    if (!root) return;
    if (bound.has(root)) return bound.get(root);
    let previous=null;
    const update = () => {
      const active=Array.from(root.children).find(b=>b.tagName==='BUTTON'&&!b.hidden&&b.getAttribute('aria-pressed')==='true');
      const r=root.getBoundingClientRect(), b=active?.getBoundingClientRect();
      if (!b || !r.width || !b.width || !b.height) {root.removeAttribute('data-marker-ready');previous=null;return;}
      const geometry=[b.left-r.left-root.clientLeft,b.top-r.top-root.clientTop,b.width,b.height];
      if(previous?.every((x,i)=>x===geometry[i]))return;
      root.style.setProperty('--marker-x',geometry[0]+'px');
      root.style.setProperty('--marker-y',geometry[1]+'px');
      root.style.setProperty('--marker-width',geometry[2]+'px');
      root.style.setProperty('--marker-height',geometry[3]+'px');
      root.dataset.markerReady='true';previous=geometry;
    };
    new MutationObserver(update).observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-pressed','hidden','class','disabled']});
    if (typeof ResizeObserver==='function') new ResizeObserver(update).observe(root);
    window.addEventListener('resize',update,{passive:true});
    document.addEventListener('visibilitychange',update);
    bound.set(root,update);update();
    return update;
  }
  function init(){for(const id of ['gameSegments','hhLobbyModes'])bind(document.getElementById(id));}
  window.HHSegmentMarker={bind,init};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
