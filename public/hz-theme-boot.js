(function () {
  try {
    var k = "hz-theme";
    var DEF = "horizon-dark";
    var L = "ivory";
    var d = document.documentElement;
    if (d.hasAttribute("data-observatory")) {
      var saved = JSON.parse(localStorage.getItem("horizon.design.preferences.v2") || "{}");
      d.setAttribute("data-theme", saved.active || "observatory-dark");
      return;
    }
    var t = localStorage.getItem(k);
    if (!t) {
      t = window.matchMedia("(prefers-color-scheme: light)").matches ? L : DEF;
    }
    d.setAttribute("data-theme", t);
  } catch (e) {
    /* ignore */
  }
})();
