/* Room transitions and optimistic server revisions. The injected live state adapter preserves the existing single source of truth during gradual extraction.
 * Live getters keep room revisions, identity and rendering in sync with the entry point.
 */
(() => {
  'use strict';
  function create(c) {
    // Realtime is a hint, not the authoritative state; a bounded visible
    // polling fallback catches missed messages and initial subscribe races.
    let sync = null, roomGeneration = 0;
    const valid = run => run && sync === run && c.room === run.id && c.user?.id === run.user;
    function stopSync() {
      roomGeneration++;
      if (sync) clearInterval(sync.timer);
      sync = null;
    }
    async function refreshLive(run = sync, reveal = false) {
      if (!valid(run) || document.hidden || navigator.onLine === false) return;
      if (reveal) run.reveal = true;
      if (c.pending || c.dirty || run.reading) { run.queued = true; return; }
      run.queued = false;
      run.reading = true;
      run.lastRead = Date.now();
      try {
        const fresh = await fetchState(run.id);
        if (!valid(run)) return;
        // A write may have begun while the read was in flight.
        if (c.pending || c.dirty) { run.queued = true; return; }
        const revision = Number(fresh.revision);
        run.failures = 0; run.backoffUntil = 0;
        if (Number.isSafeInteger(revision) && (revision > c.rev || run.reconcile && revision === c.rev)) {
          // Validate first, then publish the same acknowledged revision and
          // payload before repainting score/dealer UI.
          const raw=structuredClone(fresh.payload);
          const validated=structuredClone(c.validateGameData(structuredClone(raw)));
          c.rev=revision;
          c.committed=raw;
          c.data=validated;
          c.render();
          run.reconcile = false;
          c.status('Live aktualisiert · Revision ' + c.rev);
        }
        if (run.reveal && Number.isSafeInteger(revision) && revision >= c.rev) { run.reveal = false; c.gate(false); }
      } catch (e) {
        run.failures = (run.failures || 0) + 1;
        run.backoffUntil = Date.now() + Math.min(30000, 4000 * 2 ** (run.failures - 1));
        if (valid(run) && !c.pending && !c.dirty)
          c.status('Live-Verbindung unterbrochen – neuer Versuch folgt.', true);
      } finally {
        run.reading = false;
        if (valid(run) && run.queued && !c.pending && !c.dirty && !document.hidden && Date.now() >= (run.backoffUntil || 0))
          queueMicrotask(() => refreshLive(run));
      }
    }
    function adopt(value) {
      if (!value || !Array.isArray(value.people) || !Array.isArray(value.sessions) || !value.sessions.length)
        throw Error('Ungültiger Online-Datensatz');
      c.data = structuredClone(c.validateGameData(value));
      c.render();
    }
    async function fetchState(id = c.room) {
      const {
        data: rows,
        error
      } = await c.client.from('hh_states').select('payload,revision').eq('room_id', id).single();
      if (error)
        throw error;
      return rows;
    }
    async function loadRoom(id) {
      if (c.pending || c.dirty)
        throw Error('Bitte erst das Speichern abwarten.');
      const selected = c.rooms.find(r => r.id === id);
      if (selected?.ended_at) {
        c.showEndedRoom(selected);
        return;
      }
      if (selected?.is_member === false)
        throw Error('Bitte dem Kartabend zuerst per Einladung oder bestätigter Anfrage beitreten.');
      clearInterval(c.lobbyTimer);
      stopPresence();
      const enteringUser = c.user?.id, enteringGeneration = roomGeneration;
      const stillEntering = () => c.user?.id === enteringUser && roomGeneration === enteringGeneration;
      c.gate(true);
      await c.client.rpc('hh_leave_lobby', { p_session: c.presenceSession });
      if (!stillEntering()) return;
      if (c.realtime) {
        const channel = c.realtime;
        c.realtime = null;
        await c.client.removeChannel(channel);
        if (!stillEntering()) return;
      }
      c.room = null;
      c.rev = null;
      c.setupState();
      const st = await fetchState(id);
      if (!stillEntering()) return;
      await c.ensureSharingChoice('room', id);
      if (!stillEntering()) return;
      c.room = id;
      c.admin = c.rooms.find(r => r.id === id)?.created_by === c.user.id;
      localStorage.setItem('hh_last_room', id);
      c.rev = Number(st.revision);
      c.committed = structuredClone(st.payload);
      adopt(st.payload);
      c.gate(false);
      c.setupState();
      c.renderLobbyStatistics();
      c.updateElapsed();
      c.status('Verbunden \xB7 Revision ' + c.rev);
      heartbeat();
      c.presenceTimer = setInterval(heartbeat, 25000);
      const run = sync = {id, user: enteringUser, reading:false, queued:false, timer:null, healthy:false,lastRead:0,backoffUntil:0,failures:0};
      c.realtime = c.client.channel('hh-' + id).on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'hh_states', filter: 'room_id=eq.' + id
      }, event => {
        if (!valid(run) || Number(event.new?.revision) <= c.rev) return;
        void refreshLive(run);
      }).subscribe(status => {
        if (!valid(run)) return;
        if (status === 'SUBSCRIBED') { run.healthy = true; void refreshLive(run); }
        if (['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)) {
          run.healthy = false;
          if (Date.now() >= run.backoffUntil) void refreshLive(run);
        }
      });
      run.timer = setInterval(() => {
        if (!valid(run)) { clearInterval(run.timer); return; }
        if (document.hidden || navigator.onLine === false || c.scoreVisible?.() === false) return;
        const now = Date.now(), period = run.healthy ? 20000 : 4000;
        if (now >= run.backoffUntil && now - run.lastRead >= period) void refreshLive(run);
      }, 4000);
      // Also refresh immediately: updates between initial fetch and subscribe are possible.
      void refreshLive(run);
    }
    async function flush() {
      if (c.pending || !c.dirty || !c.room)
        return;
      c.pending = true;
      c.dirty = false;
      const payload = c.snapshot();
      const expected = c.rev, id = c.room, owner = c.user?.id;
      const same = () => c.room === id && c.user?.id === owner;
      c.status('Speichere \u2026');
      try {
        const {
          data: next,
          error
        } = await c.client.rpc('hh_update_state', {
          p_room: id,
          p_revision: expected,
          p_payload: payload
        });
        if (error)
          throw error;
        if (!same()) return;
        const nextRevision = Number(next);
        if (!Number.isSafeInteger(nextRevision) || nextRevision <= expected)
          throw Error('Speicherbestätigung hat keine gültige Revision.');
        c.rev = nextRevision;
        c.committed = structuredClone(payload);
        // The RPC returned the committed revision: do not report the write
        // as failed or retry it if only the follow-up read is unavailable.
        let aligned = false;
        try {
          const confirmed = await fetchState(id);
          if (!same()) return;
          const got = Number(confirmed.revision);
          if (Number.isSafeInteger(got) && got >= c.rev) {
            // A second local draft is still based on our own committed revision.
            // If another player already committed a newer revision, let the
            // existing optimistic conflict path protect their changes.
            if (!(c.dirty && got > nextRevision)) {
              c.rev = got;
              c.committed = structuredClone(confirmed.payload);
              if (!c.dirty) adopt(confirmed.payload);
              aligned = true;
            }
          }
        } catch { /* Reconcile with the next authorized read. */ }
        if (!same()) return;
        if (!aligned && sync) { sync.reconcile = true; sync.queued = true; }
        c.status((aligned ? 'Gespeichert' : 'Gespeichert – Abgleich folgt') + ' · Revision ' + c.rev);
        if (c.dirty)
          queueMicrotask(flush);
      } catch (e) {
        if (!same()) return;
        c.dirty = false;
        c.exportConflict(payload);
        try {
          const fresh = await fetchState(id);
          if (!same()) return;
          const serverRevision = Number(fresh.revision);
          if (!Number.isSafeInteger(serverRevision) || serverRevision < c.rev)
            throw Error('Serverstand konnte nicht zuverlässig abgeglichen werden.');
          c.rev = serverRevision;
          c.committed = structuredClone(fresh.payload);
          adopt(fresh.payload);
        } catch (loadErr) {
          if (!same()) return;
          c.fail(loadErr);
          c.gate(true);
        }
        alert('Online-Speicherung fehlgeschlagen. Deine Änderungen wurden als JSON-Datei gesichert. Die aktuelle Serverversion wird angezeigt. Ursache: ' + (e.message || e));
        c.fail(e);
      } finally {
        if (same()) {
          c.pending = false;
          if (c.dirty) queueMicrotask(flush);
          else if (sync?.queued) queueMicrotask(() => refreshLive());
        }
      }
    }
    async function heartbeat() {
      if (document.hidden)
        return;
      const id = c.room;
      if (!id)
        return;
      try {
        const {
          data: members,
          error
        } = await c.client.rpc('hh_ping_room', {
          p_room: id,
          p_session: c.presenceSession
        });
        if (error)
          throw error;
        if (c.room === id) {
          c.roomMembers = c.displayData(members || []);
          for (const button of document.querySelectorAll('.avatar-action[data-user-id]')) {
            const m = c.roomMembers.find(m => m.user_id === button.dataset.userId);
            let dot = button.querySelector('.hh-game-presence');
            if (m) {
              if (!dot) {
                dot = document.createElement('span');
                button.append(dot);
              }
              dot.className = 'hh-game-presence ' + (m.online ? 'online' : 'offline');
              dot.setAttribute('aria-label', m.online ? 'Online' : 'Offline');
            } else if (dot)
              dot.remove();
          }
          c.$('hhOnlineMembers').textContent = c.roomMembers.filter(m => m.online).map(m => m.username || m.nickname).join(' \xB7 ') || 'Keine aktiven Mitglieder';
          c.renderMembers();
        }
      } catch (e) {
        if (c.room === id) {
          c.$('hhOnlineMembers').textContent = 'Online-Status derzeit nicht verfügbar';
          if (String(e.message || '').includes('beendet')) {
            try {
              await c.refreshRooms();
              if (!c.pending && !c.dirty) {
                await c.leaveView();
                c.$('hhLobbyNotice').textContent = 'Der Kartabend wurde beendet und ist jetzt offline.';
                c.$('hhLobbyNotice').classList.remove('hide');
              }
            } catch (error) {
              c.fail(error);
            }
          }
        }
      }
    }
    function stopPresence() {
      stopSync();
      clearInterval(c.presenceTimer);
      c.presenceTimer = null;
      c.roomMembers = [];
      c.$('hhOnlineMembers').textContent = 'Noch kein Raum geöffnet';
    }
    return {
      adopt,
      fetchState,
      refreshLive,
      reconnect: () => refreshLive(sync, true),
      loadRoom,
      flush,
      heartbeat,
      stopPresence
    };
  }
  window.HHRoomState = { create };
})();
