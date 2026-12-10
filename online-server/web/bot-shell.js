"use strict";

function verifyBotMount() {
  const select = document.getElementById("variantSelect");
  const button = document.getElementById("launchGame");
  const notice = document.getElementById("homeNotice");
  if (!select || !button || !notice) return;
  const mounted = [...select.options].some(option => option.value && !option.disabled);
  button.disabled = !mounted;
  if (!mounted) notice.textContent = "Das Bot-Spiel konnte nicht geladen werden. Lade die Seite neu oder gehe zurück zum Online-Spiel.";
  else if (notice.textContent === "Bot-Spiel wird vorbereitet …") notice.textContent = "";
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", verifyBotMount, { once: true });
} else {
  verifyBotMount();
}
