/* 館内QRを読み取り、現在地のID（入口・目印）を返す。映像はこの端末の中だけで使い、どこにも送らない。
   解読：端末の BarcodeDetector → 無ければ jsQR（初めて使う時だけ読み込む） */
(function () {
  'use strict';
  var JSQR = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js',
    JSQR_SRI = 'sha256-vEDIoVGWI2sjFNsIVvcsoLSZgM1UE7jIUqc0n1/uCFk=',
    PATHS = ['/sunpark-navi/', '/sp-navi-d/'], HOST = 'katsuraharuki.github.io';
  var N = window.Nav, lib = null, detector = null, session = null;

  // QRの中身 → { id } か { error }。ほかの館のナビも同じ入口IDを使うので、この館のURLだけ受け付ける
  function parse(text) {
    var u; try { u = new URL(String(text).trim()); } catch (e) { return { error: 'other' }; }
    var here = location.pathname.replace(/[^/]*$/, '');
    var ours = (u.protocol === 'https:' && u.host === HOST && PATHS.some(function (p) { return u.pathname.indexOf(p) === 0; })) ||
      (u.origin === location.origin && u.pathname.indexOf(here) === 0);
    if (!ours) return { error: 'other' };
    if (!u.searchParams.get('here')) return { error: 'noplace' };
    var id = N.hereFrom(u.search);
    return id ? { id: id } : { error: 'unknown' };
  }
  var WHY = {
    other: 'このQRは、サンパーク館内ナビのものではないようです。「館内ナビ」と書かれたQRを読んでください。',
    noplace: 'このQRには場所の情報が入っていません。入口や案内所にあるQRを読んでください。',
    unknown: 'このQRの場所は、まだ登録されていません。下の「入口・お店から選ぶ」をお使いください。'
  };

  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    return lib || (lib = new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = JSQR; s.integrity = JSQR_SRI; s.crossOrigin = 'anonymous';
      s.onload = function () { window.jsQR ? ok(window.jsQR) : ng(new Error('jsQR')); };
      s.onerror = function () { lib = null; s.remove(); ng(new Error('jsQR')); };
      document.head.appendChild(s);
    }));
  }
  function ready() {
    if (detector) return Promise.resolve();
    var native = 'BarcodeDetector' in window
      ? window.BarcodeDetector.getSupportedFormats().then(function (f) { if (f.indexOf('qr_code') >= 0) detector = new window.BarcodeDetector({ formats: ['qr_code'] }); }).catch(function () {})
      : Promise.resolve();
    return native.then(function () { return detector ? null : loadJsQR(); });
  }
  // source の絵を、長い辺 max までに縮めて解読する
  function decode(source, w, h, max) {
    var k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(source, 0, 0, c.width, c.height);
    function soft() {
      return loadJsQR().then(function (jsQR) {
        var d = g.getImageData(0, 0, c.width, c.height), r = jsQR(d.data, d.width, d.height);
        return r ? r.data : null;
      });
    }
    if (!detector) return soft();
    return detector.detect(c).then(function (r) { return r.length ? r[0].rawValue : null; }, function () { detector = null; return soft(); });
  }

  function box() {
    var d = document.getElementById('qr-dialog'); if (d) return d;
    d = document.createElement('dialog'); d.id = 'qr-dialog'; d.setAttribute('aria-labelledby', 'qr-h');
    d.innerHTML = '<button type="button" class="qr-x" data-close aria-label="閉じる">×</button><h2 id="qr-h">館内のQRを読む</h2>' +
      '<p class="qr-lead">入口や案内所、トイレの前にあるQRを、枠に入れてください。</p>' +
      '<div class="qr-view"><video playsinline muted></video><span class="qr-frame" aria-hidden="true"></span></div>' +
      '<p class="qr-msg" role="status"></p>' +
      '<label class="qr-file">写真から読み取る<input type="file" accept="image/*"></label>' +
      '<button type="button" class="qr-alt" data-alt>入口・お店から選ぶ</button>' +
      '<p class="qr-note">映像はこの端末の中だけで使います。保存も送信もしません。</p>';
    document.body.appendChild(d);
    // close の合図は少し遅れて届く。すぐ開き直した時に、新しい読み取りを止めないよう、開いていたら何もしない
    d.addEventListener('close', function () { if (!d.open) stop(); });
    d.querySelector('[data-close]').onclick = function () { d.close(); };
    d.querySelector('[data-alt]').onclick = function () { var s = session; stop(); d.close(); if (s && s.onAlt) s.onAlt(); };
    d.querySelector('input').onchange = function (e) { var f = e.target.files[0]; e.target.value = ''; if (f) fromFile(f); };
    document.addEventListener('visibilitychange', function () { if (document.hidden && d.open) d.close(); });
    return d;
  }
  function say(t, ng) { var m = box().querySelector('.qr-msg'); if (m.textContent !== t) m.textContent = t; m.classList.toggle('ng', !!ng); }
  function stop() {
    if (!session) return;
    var s = session; session = null; s.over = true; clearTimeout(s.timer);
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    box().querySelector('video').srcObject = null;
  }
  function found(s, text) {
    if (s !== session || s.over) return true;
    var r = parse(text);
    if (r.error) { say(WHY[r.error], true); return false; }
    var cb = s.onFound; stop(); box().close();
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
    cb(r.id); return true;
  }
  function fromFile(f) {
    var s = session; if (!s) return;
    say('写真を読み取っています…');
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () {
      var w = img.naturalWidth, h = img.naturalHeight;
      // 写真は大きさによって読める縮尺が違うので、3通り試す
      ready().then(function () {
        return [1000, 1800, 600].reduce(function (p, m) { return p.then(function (t) { return t || decode(img, w, h, m); }); }, Promise.resolve(null));
      }).then(function (t) {
        if (s !== session) return;
        if (t) found(s, t); else say('写真からQRが見つかりませんでした。QRを大きく、明るく写してください。', true);
      }, function () { if (s === session) say('読み取りの部品を読み込めませんでした。「入口・お店から選ぶ」をお使いください。', true); })
        .then(function () { URL.revokeObjectURL(url); });
    };
    img.onerror = function () { URL.revokeObjectURL(url); if (s === session) say('この写真は開けませんでした。別の写真をお試しください。', true); };
    img.src = url;
  }
  function camera(s) {
    var d = box(), v = d.querySelector('video');
    d.classList.remove('no-cam');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return noCam(s, 'この画面ではカメラを使えません。');
    say('カメラを準備しています…');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }).then(function (st) {
      if (s !== session) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
      s.stream = st; v.srcObject = st;
      return Promise.resolve(v.play()).then(ready).then(function () {
        if (s !== session) return;
        say('QRを探しています…'); s.t0 = Date.now(); loop(s, v);
      });
    }).catch(function (e) {
      if (s !== session) return;
      noCam(s, e && e.name === 'NotAllowedError' ? 'カメラが許可されていません。' : e && e.message === 'jsQR' ? '読み取りの部品を読み込めませんでした。' : 'カメラを開けませんでした。');
    });
  }
  function noCam(s, why) {
    if (s.stream) { s.stream.getTracks().forEach(function (t) { t.stop(); }); s.stream = null; }
    box().classList.add('no-cam');
    say(why + 'スマホのカメラアプリでQRを読むか、下から選んでください。', true);
  }
  function loop(s, v) {
    if (s !== session) return;
    var next = function () { if (s === session) s.timer = setTimeout(function () { loop(s, v); }, 160); };
    if (!v.videoWidth) return next();
    decode(v, v.videoWidth, v.videoHeight, 720).then(function (t) {
      if (s !== session) return;
      if (t) { if (found(s, t)) return; s.t0 = Date.now(); }
      else if (Date.now() - s.t0 > 10000) say('まだ見つかりません。QRに近づけるか、明るい所でお試しください。');
      next();
    }, function () { if (s === session) noCam(s, '読み取れませんでした。'); });
  }
  window.QRScan = {
    parse: parse,
    /* onFound(id)：読めた時。onAlt()：「入口・お店から選ぶ」を押した時 */
    open: function (onFound, onAlt) {
      stop(); session = { onFound: onFound, onAlt: onAlt };
      var d = box(); if (!d.open) d.showModal(); camera(session);
    }
  };
})();
