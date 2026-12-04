  /* ---------- BLACKJACK ---------- */
  (function () {

    const { $, MAX_GAME_BET, CHIP_VALUES, reduce, modules, wallet, isRecord, isCount, isValidBet,
      saveRound, forgetRound, discardRound, setCredits, reportWin, recordGame, playSound,
      refreshAll, shuffle, setMsg, canStake, makeBetChips, updateControlHint,
      getSelection, setSelection, syncBeforePlay, playLockMessage } = window.MangoCasino;
    const SUITS = ["♠", "♥", "♦", "♣"];
    const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
    const DECKS = 4, CUT_CARD = 52;
    const BETS = CHIP_VALUES;
    let bet = getSelection("blackjack", 10), stake = 0, phase = "bet", hideHole = false;
    let deck = [], player = [], dealer = [], dealerTimer = null;
    let msg = $("b-msg");
    function newDeck() {
      deck = [];
      for (let n = 0; n < DECKS; n++) {
        SUITS.forEach(function (s) { RANKS.forEach(function (r) { deck.push({ r: r, s: s }); }); });
      }
      shuffle(deck);
    }
    function draw() {
      if (deck.length === 0) newDeck();
      return deck.pop();
    }
    function val(h) {
      let t = 0, aces = 0;
      h.forEach(function (c) {
        if (c.r === "A") { aces++; t += 11; }
        else if (c.r === "J" || c.r === "Q" || c.r === "K" || c.r === "10") t += 10;
        else t += parseInt(c.r, 10);
      });
      while (t > 21 && aces) { t -= 10; aces--; }
      return t;
    }
    function isBJ(h) { return h.length === 2 && val(h) === 21; }
    function saveRoundState() {
      saveRound("blackjack", {
        phase: phase, bet: bet, stake: stake, hideHole: hideHole,
        deck: deck.slice(), player: player.slice(), dealer: dealer.slice()
      });
    }
    function validCards(cards, maxLength) {
      return Array.isArray(cards) && cards.length <= maxLength && cards.every(function (card) {
        return isRecord(card) && RANKS.indexOf(card.r) >= 0 && SUITS.indexOf(card.s) >= 0;
      });
    }
    function cardEl(c, back) {
      let d = document.createElement("div");
      d.className = "card" + (back ? " back" : (c.s === "♥" || c.s === "♦" ? " red" : ""));
      d.setAttribute("data-card", c.r + c.s);
      d.innerHTML = '<span class="r">' + c.r + '</span><span class="s">' + c.s + '</span>';
      return d;
    }
    function fillHand(el, cards, hideSecond) {
      let existing = Array.prototype.slice.call(el.children);
      cards.forEach(function (c, i) {
        let back = hideSecond && i === 1, current = existing[i], key = c.r + c.s;
        if (current && current.getAttribute("data-card") === key && current.classList.contains("back") === back) return;
        let card = cardEl(c, back);
        if (current && current.getAttribute("data-card") === key && current.classList.contains("back") && !back) {
          card.classList.add("flipped");
          el.replaceChild(card, current);
        } else {
          card.classList.add("deal-in");
          card.style.animationDelay = Math.min(i, 4) * 80 + "ms";
          if (current) el.replaceChild(card, current);
          else el.appendChild(card);
        }
      });
      while (el.children.length > cards.length) el.removeChild(el.lastChild);
    }
    let updateChips = makeBetChips($("b-bets"), BETS, function () { return bet; }, function (v) {
      bet = v; setSelection("blackjack", v); refreshAll();
    }, function () { return phase === "play" || phase === "dealer"; }, $("b-quick-bets"), MAX_GAME_BET);
    function render() {
      bet = getSelection("blackjack", bet);
      updateChips();
      $("b-betshow").textContent = (stake || bet).toLocaleString();
      $("b-bet-note").textContent = stake > bet ? "(doubled)" : "";
      renderHistory();
      if (phase === "bet") setMsg(msg, "Bet " + bet.toLocaleString() + " · press Deal", "");
      fillHand($("b-dealer"), dealer, hideHole);
      fillHand($("b-player"), player, false);
      $("b-dtotal").textContent = dealer.length ? (hideHole ? val([dealer[0]]) : val(dealer)) : "";
      $("b-ptotal").textContent = player.length ? val(player) : "";
      let playing = phase === "play";
      let lockMessage = playLockMessage();
      $("b-deal").disabled = !!lockMessage || (phase !== "bet" && phase !== "done" ? true : !canStake(bet));
      $("b-deal").textContent = phase === "done" ? "DEAL AGAIN" : "DEAL";
      $("b-hit").disabled = !!lockMessage || !playing;
      $("b-stand").disabled = !!lockMessage || !playing;
      $("b-double").disabled = !!lockMessage || !(playing && player.length === 2 && wallet.credits >= bet);
      updateControlHint($("b-deal"), $("b-disabled"),
        lockMessage || (phase === "bet" || phase === "done" ? (!canStake(bet) ? "Not enough credits for the selected bet." : "") : ""));
      $("b-double").title = lockMessage || (!playing ? "Double becomes available after a deal." :
        player.length !== 2 ? "Double is available on your first move only." :
        wallet.credits < bet ? "Not enough credits to add the second bet." : "");
    }
    function deal() {
      if (!syncBeforePlay()) return;
      if ((phase !== "bet" && phase !== "done") || !canStake(bet)) return;
      if (deck.length < CUT_CARD) newDeck();
      phase = "play"; hideHole = true; stake = bet;
      wallet.credits -= bet;
      player = []; dealer = [];
      player.push(draw());
      dealer.push(draw());
      player.push(draw());
      dealer.push(draw());
      playSound("deal");
      saveRoundState();
      setMsg(msg, "Your move.", "");
      if (isBJ(player) || isBJ(dealer)) { hideHole = false; settle(); return; }
      refreshAll();
    }
    function settle() {
      phase = "done"; hideHole = false;
      let p = val(player), d = val(dealer), back = 0, text, kind;
      let outcome = "";
      if (isBJ(player) && !isBJ(dealer)) { back = Math.round(stake * 2.5); text = "Blackjack! Pays 3 to 2."; kind = "win"; outcome = "win"; }
      else if (isBJ(dealer) && !isBJ(player)) { text = "Dealer has blackjack."; kind = "loss"; outcome = "loss"; }
      else if (p > 21) { text = "Bust with " + p + "."; kind = "loss"; outcome = "loss"; }
      else if (d > 21) { back = stake * 2; text = "Dealer busts with " + d + ". You win."; kind = "win"; outcome = "win"; }
      else if (p > d) { back = stake * 2; text = p + " beats " + d + ". You win."; kind = "win"; outcome = "win"; }
      else if (p === d) { back = stake; text = "Push at " + p + ". Bet returned."; kind = "push"; outcome = "push"; }
      else { text = "Dealer wins, " + d + " to " + p + "."; kind = "loss"; outcome = "loss"; }
      let net = back - stake;
      recordGame(outcome, outcome === "loss" ? stake - back : 0);
      window.MangoCasino.recordHistory("blackjack", {
        playerTotal: p, dealerTotal: d, bet: stake, net: net, outcome: outcome
      });
      playSound(outcome === "win" ? "win" : outcome === "loss" ? "loss" : "deal");
      if (net > 0) { reportWin(net); text += " +" + net + " credits."; }
      setMsg(msg, text, kind);
      forgetRound("blackjack");
      setCredits(wallet.credits + back);
    }
    function renderHistory() {
      let list = $("b-hist");
      list.textContent = "";
      let history = window.MangoCasino.getHistory("blackjack");
      if (!history.length) {
        let empty = document.createElement("li"); empty.className = "empty"; empty.textContent = "No hands yet.";
        list.appendChild(empty);
        return;
      }
      history.forEach(function (entry) {
        let item = document.createElement("li");
        let summary = document.createElement("span");
        let result = document.createElement("span");
        summary.className = "history-detail";
        summary.textContent = "You " + entry.playerTotal + " · Dealer " + entry.dealerTotal +
          " · Bet " + entry.bet.toLocaleString();
        result.className = "history-result d" + (entry.net > 0 ? " up" : entry.net < 0 ? " down" : "");
        result.textContent = entry.net > 0 ? "Won +" + entry.net.toLocaleString() :
          entry.net < 0 ? "Lost " + Math.abs(entry.net).toLocaleString() : "Push";
        item.appendChild(summary); item.appendChild(result); list.appendChild(item);
      });
    }
    function dealerPlay() {
      phase = "dealer"; hideHole = false;
      saveRoundState();
      refreshAll();
      (function step() {
        if (phase !== "dealer") return;
        if (val(dealer) < 17) {
          dealer.push(draw());
          saveRoundState();
          refreshAll();
          dealerTimer = setTimeout(step, reduce ? 0 : 550);
        } else settle();
      })();
    }
    function hit() {
      if (!syncBeforePlay()) return;
      if (phase !== "play") return;
      player.push(draw());
      let v = val(player);
      if (v > 21) { settle(); return; }
      if (v === 21) { dealerPlay(); return; }
      saveRoundState();
      refreshAll();
    }
    function stand() { if (syncBeforePlay() && phase === "play") dealerPlay(); }
    function dbl() {
      if (!syncBeforePlay()) return;
      if (phase !== "play" || player.length !== 2 || wallet.credits < bet) return;
      wallet.credits -= bet; stake += bet;
      player.push(draw());
      saveRoundState();
      if (val(player) > 21) settle(); else dealerPlay();
    }
    function restoreRound(saved) {
      if (saved === undefined || saved === null) return;
      if (!isRecord(saved) || (saved.phase !== "play" && saved.phase !== "dealer") || !isValidBet(saved.bet) ||
          !isCount(saved.stake) || saved.stake < saved.bet || saved.stake > saved.bet * 2 ||
          typeof saved.hideHole !== "boolean" || !validCards(saved.deck, DECKS * RANKS.length * SUITS.length) ||
          !validCards(saved.player, 20) || !validCards(saved.dealer, 20) ||
          !saved.player.length || !saved.dealer.length) {
        discardRound("blackjack");
        return;
      }
      bet = saved.bet; stake = saved.stake; phase = saved.phase;
      hideHole = saved.phase === "play" ? saved.hideHole : false;
      deck = saved.deck.slice(); player = saved.player.slice(); dealer = saved.dealer.slice();
      setMsg(msg, phase === "dealer" ? "Dealer's turn restored." : "Round restored. Your move.", "");
      if (phase === "dealer") dealerPlay();
      else refreshAll();
    }
    function resetRound() {
      if (dealerTimer) clearTimeout(dealerTimer);
      dealerTimer = null; phase = "bet"; stake = 0; hideHole = false;
      player = []; dealer = []; newDeck();
    }
    $("b-deal").addEventListener("click", deal);
    $("b-hit").addEventListener("click", hit);
    $("b-stand").addEventListener("click", stand);
    $("b-double").addEventListener("click", dbl);
    newDeck();
    modules.push({
      id: "blackjack",
      render: render,
      restoreRound: restoreRound,
      resetRound: resetRound,
      isRunning: function () { return phase === "play" || phase === "dealer"; },
    });
  })();

