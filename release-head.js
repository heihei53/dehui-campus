/* Early release chrome cleanup + static-site acceleration for GitHub Pages.
 * z60f: hide platform watermark, answer removed Doubao runtime probes locally,
 * and serve large media through jsDelivr with same-origin fallback.
 */
(function () {
  'use strict';

  window.__dhReleaseHeadBlock = '20261227z60f-cdn-audio';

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
    style.setAttribute('data-dh-release-hide', 'z60f');
    style.textContent = CSS_TEXT;
    return style;
  }

  function injectIntoDocument() {
    var parent = document.head || document.documentElement;
    if (!parent) return;
    if (!parent.querySelector('style[data-dh-release-hide="z60f"]')) {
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

  /* ---------- z60f: standalone GitHub Pages runtime shims ---------- */

  var CDN_BASE = 'https://gcore.jsdelivr.net/gh/heihei53/dehui-campus@main/';
  var APP_PREFIX = '/app/app_17m0q7kr5fx/';
  var MEDIA_RE = /\.(mp3|ogg|wav|m4a|aac)(?:[?#]|$)/i;
  var USER_INFO_RE = /\/__runtime__\/api\/v1\/studio\/lark\/user_info|\/lark\/user_info(?:[?#]|$)/i;
  var METRICS_RE = /observability\/metrics\/collect|\/metrics\/collect(?:[?#]|$)/i;

  var basePath = '/';
  try {
    var pathName = location.pathname || '/';
    if (/\/[^/]*\.[^/]+$/.test(pathName)) {
      basePath = pathName.replace(/\/[^/]*$/, '/');
    } else if (pathName.charAt(pathName.length - 1) === '/') {
      basePath = pathName;
    } else {
      basePath = pathName + '/';
    }
  } catch (e) { basePath = '/'; }

  try {
    var preconnect = document.createElement('link');
    preconnect.rel = 'preconnect';
    preconnect.href = CDN_BASE.replace(/^(https?:\/\/[^/]+)\/.*$/, '$1');
    preconnect.crossOrigin = 'anonymous';
    (document.head || document.documentElement).appendChild(preconnect);
  } catch (e) {}

  function isMediaPath(pathname) {
    return typeof pathname === 'string' && MEDIA_RE.test(pathname);
  }

  function toCdnUrl(value) {
    if (typeof value !== 'string' || !value) return null;
    if (value.indexOf('data:') === 0 || value.indexOf('blob:') === 0) return null;
    if (value.indexOf(CDN_BASE) === 0) return null;

    var url;
    try {
      url = new URL(value, location.origin + basePath);
    } catch (e) {
      return null;
    }
    if (url.origin !== location.origin || !isMediaPath(url.pathname)) return null;

    var rel = '';
    if (url.pathname.indexOf(basePath) === 0) {
      rel = url.pathname.slice(basePath.length);
    } else {
      var appIndex = url.pathname.indexOf(APP_PREFIX);
      if (appIndex >= 0) rel = url.pathname.slice(appIndex + APP_PREFIX.length);
    }
    if (!rel) return null;

    return CDN_BASE + rel + url.search + url.hash;
  }

  function toGitHubFallback(cdnUrl) {
    if (typeof cdnUrl !== 'string' || cdnUrl.indexOf(CDN_BASE) !== 0) return null;
    try {
      var url = new URL(cdnUrl);
      var marker = '@main/';
      var markerIndex = url.pathname.indexOf(marker);
      if (markerIndex < 0) return null;
      var rel = url.pathname.slice(markerIndex + marker.length);
      return location.origin + basePath + rel + url.search + url.hash;
    } catch (e) {
      return null;
    }
  }

  function jsonResponse(payload) {
    try {
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    } catch (e) {
      return null;
    }
  }

  var originalFetch = window.fetch ? window.fetch.bind(window) : null;
  if (originalFetch) {
    window.fetch = function (input, init) {
      var originalInput = input;
      var url = '';
      try {
        url = typeof input === 'string' ? input : ((input && input.url) || '');
      } catch (e) {}

      if (url && USER_INFO_RE.test(url)) {
        var userResponse = jsonResponse({
          code: 0,
          msg: '',
          data: { tenantID: '0', userID: '0', userInfo: null }
        });
        if (userResponse) return Promise.resolve(userResponse);
      }

      if (url && METRICS_RE.test(url)) {
        try {
          return Promise.resolve(new Response(null, { status: 204 }));
        } catch (e) {}
      }

      var cdnUrl = toCdnUrl(url);
      if (cdnUrl) {
        var cdnInput = cdnUrl;
        try {
          if (input && typeof Request !== 'undefined' && input instanceof Request) {
            cdnInput = new Request(cdnUrl, input);
          }
        } catch (e) { cdnInput = cdnUrl; }

        return originalFetch(cdnInput, init).then(function (response) {
          if (response && response.ok) return response;
          return originalFetch(originalInput, init);
        }, function () {
          return originalFetch(originalInput, init);
        });
      }

      return originalFetch(originalInput, init);
    };
  }

  try {
    if (navigator.sendBeacon) {
      var originalBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function (url, data) {
        if (typeof url === 'string' && (METRICS_RE.test(url) || USER_INFO_RE.test(url))) return true;
        return originalBeacon(url, data);
      };
    }
  } catch (e) {}

  var nativeSetAttribute = Element.prototype.setAttribute;
  try {
    Element.prototype.setAttribute = function (name, value) {
      try {
        var tag = this && this.tagName;
        if ((tag === 'AUDIO' || tag === 'VIDEO' || tag === 'SOURCE') &&
            typeof name === 'string' && name.toLowerCase() === 'src') {
          var mapped = toCdnUrl(value);
          if (mapped) value = mapped;
        }
      } catch (e) {}
      return nativeSetAttribute.call(this, name, value);
    };
  } catch (e) {}

  var nativeSrcSet = null;
  try {
    var mediaProto = window.HTMLMediaElement && HTMLMediaElement.prototype;
    var srcDescriptor = mediaProto ? Object.getOwnPropertyDescriptor(mediaProto, 'src') : null;
    if (srcDescriptor && srcDescriptor.configurable && srcDescriptor.set) {
      nativeSrcSet = srcDescriptor.set;
      Object.defineProperty(mediaProto, 'src', {
        configurable: true,
        enumerable: srcDescriptor.enumerable,
        get: srcDescriptor.get,
        set: function (value) {
          var mapped = toCdnUrl(value);
          nativeSrcSet.call(this, mapped || value);
        }
      });
    }
  } catch (e) {}

  try {
    var NativeAudio = window.Audio;
    if (NativeAudio) {
      function DhAudio(src) {
        var audio = new NativeAudio();
        if (arguments.length && src != null) {
          var mapped = toCdnUrl(src) || src;
          if (nativeSrcSet) nativeSrcSet.call(audio, mapped);
          else audio.src = mapped;
        }
        return audio;
      }
      DhAudio.prototype = NativeAudio.prototype;
      try { Object.setPrototypeOf(DhAudio, NativeAudio); } catch (e) {}
      window.Audio = DhAudio;
    }
  } catch (e) {}

  window.addEventListener('error', function (event) {
    try {
      var target = event.target;
      if (!target || target === window || !target.src) return;
      var fallback = toGitHubFallback(target.src);
      if (!fallback || (target.dataset && target.dataset.dhCdnFallback === '1')) return;
      if (target.dataset) target.dataset.dhCdnFallback = '1';

      if (target.tagName === 'SOURCE' && target.parentElement) {
        nativeSetAttribute.call(target, 'src', fallback);
        if (target.parentElement.load) target.parentElement.load();
      } else {
        nativeSetAttribute.call(target, 'src', fallback);
        if (target.load) target.load();
      }
    } catch (e) {}
  }, true);

  window.__dhCdnMedia = {
    version: 'z60f',
    base: CDN_BASE,
    toCdnUrl: toCdnUrl,
    toGitHubFallback: toGitHubFallback
  };
})();
