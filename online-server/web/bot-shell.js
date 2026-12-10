"use strict";

function verifyBotMount() {
  const select = document.getElementById("variantSelect");
  const button = document.getElementById("launchGame");
  const notice = document.getElementById("homeNotice");
  if (!select || !button || !notice) return;
  const mounted = [...select.options].some(option => option.value && !option.disabled);
  if (!mounted) notice.textContent = "Das Bot-Spiel konnte nicht geladen werden. Lade die Seite neu oder gehe zurück zum Online-Spiel.";
  else {
    const prompt = "Wähle eine Variante, um gegen den Bot zu spielen.";
    const sync = () => { if (!notice.textContent || notice.textContent === prompt || notice.textContent === "Bot-Spiel wird vorbereitet …") notice.textContent = select.value ? "" : prompt; };
    sync();
    select.addEventListener("change", sync);
  }
}

if (document.readyState !== "complete") {
  document.addEventListener("DOMContentLoaded", verifyBotMount, { once: true });
} else {
  verifyBotMount();
}
