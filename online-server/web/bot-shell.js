"use strict";

function verifyBotMount() {
  const select = document.getElementById("variantSelect");
  const button = document.getElementById("launchGame");
  const notice = document.getElementById("homeNotice");
  if (!select || !button || !notice) return;
  const duck = window.SchachNovaDuck;
  if (duck?.botAvailable) {
    const option = document.createElement("option");
    option.value="duck";
    option.textContent="Entenschach";
    select.append(option);
    function enableDuck() {
      if (select.value === "duck") button.disabled = false;
    }
    select.addEventListener("change", enableDuck);
    button.addEventListener("click", event => {
      if (select.value !== "duck") return;
      event.stopImmediatePropagation();
      if (!duck.open(button, { vsBot: true })) notice.textContent="Entenschach konnte nicht geöffnet werden.";
    }, true);
    enableDuck();
    const screen = document.getElementById("duckScreen");
    const full = document.getElementById("duckFullscreen");
    const dialog = document.getElementById("duckPromotionDialog");
    const closeFull = () => {
      const active=screen.classList.contains("duck-pc-full");
      if (!active) return false;
      screen.classList.remove("duck-pc-full");
      full.setAttribute("aria-pressed", "false");
      full.textContent="⛶ Vollbild";
      return true;
    };
    full.setAttribute("aria-pressed", "false");
    full.addEventListener("click", () => {
      if (closeFull()) return;
      screen.classList.add("duck-pc-full");
      full.setAttribute("aria-pressed", "true");
      full.textContent="× Vollbild verlassen";
    });
    window.SchachNovaLocalFullscreen={close:closeFull,back:closeFull};
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !dialog.open && !screen.hidden && closeFull()) event.preventDefault();
    });
  }
  if (window.SchachNovaBughouseBot && window.SchachNovaBughouse?.open) {
    const option = document.createElement("option");
    option.value="bughouse";
    option.textContent="Tandemschach · Bughouse";
    select.append(option);
    select.addEventListener("change", () => { if (select.value === "bughouse") button.disabled = false; });
    button.addEventListener("click", event => {
      if (select.value !== "bughouse") return;
      event.stopImmediatePropagation();
      void window.SchachNovaBughouse.open({ vsBot: true });
    }, true);
  }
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
