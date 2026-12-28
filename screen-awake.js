/* Keep the visible score/entry screen awake for five minutes after activity.
 * The operating system may deny or release a lock at any time. */
(() => {
  'use strict';
  function install(eligible) {
    if (!navigator.wakeLock?.request || typeof eligible !== 'function') return { refresh() {}, stop() {} };
    const IDLE = 5 * 60 * 1000;
    let active = false, suspended = false, deadline = 0, lock = null, requesting = false, timer = null, generation = 0;
    function wanted() { return !suspended && active && !document.hidden && Date.now() < deadline; }
    function release() {
      generation++;
      if (lock) { const old = lock; lock = null; Promise.resolve(old.release()).catch(() => {}); }
    }
    function schedule() {
      clearTimeout(timer);
      if (wanted()) timer = setTimeout(() => { if (!wanted()) release(); else schedule(); }, Math.max(0, deadline - Date.now()));
    }
    async function acquire() {
      if (!wanted() || lock || requesting) return;
      requesting = true;
      const stamp = generation;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (stamp !== generation || !wanted()) { await next.release(); return; }
        if (next.released) return;
        lock = next;
        next.addEventListener('release', () => { if (lock === next) lock = null; });
      } catch {} // No forced settings change or retry loop on denial/power saving.
      finally {
        requesting = false;
        // A visibility/route change while requesting may have made this request obsolete.
        if (stamp !== generation && wanted()) void acquire();
      }
    }
    function refresh() {
      const was = active;
      active = !!eligible();
      if (active && (!was || deadline === 0) && !document.hidden) deadline = Date.now() + IDLE;
      if (!active) deadline = 0;
      if (!wanted()) release();
      else if (!was) void acquire();
      schedule();
    }
    function activity(event) {
      // Only real user gestures; automatic rendering and polling never extend the timer.
      if (event.isTrusted === false || suspended || document.hidden) return;
      refresh();
      if (!active) return;
      deadline = Date.now() + IDLE;
      schedule();
      void acquire();
    }
    function visibility() {
      if (document.hidden) { clearTimeout(timer); release(); return; }
      refresh(); schedule(); void acquire();
    }
    const events = ['pointerdown', 'touchstart', 'keydown'];
    for (const event of events) document.addEventListener(event, activity, {passive:true,capture:true});
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', () => { suspended = true; clearTimeout(timer); release(); });
    window.addEventListener('pageshow', () => { suspended = false; visibility(); });
    refresh();
    return { refresh, stop() { suspended = true; clearTimeout(timer); release(); } };
  }
  window.HHScreenAwake = { install };
})();
