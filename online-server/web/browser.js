/* Browser shell: online-client and online-game own network, room, and turn state. */
(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const launch = document.querySelector('#homeScreen [data-nova-jump="online"]');
  const board = byId("novaOnlineBoard");
  const wrap = byId("novaOnlineBoardWrap");
  const room = byId("novaOnlineRoom");
  const enter = byId("novaOnlineFullscreen");
  const leave = byId("browserFullscreenExit");
  const promotion = byId("novaOnlinePromotion");
  let fallback = false, inTransition = false, activeSquare = null;

  const cells = () => [...board.querySelectorAll("button[data-square]")];
  const expanded = () => fallback || document.fullscreenElement === wrap;

  function setRovingSquare(square) {
    const all = cells();
    if (!all.length) return;
    if (!all.includes(square)) square = all.find(button => button.dataset.square === activeSquare) ?? all[0];
    activeSquare = square.dataset.square;
    for (const button of all) button.tabIndex = button === square ? 0 : -1;
  }

  function dimensions(boardCells) {
    const columns = getComputedStyle(board).gridTemplateColumns.split(/\s+/).length;
    const cols = boardCells.length === 80 ? 10 : [8, 10].includes(columns) && boardCells.length % columns === 0
      ? columns : 8;
    return {cols, rows: boardCells.length / cols};
  }

  function syncBoard() {
    const all = cells();
    const focused = document.activeElement;
    setRovingSquare(all.includes(focused) ? focused : null);
    if (!all.length) return;
    const {cols, rows} = dimensions(all);
    // Size the browser fullscreen wrapper too (e.g. Capablanca 10×8).
    for (const element of [board, wrap]) {
      element.style.setProperty("--board-cols", cols);
      element.style.setProperty("--board-rows", rows);
    }
  }

  board.addEventListener("focusin", event => {
    const square = event.target.closest("button[data-square]");
    if (square) setRovingSquare(square);
  });
  board.addEventListener("keydown", event => {
    const square = event.target.closest("button[data-square]");
    if (!square || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const all = cells();
    const {cols, rows} = dimensions(all);
    const index = all.indexOf(square);
    if (index < 0) return;
    const row = Math.floor(index / cols), col = index % cols;
    let next;
    switch (event.key) {
      case "ArrowUp": next = row > 0 ? index - cols : index; break;
      case "ArrowDown": next = row + 1 < rows ? index + cols : index; break;
      case "ArrowLeft": next = col > 0 ? index - 1 : index; break;
      case "ArrowRight": next = col + 1 < cols ? index + 1 : index; break;
      case "Home": next = row * cols; break;
      case "End": next = row * cols + cols - 1; break;
      default: return; // Native buttons handle Space and Enter.
    }
    event.preventDefault();
    all[next]?.focus({preventScroll: true});
  });
  const boardObserver = new MutationObserver(syncBoard);
  boardObserver.observe(board, {childList: true});

  function updateFullscreen() {
    const on = expanded();
    enter.setAttribute("aria-pressed", String(on));
    leave.hidden = !on;
    wrap.classList.toggle("browser-board-expanded", fallback);
    document.body.classList.toggle("browser-board-expanded", fallback);
  }

  async function toggleFullscreen(enable) {
    if (inTransition || enable === expanded()) return;
    inTransition = true;
    try {
      if (enable) {
        try {
          if (!wrap.requestFullscreen) throw new Error("Fullscreen unavailable");
          await wrap.requestFullscreen();
        } catch { fallback = true; }
        updateFullscreen();
        (board.querySelector('[tabindex="0"]') || leave).focus({preventScroll: true});
      } else {
        fallback = false;
        if (document.fullscreenElement === wrap) await document.exitFullscreen();
        updateFullscreen();
        if (!room.hidden) enter.focus({preventScroll: true});
      }
    } finally { inTransition = false; }
  }

  enter.addEventListener("click", () => void toggleFullscreen(!expanded()));
  leave.addEventListener("click", () => void toggleFullscreen(false));
  document.addEventListener("fullscreenchange", updateFullscreen);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !fallback || promotion.open) return;
    event.preventDefault();
    void toggleFullscreen(false);
  });
  new MutationObserver(() => {
    if (room.hidden && expanded()) void toggleFullscreen(false);
    else if (!room.hidden) syncBoard();
  }).observe(room, {attributes: true, attributeFilter: ["hidden"]});

  // Keep the skip link on-page without replacing the invitation fragment.
  document.querySelector(".skip").addEventListener("click", event => {
    event.preventDefault();
    byId("spiel").focus();
  });
  // Enter the shared Online screen without asking desktop players to click through an Android menu.
  launch.click();
  syncBoard();
  if (byId("novaOnlineScreen").hidden) {
    document.querySelector(".browser-home p").textContent = "Das Spiel konnte nicht geladen werden. Lade die Seite neu.";
  } else if (byId("novaOnlineJoinCode").value) {
    byId("novaOnlineJoinCode").focus({preventScroll: true});
  }
})();
