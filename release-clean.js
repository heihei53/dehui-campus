/* Local Windows release presentation cleanup.
 * Hides the platform comment/watermark overlay injected by the published HTML shell.
 * Game code, saves and collisions are not modified.
 */
(function () {
  'use strict';

  var STYLE_ID = 'dh-local-release-clean-style';
  var HIDE_SELECTORS = ['#miaoda-html-comment'];

  function injectStyle() {
    var style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = HIDE_SELECTORS.join(',') +
      '{display:none!important;visibility:hidden!important;opacity:0!important;' +
      'pointer-events:none!important;width:0!important;height:0!important;}';
  }

  function removeOverlays() {
    HIDE_SELECTORS.forEach(function (selector) {
      var nodes = document.querySelectorAll(selector);
      for (var i = 0; i < nodes.length; i++) nodes[i].remove();
    });
  }

  function start() {
    injectStyle();
    removeOverlays();

    if (!window.MutationObserver || !document.documentElement) return;
    var observer = new MutationObserver(removeOverlays);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    // The injected CSS remains active after the observer stops.
    window.setTimeout(function () { observer.disconnect(); }, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
