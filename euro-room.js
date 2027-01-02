/* Room-scoped Schafkopf (€). Pure previews use the shared calculator; only the
 * membership-checked RPC commits authoritative amounts, actors and timestamps.
 * No financial record is added to ordinary/global profile statistics. */
(() => {
  "use strict";
  const rules = window.HHEuroDummy;
  const GAMES = [
    "King",
    "Wenz",
    "Geier",
    "Solo",
    "Sau",
    "Bagga",
    "Spitz",
    "Ramsch",
    "Kreuzspiel",
    "Bettel",
  ];
  const ICONS = Object.fromEntries(
    GAMES.map((g) => [
      g,
      g === "Kreuzspiel"
        ? "cards/kreuzspiel.svg"
        : "cards/euro-" + g.toLowerCase() + ".svg",
    ]),
  );
  const INFO = {
    King: "König ist Trumpf.",
    Wenz: "Unter sind Trumpf.",
    Geier: "Ober sind Trumpf.",
    Solo: "Ober, Unter und die gewählte Farbe sind Trumpf.",
    Sau: "Mitspieler über die angesagte Farbsau; beide Gewinner erhalten den Spielwert.",
    Bagga: "Genau einen Stich machen. Mit Tout nach der ersten Karte auflegen.",
    Spitz: "Bettel, der sofort aufgelegt wird.",
    Bettel: "Keinen Stich machen. Für Tout gilt der separat eingestellte Bettel-Tout-Betrag.",
    "Bettel-Tout": "Eigener Betrag für Bettel mit Tout, ohne Schneider-/Durch-Zuschlag. Ansagen und Leger multiplizieren anschließend.",
    Ramsch:
      "Der Verlierer zahlt an alle anderen. Bei 120 Augen zahlen die anderen an den Alleingewinner.",
    Kreuzspiel: "Platz 1 + 3 gegen 2 + 4. Alternative zum Ramsch.",
    Tout: "Alternativ zu Light. Verdoppelt; bei Bettel gilt der separate Bettel-Tout-Betrag. Keine Schneider-/Durch-Zuschläge.",
    Light:
      "Nur King, Wenz, Geier und Solo. Ein Stich muss herausgehen. ×2, keine Spitzen oder Ergebniszuschläge.",
    Jungfrau:
      "Nur bei Ramsch: Empfänger mit 0 Augen erhalten doppelt. Entfällt beim Alleingewinn mit 120 Augen.",
    Legen: "Ohne Auswahl ×1. 1–4 Leger bedeuten ×2/×4/×8/×16.",
    Schneider:
      "Zusätzlich zum Grundbetrag, soweit dieses Spiel Ergebniszuschläge zulässt.",
    Durch: "Zusätzlich zu Grundbetrag und Schneider.",
  };
  const qEuro = (q) =>
    new Intl.NumberFormat("de-DE", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(q / 400);
  const defaultInput = () => ({
    game: "Solo",
    seat: 0,
    partner: null,
    spikes: [],
    result: "normal",
    tout: false,
    light: false,
    won: true,
    announcement: 1,
    laid: 0,
    knockers: 0,
    jungfrauen: [],
  });
  const node = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const cleanConfig = (cfg) =>
    Object.fromEntries(
      Object.entries(cfg).map(([k, v]) => [
        k,
        { enabled: !!v.enabled, cents: v.cents },
      ]),
    );
  function stats(data) {
    const people = new Map(),
      games = new Map();
    let hands = 0,
      volume = 0;
    const records = [...(data?.history || [])];
    if (data?.current && !data.current.closed) records.push(data.current);
    for (const series of records)
      for (const r of series.rounds || []) {
        hands++;
        volume += r.quarters;
        const game = r.input.game;
        const g = games.get(game) || { game, hands: 0, volume: 0 };
        g.hands++;
        g.volume += r.quarters;
        games.set(game, g);
        series.players.forEach((id, i) => {
          const p = people.get(id) || {
            id,
            hands: 0,
            wins: 0,
            received: 0,
            paid: 0,
            net: 0,
            tout: 0,
          };
          const b = r.balances[i];
          p.hands++;
          const side =
            r.input.seat === i ||
            (["Sau", "Kreuzspiel"].includes(r.input.game) &&
              r.input.partner === i);
          p.wins += side === r.input.won ? 1 : 0;
          p.received += Math.max(0, b);
          p.paid += Math.max(0, -b);
          p.net += b;
          p.tout += r.input.tout && r.input.seat === i ? 1 : 0;
          people.set(id, p);
        });
      }
    return {
      hands,
      volume,
      series: (data?.history || []).length,
      people: [...people.values()].sort(
        (a, b) => b.net - a.net || b.wins - a.wins,
      ),
      games: [...games.values()].sort((a, b) => b.hands - a.hands),
    };
  }
  function create(c) {
    let lookupPeople = null,
      appliedRequests = new Set(),
      target = null,
      model = null,
      revision = 0,
      canWrite = false,
      ended = false,
      busy = false,
      loading = false,
      sequence = 0,
      timer = null,
      lastRead = 0, failures = 0, backoffUntil = 0,
      notice = "",
      input = defaultInput(),
      uncertain = null,
      settingsDraft = null,
      settingsRevision = 0,
      settingsSeries = null,
      settingsPlayers = [],
      directory = new Map();
    const host = node("section", "hide");
    host.id = "hhEuroRoom";
    host.setAttribute("aria-label", "Schafkopf (€)");
    document.getElementById("play").before(host);
    const shadow = host.attachShadow({ mode: "open" });
    const css = node("link");
    css.rel = "stylesheet";
    css.href = "schafkopf-euro.css";
    shadow.append(css);
    const style = node("style");
    style.textContent = `:host{display:block;--bg:#f7f7fa;--card:#fff;--fg:#242126;--muted:#716d77;--line:#e6e3ea;--soft:#f0eff3;--red:#aa0b24;--red2:#ad1732;font:16px/1.45 system-ui;color:var(--fg)}:host([data-theme=dark]){--bg:#121216;--card:#1e1e25;--fg:#f6f5f8;--muted:#b4afbd;--line:#39353f;--soft:#2b2831}main{padding:0 0 14px}.avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%}.score{top:68px}.score-players .avatar{width:clamp(44px,8vw,66px);height:clamp(44px,8vw,66px)}.players .name{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.net{font-variant-numeric:tabular-nums;white-space:nowrap}.readonly{padding:12px;border-radius:14px;background:var(--soft);font-size:14px}.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.summary>div{padding:10px;background:var(--soft);border-radius:12px;min-width:0}.summary strong{display:block}details{border-top:1px solid var(--line);padding:10px 0}summary{cursor:pointer;font-weight:650}.hand-row{display:grid;grid-template-columns:1fr auto;gap:6px;padding:9px 0;border-bottom:1px solid var(--line);font-size:14px}.hand-row small{grid-column:1/-1;color:var(--muted)}.game-name{display:flex;align-items:center;gap:7px;white-space:nowrap;overflow:hidden;min-width:0}.game-name img{flex:none}.game-name img{width:34px;height:34px;object-fit:contain}.totals td,.totals th{font-variant-numeric:tabular-nums}.settings-note{font-size:12px;color:var(--muted);display:block}.settings-name{display:flex;align-items:center;gap:7px;min-width:100px}.settings-name img{width:38px;height:36px;object-fit:contain}.transfer{padding:10px;background:var(--soft);border-radius:12px;margin:8px 0}.history-logo{display:inline-flex;align-items:center;gap:6px}.history-logo .avatar{width:28px;height:28px;font-size:12px}.score-top .muted{font-size:12px}.actions{display:grid;gap:8px;margin-top:12px}.actions button{width:100%;min-height:46px}button[aria-pressed=true].jungfrau-choice{background:transparent}.status{font-size:14px;color:var(--muted)}@media(max-width:420px){.score{padding:10px;top:60px}.players{gap:6px}.players>button{padding:8px 2px;font-size:12px}.score-players>div{font-size:12px}.score-players .net{font-size:13px}.summary{grid-template-columns:1fr}.history-logo{white-space:nowrap}.settings-name{min-width:80px}.settings-name img{width:28px;height:30px}table{font-size:13px}th,td{padding:8px 4px}input[type=text]{width:72px;padding:8px 4px}.info{min-width:36px;padding:6px}td:first-child{width:36px}.score-top{gap:5px}.score-top>strong:last-child{font-size:18px}}
.hh-dealer-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 12px;border-top:1px solid var(--line,#d9dce1);font-size:.875rem}
.hh-dealer-bar[hidden]{display:none!important}.hh-dealer-status{font-weight:650;min-width:0;overflow-wrap:anywhere}
.hh-dealer-profile-trigger{display:inline-flex!important;align-items:center;justify-content:center;position:relative;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;background:transparent!important;color:inherit!important;border:0!important;box-shadow:none!important;border-radius:50%!important;cursor:pointer}
.hh-dealer-profile-trigger:focus-visible{outline:3px solid #aa0b24;outline-offset:3px}
.hh-dealer-profile-action{display:grid;gap:6px;margin:12px 0 16px}
.hh-dealer-profile-action button{width:100%;min-height:44px;margin:0}
.hh-dealer-profile-note{font-size:.8rem;color:var(--muted,#716d77)}
[data-dealer-player].hh-is-dealer{position:relative;overflow:visible}
.hh-dealer-badge{display:grid;place-items:center;position:absolute;inset:-4px -4px auto auto;width:22px;height:22px;box-sizing:border-box;border:2px solid #fff;border-radius:50%;background:#aa0b24;color:#fff;z-index:2;pointer-events:none}
.hh-dealer-badge svg{width:15px;height:15px;fill:none;stroke:#fff;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
@media(max-width:500px){.hh-dealer-bar{padding:4px 8px;font-size:.8rem;gap:4px}.hh-dealer-badge{width:19px;height:19px}.hh-dealer-badge svg{width:13px;height:13px}}
`;
    shadow.append(style);
    const main = node("main");
    shadow.append(main);
    const settings = node("dialog");
    settings.setAttribute("aria-label", "Euro-Spieleinstellungen");
    shadow.append(settings);
    const playerStats=node("dialog");
    playerStats.setAttribute("aria-label","Spielerstatistik · Schafkopf (€)");
    playerStats.className="hh-euro-player-stats";
    shadow.append(playerStats);
    let playerStatsContext=null;
    playerStats.addEventListener("close",()=>{if(playerStats.open)return;playerStatsContext=null;playerStats.replaceChildren();});
    function euroDealerContext(){
      const st=current(),api=window.HHDealer;
      if(!api||!model?.active||!st||!target||target!==c.room()||!c.user()||c.tournament()||c.view()!=="play")return null;
      const order=api.seatsFor("Schafkopf (€)",st);
      return {st,api,order,room:target,user:c.user().id,revision,series:st.id,
        canChoose:!!(order.length&&!st.closed&&canWrite&&!ended&&!busy&&!uncertain&&navigator.onLine!==false)};
    }
    function euroDealerEligible(context,id){
      return !!context?.canChoose&&context.order.includes(id)&&c.people().some(p=>p.id===id&&!p.deleted);
    }
    function sameEuroDealer(captured,latest){
      return !!captured&&!!latest&&captured.room===latest.room&&captured.user===latest.user&&captured.revision===latest.revision&&captured.series===latest.series&&JSON.stringify(captured.order)===JSON.stringify(latest.order);
    }
    function refreshEuroPlayerAction(){
      const latest=euroDealerContext(),b=playerStats.querySelector("#hhEuroProfileChooseDealer");
      if(!b||!playerStatsContext)return;
      if(!sameEuroDealer(playerStatsContext,latest)||!euroDealerEligible(latest,playerStatsContext.id)){
        b.disabled=true;const note=playerStats.querySelector(".hh-dealer-profile-note");
        if(note)note.textContent="Spielstand geändert. Bitte Statistik erneut öffnen.";
      }
    }
    function openEuroPlayerStats(id,source){
      const ctx=euroDealerContext(),s=ctx?.st;
      if(!s||!source?.isConnected||!source.closest(".score-players")||source.dataset.dealerPlayer!==ctx.api.canonicalId(id)||!s.players.includes(id))return;
      const seat=s.players.indexOf(id);
      playerStatsContext={...ctx,id};const captured=playerStatsContext;
      const heading=node("h2","",name(id)),description=node("p","muted","Schafkopf (€) · Statistik dieser Abrechnung");
      const summary=node("div","status");
      summary.append(node("p","","Gespeicherte Partien: "+s.rounds.length),node("p","","Positive Partien: "+s.rounds.filter(r=>(r.balances?.[seat]||0)>0).length),node("p","","Nettobetrag: "+qEuro(s.totals[seat]||0)));
      playerStats.replaceChildren(heading,description,summary);
      if(euroDealerEligible(ctx,id)){
        const action=node("div","hh-dealer-profile-action"),b=node("button","primary wide","Als Geber auswählen"),note=node("div","hh-dealer-profile-note","Nur für diese laufende Abrechnung.");
        b.type="button";b.id="hhEuroProfileChooseDealer";
        if(ctx.api.current(s,ctx.order)===id){b.disabled=true;note.textContent="Aktueller Geber dieser Partie.";}
        b.onclick=()=>{
          const latest=euroDealerContext();
          if(playerStatsContext!==captured||!playerStats.open||!sameEuroDealer(captured,latest)||!euroDealerEligible(latest,id)){
            b.disabled=true;note.textContent="Spielstand geändert. Bitte Statistik erneut öffnen.";return;
          }
          b.disabled=true;playerStatsContext=null;playerStats.close();act(()=>mutate("dealer",{player:id}));
        };
        action.append(b,note);playerStats.append(action);
      }
      const close=node("button","secondary wide","Schließen");close.type="button";close.onclick=()=>playerStats.close();playerStats.append(close);
      if(!playerStats.open)playerStats.showModal();
    }
    function current() {
      const st = model?.current;
      if (st) st.config = rules.normalizeConfig(st.config);
      return st;
    }
    function person(id) {
      return (
        (lookupPeople || c.people()).find((p) => p.id === id) || {
          id,
          name: "Gelöschter Gast",
          deleted: true,
        }
      );
    }
    function name(id) {
      const p = person(id);
      return p.deleted
        ? "Gelöschter Gast"
        : (lookupPeople ? p.name : (window.hhResolvedPlayer?.(p) || p).name) ||
            "Unbekannt";
    }
    function face(id) {
      const p = person(id),
        resolved = window.hhResolvedPlayer?.(p) || p,
        span = node("span", "avatar");
      const photo = !p.deleted && resolved.photo;
      if (
        photo &&
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(photo)
      ) {
        const im = node("img");
        im.src = photo;
        im.alt = "";
        span.append(im);
      } else span.textContent = name(id).slice(0, 1).toUpperCase();
      return span;
    }
    function label(id) {
      const n = node("span", "history-logo");
      n.append(face(id), document.createTextNode(name(id)));
      return n;
    }
    function button(
      text,
      action,
      { selected = false, disabled = false, icon = null, cls = "choice" } = {},
    ) {
      const b = node("button", cls);
      b.type = "button";
      b.disabled = disabled || busy || !!uncertain;
      if (selected !== null) b.setAttribute("aria-pressed", String(selected));
      if (icon) {
        const im = node("img");
        im.src = icon;
        im.alt = "";
        b.append(im);
      }
      if (text) b.append(document.createTextNode(text));
      b.onclick = () => act(action);
      return b;
    }
    function field(title, body) {
      const section = node("section", "field");
      section.append(node("h2", "", title), body);
      return section;
    }
    function choices(options, key) {
      const group = node("div", "choices");
      for (const [v, text] of options)
        group.append(
          button(
            text,
            () => {
              input[key] = v;
              if (key === "won" && v) input.jungfrauen = [];
              render();
            },
            { selected: input[key] === v },
          ),
        );
      return group;
    }
    function groupCounts(key, title) {
      const group = node("div", "choices count-options");
      for (let i = 1; i <= 4; i++)
        group.append(
          button(
            i,
            () => {
              input[key] = input[key] === i ? 0 : i;
              render();
            },
            { selected: input[key] === i },
          ),
        );
      const section = field(title, group);
      section.append(
        node(
          "small",
          "muted",
          input[key]
            ? input[key] + " · ×" + 2 ** input[key]
            : "Keine Auswahl · ×1",
        ),
      );
      return section;
    }
    function selectGame(game) {
      input = {
        ...input,
        game,
        seat: input.seat ?? 0,
        partner: null,
        spikes: [],
        result: "normal",
        tout: false,
        light: false,
        jungfrauen: [],
        knockers: 0,
      };
      render();
    }
    function table(headers, rows) {
      const wrap = node("div", "table-scroll"),
        t = node("table", "totals"),
        h = node("thead"),
        tr = node("tr");
      for (const x of headers) tr.append(node("th", "", x));
      h.append(tr);
      t.append(h);
      const body = node("tbody");
      for (const row of rows) {
        const r = node("tr");
        row.forEach((v, i) => {
          const cell = node(i ? "td" : "th");
          if (v instanceof Node) cell.append(v);
          else cell.textContent = String(v);
          r.append(cell);
        });
        body.append(r);
      }
      if (!rows.length) {
        const r = node("tr"),
          td = node("td", "", "Noch keine passenden Einträge.");
        td.colSpan = headers.length;
        r.append(td);
        body.append(r);
      }
      t.append(body);
      wrap.append(t);
      return wrap;
    }
    function transfers(series, into) {
      const holder = node("section");
      holder.append(node("h2", "", "Schlussrechnung"));
      holder.append(
        table(
          ["Spieler", "Saldo"],
          series.players.map((id, i) => [label(id), qEuro(series.totals[i])]),
        ),
      );
      for (const payment of series.transfers || [])
        holder.append(
          node(
            "p",
            "transfer",
            name(series.players[payment.from]) +
              " → " +
              name(series.players[payment.to]) +
              ": " +
              qEuro(payment.quarters),
          ),
        );
      if (!(series.transfers || []).length)
        holder.append(node("p", "muted", "Die Salden sind ausgeglichen."));
      holder.append(
        node(
          "p",
          "small muted",
          "Rechnerischer Ausgleich, keine Zahlungsausführung. Centbruchteile bleiben exakt.",
        ),
      );
      into.append(holder);
    }
    function history(
      series,
      into,
      { open = false, includeSettlement = true } = {},
    ) {
      const d = node("details");
      d.open = open;
      const count = series.rounds.length,
        at = new Date(series.closed_at || series.started_at).toLocaleString(
          "de-DE",
        );
      d.append(
        node(
          "summary",
          "",
          at +
            " · " +
            count +
            " Spiele" +
            (series.closed ? " · Abgerechnet" : " · Offen"),
        ),
      );
      if (series.closed && includeSettlement) transfers(series, d);
      for (const [i, r] of [...series.rounds.entries()].reverse()) {
        const row = node("div", "hand-row"),
          title = node("span", "game-name");
        const im = node("img");
        im.src = ICONS[r.input.game];
        im.alt = "";
        title.append(
          im,
          document.createTextNode(
            i +
              1 +
              ". " +
              r.input.game +
              (r.input.tout ? " · Tout" : r.input.light ? " · Light" : "") +
              " · " +
              name(series.players[r.input.seat]),
          ),
        );
        row.append(title, node("strong", "net", qEuro(r.quarters)));
        row.append(
          node(
            "small",
            "",
            series.players
              .map((id, j) => name(id) + ": " + qEuro(r.balances[j]))
              .join(" · "),
          ),
        );
        const totals = rulesTotals(series.rounds.slice(0, i + 1));
        row.append(
          node("small", "", "Stand: " + totals.map(qEuro).join(" / ")),
        );
        row.append(
          node(
            "small",
            "",
            new Date(r.recorded_at).toLocaleString("de-DE") +
              " · Schreiber: " +
              (r.actor_name || "Nutzer") +
              " · " +
              formatDuration(r.duration_seconds),
          ),
        );
        d.append(row);
      }
      into.append(d);
    }
    const formatDuration = (n) => {
      n = Math.max(0, Number(n) || 0);
      return Math.floor(n / 60) + " min " + (n % 60) + " s";
    };
    const rulesTotals = (rounds) =>
      rounds.reduce((a, r) => a.map((n, i) => n + r.balances[i]), [0, 0, 0, 0]);
    function render() {
      refreshEuroPlayerAction();
      host.dataset.theme = document.documentElement.dataset.theme || "light";
      main.replaceChildren();
      const st = current();
      if (!st) {
        main.append(
          node(
            "p",
            "status",
            loading
              ? "Euro-Spielstand wird geladen …"
              : "Schafkopf (€) ist noch nicht gestartet.",
          ),
        );
        decorate();
        return;
      }
      if (!st.config[input.game]?.enabled) {
        input = { ...defaultInput(), game: GAMES.find(game => st.config[game].enabled) };
      }
      if (!st.config.Tout.enabled || (input.game === "Bettel" && !st.config["Bettel-Tout"].enabled)) input.tout = false;
      if (!st.config.Light.enabled) input.light = false;
      if (!st.config.Schneider.enabled || (input.result === "durch" && !st.config.Durch.enabled)) input.result = "normal";
      if (!st.config.Legen.enabled) input.laid = 0;
      const score = node("div", "score"),
        top = node("div", "score-top");
      top.append(
        node("strong", "", "Schafkopf (€)"),
        node(
          "span",
          "muted",
          st.closed ? "Abgerechnet" : st.rounds.length + " Spiele",
        ),
      );
      score.append(top);
      const players = node("div", "players score-players");
      st.players.forEach((id, i) => {
        const p = node("div");
        const avatar=face(id);
        const trigger=node("button","hh-dealer-profile-trigger");trigger.type="button";
        trigger.dataset.dealerPlayer=window.HHDealer?.canonicalId(id)??String(id);
        trigger.setAttribute("aria-label","Statistik von "+name(id)+" anzeigen");
        trigger.append(avatar);trigger.onclick=()=>openEuroPlayerStats(id,trigger);
        p.append(
          trigger,
          node("span", "name", name(id)),
          node("strong", "net", qEuro(st.totals[i] || 0)),
        );
        players.append(p);
      });
      score.append(players);
      if (window.HHDealer && !st.closed) {
        const d=window.HHDealer;
        const chosen=d.renderBar(score,{sheet:st,order:d.seatsFor('Schafkopf (€)',st),name,
          canChoose:!!euroDealerContext()?.canChoose});
        d.mark(players,chosen);
      }
      main.append(score);
      if (notice) main.append(node("p", "status", notice));
      if (uncertain) {
        const box = node("div", "readonly");
        box.append(
          node(
            "p",
            "",
            "Speicherstatus noch unklar. Bitte erst den aktuellen Stand laden.",
          ),
        );
        const b = node("button", "secondary wide", uncertain.review ? "Verlauf geprüft · Eingabe freigeben" : "Verbindung erneut prüfen");
        b.type = "button";
        b.disabled = busy;
        b.onclick = () => act(async () => {
          if (!uncertain.review) return load(true);
          if (await c.confirm("Aktuellen Verlauf geprüft?", "Die vorherige Aktion wird nicht erneut gesendet. Bitte nur eine tatsächlich noch fehlende Partie neu erfassen.")) {
            uncertain = null;
            notice = "Aktuellen Stand prüfen; es wurde keine weitere Partie gesendet.";
            render();
          }
        });
        box.append(b);
        main.append(box);
      }
      const panel = node("div", "panel");
      if (st.closed) transfers(st, panel);
      else if (!canWrite || ended)
        panel.append(
          node(
            "p",
            "readonly",
            ended
              ? "Dieser Kartabend ist beendet."
              : "Nur freigeschaltete Mitglieder dieses Raums können Ergebnisse eintragen und abrechnen.",
          ),
        );
      if (!st.closed && canWrite && !ended) {
        panel.append(node("h2", "", "Ergebnis erfassen"));
        const team = ["Sau", "Kreuzspiel"].includes(input.game),
          people = node("div", "players");
        st.players.forEach((id, i) => {
          const selected = input.seat === i || (team && input.partner === i),
            b = button(
              "",
              () => {
                if (team) {
                  if (input.seat === i) {
                    input.seat = input.partner;
                    input.partner = null;
                  } else if (input.partner === i) input.partner = null;
                  else if (input.seat == null) input.seat = i;
                  else input.partner = i;
                } else {
                  input.seat = i;
                  input.partner = null;
                  input.jungfrauen = [];
                }
                render();
              },
              { selected },
            );
          b.setAttribute("aria-label", "Platz " + (i + 1) + " · " + name(id));
          b.append(
            face(id),
            node("small", "", String(i + 1)),
            node("span", "name", name(id)),
          );
          people.append(b);
        });
        panel.append(field("Wer spielt?", people));
        const games = node("div", "choices games");
        for (const game of GAMES.filter((game) => st.config[game].enabled))
          games.append(
            button(game, () => selectGame(game), {
              icon: ICONS[game],
              selected: input.game === game,
            }),
          );
        panel.append(field("Spiel", games));
        if (rules.spikesAllowed(input.game, input.light)) {
          const spikes = node("div", "choices spikes");
          ["A", "B", "C", "D"].forEach((letter, i) => {
            const family =
                input.game === "King"
                  ? "king"
                  : input.game === "Wenz"
                    ? "unter"
                    : "ober",
              suit = ["eichel", "gras", "herz", "schellen"][i];
            const b = button(
              "",
              () => {
                input.spikes = input.spikes.includes(letter)
                  ? input.spikes.filter((x) => x !== letter)
                  : [...input.spikes, letter];
                render();
              },
              {
                selected: input.spikes.includes(letter),
                icon: "cards/" + family + "-" + suit + ".png",
                cls: "choice spike-card",
              },
            );
            b.setAttribute(
              "aria-label",
              ["Eichel", "Gras", "Herz", "Schellen"][i] + " " + family,
            );
            spikes.append(b);
          });
          panel.append(field("Spitzen", spikes));
        }
        if (rules.resultAllowed(input.game) && !input.tout && !input.light)
          panel.append(
            field(
              "Spielergebnis",
              choices(
                [
                  ["normal", "Schneider frei"],
                  ...(st.config.Schneider.enabled ? [["schneider", "Schneider"]] : []),
                  ...(st.config.Schneider.enabled && st.config.Durch.enabled ? [["durch", "Durch"]] : []),
                ],
                "result",
              ),
            ),
          );
        const tout =
            st.config.Tout.enabled &&
            (input.game !== "Bettel" || st.config["Bettel-Tout"].enabled) &&
            ["King", "Wenz", "Geier", "Solo", "Bagga", "Bettel"].includes(
              input.game,
            ),
          light =
            st.config.Light.enabled &&
            ["King", "Wenz", "Geier", "Solo"].includes(input.game);
        if (tout || light) {
          const modes = node("div", "choices");
          for (const mode of [
            "Nein",
            ...(tout ? ["Tout"] : []),
            ...(light ? ["Light"] : []),
          ])
            modes.append(
              button(
                mode,
                () => {
                  input.tout = mode === "Tout";
                  input.light = mode === "Light";
                  render();
                },
                {
                  selected:
                    mode === "Tout"
                      ? input.tout
                      : mode === "Light"
                        ? input.light
                        : !input.tout && !input.light,
                },
              ),
            );
          panel.append(
            field(
              tout && light ? "Tout & Light" : tout ? "Tout" : "Light",
              modes,
            ),
          );
        }
        panel.append(
          field(
            "Ausgang",
            choices(
              [
                [true, "Gewonnen"],
                [false, "Verloren"],
              ],
              "won",
            ),
          ),
        );
        if (input.game === "Ramsch" && st.config.Jungfrau.enabled) {
          const group = node("div", "players");
          st.players.forEach((id, i) => {
            const b = button(
              "",
              () => {
                input.jungfrauen = input.jungfrauen.includes(i)
                  ? input.jungfrauen.filter((x) => x !== i)
                  : [...input.jungfrauen, i];
                render();
              },
              {
                selected: input.jungfrauen.includes(i),
                disabled: input.won || input.seat === i,
                cls: "choice jungfrau-choice",
              },
            );
            b.setAttribute("aria-label", "Jungfrau · " + name(id));
            b.append(face(id), node("span", "name", name(id)));
            group.append(b);
          });
          panel.append(field("Jungfrau · nur bei Ramsch", group));
        }
        panel.append(
          field(
            "Ansage",
            choices(
              [
                [1, "Ohne"],
                [2, "Kontra"],
                [4, "Re"],
                [8, "Sub"],
              ],
              "announcement",
            ),
          ),
        );
        if (input.game === "Ramsch")
          panel.append(groupCounts("knockers", "Klopfer"));
        if (st.config.Legen.enabled) panel.append(groupCounts("laid", "Leger"));
        const value = node("section", "value");
        let preview = null;
        try {
          preview = rules.calculate(st.config, input);
          rules.settlement(preview.quarters, input);
          value.append(
            node("span", "", "Spielwert"),
            node("strong", "net", qEuro(preview.quarters)),
          );
        } catch (error) {
          preview = null;
          value.append(node("p", "", error.message));
        }
        panel.append(value);
        const actions = node("div", "actions");
        actions.append(
          button(
            "Partie eintragen",
            async () => {
              if (
                input.tout &&
                !(await confirmStable(
                  "Tout eintragen?",
                  "Das ausgewählte Tout wird mit dem angezeigten Spielwert erfasst.",
                ))
              )
                return;
              await mutate("add", { input: structuredClone(input) });
            },
            { disabled: !preview, selected: null, cls: "primary" },
          ),
        );
        actions.append(
          button(
            "Abrechnung",
            async () => {
              if (
                await confirmStable(
                  "Abrechnung erstellen?",
                  "Die aktuellen Salden werden abgeschlossen und Ausgleichszahlungen berechnet. Es wird kein Geld überwiesen.",
                )
              )
                await mutate("finish");
            },
            { disabled: !st.rounds.length, selected: null, cls: "secondary" },
          ),
        );
        panel.append(actions);
      }
      if (canWrite && !ended) {
        const actions = node("div", "actions");
        actions.append(
          button(
            "Letzte Partie zurücknehmen",
            async () => {
              if (
                await confirmStable(
                  "Letzte Partie zurücknehmen?",
                  st.closed
                    ? "Die letzte Partie wird entfernt und die letzte Abrechnung wieder geöffnet."
                    : "Der letzte Eintrag wird aus dem aktuellen Spielstand zurückgenommen.",
                )
              )
                await mutate("undo");
            },
            { disabled: !st.rounds.length, selected: null, cls: "secondary" },
          ),
        );
        if (st.closed)
          actions.append(
            button("Neue Abrechnung", () => mutate("new"), {
              selected: null,
              cls: "primary",
            }),
          );
        if (!st.rounds.length || st.closed)
          actions.append(
            button("Einstellungen", openSettings, {
              selected: null,
              cls: "secondary",
            }),
          );
        panel.append(actions);
      }
      main.append(panel);
      const recent = node("div", "panel");
      recent.append(node("h2", "", "Aktuelle Spiele"));
      if (st.rounds.length)
        history(st, recent, { open: true, includeSettlement: false });
      else recent.append(node("p", "muted", "Noch kein Spiel erfasst."));
      main.append(recent);
      renderRoomPanels();
      decorate();
    }
    function openSettings() {
      const st = current();
      if (!canWrite || ended || !st || (st.rounds.length && !st.closed)) return;
      settingsDraft = structuredClone(rules.normalizeConfig(model.draft.config));
      settingsRevision = revision;
      settingsSeries = st.id;
      settingsPlayers = [...model.draft.players];
      settings.replaceChildren();
      const form = node("form");
      const heading = node("div", "dialog-head");
      heading.append(node("h2", "", "Schafkopf (€) · Einstellungen"));
      const close = node("button", "secondary", "Zurück");
      close.type = "button";
      close.onclick = () => settings.close();
      heading.append(close);
      form.append(
        heading,
        node(
          "p",
          "muted",
          st.closed
            ? "Gilt für die nächste Abrechnung."
            : "Nach dem ersten Eintrag bleiben Einstellungen und Spieler bis zur Schlussrechnung fest.",
        ),
      );
      const roster = node("div", "players");
      for (const p of c.people().filter((p) => !p.deleted)) {
        const b = node("button", "choice");
        b.type = "button";
        b.setAttribute("aria-pressed", String(settingsPlayers.includes(p.id)));
        b.append(face(p.id), node("span", "", name(p.id)));
        b.onclick = () => {
          settingsPlayers = settingsPlayers.includes(p.id)
            ? settingsPlayers.filter((x) => x !== p.id)
            : [...settingsPlayers, p.id];
          b.setAttribute(
            "aria-pressed",
            String(settingsPlayers.includes(p.id)),
          );
        };
        roster.append(b);
      }
      form.append(
        field("Vier Spieler in Platzreihenfolge auswählen", roster),
        node(
          "p",
          "muted",
          "Die Reihenfolge der Auswahl bestimmt Platz 1 bis 4. Kreuzspiel: 1 + 3 gegen 2 + 4.",
        ),
      );
      const scroller = node("div", "table-scroll"),
        t = node("table");
      const h = node("thead"),
        head = node("tr");
      for (const text of ["Aktiv", "Spiel / Option", "Betrag (€)", ""])
        head.append(node("th", "", text));
      h.append(head);
      t.append(h);
      const body = node("tbody");
      for (const game of [
        ...GAMES.flatMap(game => game === "Bettel" ? [game, "Bettel-Tout"] : [game]),
        "Tout",
        "Light",
        "Jungfrau",
        "Legen",
        "Schneider",
        "Durch",
      ]) {
        const cfg = settingsDraft[game],
          tr = node("tr", cfg.enabled ? "" : "disabled-row");
        tr.dataset.option = game;
        const toggle = node("input");
        toggle.type = "checkbox";
        toggle.checked = cfg.enabled;
        toggle.setAttribute("aria-label", game + " freigeben");
        toggle.onchange = () => {
          cfg.enabled = toggle.checked;
          tr.classList.toggle("disabled-row", !cfg.enabled);
          if (cfg.enabled && ["Ramsch", "Kreuzspiel"].includes(game)) {
            const other = game === "Ramsch" ? "Kreuzspiel" : "Ramsch";
            settingsDraft[other].enabled = false;
            const row = body.querySelector('[data-option="' + other + '"]');
            if (row) {
              row.querySelector("input[type=checkbox]").checked = false;
              row.classList.add("disabled-row");
            }
          }
        };
        const a = node("td");
        a.append(toggle);
        const label = node("th");
        label.scope = "row";
        const title = node("span", "settings-name");
        if (ICONS[game] || game === "Bettel-Tout") {
          const im = node("img");
          im.src = ICONS[game] || ICONS.Bettel;
          im.alt = "";
          title.append(im);
        }
        title.append(document.createTextNode(game));
        label.append(title);
        if (game === "Jungfrau")
          label.append(node("small", "settings-note", "Nur bei Ramsch"));
        if (game === "Bettel-Tout")
          label.append(node("small", "settings-note", "Nur bei Bettel mit aktiviertem Tout"));
        const price = node("td");
        if (cfg.cents !== null) {
          const input = node("input");
          input.type = "text";
          input.inputMode = "decimal";
          input.value = new Intl.NumberFormat("de-DE", {minimumFractionDigits:2, maximumFractionDigits:4, useGrouping:false}).format(cfg.cents / 100);
          input.setAttribute("aria-label", game + " Betrag in Euro");
          input.dataset.price = game;
          price.append(input);
        } else
          price.textContent =
            game === "Tout"
              ? "×2 / Bettel separat"
              : game === "Legen"
                ? "×2 je Leger"
                : "×2";
        const more = node("td"),
          info = node("button", "info", "i");
        info.type = "button";
        info.setAttribute("aria-label", "Information zu " + game);
        info.onclick = () => c.notice("Spielregel", INFO[game]);
        more.append(info);
        tr.append(a, label, price, more);
        body.append(tr);
      }
      t.append(body);
      scroller.append(t);
      form.append(scroller);
      const issue = node("p");
      issue.setAttribute("role", "alert");
      form.append(issue);
      const save = node("button", "primary wide", "Einstellungen speichern");
      save.type = "submit";
      form.append(save);
      form.onsubmit = async (event) => {
        event.preventDefault();
        save.disabled = true;
        try {
          if (revision !== settingsRevision || current()?.id !== settingsSeries)
            throw Error("Einstellungen wurden zwischenzeitlich geändert. Bitte schließen und erneut öffnen.");
          if (settingsPlayers.length !== 4)
            throw Error("Genau vier Spieler auswählen.");
          for (const field of form.querySelectorAll("[data-price]"))
            settingsDraft[field.dataset.price].cents = rules.parseCents(
              field.value, field.dataset.price === "Bettel-Tout",
            );
          await mutate("configure", {
            config: settingsDraft,
            players: settingsPlayers,
          });
          settings.close();
        } catch (error) {
          issue.textContent = error.message;
        } finally {
          save.disabled = false;
        }
      };
      settings.append(form);
      settings.showModal();
    }
    function renderRoomPanels() {
      if (!model) return;
      const data = stats(model);
      const ranks = c.ranks(),
        archive = c.history();
      for (const [container, id] of [
        [ranks, "hhEuroRoomRanks"],
        [archive, "hhEuroRoomHistory"],
      ]) {
        let p = container.querySelector("#" + id);
        if (!p) {
          p = node("section", "panel");
          p.id = id;
          container.append(p);
        }
        p.replaceChildren();
        p.append(node("h2", "", "Schafkopf (€) · Nur dieser Raum"));
        if (id === "hhEuroRoomRanks") {
          p.append(
            node(
              "p",
              "small muted",
              data.hands +
                " Spiele · " +
                data.series +
                " Schlussabrechnungen. Diese Werte zählen nicht in Profil- oder Gesamtranglisten.",
            ),
          );
          p.append(
            table(
              [
                "Spieler",
                "Spiele",
                "Siege",
                "Quote",
                "Erhalten",
                "Gezahlt",
                "Saldo",
                "Tout",
              ],
              data.people.map((p) => [
                label(p.id),
                p.hands,
                p.wins,
                Math.round((p.wins / p.hands) * 100) + " %",
                qEuro(p.received),
                qEuro(p.paid),
                qEuro(p.net),
                p.tout,
              ]),
            ),
          );
          p.append(
            node("h3", "", "Spielarten"),
            table(
              ["Spiel", "Anzahl", "Spielwerte"],
              data.games.map((g) => [g.game, g.hands, qEuro(g.volume)]),
            ),
          );
        } else {
          for (const s of [...model.history].reverse()) history(s, p);
          if (!model.history.length)
            p.append(node("p", "small muted", "Noch keine Schlussabrechnung."));
          const corrections = (model.events || []).filter(
            (e) => e.action === "undo",
          );
          if (corrections.length) {
            const d = node("details");
            d.append(
              node("summary", "", "Korrekturen · " + corrections.length),
            );
            for (const e of corrections)
              d.append(
                node(
                  "p",
                  "small muted",
                  new Date(e.at).toLocaleString("de-DE") +
                    " · " +
                    (e.actor_name || "Nutzer") +
                    " · Letzte Partie zurückgenommen",
                ),
              );
            p.append(d);
          }
        }
      }
    }
    function decorate() {
      refreshEuroPlayerAction();
      document.body.classList.toggle("hh-euro-selected", !!target && !!model?.active && !c.tournament());
      const inPlay = c.view() === "play",
        visible = !!target && !!model?.active && inPlay && !c.tournament();
      host.classList.toggle("hide", !visible);
      document.body.classList.toggle("hh-euro-game", visible);
      const picker = document.querySelector(".game-switch");
      const locked = !!current()?.rounds.length && !current().closed;
      // Preserve the selected Euro mode while a settlement is running.
      // Only authorized users see its button; other modes remain locked.
      picker?.classList.toggle("hh-euro-picker-locked", visible && locked && c.canSelect());
      if (visible) {
        c.modeButton().hidden = !c.canSelect();
        c.modeButton().disabled = !canWrite || busy;
        document.body.classList.remove("hh-team-dock");
        c.modeButton().classList.add("active");
        c.modeButton().setAttribute("aria-pressed", "true");
        for (const b of document.querySelectorAll(
          "#gameSegments button[data-game]:not(#hhEuroDummy)",
        )) {
          b.classList.remove("active");
          b.setAttribute("aria-pressed", "false");
        }
        if (picker) picker.hidden = locked && !c.canSelect();
      }
    }
    function accept(response) {
      const oldActive = !!model?.active;
      const previousWrite = canWrite,
        previousEnded = ended;
      const wasUncertain = !!uncertain;
      if (!response || typeof response !== "object")
        throw Error("Euro-Spielstand konnte nicht gelesen werden.");
      // A late pre-write read must not undo the newer mutation response.
      if (Number.isSafeInteger(response.revision) && response.revision < revision) return;
      canWrite = response.can_write === true;
      ended = response.ended === true;
      const changed = previousWrite !== canWrite || previousEnded !== ended;
      if (Array.isArray(response.applied_requests))
        appliedRequests = new Set(response.applied_requests);
      if (!response.unchanged) {
        model = response.data;
        revision = response.revision || 0;
      }
      if (settings.open && (!canWrite || ended || current()?.id !== settingsSeries || (current()?.rounds.length && !current().closed)))
        settings.close();
      if (uncertain) {
        const applied = response.applied_requests || [];
        if (
          applied.includes(uncertain.id) ||
          response.revision === uncertain.expected
        )
          uncertain = null;
      }
      if (!response.unchanged || changed || wasUncertain) render();
      else decorate();
      if (oldActive !== !!model?.active) c.repaint?.();
    }
    async function request(action, body = {}, requestId = null) {
      const { data, error } = await c
        .client()
        .rpc("hh_euro_room", {
          p_action: action,
          p_room: target,
          p_revision: revision,
          p_request: requestId,
          p_body: body,
        });
      if (error) throw error;
      return data;
    }
    async function load(full = false) {
      if (!target || loading) return;
      loading = true;
      lastRead = Date.now();
      const room = target,
        stamp = sequence;
      try {
        const { data, error } = await c
          .client()
          .rpc("hh_euro_room", {
            p_action: "get",
            p_room: room,
            p_revision: full ? null : revision,
          });
        if (error) throw error;
        if (target === room && sequence === stamp) {
          if (Number.isSafeInteger(data?.revision) && data.revision < revision) return;
          failures = 0; backoffUntil = 0;
          accept(data);
          if (
            uncertain &&
            data.revision !== uncertain.expected &&
            !data.applied_requests?.includes(uncertain.id)
          ) {
            notice =
              "Aktuellen Verlauf prüfen: Der letzte Speicherversuch konnte nicht eindeutig zugeordnet werden.";
            uncertain.review = true;
            render();
          }
        }
      } catch (error) {
        if (target === room && sequence === stamp) backoffUntil = Date.now() + Math.min(30000, 3000 * 2 ** failures++);
        throw error;
      } finally {
        if (target === room && sequence === stamp) loading = false;
      }
    }
    // A confirmation applies to the displayed revision, never to a newer hand
    // received from the other writer while the Yes/No dialog was open.
    async function confirmStable(title, message) {
      const room = target, version = revision, series = current()?.id;
      if (!await c.confirm(title, message)) return false;
      if (room !== target || version !== revision || series !== current()?.id)
        throw Error("Der Spielstand wurde geändert. Bitte erneut prüfen und bestätigen.");
      return true;
    }
    async function mutate(action, body = {}) {
      if (busy || uncertain)
        throw Error("Bitte die Synchronisierung abwarten.");
      if (!canWrite && action !== "deactivate")
        throw Error("Nur Kolsbernd und Yannik dürfen hier eintragen.");
      if (ended || !target || navigator.onLine === false)
        throw Error("Bitte den aktiven Raum mit Internetverbindung öffnen.");
      busy = true;
      const room = target,
        stamp = sequence,
        id = crypto.randomUUID(),
        expected = revision;
      const payload = {
        ...body,
        ...(current() ? { series_id: current().id } : {}),
      };
      render();
      try {
        const response = await request(action, payload, id);
        if (room !== target || stamp !== sequence) return;
        notice =
          action === "finish"
            ? "Schlussrechnung erstellt."
            : action === "undo"
              ? "Letzte Partie zurückgenommen."
              : "";
        accept(response);
        if (["configure", "new"].includes(action)) input = defaultInput();
        else if(action === "add") input = {...defaultInput(), game: input.game};
        if (action === "finish")
          window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (error) {
        if (room === target && stamp === sequence) {
          if (error.code === "40001") {
            await load(true);
            notice = "Spielstand wurde geändert. Bitte die Eingabe prüfen.";
          } else {
            uncertain = { id, expected };
            try {
              await load(true);
            } catch {}
            if (!uncertain && appliedRequests.has(id)) {
              notice = "Speicherung bestätigt.";
              return;
            }
            throw error;
          }
        }
      } finally {
        busy = false;
        if (target === room && sequence === stamp) render();
      }
    }
    async function act(action) {
      try {
        await action();
      } catch (error) {
        notice = error.message || String(error);
        render();
        c.fail(error);
      }
    }
    async function open() {
      if (!c.room() || !c.user() || c.tournament()) return;
      await attach(c.room());
      await load(true);
      if (!canWrite && !model?.active)
        throw Error(
          "Für dieses Konto ist Schafkopf (€) nicht freigeschaltet.",
        );
      if (!model?.active) await mutate("activate");
      c.showPlay();
      decorate();
    }
    async function deactivate() {
      if (current()?.rounds.length && !current().closed)
        throw Error("Bitte zuerst abrechnen.");
      if (model?.active) await mutate("deactivate");
      decorate();
    }
    function clear() {
      sequence++;
      appliedRequests.clear();
      c.modeButton().disabled = false;
      c.modeButton().hidden = !c.canSelect();
      target = null;
      model = null;
      revision = 0;
      canWrite = false;
      ended = false;
      input = defaultInput();
      uncertain = null;
      busy = false;
      loading = false;
      lastRead = 0; failures = 0; backoffUntil = 0;
      clearInterval(timer);
      timer = null;
      if (settings.open) settings.close();
      if (playerStats.open) playerStats.close();
      host.classList.add("hide");
      document.querySelector(".game-switch")?.classList.remove("hh-euro-picker-locked");
      main.replaceChildren();
      document.body.classList.remove("hh-euro-game", "hh-euro-selected");
      for (const id of ["hhEuroRoomRanks", "hhEuroRoomHistory"])
        document.getElementById(id)?.remove();
    }
    async function attach(id) {
      if (target === id) return;
      clear();
      target = id;
      const stamp = sequence;
      await load(true);
      if (target === id && sequence === stamp)
        timer = setInterval(() => {
          const now = Date.now();
          if (!document.hidden && !busy && navigator.onLine !== false && ['play','ranks','history'].includes(c.view()) && now >= backoffUntil && now - lastRead >= (model?.active ? 3000 : 6000))
            load().catch((error) => {
              notice = "Euro-Spielstand ist gerade nicht erreichbar.";
              render();
              c.fail(error);
            });
        }, 3000);
    }
    function sync() {
      const room = c.room();
      if (!room || !c.user() || c.tournament()) {
        if (target) clear();
        return;
      }
      if (room !== target) {
        attach(room).catch(c.fail);
        return;
      }
      host.dataset.theme = document.documentElement.dataset.theme || "light";
      decorate();
    }
    async function refreshDirectory() {
      if (!c.user()) {
        directory.clear();
        return;
      }
      const { data, error } = await c
        .client()
        .rpc("hh_euro_room", { p_action: "list" });
      if (error) throw error;
      directory = new Map(
        (Array.isArray(data) ? data : []).map((r) => [r.room_id, r]),
      );
    }
    function summary(room) {
      return directory.get(room.id)?.active
        ? {
            type: "Schafkopf (€)",
            score: "Auswertung nur im Raum",
            active: directory.get(room.id).running === true,
          }
        : null;
    }
    async function appendArchive(container, room) {
      const id = room.id;
      container.dataset.euroRoom = id;
      const { data, error } = await c
        .client()
        .rpc("hh_euro_room", { p_action: "get", p_room: id });
      if (error) throw error;
      if (
        !data?.data ||
        !container.isConnected ||
        container.dataset.euroRoom !== id
      )
        return;
      const p = node("section", "panel");
      p.append(node("h2", "", "Schafkopf (€) · Raumabrechnungen"));
      const previousLookup = lookupPeople;
      lookupPeople = room.payload?.people || [];
      const records = data.data.history || [];
      for (const s of [...records].reverse()) history(s, p);
      if (
        data.data.current &&
        !data.data.current.closed &&
        data.data.current.rounds.length
      )
        history(data.data.current, p);
      container.append(p);
      lookupPeople = previousLookup;
    }
    return {
      open,
      refresh: () => load(true),
      clear,
      sync,
      render,
      refreshDirectory,
      summary,
      appendArchive,
      deactivate,
      active: () => !!model?.active,
      running: () =>
        !!model?.active && !!current()?.rounds.length && !current().closed,
      pending: () => busy || !!uncertain,
      canSwitch: () =>
        !busy &&
        !uncertain &&
        (!model?.active || !current()?.rounds.length || current().closed),
      debug: () => ({ target, revision, canWrite, active: !!model?.active }),
    };
  }
  window.HHEuroRoom = { create, statistics: stats, formatQuarters: qEuro };
})();
