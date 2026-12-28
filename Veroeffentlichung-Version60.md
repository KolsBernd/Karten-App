# Version 60 · Geber in der Spielerstatistik
**Kartabend-Version 60 · Funktionsübersicht**

- Spielerbild im aktiven Spielstand antippen; in seiner Statistik „Als Geber auswählen“. Das frühere Dropdown ist entfernt. Der aktuelle Spieler ist weiter am dezenten roten Karten-Icon und Status erkennbar.
- Nur die aktive Runde bzw. Euro-Abrechnung, nur Spieler aus ihrem aktuellen Spielerkreis. Historische/sonstige Statistik und Euro-Leser liefern keine Geberaktion. Bei einer zwischenzeitlichen fremden Revision, einem Spielwechsel oder abgelaufenen Kontext muss die Statistik neu geöffnet werden.
- Wechsel ausschließlich nach tatsächlich bestätigter Speicherung, auch bei einem gespeicherten Nullergebnis; keine Verschiebung bei Abbruch, keine bei abgewiesenem Schreiben. Rücknahme und manuelle Korrektur.
- Bierkopf: jeweils Team 1 Spieler 1, Team 2 Spieler 1, Team 1 Spieler 2, Team 2 Spieler 2; Schleifer zusätzlich dritte Spieler; übrige aktive normale Räume in Spielerreihenfolge. Euro bleibt privat, keine Geldbeträge in globalen Statistiken.
- Synchronisierung: aktive bestätigte Revision und bestätigter Zustand werden vor Render gemeinsam übernommen (insbesondere Fremdaktualisierung). Karten-Icon wird nicht aufgrund eines unbestätigten Entwurfs verschoben. V59 Aktualisierung, 5-Minuten-Wake-Lock und gleitende Auswahlmarker erhalten.
- Turnier-Erfassung und öffentliche QR-/TV-Geberanzeige bleiben unverändert.
- App 60.0, Offline-Cache v60-2, HTML/PDF-Handbuch konsistent. Die Datenschutzerklärung beschreibt bereits Gebermetadaten, keine neue Datenart oder Empfänger durch den anderen UI-Einstieg.
