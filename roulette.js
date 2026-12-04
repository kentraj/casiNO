  /* ---------- ROULETTE ---------- */
  (function () {

    const { $, CHIP_VALUES, reduce, modules, wallet, isRecord, isCount,
      saveRound, forgetRound, discardRound, setCredits, reportWin, recordGame,
      playSound, refreshAll, setMsg, makeBetChips, getSelection, setSelection,
      syncBeforePlay, playLockMessage, getRouletteData, setRouletteData } = window.MangoCasino;
    const REDS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
    const CHIPS = CHIP_VALUES;
    const MAX_TOTAL = 20000;
    const DOZENS = [
      { k: "d1", label: "1st 12", mult: 3 }, { k: "d2", label: "2nd 12", mult: 3 }, { k: "d3", label: "3rd 12", mult: 3 }
    ];
    const OUTSIDE = [
      { k: "low", label: "1–18", mult: 2 }, { k: "even", label: "Even", mult: 2 }, { k: "red", label: "Red", mult: 2 },
      { k: "black", label: "Black", mult: 2 }, { k: "odd", label: "Odd", mult: 2 }, { k: "high", label: "19–36", mult: 2 }
    ];
    let rouletteSaved = getRouletteData();
    let chip = getSelection("roulette", 5), bets = {}, placed = [],
      lastBets = {}, spinning = false, wheelTimers = [];
    let spotEls = {};
    let msg = $("r-msg");
    let resultToastTimer = null;
    let resultToast = $("r-result-toast");
    const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
    const SVG_NS = "http://www.w3.org/2000/svg";
    let wheelSvg = $("r-wheel"), wheelRotor = null, ballOrbit = null, ballDrop = null;
    let pocketEls = {}, selectedPocket = null, wheelRotation = 0, ballRotation = 0;
    const wheelSlice = 360 / WHEEL.length;
    function colorOf(n) { return n === 0 ? "z" : (REDS.indexOf(n) >= 0 ? "r" : "b"); }
    function svgEl(tag, attrs, parent) {
      let el = document.createElementNS(SVG_NS, tag);
      for (let key in attrs) el.setAttribute(key, attrs[key]);
      if (parent) parent.appendChild(el);
      return el;
    }
    function pointAt(radius, angle) {
      let rad = angle * Math.PI / 180;
      return { x: 200 + radius * Math.cos(rad), y: 200 + radius * Math.sin(rad) };
    }
    function buildWheel() {
      let defs = svgEl("defs", {}, wheelSvg);
      let wood = svgEl("radialGradient", { id: "wheel-wood", cx: "42%", cy: "35%", r: "70%" }, defs);
      svgEl("stop", { offset: "0%", "stop-color": "#e9bd7a" }, wood);
      svgEl("stop", { offset: "100%", "stop-color": "#a8662f" }, wood);
      let gold = svgEl("linearGradient", { id: "wheel-gold", x1: "0", y1: "0", x2: "1", y2: "1" }, defs);
      svgEl("stop", { offset: "0%", "stop-color": "#ffe18b" }, gold);
      svgEl("stop", { offset: "52%", "stop-color": "#c98735" }, gold);
      svgEl("stop", { offset: "100%", "stop-color": "#f8d36e" }, gold);

      wheelRotor = svgEl("g", { "class": "wheel-rotor" }, wheelSvg);
      svgEl("circle", { cx: 200, cy: 200, r: 195, fill: "url(#wheel-gold)", stroke: "#70451f", "stroke-width": 3 }, wheelRotor);
      svgEl("circle", { cx: 200, cy: 200, r: 185, fill: "#173d29", stroke: "#f5d276", "stroke-width": 3 }, wheelRotor);
      svgEl("circle", { cx: 200, cy: 200, r: 179, fill: "#247440", stroke: "#9e692c", "stroke-width": 2 }, wheelRotor);

      WHEEL.forEach(function (number, index) {
        let mid = -90 + index * wheelSlice;
        let start = mid - wheelSlice / 2, end = mid + wheelSlice / 2;
        let outerStart = pointAt(176, start), outerEnd = pointAt(176, end);
        let innerEnd = pointAt(120, end), innerStart = pointAt(120, start);
        let path = svgEl("path", {
          d: "M " + outerStart.x + " " + outerStart.y +
            " A 176 176 0 0 1 " + outerEnd.x + " " + outerEnd.y +
            " L " + innerEnd.x + " " + innerEnd.y +
            " A 120 120 0 0 0 " + innerStart.x + " " + innerStart.y + " Z",
          fill: number === 0 ? "#22864a" : colorOf(number) === "r" ? "#c52d3a" : "#1c2028",
          stroke: "#d4a450", "stroke-width": 1.5, "class": "wheel-pocket",
          "data-number": number
        }, wheelRotor);
        pocketEls[number] = path;
        let label = pointAt(148, mid);
        let text = svgEl("text", {
          x: label.x, y: label.y + 5, "text-anchor": "middle",
          "font-size": 17, "font-weight": 700, fill: "#fffaf0",
          transform: "rotate(" + (mid + 90) + " " + label.x + " " + label.y + ")"
        }, wheelRotor);
        text.textContent = number;
      });

      svgEl("circle", { cx: 200, cy: 200, r: 120, fill: "#237440", stroke: "url(#wheel-gold)", "stroke-width": 4 }, wheelRotor);
      svgEl("circle", { cx: 200, cy: 200, r: 113, fill: "url(#wheel-wood)", stroke: "#f1c36d", "stroke-width": 3 }, wheelRotor);
      for (let angle = 0; angle < 360; angle += 45) {
        let inner = pointAt(30, angle), outer = pointAt(105, angle);
        svgEl("line", { x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y, stroke: "#f4ce86", "stroke-width": 2, opacity: 0.7 }, wheelRotor);
      }
      svgEl("circle", { cx: 200, cy: 200, r: 43, fill: "url(#wheel-gold)", stroke: "#ffe394", "stroke-width": 4 }, wheelRotor);
      svgEl("circle", { cx: 200, cy: 200, r: 31, fill: "url(#wheel-wood)", stroke: "#ab6c2e", "stroke-width": 2 }, wheelRotor);
      svgEl("path", { d: "M 200 4 L 190 22 L 210 22 Z", fill: "#ffe18b", stroke: "#73491f", "stroke-width": 2 }, wheelSvg);

      ballOrbit = svgEl("g", { "class": "ball-orbit" }, wheelSvg);
      ballDrop = svgEl("g", { "class": "ball-drop" }, ballOrbit);
      svgEl("circle", { cx: 200, cy: 19, r: 9, fill: "#75491e", opacity: 0.6, transform: "translate(2 3)" }, ballDrop);
      svgEl("circle", { cx: 200, cy: 19, r: 7, fill: "#fff4d2", stroke: "#c89243", "stroke-width": 2 }, ballDrop);
    }
    buildWheel();
    function wins(k, n) {
      if (k.charAt(0) === "n") return n === parseInt(k.slice(1), 10);
      if (n === 0) return false;
      switch (k) {
        case "red": return colorOf(n) === "r";
        case "black": return colorOf(n) === "b";
        case "odd": return n % 2 === 1;
        case "even": return n % 2 === 0;
        case "low": return n <= 18;
        case "high": return n >= 19;
        case "d1": return n <= 12;
        case "d2": return n >= 13 && n <= 24;
        case "d3": return n >= 25;
        case "col1": return n !== 0 && n % 3 === 1;
        case "col2": return n !== 0 && n % 3 === 2;
        case "col3": return n !== 0 && n % 3 === 0;
      }
      return false;
    }
    function multOf(k) {
      if (k.charAt(0) === "n") return 36;
      if (k.charAt(0) === "c" && k.indexOf("col") === 0) return 3;
      for (let d = 0; d < DOZENS.length; d++) if (DOZENS[d].k === k) return DOZENS[d].mult;
      for (let i = 0; i < OUTSIDE.length; i++) if (OUTSIDE[i].k === k) return OUTSIDE[i].mult;
      return 0;
    }
    function saveRoundState(result) {
      saveRound("roulette", {
        phase: spinning ? "spinning" : "bet",
        result: spinning ? result : null,
        chip: chip,
        bets: bets,
        placed: placed,
        lastBets: lastBets,
        history: (renderHist.items || []).slice(0, 12)
      });
    }
    function mkSpot(k, label, cls, parent) {
      let b = document.createElement("button");
      b.type = "button"; b.className = "spot " + (cls || ""); b.setAttribute("data-k", k);
      b.setAttribute("data-label", label);
      if (k === "col1" || k === "col2" || k === "col3") b.setAttribute("aria-label", "Column " + k.slice(-1) + ", 2 to 1");
      else b.setAttribute("aria-label", label);
      b.innerHTML = '<span class="lbl">' + label + '</span><span class="chip-stack" aria-hidden="true"></span><span class="stake" hidden></span>';
      b.addEventListener("click", function () { place(k); });
      if (k.charAt(0) === "n") {
        let number = parseInt(k.slice(1), 10);
        if (number > 0) {
          b.style.gridColumn = (Math.floor((number - 1) / 3) + 2);
          b.style.gridRow = 3 - ((number - 1) % 3);
          b.style.setProperty("--mobile-column", ((number - 1) % 3) + 1);
          b.style.setProperty("--mobile-row", Math.floor((number - 1) / 3) + 2);
        } else {
          b.style.gridColumn = 1;
          b.style.gridRow = "1 / 4";
          b.style.setProperty("--mobile-row", 1);
        }
      } else if (k.indexOf("col") === 0) {
        b.style.gridColumn = 14;
        b.style.gridRow = k === "col3" ? 1 : k === "col2" ? 2 : 3;
        b.style.setProperty("--mobile-column", k.slice(-1));
        b.style.setProperty("--mobile-row", 14);
      }
      parent.appendChild(b);
      spotEls[k] = b;
    }
    mkSpot("n0", "0", "z", $("r-nums"));
    for (let n = 1; n <= 36; n++) mkSpot("n" + n, String(n), colorOf(n), $("r-nums"));
    mkSpot("col3", "2 to 1", "", $("r-nums"));
    mkSpot("col2", "2 to 1", "", $("r-nums"));
    mkSpot("col1", "2 to 1", "", $("r-nums"));
    DOZENS.forEach(function (o) { mkSpot(o.k, o.label, "", $("r-dozens")); });
    OUTSIDE.forEach(function (o) { mkSpot(o.k, o.label, "", $("r-out")); });
    lastBets = validBets(rouletteSaved.lastBets) ? rouletteSaved.lastBets : {};

    renderHist.items = rouletteSaved.recent;
    let undoGroup = 0;
    let updateChips = makeBetChips($("r-chips"), CHIPS, function () { return chip; }, function (v) {
      chip = v; setSelection("roulette", v); refreshAll();
    }, function () { return spinning; }, $("r-quick-bets"));
    function total() { let t = 0; for (let k in bets) t += bets[k]; return t; }
    function place(k) {
      if (!syncBeforePlay()) {
        setMsg(msg, playLockMessage() || "Could not sync credits. Check browser storage and try again.", "loss");
        return;
      }
      if (spinning) return;
      if (chip > wallet.credits) {
        setMsg(msg, "Not enough credits for that bet.", "loss");
        return;
      }
      if (total() + chip > MAX_TOTAL) {
        setMsg(msg, "Table limit: " + MAX_TOTAL.toLocaleString() + " credits maximum.", "loss");
        return;
      }
      wallet.credits -= chip;
      bets[k] = (bets[k] || 0) + chip;
      placed.push({ k: k, a: chip });
      saveRoundState(null);
      refreshAll();
    }
    function undo() {
      if (!syncBeforePlay()) {
        setMsg(msg, playLockMessage() || "Could not sync credits. Check browser storage and try again.", "loss");
        return;
      }
      if (spinning || !placed.length) return;
      let last = placed[placed.length - 1];
      let undone = last.group === undefined ? [placed.pop()] : placed.filter(function (item) { return item.group === last.group; });
      if (last.group !== undefined) placed = placed.filter(function (item) { return item.group !== last.group; });
      let refund = 0;
      undone.forEach(function (item) {
        bets[item.k] -= item.a;
        if (bets[item.k] <= 0) delete bets[item.k];
        refund += item.a;
      });
      saveRoundState(null);
      setCredits(wallet.credits + refund);
    }
    function clearBets() {
      if (!syncBeforePlay()) {
        setMsg(msg, playLockMessage() || "Could not sync credits. Check browser storage and try again.", "loss");
        return;
      }
      if (spinning) return;
      let t = total(); bets = {}; placed = [];
      saveRoundState(null);
      setCredits(wallet.credits + t);
    }
    function repeat() {
      if (!syncBeforePlay()) {
        setMsg(msg, playLockMessage() || "Could not sync credits. Check browser storage and try again.", "loss");
        return;
      }
      if (spinning) return;
      let need = 0; for (let k in lastBets) need += lastBets[k];
      let have = total();
      if (!need) return;
      if (need > wallet.credits + have) {
        setMsg(msg, "Not enough credits to repeat the last bets.", "loss");
        return;
      }
      let refund = have; bets = {}; placed = [];
      wallet.credits += refund - need;
      for (let j in lastBets) { bets[j] = lastBets[j]; placed.push({ k: j, a: lastBets[j] }); }
      saveRoundState(null);
      refreshAll();
    }
    function renderHist() {
      let h = $("r-hist");
      h.innerHTML = "";
      (renderHist.items || []).forEach(function (n) {
        let d = document.createElement("span"); d.className = "dot " + colorOf(n); d.textContent = n; h.appendChild(d);
      });
    }
    function updateRouletteStats() {
      let items = renderHist.items || [];
      let red = 0, black = 0, green = 0;
      items.forEach(function (n) {
        if (n === 0) green++; else if (colorOf(n) === "r") red++; else black++;
      });
      $("r-colors").textContent = red + " / " + black + " / " + green;
      $("r-count").textContent = items.length;
    }
    function renderRoundHistory() {
      let list = $("r-round-hist");
      list.textContent = "";
      let history = window.MangoCasino.getHistory("roulette");
      if (!history.length) {
        let empty = document.createElement("li"); empty.className = "empty"; empty.textContent = "No spins yet.";
        list.appendChild(empty);
        return;
      }
      history.forEach(function (entry) {
        let item = document.createElement("li");
        let summary = document.createElement("span");
        let result = document.createElement("span");
        summary.className = "history-detail";
        summary.textContent = entry.number + " " + entry.color[0].toUpperCase() + entry.color.slice(1) +
          " · Bet " + entry.bet.toLocaleString();
        result.className = "history-result d" + (entry.net > 0 ? " up" : entry.net < 0 ? " down" : "");
        result.textContent = entry.net > 0 ? "Won +" + entry.net.toLocaleString() :
          entry.net < 0 ? "Lost " + Math.abs(entry.net).toLocaleString() : "Push";
        item.appendChild(summary); item.appendChild(result); list.appendChild(item);
      });
    }
    function doubleBets() {
      if (!syncBeforePlay()) {
        setMsg(msg, playLockMessage() || "Could not sync credits. Check browser storage and try again.", "loss");
        return;
      }
      if (spinning || !total() || wallet.credits < total() || total() * 2 > MAX_TOTAL) return;
      let oldTotal = total();
      wallet.credits -= oldTotal;
      let group = ++undoGroup;
      for (let k in bets) {
        placed.push({ k: k, a: bets[k], group: group });
        bets[k] *= 2;
      }
      saveRoundState(null);
      refreshAll();
    }
    function render() {
      chip = getSelection("roulette", chip);
      if (!spinning && total() === 0 && !placed.length) {
        rouletteSaved = getRouletteData();
        renderHist.items = rouletteSaved.recent;
        lastBets = validBets(rouletteSaved.lastBets) ? rouletteSaved.lastBets : {};
      }
      updateChips();
      $("r-chip-current").textContent = chip.toLocaleString();
      for (let k in spotEls) {
        let spot = spotEls[k], st = spot.querySelector(".stake"), stack = spot.querySelector(".chip-stack"), a = bets[k] || 0;
        st.hidden = !a; st.textContent = a || "";
        let individual = placed.filter(function (item) { return item.k === k; }).map(function (item) { return item.a; });
        if (!individual.length && a) individual = [a];
        let visible = individual.slice(-3), denomination = visible.length ? visible[visible.length - 1] : 0;
        if (CHIPS.indexOf(denomination) < 0 && denomination) denomination = CHIPS.filter(function (value) { return value <= denomination; }).pop() || CHIPS[0];
        st.className = "stake" + (a ? " c" + denomination : "");
        stack.innerHTML = "";
        visible.forEach(function (value, index) {
          let chipEl = document.createElement("i");
          let color = CHIPS.indexOf(value) >= 0 ? value : CHIPS.filter(function (v) { return v <= value; }).pop() || CHIPS[0];
          chipEl.className = "stack-chip c" + color;
          chipEl.style.setProperty("--stack-y", (-2 * index) + "px");
          chipEl.style.setProperty("--stack-x", ((index - (visible.length - 1) / 2) * 5) + "px");
          stack.appendChild(chipEl);
        });
        let lockMessage = playLockMessage();
        spot.disabled = !!lockMessage || spinning;
        spot.title = lockMessage || (spinning ? "Wait for the wheel to stop." : a ? "Stake: " + a.toLocaleString() + " credits." : "Place a chip on this bet.");
        spot.setAttribute("aria-label", spot.getAttribute("data-label") + (a ? ", stake " + a.toLocaleString() + " credits" : ""));
      }
      let t = total();
      $("r-total").textContent = t.toLocaleString();
      let hasLast = false; for (let q in lastBets) hasLast = true;
      let repeatNeed = 0; for (let q in lastBets) repeatNeed += lastBets[q];
      let repeatAffordable = repeatNeed <= wallet.credits + t;
      let lockMessage = playLockMessage();
      let spinReason = spinning ? "The wheel is spinning." : t === 0 ? "Place a bet to spin." : "";
      $("r-spin").disabled = !!lockMessage || !!spinReason; $("r-spin").title = lockMessage || spinReason;
      $("r-spin-hint").hidden = !spinReason; $("r-spin-hint").textContent = spinReason;
      $("r-undo").disabled = !!lockMessage || spinning || !placed.length;
      $("r-undo").title = lockMessage || (spinning ? "Wait for the wheel to stop." : !placed.length ? "No chip placement to undo." : "");
      $("r-clear").disabled = !!lockMessage || spinning || !t;
      $("r-clear").title = lockMessage || (spinning ? "Wait for the wheel to stop." : !t ? "There are no bets to clear." : "");
      $("r-repeat").disabled = !!lockMessage || spinning || !hasLast || !repeatAffordable;
      $("r-repeat").title = lockMessage || (spinning ? "Wait for the wheel to stop." : !hasLast ? "There are no previous bets to repeat." :
        !repeatAffordable ? "Not enough credits to repeat the last bets." : "");
      $("r-double").disabled = !!lockMessage || spinning || !t || wallet.credits < t || t * 2 > MAX_TOTAL;
      $("r-double").title = lockMessage || (spinning ? "Wait for the wheel to stop." : !t ? "Place bets before doubling them." :
        wallet.credits < t ? "Not enough credits to double the current bets." :
        t * 2 > MAX_TOTAL ? "Doubling would exceed the 20,000-credit table limit." : "");
      renderHist();
      updateRouletteStats();
      renderRoundHistory();
    }
    function land(n) {
      let ball = $("r-ball");
      ball.textContent = n;
      $("r-wheel-desc").textContent = "The European roulette wheel stopped with " + n + " in the winning pocket.";
      selectedPocket = pocketEls[n];
      selectedPocket.classList.add("winner");
      (renderHist.items = renderHist.items || []).unshift(n);
      renderHist.items = renderHist.items.slice(0, 12);
      let payout = 0, staked = total();
      for (let pocket in spotEls) spotEls[pocket].classList.remove("nhit");
      for (let k in bets) {
        spotEls[k].classList.remove("hit");
        if (wins(k, n)) { payout += bets[k] * multOf(k); spotEls[k].classList.add("hit"); }
      }
      if (spotEls["n" + n]) spotEls["n" + n].classList.add("nhit");
      let net = payout - staked;
      window.MangoCasino.recordHistory("roulette", {
        number: n,
        color: n === 0 ? "green" : colorOf(n) === "r" ? "red" : "black",
        bet: staked, net: net, outcome: net > 0 ? "win" : net < 0 ? "loss" : "push"
      });
      let nm = n + (n === 0 ? " (green)" : colorOf(n) === "r" ? " (red)" : " (black)");
      if (net > 0) {
        reportWin(net);
        recordGame("win", 0);
        playSound("win");
      } else if (net === 0) {
        recordGame("push", 0);
        playSound("deal");
      } else {
        recordGame("loss", staked - payout);
        playSound("loss");
      }
      let resultMessage = "Landed on " + nm + ". " + (payout > 0 ? "Paid " + payout + (net >= 0 ? ", net +" + net : ", net " + net) + "." : "No winning bets.");
      setMsg(msg, resultMessage, net > 0 ? "win" : net < 0 ? "loss" : "");
      $("r-result-number").textContent = n;
      $("r-result-number").className = "roulette-result-number " + colorOf(n);
      $("r-result-message").textContent = resultMessage;
      resultToast.hidden = false;
      clearTimeout(resultToastTimer);
      resultToastTimer = setTimeout(function () { resultToast.hidden = true; }, 4500);
      lastBets = Object.assign({}, bets); bets = {}; placed = []; spinning = false;
      setRouletteData(renderHist.items, lastBets);
      wheelTimers.forEach(clearTimeout); wheelTimers = [];
      forgetRound("roulette");
      setCredits(wallet.credits + payout);
      setTimeout(function () { for (let s in spotEls) spotEls[s].classList.remove("hit"); }, 2600);
    }
    function spin() {
      if (!syncBeforePlay()) {
        setMsg(msg, playLockMessage() || "Could not sync credits. Check browser storage and try again.", "loss");
        return;
      }
      if (spinning || total() === 0) return;
      if (window.matchMedia("(max-width: 800px)").matches) {
        document.querySelector(".roulette-wheel").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      }
      clearTimeout(resultToastTimer);
      resultToast.hidden = true;
      spinning = true;
      playSound("spin");
      for (let s in spotEls) spotEls[s].classList.remove("hit", "nhit");
      if (selectedPocket) selectedPocket.classList.remove("winner");
      selectedPocket = null;
      setMsg(msg, "No more bets...", "");
      refreshAll();
      let result = Math.floor(Math.random() * 37);
      saveRoundState(result);
      let index = WHEEL.indexOf(result);
      let targetAngle = ((-index * wheelSlice) % 360 + 360) % 360;
      let minimumRotation = wheelRotation + 5 * 360;
      let correction = (targetAngle - (minimumRotation % 360) + 360) % 360;
      wheelRotation = minimumRotation + correction;
      ballRotation -= 6 * 360;
      let duration = reduce ? 300 : 6000;
      wheelRotor.style.transitionDuration = duration + "ms";
      ballOrbit.style.transitionDuration = duration + "ms";
      ballDrop.style.transition = "none";
      ballDrop.style.transform = "translate(0px, 0px)";
      void ballDrop.getBoundingClientRect();
      wheelRotor.style.transform = "rotate(" + wheelRotation + "deg)";
      ballOrbit.style.transform = "rotate(" + ballRotation + "deg)";
      let dropTimer = setTimeout(function () {
        ballDrop.style.transition = "transform 250ms ease-in";
        ballDrop.style.transform = "translate(0px, 24px)";
      }, Math.max(0, duration - 250));
      let landTimer = setTimeout(function () { land(result); }, duration);
      wheelTimers.push(dropTimer, landTimer);
    }
    function validBets(value) {
      if (!isRecord(value)) return false;
      let sum = 0;
      for (let key in value) {
        if (!spotEls[key] || !isCount(value[key]) || value[key] < 1) return false;
        sum += value[key];
      }
      return sum <= MAX_TOTAL;
    }
    function restoreRound(saved) {
      if (saved === undefined || saved === null) return;
      let validHistory = Array.isArray(saved.history) && saved.history.length <= 12 &&
        saved.history.every(function (n) { return isCount(n) && n <= 36; });
      let validPlaced = Array.isArray(saved.placed) && saved.placed.length <= MAX_TOTAL / 5 &&
        saved.placed.every(function (item) {
          return isRecord(item) && !!spotEls[item.k] && isCount(item.a) && item.a > 0 &&
            (item.group === undefined || isCount(item.group));
        });
      let validLast = isRecord(saved.lastBets) && validBets(saved.lastBets);
      let isSpinning = saved.phase === "spinning" && isCount(saved.result) && saved.result <= 36;
      if ((saved.phase !== "bet" && !isSpinning) || CHIPS.indexOf(saved.chip) < 0 ||
          !validBets(saved.bets) || !validPlaced || !validLast || !validHistory) {
        discardRound("roulette");
        return;
      }
      chip = saved.chip; bets = saved.bets; placed = saved.placed; lastBets = saved.lastBets;
      renderHist.items = saved.history.slice();
      undoGroup = placed.reduce(function (max, item) { return item.group === undefined ? max : Math.max(max, item.group); }, 0);
      if (isSpinning) {
        spinning = true;
        positionWheel(saved.result);
        land(saved.result);
      } else {
        spinning = false;
        refreshAll();
      }
    }
    function resetRound() {
      wheelTimers.forEach(clearTimeout); wheelTimers = [];
      rouletteSaved = getRouletteData();
      bets = {}; placed = []; lastBets = rouletteSaved.lastBets; spinning = false;
      renderHist.items = rouletteSaved.recent;
    }
    function positionWheel(number) {
      let index = WHEEL.indexOf(number);
      let targetAngle = ((-index * wheelSlice) % 360 + 360) % 360;
      wheelRotation = targetAngle;
      ballRotation = 0;
      wheelRotor.style.transitionDuration = "0ms";
      ballOrbit.style.transitionDuration = "0ms";
      ballDrop.style.transition = "none";
      wheelRotor.style.transform = "rotate(" + wheelRotation + "deg)";
      ballOrbit.style.transform = "rotate(" + ballRotation + "deg)";
      ballDrop.style.transform = "translate(0px, 24px)";
      selectedPocket = pocketEls[number];
    }
    $("r-spin").addEventListener("click", spin);
    $("r-undo").addEventListener("click", undo);
    $("r-clear").addEventListener("click", clearBets);
    $("r-repeat").addEventListener("click", repeat);
    $("r-double").addEventListener("click", doubleBets);
    modules.push({
      id: "roulette",
      render: render,
      restoreRound: restoreRound,
      resetRound: resetRound,
      isRunning: function () { return spinning; },
      hasPendingStake: function () { return spinning || total() > 0; },
      onDeactivate: function () { if (!spinning && total() > 0) clearBets(); },
    });
  })();

