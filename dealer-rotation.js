/* One Geber per active score sheet. Derive rotation from the confirmed rounds,
 * not timers or local click counters. Versioned optional metadata keeps old
 * score sheets readable; neither points nor scoring rules depend on it. */
(() => {
  'use strict';
  const KEY = 'dealerRotationV1';
  const MAX_MARKS = 2048;
  // V59 creates guest and member IDs with Date.now()+Math.random().
  // Keep the exact existing binary64 number; fractional IDs are valid.
  const validId = n => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER;
  const canonicalId = id => validId(id) ? String(id) : null;
  const validOrder = seats => Array.isArray(seats) && seats.length >= 2 && seats.length <= 32 && seats.every(validId) && new Set(seats).size === seats.length;
  function seatsFor(type, sheet, members) {
    if (type !== 'Bierkopf' && type !== 'Schleifer') {
      return validOrder(sheet?.players) ? [...sheet.players] : [];
    }
    const size = type === 'Schleifer' ? 3 : 2;
    if (!Array.isArray(members) || members.length !== 2 || members.some(team => !Array.isArray(team) || team.length !== size)) return [];
    const seats = members[0].flatMap((id, i) => [id, members[1][i]]);
    return validOrder(seats) ? seats : [];
  }
  const entries = sheet => Array.isArray(sheet?.rounds) ? sheet.rounds : Array.isArray(sheet?.entries) ? sheet.entries : [];
  function afterToken(rounds, at) {
    if (at === 0) return '';
    const r = rounds[at - 1];
    // Euro hands have a server-issued nonce; old normal hands have a date.
    if (typeof r?.id === 'string' && r.id.length <= 80) return 'id:' + r.id;
    if (typeof r?.date === 'string' && r.date.length <= 80) return 'date:' + r.date;
    return null;
  }
  function applicable(sheet, order) {
    if (!validOrder(order)) return [];
    const rounds = entries(sheet), store = sheet?.[KEY];
    if (!Array.isArray(store) || store.length > MAX_MARKS) return [];
    return store.filter(m => m && Number.isInteger(m.at) && m.at >= 0 && m.at <= rounds.length &&
      typeof m.after === 'string' && m.after === afterToken(rounds, m.at) &&
      validOrder(m.seats) && m.seats.length === order.length && m.seats.every((id, i) => id === order[i]) && order.includes(m.player))
      .sort((a,b) => a.at - b.at);
  }
  function current(sheet, order) {
    const m = applicable(sheet, order).at(-1);
    if(sheet?.gameType==='Schnauz'){
      if(!validOrder(order))return null;
      let dealer=m?.player??order[0];
      // Advance after each recorded loss-round, skipping eliminated players.
      for(let i=m?.at??0;i<entries(sheet).length;i++){
        const result=entries(sheet)[i].results||[];
        if(!result.some(p=>p.points>=0))return null;
        const at=order.indexOf(dealer);
        for(let j=1;j<=order.length;j++){
          const candidate=order[(at+j)%order.length];
          if(result.some(p=>p.id===candidate&&p.points>=0)){dealer=candidate;break}
        }
      }
      return dealer;
    }
    return m ? order[(order.indexOf(m.player) + entries(sheet).length - m.at) % order.length] : null;
  }
  function nextMarks(sheet, order, player) {
    if (!validOrder(order) || !order.includes(player) || sheet?.closed) throw Error('Bitte einen aktiven Spieler als Geber auswählen.');
    if(sheet?.gameType==='Schnauz'&&entries(sheet).at(-1)?.results?.some(p=>p.id===player&&p.points<0))throw Error('Ausgeschiedene Spieler können nicht mehr geben.');
    const at = entries(sheet).length, after = afterToken(entries(sheet), at);
    if (after === null) throw Error('Dieser alte Spielstand hat keine eindeutige Rundendatierung. Bitte die nächste Runde zuerst speichern.');
    // Prune superseded and undone anchors. An undo below a correction selects
    // the previous valid marker; an unrelated new hand cannot revive it.
    const marks = applicable(sheet, order).filter(m => m.at < at);
    if (marks.length >= MAX_MARKS) throw Error('Zu viele Geberkorrekturen in dieser Partie.');
    return [...marks.map(m => ({at:m.at,after:m.after,player:m.player,seats:[...m.seats]})), {at,after,player,seats:[...order]}];
  }
  function choose(sheet, order, player) { sheet[KEY] = nextMarks(sheet, order, player); return player; }
  function keepAfterAbort(oldSheet, newSheet, oldOrder, newOrder) {
    const id = current(oldSheet, oldOrder);
    if (id !== null && newOrder.includes(id)) choose(newSheet, newOrder, id);
  }
  // An undo invalidates marks after the removed hand. Prune on the next save
  // so even legacy rounds with identical timestamps cannot resurrect a mark.
  function prune(sheet) {
    if (!Array.isArray(sheet?.[KEY])) return;
    const rounds = entries(sheet);
    sheet[KEY] = sheet[KEY].filter(m => m && Number.isInteger(m.at) && m.at >= 0 && m.at <= rounds.length && m.after === afterToken(rounds,m.at));
  }
  // Status only. Selection belongs to the active player's statistics dialog.
  function renderBar(host, {sheet,order,name,canChoose=false}) {
    let box=host.querySelector(':scope > .hh-dealer-bar');
    if(!box){
      box=document.createElement('div');box.className='hh-dealer-bar';
      const text=document.createElement('span');text.className='hh-dealer-status';text.setAttribute('role','status');text.setAttribute('aria-live','polite');box.append(text);host.append(box);
    }
    const id=current(sheet,order),active=!sheet?.closed&&validOrder(order);box.hidden=!active;
    const message=id===null?'Geber noch nicht gewählt'+(canChoose?' · Spieler antippen':''):name(id)+' mischt · Geber';
    const status=box.querySelector('.hh-dealer-status');if(status.textContent!==message)status.textContent=message;
    return id;
  }
  function mark(host,id) {
    for (const el of host.querySelectorAll('[data-dealer-player]')) {
      const active = id !== null && canonicalId(id) === el.dataset.dealerPlayer;
      el.classList.toggle('hh-is-dealer',active);
      if (el.hasAttribute('aria-label')) {
        const original = el.dataset.dealerLabel || el.getAttribute('aria-label').replace(/ · Geber$/,'');
        el.dataset.dealerLabel=original;el.setAttribute('aria-label',original+(active?' · Geber':''));
      }
      el.querySelector(':scope > .hh-dealer-badge')?.remove();
      if(active){const badge=document.createElement('span');badge.className='hh-dealer-badge';badge.setAttribute('aria-label','Geber');badge.title='Geber · mischt';const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');for(const [tag,attrs] of [['rect',{x:3,y:3,width:11,height:16,rx:2,transform:'rotate(-15 8.5 11)'}],['rect',{x:10,y:5,width:11,height:16,rx:2,fill:'#AA0B24'}],['path',{d:'M15.5 9.5 12.5 13 15.5 16.5 18.5 13Z',fill:'#fff',stroke:'none'}]]){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);icon.append(n);}badge.append(icon);el.append(badge);}
    }
  }
  const api = {KEY,validId,canonicalId,seatsFor,entries,current,nextMarks,choose,keepAfterAbort,prune,renderBar,mark};
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.HHDealer = api;
})();
