  /* ---------- SLOTS ---------- */
  (function () {

    const { $, MIN_BET, MAX_GAME_BET, CHIP_VALUES, reduce, modules, wallet, slotSaved,
      isRecord, isValidBet, persist, saveRound, forgetRound, discardRound, setCredits, reportWin,
      recordGame, playSound, refreshAll, pickWeighted, setMsg, canStake,
      makeBetChips, updateControlHint, syncBeforePlay, playLockMessage } = window.MangoCasino;
    const SYMBOLS = [
      { id: "strawberry", glyph: "🍊", plural: "Strawberries", w: 30, pay: 8 },
      { id: "mango", glyph: "🥭", plural: "Mangoes", w: 25, pay: 12 },
      { id: "grape", glyph: "🍇", plural: "Grapes", w: 20, pay: 20 },
      { id: "bell", glyph: "🔔", plural: "Bells", w: 12, pay: 40 },
      { id: "star", glyph: "⭐", plural: "Stars", w: 8, pay: 100 },
      { id: "seven", glyph: "7️⃣", plural: "Sevens", w: 5, pay: 250 }
    ];
    const ICON_LABELS = { seven: "Seven", star: "Star", bell: "Bell", grape: "Grapes", mango: "Mango", strawberry: "Strawberry" };
    const SVG_NS = "http://www.w3.org/2000/svg";
    SYMBOLS.forEach(function (symbol) {
      let iconId = "slot-symbol-" + symbol.id;
      if (!document.getElementById(iconId)) console.warn("Missing slot SVG symbol: " + iconId);
    });
    const BETS = CHIP_VALUES;
    const totalW = SYMBOLS.reduce(function (a, s) { return a + s.w; }, 0);
    const pick = function () { return pickWeighted(SYMBOLS, totalW); };
    let bet = isValidBet(slotSaved.bet) ? slotSaved.bet : MIN_BET;
    let spinning = false, spinTimers = [];
    let reelsEl = $("s-reels"), msg = $("s-msg"), spinBtn = $("s-spin"), winPop = $("s-win-pop");
    let reels = [];
    function makeSymbolIcon(symbol, className) {
      let icon = document.createElementNS(SVG_NS, "svg");
      let label = ICON_LABELS[symbol.id];
      icon.setAttribute("class", "slot-symbol-icon " + (className || ""));
      icon.setAttribute("viewBox", "0 0 48 48");
      icon.setAttribute("role", "img");
      icon.setAttribute("aria-label", label);
      icon.setAttribute("focusable", "false");
      let title = document.createElementNS(SVG_NS, "title");
      title.textContent = label;
      let use = document.createElementNS(SVG_NS, "use");
      use.setAttribute("href", "#slot-symbol-" + symbol.id);
      icon.appendChild(title);
      icon.appendChild(use);
      return icon;
    }
    function makeSymbolGroup(symbol, count, className, iconClass, includeBlank) {
      let group = document.createElement("span");
      group.className = className;
      for (let i = 0; i < count; i++) group.appendChild(makeSymbolIcon(symbol, iconClass));
      if (includeBlank) {
        let blank = document.createElement("span");
        blank.className = "slot-icon-blank";
        blank.setAttribute("aria-hidden", "true");
        group.appendChild(blank);
      }
      return group;
    }
    function glyphsToSymbols(glyphs) {
      let remaining = glyphs, result = [];
      while (remaining.length) {
        let symbol = SYMBOLS.filter(function (candidate) { return remaining.indexOf(candidate.glyph) === 0; })[0];
        if (!symbol) return [];
        result.push(symbol);
        remaining = remaining.slice(symbol.glyph.length);
      }
      return result;
    }
    function appendGlyphIcons(container, glyphs, className) {
      glyphsToSymbols(glyphs).forEach(function (symbol) {
        container.appendChild(makeSymbolIcon(symbol, className));
      });
    }
    for (let r = 0; r < 3; r++) {
      let reel = document.createElement("div");
      reel.className = "reel";
      let strip = document.createElement("div");
      strip.className = "symbol-strip";
      reel.appendChild(strip);
      reelsEl.insertBefore(reel, reelsEl.querySelector(".payline"));
      reels.push({ el: reel, strip: strip, syms: [pick(), pick(), pick()] });
    }
    let startCenter = [SYMBOLS[2], SYMBOLS[1], SYMBOLS[0]];
    reels.forEach(function (rl, i) { rl.syms[1] = startCenter[i]; paint(rl); });
    function paint(rl) {
      rl.strip.innerHTML = "";
      rl.syms.forEach(function (symbol) {
        let cell = document.createElement("div");
        cell.className = "cell"; cell.appendChild(makeSymbolIcon(symbol, "reel-symbol")); rl.strip.appendChild(cell);
      });
      rl.strip.style.transition = "none";
      rl.strip.style.transitionDelay = "0ms";
      rl.strip.style.transform = "translateY(0px)";
      rl.el.style.setProperty("--stop-offset", "0px");
      updateCellHeight(rl);
    }
    function updateCellHeight(rl) {
      let height = rl.el.clientHeight / 3;
      if (height > 0) rl.el.style.setProperty("--cell-height", height + "px");
    }
    function updateCellHeights() {
      reels.forEach(updateCellHeight);
    }

    let updateChips = makeBetChips($("s-bets"), BETS, function () { return bet; }, function (v) { bet = v; slotSaved.bet = v; persist(); refreshAll(); }, function () { return spinning; }, $("s-quick-bets"), MAX_GAME_BET);
    let tb = $("s-paytable").querySelector("tbody");
    SYMBOLS.slice().sort(function (a, b) { return b.pay - a.pay; }).forEach(function (s) {
      let tr = document.createElement("tr");
      let heading = document.createElement("th"), name = document.createElement("span"), payout = document.createElement("td"), pill = document.createElement("span");
      heading.scope = "row";
      heading.appendChild(makeSymbolGroup(s, 3, "g slot-pay-symbols", "slot-pay-icon", false));
      name.className = "nm"; name.textContent = s.plural;
      heading.appendChild(name);
      pill.className = "slot-payout-pill"; pill.textContent = s.pay + "× bet";
      payout.appendChild(pill);
      tr.appendChild(heading); tr.appendChild(payout);
      tb.appendChild(tr);
    });
    let pr = document.createElement("tr");
    let pairHeading = document.createElement("th"), pairName = document.createElement("span"), pairPayout = document.createElement("td"), pairPill = document.createElement("span");
    pairHeading.scope = "row";
    pairHeading.setAttribute("aria-label", "Any two matching on the first two reels");
    pairHeading.appendChild(makeSymbolGroup(SYMBOLS.filter(function (symbol) { return symbol.id === "seven"; })[0], 2,
      "g slot-pay-symbols slot-pair-symbols", "slot-pair-icon", true));
    pairName.className = "nm"; pairName.textContent = "Pair · first two reels";
    pairName.title = "Any two matching on the first two reels";
    pairHeading.appendChild(pairName);
    pairPill.className = "slot-payout-pill"; pairPill.textContent = "1× bet";
    pairPayout.appendChild(pairPill);
    pr.appendChild(pairHeading); pr.appendChild(pairPayout);
    tb.appendChild(pr);

    function renderHist() {
      let ul = $("s-hist");
      ul.innerHTML = "";
      if (!slotSaved.history.length) {
        let empty = document.createElement("li"); empty.className = "empty"; empty.textContent = "No spins yet."; ul.appendChild(empty);
        return;
      }
      slotSaved.history.forEach(function (h) {
        let net = h.win - h.bet;
        let item = document.createElement("li");
        let symbols = document.createElement("span");
        let summary = document.createElement("span");
        let details = document.createElement("span");
        let amount = document.createElement("span");
        symbols.className = "g slot-history-icons"; appendGlyphIcons(symbols, h.glyphs, "slot-history-icon");
        summary.className = "history-round slot-history-round";
        details.className = "history-detail slot-history-bet";
        details.textContent = "Bet " + h.bet.toLocaleString();
        summary.appendChild(symbols);
        summary.appendChild(details);
        amount.className = "history-result slot-history-result d" + (net > 0 ? " up" : net < 0 ? " down" : "");
        amount.textContent = net > 0 ? "Won +" + net.toLocaleString() :
          net < 0 ? "Lost " + Math.abs(net).toLocaleString() : "Push";
        item.appendChild(summary); item.appendChild(amount); ul.appendChild(item);
      });
    }
    function render() {
      bet = isValidBet(slotSaved.bet) ? slotSaved.bet : MIN_BET;
      $("s-betshow").textContent = bet.toLocaleString();
      $("s-selected-bet").textContent = "Selected bet: " + bet.toLocaleString() + " credits";
      $("s-count").textContent = (slotSaved.spins || 0).toLocaleString();
      updateChips();
      let lockMessage = playLockMessage();
      spinBtn.disabled = !!lockMessage || spinning || !canStake(bet);
      updateControlHint(spinBtn, $("s-disabled"), lockMessage || (spinning ? "The reels are still spinning." :
        !canStake(bet) ? "Not enough credits for the selected bet." : ""));
      renderHist();
    }
    function evaluate(f) {
      if (f[0].id === f[1].id && f[1].id === f[2].id) return { mult: f[0].pay, text: "Three " + f[0].plural + "! Pays " + f[0].pay + "×." };
      if (f[0].id === f[1].id) return { mult: 1, text: "Pair of " + f[0].plural + ". Your bet comes back." };
      return { mult: 0, text: "No match: " + f[0].plural + ", " + f[1].plural + ", and " + f[2].plural + "." };
    }
    function stopSpinTimers() {
      spinTimers.forEach(function (timer) {
        if (timer.kind === "interval") clearInterval(timer.id);
        else clearTimeout(timer.id);
      });
      spinTimers = [];
    }
    function prepareStrip(rl, final, reelIndex, duration, stagger) {
      let sequence = rl.syms.slice();
      for (let i = 0; i < 24 + reelIndex * 4; i++) sequence.push(pick());
      sequence = sequence.concat(final);
      rl.strip.innerHTML = "";
      sequence.forEach(function (symbol) {
        let cell = document.createElement("div");
        cell.className = "cell"; cell.appendChild(makeSymbolIcon(symbol, "reel-symbol")); rl.strip.appendChild(cell);
      });
      let rowHeight = rl.el.getBoundingClientRect().height / 3;
      if (rowHeight <= 0) return;
      let offset = (sequence.length - 3) * rowHeight;
      rl.el.style.setProperty("--cell-height", rowHeight + "px");
      rl.el.style.setProperty("--stop-offset", offset + "px");
      rl.strip.style.transitionProperty = "transform";
      rl.strip.style.transitionTimingFunction = "cubic-bezier(0.12, 0.72, 0.08, 1)";
      rl.strip.style.transitionDuration = duration + "ms";
      rl.strip.style.transitionDelay = (reelIndex * stagger) + "ms";
      rl.strip.style.transform = "translateY(0px)";
      void rl.strip.offsetHeight;
      window.requestAnimationFrame(function () { rl.strip.style.transform = "translateY(-" + offset + "px)"; });
    }
    function spin() {
      if (!syncBeforePlay()) return;
      if (spinning || !canStake(bet)) return;
      spinning = true;
      let b = bet;
      let final = [pick(), pick(), pick()];
      playSound("spin");
      reelsEl.classList.remove("win");
      winPop.classList.remove("show");
      winPop.textContent = "";
      $("s-last").textContent = "0"; $("s-last").classList.remove("win-text");
      setMsg(msg, "Spinning...", "");
      wallet.credits -= b;
      saveRound("slots", { phase: "spinning", bet: b, final: final.map(function (symbol) { return symbol.id; }) });
      refreshAll();
      let base = reduce ? 180 : 850, step = reduce ? 80 : 350, stopped = 0;
      reels.forEach(function (rl, i) {
        rl.el.classList.remove("landed"); rl.el.classList.add("spinning");
        prepareStrip(rl, [pick(), final[i], pick()], i, base, step);
        let stopTimer = setTimeout(function () {
          rl.el.classList.remove("spinning"); void rl.el.offsetWidth; rl.el.classList.add("landed");
          stopped++;
          if (stopped === 3) finish(final, b);
        }, base + i * step);
        spinTimers.push({ kind: "timeout", id: stopTimer });
      });
    }
    function finish(final, b) {
      if (!spinning) return;
      stopSpinTimers();
      reels.forEach(function (reel, i) {
        reel.syms[1] = final[i]; paint(reel);
        reel.el.classList.remove("spinning");
      });
      reelsEl.setAttribute("aria-label", "Slot results: " + final.map(function (symbol) { return symbol.plural; }).join(", "));
      let res = evaluate(final), win = res.mult * b;
      slotSaved.spins = (slotSaved.spins || 0) + 1;
      slotSaved.history.unshift({ glyphs: final.map(function (s) { return s.glyph; }).join(""), bet: b, win: win });
      slotSaved.history = slotSaved.history.slice(0, 10);
      spinning = false;
      if (win > b) {
        reportWin(win - b);
        recordGame("win", 0);
        playSound("win");
        $("s-last").textContent = "+" + (win - b).toLocaleString(); $("s-last").classList.add("win-text");
        setMsg(msg, res.text + " +" + (win - b).toLocaleString() + " net credits.", "win");
        reelsEl.classList.add("win");
        if (final[0].id === final[1].id && final[1].id === final[2].id) {
          reels.forEach(function (reel) {
            let winningIcon = reel.strip.children[1] && reel.strip.children[1].querySelector(".slot-symbol-icon");
            if (winningIcon) winningIcon.classList.add("win-match");
          });
        }
        winPop.textContent = "+" + (win - b).toLocaleString();
        winPop.classList.remove("show"); void winPop.offsetWidth; winPop.classList.add("show");
      } else if (win === b) {
        recordGame("push", 0);
        playSound("deal");
        $("s-last").textContent = "Push"; $("s-last").classList.remove("win-text");
        setMsg(msg, res.text, "");
      } else {
        recordGame("loss", b - win);
        playSound("loss");
        setMsg(msg, res.text, "loss");
      }
      forgetRound("slots");
      setCredits(wallet.credits + win);
    }
    function restoreRound(saved) {
      if (saved === undefined || saved === null) return;
      if (!isRecord(saved) || saved.phase !== "spinning" || !isValidBet(saved.bet) ||
          !Array.isArray(saved.final) || saved.final.length !== 3) {
        discardRound("slots");
        return;
      }
      let final = saved.final.map(function (id) {
        return SYMBOLS.filter(function (symbol) { return symbol.id === id; })[0];
      });
      if (final.some(function (symbol) { return !symbol; })) {
        wallet.credits += saved.bet;
        discardRound("slots");
        refreshAll();
        return;
      }
      spinning = true;
      reels.forEach(function (reel, i) { reel.syms[1] = final[i]; paint(reel); });
      finish(final, saved.bet);
    }
    function resetRound() {
      stopSpinTimers();
      spinning = false;
      reels.forEach(function (reel) { reel.el.classList.remove("spinning", "landed"); paint(reel); });
    }
    spinBtn.addEventListener("click", spin);
    window.addEventListener("resize", updateCellHeights);
    window.addEventListener("orientationchange", updateCellHeights);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) updateCellHeights();
    });
    document.addEventListener("mangoCasinoGameChange", function () {
      let selectedTab = document.querySelector(".tab[aria-selected='true']");
      if (selectedTab && selectedTab.getAttribute("data-g") === "slots") {
        window.requestAnimationFrame(updateCellHeights);
      }
    });
    window.requestAnimationFrame(updateCellHeights);
    modules.push({
      id: "slots",
      render: render,
      restoreRound: restoreRound,
      resetRound: resetRound,
      isRunning: function () { return spinning; },
    });
  })();

