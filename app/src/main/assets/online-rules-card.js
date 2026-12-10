"use strict";

(() => {
  // Describes SchachNova's actual online modes; it does not change move legality.
  // Sources for base rules: FIDE Handbook e012023; Lichess variant rules;
  // Fairy-Stockfish pinned engine and online-server/test/rules.test.js;
  // Tim Paulden's duckchess.com and online-server/TANDEM.md.
  const data = Object.freeze({
    standard: [
      "Schachmatt setzen", "Ziel ist, den gegnerischen König anzugreifen, ohne dass er sich noch legal retten kann. Ein König wird nicht geschlagen.",
      "Ziehen und schlagen", "Weiß beginnt. Türme ziehen gerade, Läufer diagonal und die Dame in beide Richtungen. Der Springer springt in L-Form. Der König zieht ein Feld. Bauern ziehen geradeaus und schlagen schräg.",
      "Sonderzüge", "Bei der Rochade dürfen König und beteiligter Turm noch nicht gezogen haben. Der König darf dabei weder im Schach stehen noch ein angegriffenes Feld überqueren. Ein Bauer kann am Zug nach einem gegnerischen Doppelschritt en passant schlagen. Auf der letzten Reihe wandelst du ihn um.",
      "Remis", "Patt, fehlendes Mattmaterial, dreifache Wiederholung oder 50 Züge je Seite ohne Bauernzug und ohne Schlag beenden den Online-Raum remis."
    ],
    chess960: [
      "Schachmatt setzen", "Es gelten die Schachregeln, aber die Anfangsstellung der Offiziere wird aus 960 Möglichkeiten gewählt.",
      "Startstellung", "Beide Seiten beginnen spiegelbildlich. Die Läufer stehen auf verschiedenen Feldfarben, der König zwischen beiden Türmen. Weiß beginnt und die Bauern stehen wie üblich.",
      "Rochade", "Nach der kurzen Rochade steht der König auf g und der Turm auf f; nach der langen auf c und d. Wege und Schachverbote gelten weiterhin. Im Online-Brett tippst du zur Rochade auf den beteiligten eigenen Turm."
    ],
    threecheck: [
      "Drei Schachgebote oder Matt", "Setze matt oder gib insgesamt drei Mal Schach. Das dritte Schach beendet die Partie sofort.",
      "Das Brett", "Die Figuren starten normal und bewegen sich wie im klassischen Schach. Du darfst deinen König nicht ins Schach ziehen oder dort stehen lassen.",
      "Schach zählen", "Ein Zug mit Doppelschach zählt nur einmal. Über dem Online-Brett steht, wie viele Schachgebote beiden Seiten zum Sieg noch fehlen."
    ],
    fivecheck: [
      "Fünf Schachgebote oder Matt", "Setze matt oder gib insgesamt fünf Mal Schach. Das fünfte Schach beendet die Partie sofort.",
      "Das Brett", "Die Figuren starten normal und bewegen sich wie im klassischen Schach. Du darfst deinen König nicht ins Schach ziehen oder dort stehen lassen.",
      "Schach zählen", "Ein Zug mit zwei gleichzeitig angreifenden Figuren zählt nur einmal. Über dem Brett steht, wie viele Schachgebote beiden Seiten zum Sieg noch fehlen."
    ],
    kingofthehill: [
      "Das Zentrum erreichen", "Du gewinnst sofort, wenn dein König legal auf d4, e4, d5 oder e5 zieht. Schachmatt ist ebenfalls ein Sieg.",
      "So zieht der König", "Der König darf wie gewohnt nur ein Feld pro Zug ziehen und kein angegriffenes Feld betreten. Nur auf die Mitte zu zeigen oder sie anzugreifen zählt nicht.",
      "Restliche Regeln", "Das Brett beginnt in der klassischen Stellung, und auch die übrigen Figuren und Sonderzüge bleiben unverändert."
    ],
    atomic: [
      "König sprengen oder mattsetzen", "Ein Schlag entfernt die geschlagene Figur, die schlagende Figur und benachbarte Nichtbauern.",
      "Explosionsradius", "Die Explosion erfasst auch diagonale Nachbarn. Bauern auf benachbarten Feldern bleiben stehen. Ist ein Bauer die schlagende oder geschlagene Figur, verschwindet er dennoch.",
      "Eigener König", "Ein Schlag, der den eigenen König sprengen würde, ist verboten. Der König kann deshalb nie selbst schlagen. Benachbarte Könige sind möglich, weil keiner den anderen schlagen darf."
    ],
    crazyhouse: [
      "Schachmatt setzen", "Geschlagene gegnerische Figuren wechseln die Farbe und landen in deinem eigenen Vorrat.",
      "Eine Figur einsetzen", "Wähle statt eines normalen Zuges eine Figur aus deinem Vorrat und setze sie auf ein freies Feld. Damit ist dein Zug beendet. Bauern dürfen nicht auf der ersten oder letzten Reihe eingesetzt werden.",
      "Schach und Umwandlung", "Ein Einsetzzug kann Schach geben, mattsetzen oder ein Schach abwehren. Er darf den eigenen König nicht im Schach lassen. Eine geschlagene Umwandlungsfigur kommt als Bauer in den Vorrat."
    ],
    horde: [
      "Zwei verschiedene Ziele", "Weiß gewinnt durch Schachmatt. Schwarz gewinnt, sobald alle weißen Bauern und alle aus ihnen entstandenen Figuren geschlagen sind.",
      "Startstellung", "Weiß startet mit 36 Bauern und ohne König. Schwarz hat die üblichen Schachfiguren. Weil Weiß keinen König hat, kann es nicht ins Schach gesetzt werden.",
      "Bauernregeln", "Weiße Bauern dürfen von der ersten und zweiten Reihe zwei Felder ziehen, wenn der Weg frei ist. Ein Doppelschritt von der ersten Reihe kann nicht en passant geschlagen werden. Auf der letzten Reihe ist Umwandlung möglich."
    ],
    racingkings: [
      "Mit dem König ins Ziel", "Bringe als Erste oder Erster deinen König auf die achte Reihe.",
      "Kein Schach", "Die Figuren beginnen in einer besonderen Stellung ohne Bauern. Es ist verboten, den eigenen König einem Angriff auszusetzen oder dem gegnerischen König Schach zu geben.",
      "Ausgleichszug", "Erreicht Weiß die achte Reihe zuerst, hat Schwarz noch einen Zug, um ebenfalls anzukommen. Schafft Schwarz das, ist die Partie remis. Erreicht Schwarz das Ziel zuerst, gewinnt Schwarz."
    ],
    antichess: [
      "Eigene Figuren loswerden", "Du gewinnst, wenn du keine eigenen Figuren mehr hast oder am Zug keinen legalen Zug mehr machen kannst.",
      "Schlagzwang", "Wenn irgendwo auf dem Brett eine deiner Figuren schlagen kann, musst du einen Schlagzug wählen. Gibt es mehrere, darfst du dich für einen davon entscheiden.",
      "Kein Schach", "Der König ist eine gewöhnliche Figur und kann geschlagen werden. Es gibt keine Rochade und kein Schachmatt. Ein Bauer darf bei der Umwandlung auch zum König werden."
    ],
    hoppelpoppel: [
      "Schachmatt setzen", "Die Startstellung bleibt wie im klassischen Schach. Nur Läufer und Springer tauschen ihre Schlagweise.",
      "Läufer", "Auf freie Felder zieht der Läufer weiterhin diagonal. Er schlägt jedoch im L wie ein Springer und darf dabei über Figuren springen.",
      "Springer", "Auf freie Felder springt er wie gewohnt im L. Zum Schlagen zieht er wie ein Läufer diagonal; der Weg muss frei sein. Schachgebote entstehen nach den Schlagregeln, nicht nach der Bewegung auf freie Felder."
    ],
    torpedo: [
      "Schachmatt setzen", "Die Figuren spielen wie im klassischen Schach. Bauern bekommen zusätzliche Möglichkeiten, schnell vorzurücken.",
      "Zwei Schritte", "Ein Bauer darf auch nach seinem ersten Zug zwei Felder gerade vorrücken, sofern beide Felder frei sind. Schlagen bleibt ein Feld schräg nach vorn.",
      "En passant", "Ein gegnerischer Torpedo-Doppelschritt kann direkt im nächsten Zug beim Vorbeiziehen geschlagen werden. Auf der letzten Reihe wandelt sich der Bauer wie gewohnt um."
    ],
    berolina: [
      "Schachmatt setzen", "Nur die Bauern bewegen sich anders. Alle übrigen Figuren folgen den normalen Schachregeln.",
      "Bauern ziehen schräg", "Ein Bauer zieht ein freies Feld diagonal nach vorne. Von seiner Grundreihe darf er auf derselben Diagonale zwei freie Felder vorrücken.",
      "Bauern schlagen gerade", "Steht eine gegnerische Figur ein Feld direkt vor dem Bauern, kann er sie schlagen. Auch en passant ist nach einem passenden diagonalen Doppelschritt möglich. Auf der letzten Reihe folgt die Umwandlung."
    ],
    nocastling: [
      "Schachmatt setzen", "Die Partie beginnt wie im klassischen Schach. Die einzige Änderung: Es gibt keine Rochade.",
      "König und Türme", "Auch ohne vorherige Züge dürfen König und Turm nicht gemeinsam ziehen. Der König bewegt sich jeweils nur ein Feld auf ein sicheres Feld.",
      "Andere Sonderzüge", "Bauern dürfen weiterhin en passant schlagen und sich auf der letzten Reihe umwandeln. Schach, Matt und Patt werden nach den üblichen Regeln bewertet."
    ],
    losalamos: [
      "Schachmatt auf 6 × 6", "Die kürzere Grundreihe lautet Turm, Springer, Dame, König, Springer, Turm. Es gibt keine Läufer.",
      "Bauern", "Bauern rücken immer nur ein Feld gerade vor und schlagen diagonal. Daher gibt es auch kein en passant. Auf der letzten Reihe wird ein Bauer zu Dame, Turm oder Springer.",
      "König", "Die Rochade entfällt. Der König zieht ansonsten wie gewohnt, und Schachgebote müssen abgewehrt werden."
    ],
    capablanca: [
      "Schachmatt auf 10 × 8", "Auf dem breiten Brett kommen zwei Figuren hinzu. Der Erzbischof zieht wie Läufer oder Springer, der Kanzler wie Turm oder Springer.",
      "Rochade", "Der König zieht bei der Rochade drei Felder in Richtung des beteiligten Turms. Der Turm landet direkt neben dem König auf der anderen Seite. Der Weg muss frei und der Königsweg sicher sein.",
      "Bauern", "Bauern ziehen und schlagen wie im klassischen Schach. Auf der letzten Reihe können sie sich auch in Erzbischof oder Kanzler umwandeln."
    ],
    extinction: [
      "Wer die letzte gegnerische Figur einer beliebigen Art entfernt, gewinnt. Es gibt kein Schachgebot, kein Schachmatt und keinen Schlagzwang.",
      "Könige dürfen geschlagen werden. Rochieren über angegriffene Felder ist erlaubt; die üblichen Bedingungen zu ungezogenen Figuren und freien Feldern bleiben.",
      "Ein Bauer kann auch zum König werden. Wer den letzten eigenen Bauern umwandelt, verliert, außer der Zug entfernt gleichzeitig die letzte gegnerische Figur einer Art.",
      "Kann keine Seite ihren Gewinn auslösen und die ziehende Seite hat keinen legalen Zug, endet die Partie remis."
    ],
    placement: [
      "Weiß und Schwarz setzen abwechselnd je eine Figur aus ihrem Vorrat auf ein freies Feld der eigenen Grundreihe. Die Bauern stehen schon.",
      "Die beiden eigenen Läufer müssen auf verschiedenfarbigen Feldern stehen. Nach 16 Einsätzen beginnt Weiß mit dem ersten normalen Zug.",
      "Rochade ist nur möglich, wenn König und entsprechender Turm auf ihren üblichen Startfeldern eingesetzt wurden. Danach gelten die normalen Rochaderegeln.",
      "Geschlagene Figuren gehen nicht in einen Vorrat. Ziel ist Schachmatt."
    ],
    capahouse: [
      "Schachmatt auf 10 × 8", "Der Erzbischof zieht wie Läufer oder Springer, der Kanzler wie Turm oder Springer. Beide können bei der Bauernumwandlung gewählt werden.",
      "Eigener Vorrat", "Geschlagene Figuren wechseln die Farbe und kommen in deinen Vorrat. Geschlagene Umwandlungsfiguren kehren als Bauern zurück. Statt zu ziehen darfst du eine Vorratsfigur auf ein freies Feld setzen.",
      "Einsetzfelder und Rochade", "Bauern dürfen nur auf die Reihen 2 bis 7. Ein Einsetzen darf ein Schach abwehren, aber deinen König nicht im Schach lassen. Für die Rochade gelten die Capablanca-Regeln."
    ],
    janus: [
      "Schachmatt auf 10 × 8", "Jede Seite hat zwei Janus-Figuren. Eine Janus-Figur zieht und schlägt wie ein Läufer oder Springer, je nachdem, welcher Zug passt.",
      "Rochade", "Der König startet auf der e-Linie. Bei der Rochade zur a-Seite landen König und Turm auf b und c, zur j-Seite auf i und h. Wie im Schach müssen König und Turm noch unbewegt, der Weg frei und der Königsweg sicher sein.",
      "Bauern", "Wie im Schach kann ein Bauer beim ersten Zug zwei Felder ziehen. Auf der letzten Reihe kann er neben den üblichen Figuren auch zur Janus-Figur werden."
    ],
    grand: [
      "Schachmatt auf 10 × 10", "Die Türme starten allein auf der hintersten Reihe, die Bauern drei Reihen vom Rand. Der Kardinal zieht wie Läufer oder Springer, der Marschall wie Turm oder Springer. Es gibt keine Rochade.",
      "Umwandlung", "Auf der eigenen achten und neunten Reihe darf der Bauer freiwillig umwandeln oder Bauer bleiben. Auf der zehnten muss er umwandeln. Er darf nur eine zuvor geschlagene eigene Figur zurückholen, keine Bauern oder Könige.",
      "Kein Ersatz verfügbar", "Sind keine Figuren verfügbar, darf ein Bauer nicht auf die letzte Reihe ziehen. Von seiner Grundreihe darf er ein oder zwei Felder gerade vorrücken. En passant bleibt möglich."
    ],
    duck: [
      "Den König schlagen", "Du gewinnst, wenn du den gegnerischen König schlägst. Es gibt kein Schachgebot und kein Matt. Beim Königsschlag ist der Zug sofort beendet.",
      "Erst Figur, dann Ente", "Zieh zuerst eine Figur. Danach setzt du die Ente auf ein anderes freies Feld. Erst dann ist der Zug vollständig und dein Gegenüber ist dran.",
      "Die Ente blockiert", "Die Ente darf nicht geschlagen oder betreten werden und blockiert die Zugbahn. Springer können sie überspringen. Wer keinen legalen Figurenzug hat, gewinnt nach der Entenschach-Regel."
    ],
    bughouse: [
      "Zwei Bretter, ein Team", "A-Weiß spielt mit B-Schwarz gegen A-Schwarz und B-Weiß. Sobald vier Personen verbunden sind, starten beide Bretter.",
      "Figuren weitergeben", "Dein Schlag legt die Figur sofort in den Vorrat deines Partners. Geschlagene Umwandlungsfiguren kommen als Bauern an. Statt zu ziehen darfst du eine Vorratsfigur auf ein freies Feld setzen; Bauern nur auf die Reihen 2 bis 7.",
      "Schach und Uhren", "Wenn ein Einsetzen theoretisch ein Schach abwehren kann, wird auf eine passende Figur gewartet. Die Uhr läuft weiter. Matt, Aufgabe oder der erste Zeitablauf entscheidet sofort für beide Bretter. Endgültiges Patt verliert nach der SchachNova-Hausregel."
    ]
  });
  let sequence = 0;
  function mount(anchor, { collapsible = false } = {}) {
    if (!anchor) return () => {};
    const card = document.createElement(collapsible ? "details" : "section");
    const title = document.createElement(collapsible ? "summary" : "h3");
    const content = document.createElement("div");
    const hint = document.createElement("small");
    title.id = "onlineRulesTitle" + (++sequence);
    card.className = "nova-rule-card";
    content.className = "nova-rule-scroll";
    content.setAttribute("role", "region");
    content.setAttribute("aria-labelledby", title.id);
    hint.className = "nova-rule-hint";
    hint.textContent = "In der Kachel scrollen für weitere Regeln";
    card.append(title, content, hint);
    anchor.append(card);
    let shown = null;
    const measure = () => {
      const overflow = content.scrollHeight > content.clientHeight + 1;
      hint.hidden = !content.clientHeight || !overflow;
      content.tabIndex = 0;
    };
    if (typeof ResizeObserver === "function") new ResizeObserver(measure).observe(content);
    if (collapsible) card.addEventListener("toggle", measure);
    return (variant, label) => {
      if (!variant || shown === variant) return;
      shown = variant;
      card.dataset.ruleVariant = variant;
      title.textContent = "Spielregeln · " + label;
      const rule = Object.hasOwn(data, variant) ? data[variant] : null;
      const parts = [];
      if (rule) for (let i = 0; i < rule.length; i += 2) {
        const heading = document.createElement("h4"), paragraph = document.createElement("p");
        heading.textContent = rule[i];
        paragraph.textContent = rule[i + 1];
        parts.push(heading, paragraph);
      }
      else {
        const paragraph = document.createElement("p");
        paragraph.textContent = "Für diese Variante ist hier noch keine geprüfte Regelbeschreibung hinterlegt.";
        parts.push(paragraph);
      }
      content.replaceChildren(...parts);
      content.scrollTop = 0;
      if (collapsible) card.open = false;
      requestAnimationFrame(measure);
    };
  }
  window.SchachNovaOnlineRulesCard = Object.freeze({ mount, covered: Object.freeze(Object.keys(data)) });
})();
