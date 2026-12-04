/* Shared wallet, persistence, sound, and site features for the game scripts. */
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const KEY = "mangoCasino.v1";
  const START_CREDITS = 500;
  const MIN_BET = 5;
  const REFILL_COOLDOWN_MS = 60 * 1000;
  const MAX_GAME_BET = 20000;
  const HISTORY_LIMIT = 10;
  const CHIP_VALUES = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
  const SLOT_GLYPHS = ["🍊", "🥭", "🍇", "🔔", "⭐", "7️⃣"];
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const modules = [];
  const TAB_PRESENCE_PREFIX = "mangoCasino.tab.";
  const TAB_PRESENCE_TTL = 120000;
  const tabId = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

  /* ---------- shared wallet ---------- */
  const wallet = { credits: START_CREDITS, best: 0, games: 0, wins: 0, biggestLoss: 0 };
  let slotSaved = { bet: 5, history: [], spins: 0 };
  let gameHistories = { blackjack: [], roulette: [], bingo: [] };
  let selections = { blackjack: 10, bingo: 10, roulette: 5 };
  let rouletteData = { recent: [], lastBets: {} };
  let rounds = {};
  let soundEnabled = true;
  let audioContext = null;
  let refillNextAt = 0;
  let refillTimer = null;
  function isRecord(value) { return !!value && typeof value === "object" && !Array.isArray(value); }
  function isCount(value) { return typeof value === "number" && Number.isSafeInteger(value) && value >= 0; }
  function isSignedCount(value) { return typeof value === "number" && Number.isSafeInteger(value); }
  function isValidBet(value) { return isCount(value) && value >= MIN_BET && value <= MAX_GAME_BET; }
  function sanitizeRefillNextAt(value) {
    return isCount(value) && value <= Date.now() + REFILL_COOLDOWN_MS ? value : 0;
  }
  function isSlotGlyphSequence(value, remaining) {
    if (!remaining) return value.length === 0;
    return SLOT_GLYPHS.some(function (glyph) {
      return value.indexOf(glyph) === 0 && isSlotGlyphSequence(value.slice(glyph.length), remaining - 1);
    });
  }
  function sanitizeSlots(value) {
    if (!isRecord(value)) return { bet: 5, history: [], spins: 0 };
    let history = Array.isArray(value.history) ? value.history.filter(function (item) {
      return isRecord(item) && typeof item.glyphs === "string" && isSlotGlyphSequence(item.glyphs, 3) &&
        isValidBet(item.bet) && isCount(item.win);
    }).slice(0, HISTORY_LIMIT) : [];
    return {
      bet: isValidBet(value.bet) ? value.bet : MIN_BET,
      history: history,
      spins: isCount(value.spins) ? value.spins : 0
    };
  }
  function sanitizeHistoryEntry(game, item) {
    if (!isRecord(item) || !isSignedCount(item.net)) return null;
    if (game === "blackjack") {
      if (!isCount(item.playerTotal) || item.playerTotal > 200 || !isCount(item.dealerTotal) ||
          item.dealerTotal > 200 || !isCount(item.bet) || item.bet < MIN_BET ||
          item.bet > MAX_GAME_BET * 2 || !isHistoryOutcome(item.net, item.outcome)) return null;
      return { playerTotal: item.playerTotal, dealerTotal: item.dealerTotal, bet: item.bet, net: item.net, outcome: item.outcome };
    }
    if (game === "roulette") {
      if (!isCount(item.number) || item.number > 36 || !["red", "black", "green"].includes(item.color) ||
          !isValidBet(item.bet) || !isHistoryOutcome(item.net, item.outcome)) return null;
      let expectedColor = item.number === 0 ? "green" :
        [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(item.number) ? "red" : "black";
      if (item.color !== expectedColor) return null;
      return { number: item.number, color: item.color, bet: item.bet, net: item.net, outcome: item.outcome };
    }
    if (game === "bingo") {
      if (!isValidBet(item.bet) || !isCount(item.payout) || !Array.isArray(item.called) ||
          item.called.length > 40 || !item.called.every(function (number) { return isCount(number) && number >= 1 && number <= 75; }) ||
          new Set(item.called).size !== item.called.length || !isHistoryOutcome(item.net, item.outcome) ||
          item.net !== item.payout - item.bet) return null;
      return { called: item.called.slice(), bet: item.bet, payout: item.payout, net: item.net, outcome: item.outcome };
    }
    return null;
  }
  function isHistoryOutcome(net, outcome) {
    return (outcome === "win" && net > 0) || (outcome === "loss" && net < 0) ||
      (outcome === "push" && net === 0);
  }
  function sanitizeGameHistories(value) {
    let result = { blackjack: [], roulette: [], bingo: [] };
    if (!isRecord(value)) return result;
    Object.keys(result).forEach(function (game) {
      if (!Array.isArray(value[game])) return;
      result[game] = value[game].map(function (item) {
        return sanitizeHistoryEntry(game, item);
      }).filter(Boolean).slice(0, HISTORY_LIMIT);
    });
    return result;
  }
  function sanitizeRounds(value) { return isRecord(value) ? value : {}; }
  function sanitizeRouletteRecent(value) {
    return Array.isArray(value) ? value.filter(function (number) {
      return isCount(number) && number <= 36;
    }).slice(0, 12) : [];
  }
  function updateTabPresence(timestamp) {
    try { localStorage.setItem(TAB_PRESENCE_PREFIX + tabId, String(timestamp)); }
    catch (e) { console.error("Could not update this tab's game lock.", e); }
  }
  function isTabPresent(owner) {
    if (owner === tabId) return true;
    try {
      let seen = Number(localStorage.getItem(TAB_PRESENCE_PREFIX + owner));
      return Number.isFinite(seen) && seen > 0 && Date.now() - seen < TAB_PRESENCE_TTL;
    } catch (e) {
      console.error("Could not verify another tab's game lock.", e);
      return true;
    }
  }
  function isActiveRound(game, round) {
    if (!isRecord(round)) return false;
    if (game === "roulette") {
      return round.phase === "spinning" || (isRecord(round.bets) && Object.keys(round.bets).length > 0);
    }
    return round.phase === "spinning" || round.phase === "play" || round.phase === "dealer";
  }
  function foreignRound() {
    for (let game in rounds) {
      let round = rounds[game];
      if (isActiveRound(game, round) && round.owner && round.owner !== tabId && isTabPresent(round.owner)) {
        return game;
      }
    }
    return null;
  }
  function playLockMessage() {
    return foreignRound() ? "Another tab has an active game. Finish it in that tab before playing here." : "";
  }
  function canRestoreRound(game) {
    let round = rounds[game];
    return !round || !round.owner || round.owner === tabId || !isTabPresent(round.owner);
  }
  function applySavedState(saved) {
    let previousRounds = rounds;
    Object.assign(wallet, {
      credits: saved.credits,
      best: isCount(saved.best) ? saved.best : 0,
      games: isCount(saved.games) ? saved.games : 0,
      wins: isCount(saved.wins) ? Math.min(saved.wins, isCount(saved.games) ? saved.games : 0) : 0,
      biggestLoss: isCount(saved.biggestLoss) ? saved.biggestLoss : 0
    });
    refillNextAt = sanitizeRefillNextAt(saved.refillNextAt);
    Object.assign(slotSaved, sanitizeSlots(saved.slots));
    gameHistories = sanitizeGameHistories(saved.histories);
    if (typeof saved.soundEnabled === "boolean") soundEnabled = saved.soundEnabled;
    rounds = sanitizeRounds(saved.rounds);
    let savedSelections = isRecord(saved.selections) ? saved.selections : {};
    let rouletteRound = isRecord(rounds.roulette) ? rounds.roulette : {};
    selections = {
      blackjack: isValidBet(savedSelections.blackjack) ? savedSelections.blackjack :
        isValidBet(rounds.blackjack && rounds.blackjack.bet) ? rounds.blackjack.bet : 10,
      bingo: isValidBet(savedSelections.bingo) ? savedSelections.bingo :
        isValidBet(rounds.bingo && rounds.bingo.bet) ? rounds.bingo.bet : 10,
      roulette: isValidBet(savedSelections.roulette) ? savedSelections.roulette :
        isValidBet(rouletteRound.chip) ? rouletteRound.chip : 5
    };
    let savedRoulette = isRecord(saved.rouletteData) ? saved.rouletteData : {};
    let restoredRecent = Array.isArray(savedRoulette.recent) && savedRoulette.recent.length ?
      savedRoulette.recent : rouletteRound.history;
    if (!Array.isArray(restoredRecent) || !restoredRecent.length) {
      restoredRecent = gameHistories.roulette.map(function (entry) { return entry.number; });
    }
    rouletteData = {
      recent: sanitizeRouletteRecent(restoredRecent),
      lastBets: isRecord(savedRoulette.lastBets) && Object.keys(savedRoulette.lastBets).length ?
        savedRoulette.lastBets : isRecord(rouletteRound.lastBets) ? rouletteRound.lastBets : {}
    };
    let adoptedRound = false;
    let roundsToRestore = [];
    Object.keys(rounds).forEach(function (game) {
      let owner = rounds[game].owner;
      if (isActiveRound(game, rounds[game]) && (!owner || (owner !== tabId && !isTabPresent(owner)))) {
        rounds[game] = Object.assign({}, rounds[game], { owner: tabId });
        adoptedRound = true;
        roundsToRestore.push(game);
      }
    });
    modules.forEach(function (module) {
      let previous = previousRounds[module.id], next = rounds[module.id];
      let replacedByAnotherTab = previous && next && previous.owner === tabId &&
        next.owner && next.owner !== tabId && isActiveRound(module.id, next);
      if (module.resetRound && ((previous && !next) || replacedByAnotherTab)) module.resetRound();
    });
    if (adoptedRound) persist();
    roundsToRestore.forEach(function (game) {
      let module = modules.filter(function (candidate) { return candidate.id === game; })[0];
      if (module && module.restoreRound) module.restoreRound(rounds[game]);
    });
  }
  try {
    let saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!saved) {
      let old = JSON.parse(localStorage.getItem("mangoReels.v1") || "null");
      if (old && typeof old.credits === "number") saved = { credits: old.credits, best: old.best || 0 };
    }
    if (isRecord(saved) && isCount(saved.credits)) {
      wallet.credits = saved.credits;
      wallet.best = isCount(saved.best) ? saved.best : 0;
      wallet.games = isCount(saved.games) ? saved.games : 0;
      wallet.wins = isCount(saved.wins) ? Math.min(saved.wins, wallet.games) : 0;
      wallet.biggestLoss = isCount(saved.biggestLoss) ? saved.biggestLoss : 0;
      refillNextAt = sanitizeRefillNextAt(saved.refillNextAt);
      if (typeof saved.soundEnabled === "boolean") soundEnabled = saved.soundEnabled;
      slotSaved = sanitizeSlots(saved.slots);
      gameHistories = sanitizeGameHistories(saved.histories);
      rounds = sanitizeRounds(saved.rounds);
      applySavedState(saved);
    }
  } catch (e) { console.error("Could not load saved casino data.", e); }
  updateTabPresence(Date.now());
  let observedForeignRound = foreignRound();
  let tabPresenceTimer = setInterval(function () {
    updateTabPresence(Date.now());
    let currentForeignRound = foreignRound();
    if (currentForeignRound !== observedForeignRound) {
      observedForeignRound = currentForeignRound;
      syncLatestStoredState();
      refreshAll();
    }
  }, 30000);
  window.addEventListener("pagehide", function () {
    clearInterval(tabPresenceTimer);
    updateTabPresence(0);
  });
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify({
      credits: wallet.credits,
      best: wallet.best,
      games: wallet.games,
      wins: wallet.wins,
      biggestLoss: wallet.biggestLoss,
      soundEnabled: soundEnabled,
      slots: slotSaved,
      histories: gameHistories,
      selections: selections,
      rouletteData: rouletteData,
      refillNextAt: refillNextAt,
      rounds: rounds
    }));
      $("saveStatus").textContent = "";
      return true;
    } catch (e) {
      $("saveStatus").textContent = "Could not save progress. Keep this tab open to protect your current round.";
      console.error("Could not save casino progress.", e);
      return false;
    }
  }
  function saveRound(game, state) {
    rounds[game] = Object.assign({}, state, { owner: tabId });
    persist();
  }
  function forgetRound(game) { delete rounds[game]; }
  function discardRound(game) {
    console.warn("Discarding invalid saved " + game + " round.");
    forgetRound(game);
    persist();
  }
  function setCredits(v) {
    wallet.credits = v;
    persist();
    refreshAll();
  }
  function syncLatestStoredState() {
    try {
      let saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (isRecord(saved) && isCount(saved.credits)) applySavedState(saved);
      return true;
    } catch (e) {
      $("saveStatus").textContent = "Could not sync saved casino data. Check browser storage and try again.";
      console.error("Could not sync saved casino data.", e);
      return false;
    }
  }
  function reportWin(amount) {
    if (amount > wallet.best) { wallet.best = amount; persist(); }
  }
  function recordGame(outcome, lossAmount) {
    wallet.games++;
    if (outcome === "win") wallet.wins++;
    if (outcome === "loss" && lossAmount > wallet.biggestLoss) wallet.biggestLoss = lossAmount;
    if (wallet.games % 20 === 0) {
      $("breakReminder").textContent = "Take a break: you have played " + wallet.games + " rounds. Free play only - keep it fun.";
    }
    persist();
  }
  function recordHistory(game, item) {
    if (!Object.prototype.hasOwnProperty.call(gameHistories, game)) {
      throw new RangeError("Unknown game history: " + game);
    }
    let cleaned = sanitizeHistoryEntry(game, item);
    if (!cleaned) throw new TypeError("Invalid " + game + " history entry.");
    gameHistories[game].unshift(cleaned);
    gameHistories[game] = gameHistories[game].slice(0, HISTORY_LIMIT);
  }
  function playSound(type) {
    if (!soundEnabled) return;
    try {
      let AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioContext) audioContext = new AudioCtx();
      if (audioContext.state === "suspended") audioContext.resume();
      let now = audioContext.currentTime;
      let notes = type === "win" ? [523.25, 659.25, 783.99] :
                  type === "loss" ? [196, 146.83] :
                  type === "deal" ? [330, 440] : [220];
      notes.forEach(function (frequency, i) {
        let oscillator = audioContext.createOscillator();
        let gain = audioContext.createGain();
        oscillator.type = type === "spin" ? "square" : "sine";
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(type === "spin" ? 0.025 : 0.06, now + i * 0.075);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.12);
        oscillator.connect(gain); gain.connect(audioContext.destination);
        oscillator.start(now + i * 0.075); oscillator.stop(now + i * 0.075 + 0.13);
      });
    } catch (e) {}
  }
  function hasRefillBlockingStake() {
    return !!foreignRound() || modules.some(function (module) {
      return (module.isRunning && module.isRunning()) ||
        (module.hasPendingStake && module.hasPendingStake());
    });
  }
  function formatRefillWait(milliseconds) {
    let seconds = Math.ceil(milliseconds / 1000);
    let minutes = Math.floor(seconds / 60);
    seconds %= 60;
    return minutes + ":" + ("0" + seconds).slice(-2);
  }
  function renderRefill() {
    let button = $("refill");
    if (refillTimer !== null) clearTimeout(refillTimer);
    refillTimer = null;
    button.hidden = wallet.credits >= MIN_BET;
    if (button.hidden) {
      button.disabled = false;
      button.textContent = "Refill +500";
      button.title = "";
      button.setAttribute("aria-label", "Refill 500 credits");
      return;
    }

    let hasBets = hasRefillBlockingStake();
    let remaining = Math.max(0, refillNextAt - Date.now());
    button.disabled = hasBets || remaining > 0;
    if (hasBets) {
      button.textContent = "Finish game first";
      button.title = playLockMessage() || "Finish the running game or clear its pending stake before refilling.";
    } else if (remaining > 0) {
      let wait = formatRefillWait(remaining);
      button.textContent = "Refill in " + wait;
      button.title = "Your next refill is available in " + wait + ".";
      refillTimer = setTimeout(function () {
        refillTimer = null;
        renderRefill();
      }, Math.min(1000, remaining));
    } else {
      button.textContent = "Refill +500";
      button.title = "Available once every minute when credits are below " + MIN_BET + ".";
    }
    button.setAttribute("aria-label", button.disabled ? button.title : "Refill 500 credits");
  }
  function refillCredits() {
    if (!syncBeforePlay() || wallet.credits >= MIN_BET || hasRefillBlockingStake() || refillNextAt > Date.now()) {
      refreshAll();
      return;
    }
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) || "null");
    } catch (e) {
      $("saveStatus").textContent = "Could not verify the refill cooldown. Check browser storage and try again.";
      console.error("Could not verify the refill cooldown.", e);
      return;
    }
    let storedNextAt = isRecord(saved) ? sanitizeRefillNextAt(saved.refillNextAt) : 0;
    if (storedNextAt > Date.now()) {
      refillNextAt = storedNextAt;
      refreshAll();
      return;
    }

    let previousCredits = wallet.credits;
    refillNextAt = Date.now() + REFILL_COOLDOWN_MS;
    wallet.credits += START_CREDITS;
    if (!persist()) wallet.credits = previousCredits;
    refreshAll();
  }
  function updateSettingToggles(setting, pressed, label, title) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-setting-toggle="' + setting + '"]'), function (button) {
      button.setAttribute("aria-pressed", pressed ? "true" : "false");
      button.setAttribute("aria-label", label);
      button.title = title;
      let text = button.querySelector("[data-setting-label]");
      if (text) text.textContent = label;
    });
  }
  function refreshAll() {
    $("credits").textContent = wallet.credits.toLocaleString();
    $("best").textContent = wallet.best.toLocaleString();
    $("gamesPlayed").textContent = wallet.games.toLocaleString();
    $("winRate").textContent = (wallet.games ? Math.round(wallet.wins / wallet.games * 100) : 0) + "%";
    $("biggestLoss").textContent = wallet.biggestLoss.toLocaleString();
    renderRefill();
    document.title = "Mango Casino - " + wallet.credits.toLocaleString() + " credits";
    updateSettingToggles("sound", soundEnabled, soundEnabled ? "Sound: On" : "Sound: Off",
      soundEnabled ? "Turn sound off" : "Turn sound on");
    modules.forEach(function (m) { m.render(); });
    document.dispatchEvent(new Event("mangoCasinoRoundStateChange"));
  }
  $("refill").addEventListener("click", refillCredits);
  function toggleSound() {
    soundEnabled = !soundEnabled;
    persist();
    if (soundEnabled) playSound("deal");
    refreshAll();
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-setting-toggle="sound"]'), function (button) {
    button.addEventListener("click", toggleSound);
  });
  $("resetStats").addEventListener("click", function () {
    requestConfirmation({
      title: "Reset credits and stats?",
      message: "This cannot be undone. Your saved game progress and statistics will be cleared.",
      confirmText: "Reset",
      danger: true
    }).then(function (confirmed) {
      if (!confirmed) return;
      Object.assign(wallet, { credits: START_CREDITS, best: 0, games: 0, wins: 0, biggestLoss: 0 });
      Object.assign(slotSaved, { bet: 5, history: [], spins: 0 });
      selections = { blackjack: 10, bingo: 10, roulette: 5 };
      rouletteData = { recent: [], lastBets: {} };
      gameHistories = { blackjack: [], roulette: [], bingo: [] };
      rounds = {};
      modules.forEach(function (module) { if (module.resetRound) module.resetRound(); });
      $("breakReminder").textContent = "";
      persist();
      refreshAll();
    });
  });

  function pickWeighted(list, total) {
    let r = Math.random() * total;
    for (let i = 0; i < list.length; i++) { r -= list[i].w; if (r < 0) return list[i]; }
    return list[0];
  }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      let j = Math.floor(Math.random() * (i + 1));
      let t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function setMsg(el, text, kind) {
    let extra = el.classList.contains("r-msg") ? " r-msg" : "";
    el.textContent = text;
    el.className = "msg" + extra + (kind ? " " + kind : "");
  }
  function syncBeforePlay() {
    if (!syncLatestStoredState()) return false;
    refreshAll();
    let locked = playLockMessage();
    if (locked) {
      $("gameSwitchNotice").hidden = false;
      $("gameSwitchNotice").textContent = locked;
      return false;
    }
    return true;
  }
  function canStake(amount) { return !foreignRound() && wallet.credits >= amount; }
  function setSelection(game, value) {
    if (!isValidBet(value)) return;
    selections[game] = value;
    persist();
  }
  let confirmationResolver = null;
  function finishConfirmation(confirmed) {
    let dialog = $("confirm-dialog");
    if (!dialog.open) return;
    dialog.close();
    let resolve = confirmationResolver;
    confirmationResolver = null;
    if (resolve) resolve(confirmed);
  }
  function requestConfirmation(options) {
    let dialog = $("confirm-dialog");
    if (confirmationResolver) return Promise.resolve(false);
    $("confirm-title").textContent = options.title;
    $("confirm-message").textContent = options.message;
    $("confirm-cancel").textContent = options.cancelText || "Cancel";
    $("confirm-accept").textContent = options.confirmText || "Continue";
    dialog.dataset.danger = options.danger ? "true" : "false";
    return new Promise(function (resolve) {
      confirmationResolver = resolve;
      dialog.showModal();
      $("confirm-cancel").focus();
    });
  }
  $("confirm-cancel").addEventListener("click", function () { finishConfirmation(false); });
  $("confirm-accept").addEventListener("click", function () { finishConfirmation(true); });
  $("confirm-dialog").addEventListener("cancel", function (event) {
    event.preventDefault();
    finishConfirmation(false);
  });
  $("confirm-dialog").addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      finishConfirmation(false);
    }
  });
  $("confirm-dialog").addEventListener("click", function (event) {
    if (event.target === $("confirm-dialog")) finishConfirmation(false);
  });
  function makeBetChips(container, values, getBet, setBet, isLocked, quickContainer, maxBet) {
    let feedback = container.getAttribute("data-feedback");
    function chooseBet(next) {
      let previous = getBet();
      if (next === null || next === previous) return;
      setBet(next);
      if (feedback && $(feedback)) $(feedback).textContent = previous.toLocaleString() + " → " + next.toLocaleString();
    }
    function quickChoice(action, current, available) {
      if (!available.length) return null;
      if (action === "min") return available[0];
      if (maxBet && action === "max") return Math.min(maxBet, wallet.credits);
      if (maxBet && action === "half") {
        let half = Math.max(MIN_BET, Math.floor(current / 2));
        return half < current && canStake(half) ? half : null;
      }
      if (maxBet && action === "double") {
        let doubled = Math.min(maxBet, current * 2, wallet.credits);
        return doubled > current ? doubled : null;
      }
      if (action === "max") return available[available.length - 1];
      let candidates = available.filter(function (v) { return action === "half" ? v < current : v > current; });
      if (!candidates.length) return null;
      let target = action === "half" ? current / 2 : current * 2;
      return candidates.reduce(function (best, v) {
        return Math.abs(v - target) < Math.abs(best - target) ? v : best;
      });
    }
    let btns = values.map(function (v) {
      let b = document.createElement("button");
      b.type = "button"; b.className = "chip chip-" + v;
      b.textContent = v >= 1000 ? (v / 1000) + "k" : v;
      b.setAttribute("aria-label", v.toLocaleString() + " credits");
      b.addEventListener("click", function () {
        if (!isLocked() && syncBeforePlay()) chooseBet(v);
      });
      container.appendChild(b);
      return { v: v, el: b };
    });
    let quickBtns = [];
    if (quickContainer) {
      [
        { action: "min", label: "Min", aria: "Set minimum bet" },
        { action: "half", label: "½", aria: "Halve bet" },
        { action: "double", label: "2×", aria: "Double bet" },
        { action: "max", label: "Max", aria: maxBet ? "Set maximum bet up to " + maxBet.toLocaleString() + " credits" : "Set maximum affordable bet" }
      ].forEach(function (item) {
        let b = document.createElement("button");
        b.type = "button"; b.className = "quick-bet"; b.textContent = item.label;
        b.setAttribute("aria-label", item.aria);
        b.addEventListener("click", function () {
          if (isLocked() || !syncBeforePlay()) return;
          let choice = quickChoice(item.action, getBet(), values.filter(canStake));
          if (item.action === "max" && choice !== null && choice === wallet.credits) {
            function confirmMax(amount) {
              requestConfirmation({
                title: "Bet all your credits?",
                message: "Max will bet all " + amount.toLocaleString() + " credits. Continue?",
                confirmText: "Bet all credits"
              }).then(function (confirmed) {
                if (!confirmed || isLocked() || !syncBeforePlay()) return;
                let latestChoice = quickChoice(item.action, getBet(), values.filter(canStake));
                if (latestChoice === null) return;
                if (latestChoice === wallet.credits && latestChoice !== amount) {
                  confirmMax(latestChoice);
                  return;
                }
                chooseBet(latestChoice);
              });
            }
            confirmMax(choice);
            return;
          }
          if (choice !== null) chooseBet(choice);
        });
        quickContainer.appendChild(b);
        quickBtns.push({ action: item.action, el: b });
      });
    }
    return function update() {
      btns.forEach(function (o) {
        o.el.setAttribute("aria-pressed", o.v === getBet() ? "true" : "false");
        let lockMessage = playLockMessage();
        let reason = lockMessage || (isLocked() ? "Bet changes are unavailable during a round." :
          !canStake(o.v) ? "Not enough credits. Requires " + o.v.toLocaleString() + " credits." : "");
        o.el.disabled = !!reason;
        o.el.title = reason;
        o.el.setAttribute("aria-label", o.v.toLocaleString() + " credits" + (reason ? " (" + reason + ")" : ""));
      });
      let available = values.filter(canStake);
      quickBtns.forEach(function (o) {
        let choice = quickChoice(o.action, getBet(), available);
        let reason = playLockMessage() || (isLocked() ? "Bet changes are unavailable during a round." :
          choice === null ? "No affordable bet is available for this choice." :
          choice === getBet() ? "This bet size is already selected." : "");
        o.el.disabled = !!reason;
        o.el.title = reason;
      });
    };
  }
  function updateControlHint(button, hint, reason) {
    button.title = reason || "";
    if (hint) hint.textContent = button.disabled ? (reason || "") : "";
  }
  window.MangoCasino = {
    $: $, KEY: KEY, START_CREDITS: START_CREDITS, MIN_BET: MIN_BET,
    MAX_GAME_BET: MAX_GAME_BET, CHIP_VALUES: CHIP_VALUES, SLOT_GLYPHS: SLOT_GLYPHS,
    reduce: reduce, modules: modules, wallet: wallet, slotSaved: slotSaved,
    isRecord: isRecord, isCount: isCount, isValidBet: isValidBet,
    isSlotGlyphSequence: isSlotGlyphSequence, sanitizeSlots: sanitizeSlots,
    recordHistory: recordHistory,
    getHistory: function (game) { return gameHistories[game] ? gameHistories[game].slice() : []; },
    sanitizeRounds: sanitizeRounds, persist: persist, saveRound: saveRound,
    forgetRound: forgetRound, discardRound: discardRound, setCredits: setCredits,
    reportWin: reportWin, recordGame: recordGame,
    playSound: playSound, refreshAll: refreshAll, pickWeighted: pickWeighted,
    shuffle: shuffle, setMsg: setMsg, canStake: canStake, makeBetChips: makeBetChips,
    updateControlHint: updateControlHint,
    getRound: function (game) { return rounds[game]; },
    getSelection: function (game, fallback) { return isValidBet(selections[game]) ? selections[game] : fallback; },
    setSelection: setSelection, syncBeforePlay: syncBeforePlay,
    requestConfirmation: requestConfirmation,
    playLockMessage: playLockMessage, canRestoreRound: canRestoreRound,
    getRouletteData: function () { return { recent: rouletteData.recent.slice(), lastBets: Object.assign({}, rouletteData.lastBets) }; },
    setRouletteData: function (recent, lastBets) {
      rouletteData = { recent: sanitizeRouletteRecent(recent), lastBets: isRecord(lastBets) ? Object.assign({}, lastBets) : {} };
    }
  };
    window.addEventListener("storage", function (event) {
      if (event.key && event.key.indexOf(TAB_PRESENCE_PREFIX) === 0) {
        syncLatestStoredState();
        refreshAll();
        return;
      }
      if (event.key !== KEY) return;
      if (event.newValue === null) {
        Object.assign(wallet, { credits: START_CREDITS, best: 0, games: 0, wins: 0, biggestLoss: 0 });
        Object.assign(slotSaved, { bet: 5, history: [], spins: 0 });
        selections = { blackjack: 10, bingo: 10, roulette: 5 };
        rouletteData = { recent: [], lastBets: {} };
        gameHistories = { blackjack: [], roulette: [], bingo: [] };
        rounds = {};
        soundEnabled = true;
        modules.forEach(function (module) { if (module.resetRound) module.resetRound(); });
        refreshAll();
        return;
      }
      try {
        let saved = JSON.parse(event.newValue);
        if (!isRecord(saved) || !isCount(saved.credits)) {
          console.warn("Ignoring invalid wallet data from another tab.");
          return;
        }
        applySavedState(saved);
        refreshAll();
      } catch (e) { console.error("Could not sync saved casino data from another tab.", e); }
    });
})();

