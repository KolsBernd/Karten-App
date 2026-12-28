/* Gemeinsame Schafkopf-Erfassung; der Server berechnet verbindlich alle Punkte. */
(() => {
  "use strict";
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  let selected = 0,
    partner = 1,
    sauWinners = [],
    variant = "Solo",
    won = true,
    bonus = "normal",
    context = "",
    latest = null,
    suit = null;
  const icons = {
    King: "cards/king.svg",
    Solo: "cards/eichel.svg",
    Wenz: "cards/wenz.svg",
    Geier: "cards/ober.svg",
    Sau: "cards/sau.svg",
    Kreuzspiel: "cards/kreuzspiel.svg",
    Bettel: "cards/wenz.svg",
  };
  function playerName(p) {
    return (
      window.HHTableNames?.name(
        p,
        Math.max(12, Math.floor((Math.min(innerWidth, 700) - 100) / 28)),
      ) ||
      p.full_name ||
      p.name ||
      p.username ||
      "Spieler"
    );
  }
  function face(p, seat) {
    const box = el("span", "tt-schaf-player");
    const im = el("span", "tt-schaf-avatar");
    if (
      /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(
        p.photo || p.avatar || "",
      )
    ) {
      const img = el("img");
      img.src = p.photo || p.avatar;
      img.alt = "";
      im.append(img);
    } else im.textContent = playerName(p).slice(0, 1).toUpperCase();
    im.append(el("small", "tt-schaf-seat", String(seat + 1)));
    box.title = p.full_name || p.name || p.username || "Spieler";
    box.append(im, el("span", "tt-schaf-name", playerName(p)));
    return box;
  }
  function choice(text, pressed, click, icon) {
    const b = el("button", "ghost");
    b.type = "button";
    b.setAttribute("aria-pressed", String(pressed));
    if (icon) {
      const img = el("img", "tt-schaf-icon");
      img.src = icon;
      img.alt = "";
      b.append(img);
    }
    b.append(document.createTextNode(text));
    b.onclick = click;
    return b;
  }
  function awards(seat, type, victory, result, partner) {
    const out = [0, 0, 0, 0];
    if (type === "Bettel") {
      if (!victory || !["normal", "schneider", "durch"].includes(result))
        throw Error("Bettel: Schneider frei, Schneider oder Durch wählen.");
      out[seat] = { normal: 1, schneider: 2, durch: 3 }[result];
    } else if (["Kreuzspiel", "Sau"].includes(type)) {
      const team = [seat, partner];
      if (
        !Number.isInteger(partner) ||
        partner < 0 ||
        partner > 3 ||
        seat === partner
      )
        throw Error("Bitte genau zwei Gewinner auswählen.");
      if (type === "Kreuzspiel" && (seat + 2) % 4 !== partner)
        throw Error("Bei Kreuzspiel bitte Platz 1 + 3 oder 2 + 4 markieren.");
      for (let i = 0; i < 4; i++)
        if (team.includes(i))
          out[i] = { normal: 1, schneider: 2, durch: 3 }[result] || 1;
    } else {
      const points = result === "tout" ? 12 : 6;
      if (victory) out[seat] = points;
      else for (let i = 0; i < 4; i++) if (i !== seat) out[i] = points / 3;
    }
    return out;
  }
  function history(root, model) {
    root.replaceChildren();
    if (!model.schaf_games?.length) {
      root.append(el("p", "small muted", "Noch keine Partie erfasst."));
      return;
    }
    for (const [i, g] of [...model.schaf_games.entries()].reverse()) {
      const r = g.rounds?.[0] || g;
      const row = el("div", "tt-schaf-round");
      const copy = el("span");
      copy.append(
        el(
          "strong",
          "",
          "Partie " +
            (i + 1) +
            " · " +
            r.variant +
            (r.suit ? " · " + r.suit : "") +
            (r.bonus === "tout"
              ? " · Tout"
              : r.bonus === "schneider"
                ? " · Schneider"
                : r.bonus === "durch"
                  ? " · Durch"
                  : ""),
        ),
        el(
          "small",
          "muted",
          (["Sau", "Kreuzspiel"].includes(r.variant)
            ? [r.seat, r.partner]
                .map((n) => model.people[n]?.name || "Spieler")
                .join(" / ")
            : model.people[r.seat]?.name || "Spieler") +
            " · " +
            (r.won ? "Gewonnen" : "Verloren") +
            " · " +
            (r.actor_name || "Schreiber") +
            " · " +
            Math.max(0, Number(r.duration_seconds) || 0) +
            " Sek.",
        ),
      );
      const stand = el(
        "strong",
        "",
        (g.total_scores || r.scores || g.scores).join(" : "),
      );
      stand.append(
        el(
          "small",
          "muted",
          "Punkte: " + g.scores.map((n) => "+" + n).join(" / "),
        ),
      );
      row.append(copy, stand);
      root.append(row);
    }
  }
  function render(model, submit, options = {}) {
    if (
      latest?.table_id === model.table_id &&
      latest.schaf_games?.length !== model.schaf_games?.length
    )
      suit = null;
    latest = model;
    if (context !== model.table_id) {
      context = model.table_id;
      selected = 0;
      partner = 1;
      sauWinners = [];
      variant = "Solo";
      won = true;
      bonus = "normal";
      suit = null;
    }
    const allowed = model.allowed_games || [
      "King",
      "Solo",
      "Wenz",
      "Geier",
      "Sau",
      "Kreuzspiel",
      "Tout",
    ];
    const playable = allowed.filter((n) => n !== "Tout");
    if (!playable.includes(variant)) variant = playable[0];
    if (!["Sau", "Kreuzspiel", "Bettel"].includes(variant) && bonus !== "tout")
      bonus = "normal";
    if (!allowed.includes("Tout") && bonus === "tout") bonus = "normal";
    if (["Sau", "Kreuzspiel", "Bettel"].includes(variant) && bonus === "tout")
      bonus = "normal";
    document.body.classList.add("hh-schafkopf-table");
    let root = document.getElementById("hhTournamentSchafView");
    if (!root) {
      root = el("section");
      root.id = "hhTournamentSchafView";
      const anchor = options.dock || document.getElementById("play");
      if (options.dock) options.dock.after(root);
      else if (anchor) anchor.before(root);
      else document.querySelector("main").append(root);
    }
    let dock = document.querySelector(".tt-schaf-dock");
    if (!dock) {
      dock = el("div", "tt-schaf-dock");
      (options.dock || document.querySelector(".score-dock")).append(dock);
    }
    dock.replaceChildren();
    const heading = el("div", "tt-schaf-heading");
    if (!options.dock) {
      const logo = el("img");
      const custom =
        typeof model.tournament_logo === "string" &&
        model.tournament_logo.length <= 60000 &&
        /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(model.tournament_logo);
      logo.src = custom ? model.tournament_logo : "kartabend-logo.svg";
      logo.alt = custom ? "Turnierlogo" : "Kartabend";
      heading.append(logo);
    }
    heading.append(el("strong", "", model.title));
    const elapsed = el("small", "muted");
    elapsed.id = "ttSchafElapsed";
    elapsed.title = "Zeit seit Tischstart";
    heading.append(elapsed);
    dock.append(heading);
    tick();
    const meta = el("div", "tt-dock-meta");
    meta.append(
      el(
        "span",
        "",
        "Tischstart · " +
          new Date(model.started_at || model.created_at).toLocaleString(
            "de-DE",
            {
              day: "2-digit",
              month: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            },
          ),
      ),
      el(
        "span",
        "",
        "Partie " +
          Math.min((model.schaf_games?.length || 0) + 1, model.target) +
          " / " +
          model.target,
      ),
    );
    const players = el("div", "tt-schaf-dock-players");
    model.people.forEach((p, i) => {
      const b = face(p, i);
      if (options.room && window.HHDealer?.validId(p.id)) {
        const avatar = b.querySelector(".tt-schaf-avatar");
        const trigger = el("button", "hh-dealer-profile-trigger");
        trigger.type = "button";
        trigger.dataset.dealerPlayer = window.HHDealer.canonicalId(p.id);
        trigger.setAttribute(
          "aria-label",
          "Statistik von " + playerName(p) + " anzeigen",
        );
        avatar.replaceWith(trigger);
        trigger.append(avatar);
      }
      b.append(el("strong", "", String(model.schaf_scores[i])));
      players.append(b);
    });
    dock.append(players, meta);
    root.replaceChildren();
    const scoring = el("section", "panel tt-schaf-scoring");
    scoring.append(el("h2", "", "Ergebnis erfassen"));
    if (model.done) {
      scoring.append(
        el(
          "p",
          "tt-running",
          options.room
            ? model.target > 1
              ? "Alle Partien dieser Serie sind abgeschlossen."
              : "Partie erfasst."
            : "Alle Partien dieser Runde sind abgeschlossen.",
        ),
      );
    } else {
      scoring.append(
        el(
          "h3",
          "",
          ["Sau", "Kreuzspiel"].includes(variant)
            ? "Welche zwei Spieler erhalten die Punkte?"
            : "Wer spielt?",
        ),
        el(
          "p",
          "small muted",
          ["Sau", "Kreuzspiel"].includes(variant)
            ? "Bitte genau zwei Gewinner markieren."
            : "Bei Solo, King, Wenz und Geier den Alleinspieler auswählen.",
        ),
      );
      const choices = el("div", "tt-schaf-choices");
      model.people.forEach((p, i) => {
        const b = choice(
          "",
          ["Sau", "Kreuzspiel"].includes(variant)
            ? sauWinners.includes(i)
            : selected === i,
          () => {
            if (["Sau", "Kreuzspiel"].includes(variant)) {
              if (sauWinners.includes(i))
                sauWinners = sauWinners.filter((n) => n !== i);
              else if (sauWinners.length < 2) sauWinners.push(i);
            } else {
              selected = i;
              if (partner === selected) partner = (selected + 1) % 4;
            }
            render(model, submit, options);
          },
        );
        b.replaceChildren(face(p, i));
        choices.append(b);
      });
      scoring.append(choices);
      scoring.append(el("h3", "", "Spielergebnis"));
      const games = el("div", "tt-schaf-games");
      for (const type of playable)
        games.append(
          choice(
            type,
            variant === type,
            () => {
              variant = type;
              bonus = "normal";
              if (["Sau", "Kreuzspiel"].includes(type)) sauWinners = [];
              render(model, submit, options);
            },
            icons[type],
          ),
        );
      scoring.append(games);
      const result = el("div", "tt-schaf-result");
      result.append(
        choice("Gewonnen", won, () => {
          won = true;
          render(model, submit, options);
        }),
        choice("Verloren", !won, () => {
          won = false;
          render(model, submit, options);
        }),
      );
      if (!["Sau", "Kreuzspiel", "Bettel"].includes(variant))
        scoring.append(el("h3", "", "Ausgang"), result);
      const bonuses = el("div", "tt-schaf-bonuses");
      if (["Sau", "Kreuzspiel", "Bettel"].includes(variant)) {
        scoring.append(el("h3", "", "Ausgang"));
        for (const [value, label] of [
          ["normal", "Schneider frei"],
          ["schneider", "Schneider"],
          ["durch", "Durch"],
        ])
          bonuses.append(
            choice(label, bonus === value, () => {
              bonus = value;
              render(model, submit, options);
            }),
          );
        scoring.append(bonuses);
      } else if (allowed.includes("Tout")) {
        scoring.append(el("h3", "", "Tout"));
        const tout = el("div", "tt-schaf-tout");
        tout.append(
          choice("Nein", bonus !== "tout", () => {
            bonus = "normal";
            render(model, submit, options);
          }),
          choice("Ja", bonus === "tout", () => {
            bonus = "tout";
            render(model, submit, options);
          }),
        );
        scoring.append(tout);
      }
      if (model.capture_colors) {
        scoring.append(el("h3", "", "Farbe"));
        const colors = el("div", "tt-schaf-colors");
        for (const name of ["Eichel", "Gras", "Herz", "Schellen"]) {
          const b = choice(name, suit === name, () => {
            suit = name;
            render(model, submit, options);
          });
          const img = el("img", "tt-suit-icon");
          img.src = "cards/" + name.toLowerCase() + ".svg";
          img.alt = "";
          b.prepend(img);
          colors.append(b);
        }
        scoring.append(colors);
      }
      const preview = el("p", "small muted");
      try {
        preview.textContent =
          "Punkte für Platz 1–4: " +
          awards(
            ["Sau", "Kreuzspiel"].includes(variant) ? sauWinners[0] : selected,
            variant,
            ["Sau", "Kreuzspiel", "Bettel"].includes(variant) ? true : won,
            bonus,
            ["Sau", "Kreuzspiel"].includes(variant) ? sauWinners[1] : partner,
          )
            .map((n) => "+" + n)
            .join(" · ");
      } catch (e) {
        preview.textContent = e.message;
      }
      scoring.append(preview);
      const save = choice("Punkte eintragen", false, async () => {
        save.disabled = true;
        try {
          if (bonus === "tout") {
            const text =
              (model.people[selected]?.full_name ||
                model.people[selected]?.name ||
                "Spieler") +
              " · " +
              model.title +
              " · " +
              variant +
              " Tout. " +
              (options.room
                ? "Das bestätigte Tout wird im Spielverlauf erfasst."
                : "Beim Speichern erhält der Turnierersteller eine Mitteilung.") +
              " Jetzt eintragen?";
            if (!(await confirmTout("Tout bestätigen?", text, options))) return;
          }
          await submit("round", {
            seat: ["Sau", "Kreuzspiel"].includes(variant)
              ? sauWinners[0]
              : selected,
            partner: ["Sau", "Kreuzspiel"].includes(variant)
              ? sauWinners[1]
              : partner,
            variant,
            won: ["Sau", "Kreuzspiel", "Bettel"].includes(variant) ? true : won,
            bonus,
            winner_selection: true,
            tout_confirmed: bonus === "tout",
            suit: model.capture_colors ? suit : null,
          });
        } finally {
          save.disabled =
            (model.capture_colors && !suit) ||
            (["Sau", "Kreuzspiel"].includes(variant) &&
              (sauWinners.length !== 2 ||
                (variant === "Kreuzspiel" &&
                  (sauWinners[0] + 2) % 4 !== sauWinners[1])));
        }
      });
      save.className = "primary hh-wide-button";
      save.disabled =
        (model.capture_colors && !suit) ||
        (["Sau", "Kreuzspiel"].includes(variant) &&
          (sauWinners.length !== 2 ||
            (variant === "Kreuzspiel" &&
              (sauWinners[0] + 2) % 4 !== sauWinners[1])));
      scoring.append(save);
    }
    const undo = choice("Letzte Partie zurücknehmen", false, async () => {
      if (
        await confirmTout(
          "Letzte Partie zurücknehmen?",
          "Die letzte Schafkopf-Partie und ihre Punkte werden zurückgenommen. Fortfahren?",
          options,
        )
      )
        await submit("undo", {});
    });
    undo.className = "ghost hh-wide-button";
    undo.disabled = !model.schaf_games?.length;
    scoring.append(undo);
    root.append(scoring);
    const rounds = el("section", "panel");
    rounds.append(el("h2", "", "Bisherige Partien"));
    const list = el("div");
    history(list, model);
    rounds.append(list);
    root.append(rounds);
  }
  async function confirmTout(title, text, options) {
    if (options.confirm) return options.confirm(title, text);
    if (window.HHDialogs) return window.HHDialogs.confirm(title, text);
    return new Promise((resolve) => {
      const d = el("dialog", "hh-confirm-dialog tt-tout-confirm");
      d.append(el("h2", "", title), el("p", "", text));
      const row = el("div", "row");
      const finish = (ok) => {
        d.close();
        d.remove();
        resolve(ok);
      };
      row.append(
        choice("Nein", false, () => finish(false)),
        choice("Ja", false, () => finish(true)),
      );
      d.append(row);
      d.oncancel = (e) => {
        e.preventDefault();
        finish(false);
      };
      document.body.append(d);
      d.showModal();
      row.firstChild.focus();
    });
  }
  function tick() {
    const n = document.getElementById("ttSchafElapsed");
    if (!n || !latest) return;
    const min = Math.max(
      0,
      Math.floor(
        (Date.now() - Date.parse(latest.started_at || latest.created_at)) /
          60000,
      ),
    );
    n.textContent =
      (min >= 60 ? Math.floor(min / 60) + " Std " : "") + (min % 60) + " Min";
  }
  window.HHSchafkopf = {
    render,
    history,
    awards,
    tick,
    clear() {
      document.body.classList.remove("hh-schafkopf-table");
      document.getElementById("hhTournamentSchafView")?.remove();
      document.querySelector(".tt-schaf-dock")?.remove();
      latest = null;
      context = "";
    },
  };
})();
