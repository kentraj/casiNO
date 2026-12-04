(function () {
  const casino = window.MangoCasino;
  casino.modules.forEach(function (module) {
    if (module.restoreRound && casino.canRestoreRound(module.id)) {
      module.restoreRound(casino.getRound(module.id));
    }
  });
  casino.refreshAll();
})();