/* ===== Site features: tab switching, mobile menu, scroll highlight, contact form ===== */
(function () {
  let $ = function (id) { return document.getElementById(id); };

  /* Theme */
  let theme = document.documentElement.getAttribute("data-theme") || "dark";
  function updateThemeToggles() {
    let isLight = theme === "light";
    let label = isLight ? "Theme: Light" : "Theme: Dark";
    let title = isLight ? "Switch to dark theme" : "Switch to light theme";
    Array.prototype.forEach.call(document.querySelectorAll('[data-setting-toggle="theme"]'), function (button) {
      button.setAttribute("aria-pressed", isLight ? "true" : "false");
      button.setAttribute("aria-label", label);
      button.title = title;
      let text = button.querySelector("[data-setting-label]");
      if (text) text.textContent = label;
    });
  }
  function applyTheme(next, savePreference) {
    theme = next;
    document.documentElement.setAttribute("data-theme", theme);
    updateThemeToggles();
    if (savePreference) {
      try { localStorage.setItem("mangoCasinoTheme", theme); } catch (e) {}
    }
  }
  applyTheme(theme, false);
  Array.prototype.forEach.call(document.querySelectorAll('[data-setting-toggle="theme"]'), function (button) {
    button.addEventListener("click", function () { applyTheme(theme === "dark" ? "light" : "dark", true); });
  });

  /* Dismissable first-play tips stay hidden on later visits. */
  Array.prototype.forEach.call(document.querySelectorAll("[data-dismiss-tip]"), function (button) {
    let game = button.getAttribute("data-dismiss-tip");
    let tip = $(game === "slots" ? "s-tip" : game === "blackjack" ? "b-tip" : game === "roulette" ? "r-tip" : "i-tip");
    let key = "mangoCasino.tip." + game;
    try { tip.hidden = localStorage.getItem(key) === "dismissed"; }
    catch (e) { console.error("Could not read the saved tip preference.", e); }
    button.addEventListener("click", function () {
      tip.hidden = true;
      try { localStorage.setItem(key, "dismissed"); }
      catch (e) { console.error("Could not save the tip preference.", e); }
    });
  });

  /* Game tabs */
  const GAMES = ["slots", "blackjack", "roulette", "bingo"];
  const GAME_LABELS = { slots: "slot spin", blackjack: "Blackjack hand", roulette: "roulette spin", bingo: "Bingo round" };
  const casino = window.MangoCasino;
  let switchingGame = false;
  function runningGame() {
    return casino.modules.filter(function (module) { return module.isRunning && module.isRunning(); })[0] || null;
  }
  function showGame(g, force) {
    if (GAMES.indexOf(g) < 0) g = "slots";
    let activeTab = document.querySelector(".tab[aria-selected='true']");
    let currentId = activeTab ? activeTab.getAttribute("data-g") : null;
    let running = runningGame();
    if (!force && running && running.id !== g) {
      let notice = $("gameSwitchNotice");
      notice.hidden = false;
      notice.textContent = "Finish your " + GAME_LABELS[running.id] + " before switching games.";
      return false;
    }
    if (currentId !== g) {
      let currentModule = casino.modules.filter(function (module) { return module.id === currentId; })[0];
      if (currentModule && currentModule.onDeactivate) {
        switchingGame = true;
        try { currentModule.onDeactivate(); }
        finally { switchingGame = false; }
      }
    }
    GAMES.forEach(function (id) {
      let on = id === g;
      $("p-" + id).hidden = !on;
      $("tab-" + id).setAttribute("aria-selected", on ? "true" : "false");
      $("tab-" + id).tabIndex = on ? 0 : -1;
    });
    document.dispatchEvent(new Event("mangoCasinoGameChange"));
    return true;
  }
  function updateGameTabs() {
    let running = runningGame();
    let remoteLock = casino.playLockMessage();
    let pending = running ? null : casino.modules.filter(function (module) {
      return module.hasPendingStake && module.hasPendingStake();
    })[0] || null;
    let preferred = running || pending;
    let activeTab = document.querySelector(".tab[aria-selected='true']");
    if (!switchingGame && preferred && (!activeTab || activeTab.getAttribute("data-g") !== preferred.id)) {
      showGame(preferred.id, true);
    }
    GAMES.forEach(function (id) {
      let tab = $("tab-" + id);
      let locked = !!running && running.id !== id;
      tab.disabled = locked;
      tab.title = locked ? "Finish the current round before switching games." : "";
    });
    let notice = $("gameSwitchNotice");
    notice.hidden = !running && !remoteLock;
    notice.textContent = remoteLock || (running ? "Finish your " + GAME_LABELS[running.id] + " before switching games." : "");
  }
  document.addEventListener("mangoCasinoRoundStateChange", updateGameTabs);
  Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
    t.addEventListener("click", function () {
      let game = t.getAttribute("data-g");
      if (showGame(game) && game === "roulette" && window.innerWidth > 940) {
        let behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
        $("p-roulette").scrollIntoView({ behavior: behavior, block: "start" });
      }
    });
    t.addEventListener("keydown", function (e) {
      let i = GAMES.indexOf(t.getAttribute("data-g")), j = -1;
      if (e.key === "ArrowRight") j = (i + 1) % GAMES.length;
      if (e.key === "ArrowLeft") j = (i + GAMES.length - 1) % GAMES.length;
      if (j >= 0) { e.preventDefault(); $("tab-" + GAMES[j]).focus(); $("tab-" + GAMES[j]).click(); }
    });
  });
  showGame("slots");

  /* Keyboard shortcuts */
  document.addEventListener("keydown", function (e) {
    let target = e.target;
    if (!target || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (document.querySelector("dialog[open]")) return;
    let active = GAMES.find(function (g) {
      return $("tab-" + g).getAttribute("aria-selected") === "true";
    });
    if (active !== "blackjack" ||
        (target !== $("tab-blackjack") && !$("p-blackjack").contains(target))) return;
    let key = e.key.toLowerCase();
    if ((key === "h" || key === "s") && !e.repeat) {
      let action = key === "h" ? "b-hit" : "b-stand";
      let button = $(action);
      if (button && !button.disabled && !button.hidden) { e.preventDefault(); button.click(); }
    }
  });

  /* "Play ..." buttons in the How to play cards open that game and scroll to it */
  Array.prototype.forEach.call(document.querySelectorAll("[data-open]"), function (b) {
    b.addEventListener("click", function () {
      if (showGame(b.getAttribute("data-open"))) {
        $("games").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });

  /* Mobile menu */
  let btn = $("menuBtn"), menu = $("menu");
  btn.addEventListener("click", function () {
    let open = menu.classList.toggle("open");
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  menu.addEventListener("click", function (e) {
    if (e.target.tagName === "A") {
      menu.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
    }
  });

  /* Highlight the nav link of the section on screen */
  let links = Array.prototype.slice.call(menu.querySelectorAll("a"));
  if ("IntersectionObserver" in window) {
    let io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          links.forEach(function (a) { a.classList.toggle("active", a.getAttribute("href") === "#" + en.target.id); });
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    links.forEach(function (a) {
      let s = document.querySelector(a.getAttribute("href"));
      if (s) io.observe(s);
    });
  }

  /* Contact form check and local-only demo inbox */
  let form = $("contactForm");
  const INBOX_KEY = "mangoCasino.inbox.v1";
  let inboxMessages = [];
  let inboxReady = true;
  function isRecord(value) { return !!value && typeof value === "object" && !Array.isArray(value); }
  const fields = [
    { id: "cName", err: "err-name", test: function (v) { return v.trim().length >= 2 ? "" : "Please enter your name."; } },
    { id: "cEmail", err: "err-email", test: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? "" : "Please enter a valid email address."; } },
    { id: "cMsg", err: "err-msg", test: function (v) { return v.trim().length >= 10 ? "" : "Your message needs at least 10 characters."; } }
  ];
  function isInboxMessage(item) {
    return isRecord(item) && typeof item.name === "string" && typeof item.email === "string" &&
      typeof item.message === "string" && typeof item.createdAt === "string" &&
      !isNaN(Date.parse(item.createdAt));
  }
  function renderInbox() {
    let list = $("demoInbox"), status = $("inboxStatus");
    list.innerHTML = "";
    $("clearInbox").disabled = !inboxReady || !inboxMessages.length;
    if (!inboxReady) {
      status.textContent = "The local inbox could not be read. Check browser storage before submitting a message.";
      return;
    }
    if (!inboxMessages.length) {
      status.textContent = "No messages in this browser.";
      return;
    }
    status.textContent = inboxMessages.length + " message" + (inboxMessages.length === 1 ? "" : "s") + " saved in this browser.";
    inboxMessages.forEach(function (item) {
      let row = document.createElement("li"), article = document.createElement("article");
      let name = document.createElement("h4"), email = document.createElement("p");
      let message = document.createElement("p"), date = document.createElement("time");
      name.textContent = item.name;
      email.textContent = item.email;
      message.textContent = item.message;
      date.dateTime = item.createdAt;
      date.textContent = new Date(item.createdAt).toLocaleString();
      article.appendChild(name); article.appendChild(email); article.appendChild(message); article.appendChild(date);
      row.appendChild(article); list.appendChild(row);
    });
  }
  function readInbox() {
    try {
      let raw = localStorage.getItem(INBOX_KEY);
      if (!raw) return [];
      let savedInbox = JSON.parse(raw);
      if (!Array.isArray(savedInbox)) throw new Error("Stored inbox is not a list.");
      return savedInbox.filter(isInboxMessage).slice(0, 20);
    } catch (e) {
      inboxReady = false;
      console.error("Could not read the local demo inbox.", e);
      return [];
    }
  }
  function check(f) {
    let el = $(f.id), msg = f.test(el.value);
    $(f.err).textContent = msg;
    el.setAttribute("aria-invalid", msg ? "true" : "false");
    return !msg;
  }
  fields.forEach(function (f) {
    $(f.id).addEventListener("input", function () { if ($(f.err).textContent) check(f); });
  });
  inboxMessages = readInbox();
  renderInbox();
  window.addEventListener("storage", function (event) {
    if (event.key !== INBOX_KEY) return;
    try {
      let savedInbox = event.newValue ? JSON.parse(event.newValue) : [];
      if (!Array.isArray(savedInbox)) throw new Error("Stored inbox is not a list.");
      inboxMessages = savedInbox.filter(isInboxMessage).slice(0, 20);
      inboxReady = true;
      renderInbox();
    } catch (e) {
      inboxReady = false;
      console.error("Could not sync the local demo inbox.", e);
      renderInbox();
    }
  });
  $("clearInbox").addEventListener("click", function () {
    if (!inboxReady || !inboxMessages.length) return;
    try {
      localStorage.setItem(INBOX_KEY, "[]");
      inboxMessages = [];
      renderInbox();
      $("formOk").textContent = "The local demo inbox was cleared.";
    } catch (e) {
      console.error("Could not clear the local demo inbox.", e);
      $("formOk").textContent = "The local demo inbox could not be cleared. Check browser storage and try again.";
    }
  });
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    $("formOk").textContent = "";
    let results = fields.map(check);
    let firstBad = results.indexOf(false);
    if (firstBad >= 0) { $(fields[firstBad].id).focus(); return; }
    if (!inboxReady) {
      $("formOk").textContent = "Your message was not saved because the local demo inbox could not be read.";
      return;
    }
    let name = $("cName").value.trim();
    let nextMessages = [{
      name: name,
      email: $("cEmail").value.trim(),
      message: $("cMsg").value.trim(),
      createdAt: new Date().toISOString()
    }].concat(inboxMessages).slice(0, 20);
    try {
      localStorage.setItem(INBOX_KEY, JSON.stringify(nextMessages));
      inboxMessages = nextMessages;
      renderInbox();
      form.reset();
      $("formOk").textContent = "Thanks, " + name + "! Your message was saved to this browser and not sent anywhere.";
    } catch (e) {
      console.error("Could not save the local demo message.", e);
      $("formOk").textContent = "Your message could not be saved to this browser. Check storage and try again.";
    }
  });

  $("year").textContent = new Date().getFullYear();
})();
