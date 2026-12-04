  /* ---------- BINGO ---------- */
  (function () {

    const { $, MAX_GAME_BET, CHIP_VALUES, reduce, modules, wallet, isRecord, isCount, isValidBet,
      saveRound, forgetRound, discardRound, setCredits, reportWin, recordGame, playSound,
      refreshAll, shuffle, setMsg, canStake, makeBetChips, updateControlHint,
      getSelection, setSelection, syncBeforePlay, playLockMessage } = window.MangoCasino;
    const BETS = CHIP_VALUES;
    const LETTERS = ["B", "I", "N", "G", "O"];
    const MAX_BALLS = 40;
    const TIERS = [[16, 4], [24, 2], [32, 1], [40, 1]];
    const COLORS = ["#c87635", "#ae4d49", "#578b5c", "#4c7f9e", "#8a64a1", "#c5a145", "#478b80", "#b45d79", "#667cb1", "#937445", "#3b9e91", "#a14f9a", "#d18c39", "#ce4c5c", "#6f9c48", "#3978a8", "#b9a42d"];
    const PATTERNS = [];
    function addPattern(id, name, cells, kind, pay) {
      PATTERNS.push({ id: id, name: name, cells: cells, kind: kind, pay: pay, color: COLORS[PATTERNS.length % COLORS.length] });
    }
    for (let r = 0; r < 5; r++) {
      addPattern("row-" + r, "Row " + (r + 1), [0, 1, 2, 3, 4].map(function (c) { return r * 5 + c; }), "line");
    }
    for (let c = 0; c < 5; c++) {
      addPattern("column-" + c, "Column " + LETTERS[c], [0, 1, 2, 3, 4].map(function (r2) { return r2 * 5 + c; }), "line");
    }
    addPattern("diagonal-down", "Diagonal", [0, 6, 12, 18, 24], "line");
    addPattern("diagonal-up", "Reverse diagonal", [4, 8, 12, 16, 20], "line");
    addPattern("four-corners", "Four corners", [0, 4, 20, 24], "bonus", 1);
    addPattern("postage-stamp", "Postage stamp", [3, 4, 8, 9], "bonus", 2);
    addPattern("x-shape", "X shape", [0, 6, 12, 18, 24, 4, 8, 16, 20], "bonus", 3);
    addPattern("plus", "Plus / cross", [2, 7, 12, 17, 22, 10, 11, 13, 14], "bonus", 2);
    const allCells = [];
    for (let cellIndex = 0; cellIndex < 25; cellIndex++) allCells.push(cellIndex);
    // Keep saved 500× awards readable without generating new Blackout prizes.
    addPattern("blackout", "Blackout", allCells, "legacy", 500);
    addPattern("mango-basket", "Mango Basket", [6, 7, 8, 11, 12, 13, 16, 17, 18], "bonus", 10);

    let bet = getSelection("bingo", 10), phase = "idle", card = [], marked = {}, called = [], queue = [], timer = null, stakeNow = 0;
    let done = {}, patternAwards = [], totalPayout = 0;
    let msg = $("i-msg");
    function makeCard() {
      let cols = [];
      for (let c2 = 0; c2 < 5; c2++) {
        let pool = []; for (let n = 1 + 15 * c2; n <= 15 + 15 * c2; n++) pool.push(n);
        cols.push(shuffle(pool).slice(0, 5));
      }
      let cells = [];
      for (let r2 = 0; r2 < 5; r2++) for (let c3 = 0; c3 < 5; c3++) cells.push(cols[c3][r2]);
      cells[12] = 0;
      return cells;
    }
    function letterFor(n) { return LETTERS[Math.floor((n - 1) / 15)]; }
    function buildCalledBoard() {
      let board = $("i-board");
      board.innerHTML = "";
      LETTERS.forEach(function (letter) {
        let heading = document.createElement("span");
        heading.className = "called-head"; heading.textContent = letter; board.appendChild(heading);
      });
      for (let row = 0; row < 15; row++) {
        for (let col = 0; col < 5; col++) {
          let number = col * 15 + row + 1;
          let cell = document.createElement("span");
          cell.className = "called-number"; cell.setAttribute("data-number", number); cell.textContent = number;
          board.appendChild(cell);
        }
      }
    }
    function drawCalledBoard() {
      let calledSet = {};
      called.forEach(function (number) { calledSet[number] = true; });
      Array.prototype.forEach.call($("i-board").querySelectorAll(".called-number"), function (cell) {
        cell.classList.toggle("called", !!calledSet[cell.getAttribute("data-number")]);
      });
    }
    function lineMultiplier(ballCount) {
      for (let i = 0; i < TIERS.length; i++) if (ballCount <= TIERS[i][0]) return TIERS[i][1];
      return 0;
    }
    function renderPatternAwards() {
      let list = $("i-patterns");
      list.innerHTML = "";
      if (!patternAwards.length) {
        let empty = document.createElement("li"); empty.className = "empty"; empty.textContent = "None yet."; list.appendChild(empty);
        return;
      }
      patternAwards.forEach(function (award) {
        let item = document.createElement("li");
        item.style.setProperty("--pattern-color", award.color);
        item.textContent = award.name + " — " + award.multiplier + "× (" + award.balls + " balls)";
        list.appendChild(item);
      });
    }
    function newCard() {
      card = makeCard(); marked = { 0: true }; called = []; queue = []; phase = "idle";
      done = {}; patternAwards = []; totalPayout = 0;
      $("i-ball").textContent = "B–"; $("i-recent").innerHTML = ""; $("i-count").textContent = "0 / " + MAX_BALLS;
      $("i-last").textContent = "0"; $("i-last").classList.remove("win-text");
      renderPatternAwards(); drawCalledBoard();
      setMsg(msg, "Pick a bet and start. Called numbers mark themselves.", "");
    }
    function saveRoundState() {
      saveRound("bingo", {
        phase: phase, bet: bet, card: card.slice(), called: called.slice(), queue: queue.slice(),
        stakeNow: stakeNow,
        awards: patternAwards.map(function (award) {
          return { id: award.id, multiplier: award.multiplier, balls: award.balls, amount: award.amount };
        }),
        totalPayout: totalPayout
      });
    }
    let updateChips = makeBetChips($("i-bets"), BETS, function () { return bet; }, function (v) {
      bet = v; setSelection("bingo", v); refreshAll();
    }, function () { return phase === "play"; }, $("i-quick-bets"), MAX_GAME_BET);
    function completedPatterns() {
      let found = [];
      PATTERNS.forEach(function (pattern) {
        if (pattern.kind === "legacy" || done[pattern.id]) return;
        let complete = pattern.cells.every(function (index) { return !!marked[card[index]]; });
        if (!complete) return;
        let multiplier = pattern.kind === "line" ? lineMultiplier(called.length) : pattern.pay;
        if (!multiplier) return;
        done[pattern.id] = true;
        let award = { id: pattern.id, name: pattern.name, cells: pattern.cells, color: pattern.color, multiplier: multiplier, balls: called.length, amount: multiplier * stakeNow };
        patternAwards.push(award);
        totalPayout += award.amount;
        found.push(pattern);
      });
      if (found.length) renderPatternAwards();
      return found;
    }
    function drawCard() {
      let el = $("i-card"); el.innerHTML = "";
      LETTERS.forEach(function (L) { let h = document.createElement("div"); h.className = "hd"; h.textContent = L; el.appendChild(h); });
      card.forEach(function (n, i) {
        let d = document.createElement("div");
        let winningPatterns = PATTERNS.filter(function (pattern) { return done[pattern.id] && pattern.cells.indexOf(i) >= 0; });
        d.className = "bc" + (n === 0 ? " free hit" : (marked[n] ? " hit" : "")) + (winningPatterns.length ? " pattern-hit" : "");
        if (winningPatterns.length) {
          let segment = 100 / winningPatterns.length;
          d.style.background = "conic-gradient(" + winningPatterns.map(function (pattern, index) {
            return pattern.color + " " + (index * segment) + "% " + ((index + 1) * segment) + "%";
          }).join(", ") + ")";
          d.title = winningPatterns.map(function (pattern) { return pattern.name; }).join(", ");
        }
        d.textContent = n === 0 ? "FREE" : n;
        el.appendChild(d);
      });
    }
    function render() {
      bet = getSelection("bingo", bet);
      updateChips();
      $("i-betshow").textContent = bet.toLocaleString();
      $("i-bet-current").textContent = bet.toLocaleString();
      renderHistory();
      drawCard();
      drawCalledBoard();
      renderPatternAwards();
      let go = $("i-go");
      let lockMessage = playLockMessage();
      if (phase === "idle") { go.textContent = "START (−" + bet.toLocaleString() + ")"; go.disabled = !canStake(bet); }
      else if (phase === "play") { go.textContent = "Drawing..."; go.disabled = true; }
      else { go.textContent = "NEW CARD"; go.disabled = false; }
      go.disabled = !!lockMessage || go.disabled;
      updateControlHint(go, $("i-disabled"), lockMessage || (phase === "idle" && !canStake(bet) ? "Not enough credits for the selected bet." :
        phase === "play" ? "The round is in progress." : ""));
      $("i-shuffle").disabled = !!lockMessage || phase === "play";
      $("i-skip").disabled = !!lockMessage || phase !== "play";
      $("i-shuffle").title = lockMessage || (phase === "play" ? "Finish this round before shuffling." : "Create a new card for free.");
      $("i-skip").title = lockMessage || (phase === "play" ? "Reveal all remaining calls." : "Skip is available during a round.");
    }
    function recent() {
      let box = $("i-recent"); box.innerHTML = "";
      called.slice(-8).reverse().forEach(function (n) { let s = document.createElement("span"); s.textContent = letterFor(n) + n; box.appendChild(s); });
    }
    function callNext() {
      if (phase !== "play") return;
      let n = queue.shift();
      called.push(n); marked[n] = true;
      $("i-ball").textContent = letterFor(n) + n;
      $("i-count").textContent = called.length + " / " + MAX_BALLS;
      recent();
      let found = completedPatterns();
      drawCard();
      drawCalledBoard();
      if (done.blackout || called.length >= MAX_BALLS) { finish(); return; }
      let message = "Called " + letterFor(n) + n + ".";
      if (found.length) message += " Completed: " + found.map(function (pattern) { return pattern.name; }).join(", ") + ".";
      setMsg(msg, message, found.length ? "win" : "");
      saveRoundState();
    }
    function loop() {
      timer = setTimeout(function () { callNext(); if (phase === "play") loop(); }, reduce ? 120 : 650);
    }
    function start() {
      if (!syncBeforePlay()) return;
      if (phase === "done") { newCard(); setCredits(wallet.credits); return; }
      if (phase !== "idle" || !canStake(bet)) return;
      stakeNow = bet; done = {}; patternAwards = []; totalPayout = 0;
      queue = []; let pool = []; for (let n = 1; n <= 75; n++) pool.push(n);
      queue = shuffle(pool).slice(0, MAX_BALLS);
      called = []; marked = { 0: true }; phase = "play";
      $("i-last").textContent = "0"; $("i-last").classList.remove("win-text");
      wallet.credits -= bet;
      saveRoundState();
      setMsg(msg, "Good luck. Calling numbers...", "");
      refreshAll();
      loop();
    }
    function skip() {
      if (!syncBeforePlay()) return;
      if (phase !== "play") return;
      clearTimeout(timer);
      while (phase === "play") callNext();
    }
    function finish() {
      clearTimeout(timer);
      phase = "done";
      let net = totalPayout - stakeNow;
      window.MangoCasino.recordHistory("bingo", {
        called: called.slice(), bet: stakeNow, payout: totalPayout, net: net,
        outcome: net > 0 ? "win" : net < 0 ? "loss" : "push"
      });
      if (net > 0) {
        reportWin(net);
        recordGame("win", 0);
        playSound("win");
        $("i-last").textContent = "+" + net.toLocaleString(); $("i-last").classList.add("win-text");
        setMsg(msg, "Round complete. " + patternAwards.length + " pattern" + (patternAwards.length === 1 ? "" : "s") + " paid " + totalPayout.toLocaleString() + " credits. Net +" + net.toLocaleString() + ".", "win");
      } else if (net === 0) {
        recordGame("push", 0);
        playSound("deal");
        $("i-last").textContent = "Push"; $("i-last").classList.remove("win-text");
        setMsg(msg, "Round complete. Your stake was returned (push).", "");
      } else {
        recordGame("loss", stakeNow - totalPayout);
        playSound("loss");
        $("i-last").textContent = "0"; $("i-last").classList.remove("win-text");
        setMsg(msg, "Round complete. No patterns completed in " + called.length + " balls. Lost " + stakeNow.toLocaleString() + " credits.", "loss");
      }
      forgetRound("bingo");
      setCredits(wallet.credits + totalPayout);
    }
    function renderHistory() {
      let list = $("i-history");
      list.textContent = "";
      let history = window.MangoCasino.getHistory("bingo");
      if (!history.length) {
        let empty = document.createElement("li"); empty.className = "empty"; empty.textContent = "No rounds yet.";
        list.appendChild(empty);
        return;
      }
      history.forEach(function (entry) {
        let item = document.createElement("li");
        let summary = document.createElement("span");
        let result = document.createElement("span");
        summary.className = "history-detail";
        summary.textContent = entry.called.length + " calls · Bet " + entry.bet.toLocaleString();
        result.className = "history-result d" + (entry.net > 0 ? " up" : entry.net < 0 ? " down" : "");
        result.textContent = entry.net > 0 ? "Won +" + entry.net.toLocaleString() :
          entry.net < 0 ? "Lost " + Math.abs(entry.net).toLocaleString() : "Push";
        let calls = document.createElement("details");
        let callsTitle = document.createElement("summary");
        let callsList = document.createElement("span");
        callsTitle.textContent = "Numbers called";
        callsList.textContent = entry.called.map(function (number) {
          return LETTERS[Math.floor((number - 1) / 15)] + number;
        }).join(", ");
        calls.appendChild(callsTitle); calls.appendChild(callsList);
        item.appendChild(summary); item.appendChild(result); item.appendChild(calls); list.appendChild(item);
      });
    }
    function validBingoCard(value) {
      if (!Array.isArray(value) || value.length !== 25 || value[12] !== 0) return false;
      let seen = {};
      return value.every(function (number, index) {
        if (index === 12) return number === 0;
        let column = index % 5;
        if (!isCount(number) || number < 1 + 15 * column || number > 15 + 15 * column || seen[number]) return false;
        seen[number] = true;
        return true;
      });
    }
    function restoreRound(saved) {
      if (saved === undefined || saved === null) return;
      let validDraws = Array.isArray(saved.called) && saved.called.length <= MAX_BALLS &&
        saved.called.every(function (number) { return isCount(number) && number >= 1 && number <= 75; }) &&
        Array.isArray(saved.queue) && saved.queue.length === MAX_BALLS - saved.called.length &&
        saved.queue.every(function (number) { return isCount(number) && number >= 1 && number <= 75; });
      let drawn = {};
      if (validDraws) {
        saved.called.concat(saved.queue).forEach(function (number) { drawn[number] = (drawn[number] || 0) + 1; });
        validDraws = Object.keys(drawn).length === MAX_BALLS &&
          Object.keys(drawn).every(function (number) { return drawn[number] === 1; });
      }
      if (saved.phase !== "play" || !isValidBet(saved.bet) || !isValidBet(saved.stakeNow) ||
          !validBingoCard(saved.card) || !validDraws ||
          !Array.isArray(saved.awards) || !isCount(saved.totalPayout)) {
        discardRound("bingo");
        return;
      }
      let restoredAwards = [], restoredDone = {}, restoredTotal = 0;
      for (let i = 0; i < saved.awards.length; i++) {
        let item = saved.awards[i];
        let pattern = isRecord(item) && PATTERNS.filter(function (candidate) { return candidate.id === item.id; })[0];
        if (!pattern || restoredDone[item.id] || !isCount(item.balls) || item.balls < 1 || item.balls > saved.called.length) {
          discardRound("bingo");
          return;
        }
        let multiplier = pattern.kind === "line" ? lineMultiplier(item.balls) : pattern.pay;
        if (item.multiplier !== multiplier || item.amount !== multiplier * saved.stakeNow) {
          discardRound("bingo");
          return;
        }
        restoredDone[item.id] = true;
        restoredTotal += item.amount;
        restoredAwards.push({
          id: pattern.id, name: pattern.name, cells: pattern.cells, color: pattern.color,
          multiplier: multiplier, balls: item.balls, amount: item.amount
        });
      }
      if (restoredTotal !== saved.totalPayout) {
        discardRound("bingo");
        return;
      }
      bet = saved.bet; card = saved.card.slice(); called = saved.called.slice(); queue = saved.queue.slice();
      stakeNow = saved.stakeNow; patternAwards = restoredAwards; done = restoredDone; totalPayout = restoredTotal;
      marked = { 0: true };
      called.forEach(function (number) { marked[number] = true; });
      phase = "play";
      drawCard(); recent(); drawCalledBoard(); renderPatternAwards();
      setMsg(msg, "Round restored. Calling numbers...", "");
      refreshAll();
      loop();
    }
    function resetRound() {
      clearTimeout(timer);
      timer = null;
      newCard();
    }
    $("i-go").addEventListener("click", start);
    $("i-skip").addEventListener("click", skip);
    $("i-shuffle").addEventListener("click", function () {
      if (syncBeforePlay() && phase !== "play") { newCard(); render(); }
    });
    $("i-help-open").addEventListener("click", function () { $("i-help-dialog").showModal(); });
    $("i-help-close").addEventListener("click", function () { $("i-help-dialog").close(); });
    buildCalledBoard();
    newCard();
    modules.push({
      id: "bingo",
      render: render,
      restoreRound: restoreRound,
      resetRound: resetRound,
      isRunning: function () { return phase === "play"; },
    });
  })();
