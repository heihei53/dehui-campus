/* Early release chrome cleanup for desktop and mobile WebView.
 * The platform header lives in a shadow root, so a normal page CSS rule
 * cannot reach it. Inject the hide rule into every shadow root created.
 */
(function () {
  'use strict';

  window.__dhReleaseHeadBlock = '20261227z60e';

  var CSS_TEXT = [
    '#miaoda-html-comment',
    '.ccm-header-watermark',
    '.ccm-header-watermark-brand',
    '[class*="watermark"]',
    'img[alt*="豆包"]',
    'img[src*="Doubao_watermark"]',
    'img[src*="watermark_aigc"]'
  ].join(',') + '{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;}';

  function styleElement() {
    var style = document.createElement('style');
    style.setAttribute('data-dh-release-hide', 'z60e');
    style.textContent = CSS_TEXT;
    return style;
  }

  function injectIntoDocument() {
    var parent = document.head || document.documentElement;
    if (!parent) return;
    if (!parent.querySelector('style[data-dh-release-hide="z60e"]')) {
      parent.appendChild(styleElement());
    }
  }

  function patchShadowRoots() {
    if (!window.Element || !Element.prototype || !Element.prototype.attachShadow) return;
    var originalAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function () {
      var root = originalAttachShadow.apply(this, arguments);
      try {
        if (root && root.appendChild) root.appendChild(styleElement());
      } catch (e) {}
      return root;
    };
  }

  patchShadowRoots();
  injectIntoDocument();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectIntoDocument, { once: true });
  }
})();
