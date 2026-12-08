// Studio AR web player: welcome page on computers, start screen, and video
// recording of the AR view (camera + 3D + sound) with a review sheet to
// watch, download and share the .mp4.
(function () {
  const C = window.STUDIO_PLAYER || {};
  const scene = document.querySelector('a-scene');
  const $ = (id) => document.getElementById(id);
  const ua = navigator.userAgent;
  const isPhone = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));

  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout(toast.h);
    toast.h = setTimeout(() => (t.style.display = 'none'), ms || 3500);
  }

  // ------------------------------------------------------------ start
  let tapped = false;
  let arReady = C.kind !== 'marker-compile';
  function startAR() {
    if (!tapped || !arReady) return;
    const sys = scene.systems['mindar-image-system'] || scene.systems['mindar-face-system'];
    if (!sys) return;
    const go = () => { try { sys.start(); } catch (e) { console.error(e); } };
    scene.hasLoaded ? go() : scene.addEventListener('loaded', go);
  }
  window.__studioArReady = () => { arReady = true; startAR(); };

  $('tap').addEventListener('click', () => {
    $('tap').remove();
    tapped = true;
    document.body.classList.add('ar-on');
    document.querySelectorAll('audio[data-autoplay]').forEach((a) => a.play().catch(() => {}));
    startAR();
  });

  // ------------------------------------------------------------ welcome page
  if (C.landing && !isPhone) {
    const el = document.createElement('div');
    el.id = 'landing';
    const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const target = C.marker
      ? '<section class="step"><h2><span class="num">2</span>Visez l\'image avec le téléphone</h2><p>Pointez la caméra vers cette image : elle prend vie.</p><img class="marker" src="' + esc(C.marker) + '" alt=""></section>'
      : '<section class="step"><h2><span class="num">2</span>' + esc(C.kindHint) + '</h2><p>Suivez les indications à l\'écran.</p></section>';
    el.innerHTML =
      '<div class="wrap"><header><h1>' + esc(C.title) + '</h1>' +
      (C.author ? '<p class="by">par ' + esc(C.author) + '</p>' : '') +
      (C.description ? '<p class="desc">' + esc(C.description) + '</p>' : '') +
      '</header>' +
      '<section class="step"><h2><span class="num">1</span>Scannez le QR code</h2><p>Ouvrez l\'appareil photo du téléphone et visez ce code.</p><div class="qr" id="landing-qr"></div></section>' +
      target +
      '<button class="try" id="landing-try">Essayer sur cet ordinateur avec la webcam</button></div>' +
      '<footer>Créé avec Studio AR</footer>';
    document.body.appendChild(el);
    $('landing-try').addEventListener('click', () => el.remove());
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';
    s.onload = () => {
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(location.href);
        qr.make();
        $('landing-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
      } catch (e) { console.warn(e); }
    };
    document.head.appendChild(s);
  }

  // ------------------------------------------------------------ recording
  if (!C.record) { const u = $('rec-ui'); if (u) u.remove(); return; }
  const btn = $('rec-btn');
  const prog = btn.querySelector('.prog');
  const timer = $('rec-timer-text');
  const maxS = Math.max(3, C.maxRecord || 30);
  let recorder = null, chunks = [], raf = 0, started = 0, tick = 0, type = '';
  let audioCtx = null, audioDest = null, lastUrl = null, lastBlob = null;
  const sources = new WeakMap();

  function pickType() {
    if (!window.MediaRecorder) return '';
    const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }
  function cameraVideo() {
    return Array.from(document.querySelectorAll('video')).find((v) => v.srcObject) || null;
  }
  function drawFrame(ctx, w, h) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    const sx = w / window.innerWidth, sy = h / window.innerHeight;
    const cam = cameraVideo();
    if (cam && cam.readyState >= 2) {
      const r = cam.getBoundingClientRect();
      const m = new DOMMatrix(getComputedStyle(cam).transform === 'none' ? undefined : getComputedStyle(cam).transform);
      if (m.a < 0) {
        ctx.save(); ctx.translate((r.left + r.width) * sx, r.top * sy); ctx.scale(-1, 1);
        ctx.drawImage(cam, 0, 0, r.width * sx, r.height * sy); ctx.restore();
      } else {
        ctx.drawImage(cam, r.left * sx, r.top * sy, r.width * sx, r.height * sy);
      }
    }
    const gl = scene.canvas;
    if (gl) {
      const r = gl.getBoundingClientRect();
      ctx.drawImage(gl, r.left * sx, r.top * sy, r.width * sx, r.height * sy);
    }
  }
  function audioStream() {
    if (!C.recordAudio) return null;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      audioDest = audioDest || audioCtx.createMediaStreamDestination();
      document.querySelectorAll('a-assets audio, a-assets video').forEach((el) => {
        if (sources.has(el)) return;
        const src = audioCtx.createMediaElementSource(el);
        src.connect(audioCtx.destination);
        src.connect(audioDest);
        sources.set(el, src);
      });
      audioCtx.resume();
      return audioDest.stream;
    } catch (e) { console.warn('audio', e); return null; }
  }
  const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  function start() {
    type = pickType();
    if (!type || !HTMLCanvasElement.prototype.captureStream) {
      toast('Ce navigateur ne permet pas d\'enregistrer la vidéo.');
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = window.innerWidth * dpr, h = window.innerHeight * dpr;
    const k = Math.min(1, 1280 / Math.max(w, h));
    w = Math.round(w * k / 2) * 2; h = Math.round(h * k / 2) * 2;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const loop = () => { drawFrame(ctx, w, h); raf = requestAnimationFrame(loop); };
    loop();
    const stream = cv.captureStream(30);
    const a = audioStream();
    if (a) a.getAudioTracks().forEach((t) => stream.addTrack(t));
    chunks = [];
    try {
      recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5000000 });
    } catch (e) {
      cancelAnimationFrame(raf);
      toast('Enregistrement impossible : ' + e.message);
      return;
    }
    recorder.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      cancelAnimationFrame(raf);
      stream.getVideoTracks().forEach((t) => t.stop());
      openReview(new Blob(chunks, { type: type.split(';')[0] }));
    };
    recorder.start(250);
    started = performance.now();
    document.body.classList.add('recording');
    tick = setInterval(update, 100);
    update();
  }
  function update() {
    const el = (performance.now() - started) / 1000;
    timer.textContent = fmt(el) + ' / ' + fmt(maxS);
    prog.style.strokeDashoffset = String(220 * (1 - Math.min(1, el / maxS)));
    if (el >= maxS) stop();
  }
  function stop() {
    if (!recorder || recorder.state === 'inactive') return;
    clearInterval(tick);
    document.body.classList.remove('recording');
    prog.style.strokeDashoffset = '220';
    recorder.stop();
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    recorder && recorder.state === 'recording' ? stop() : start();
  });

  // ------------------------------------------------------------ review
  const review = $('review');
  const video = $('rv-video');
  const pausedMedia = [];
  function fileName() {
    const base = (C.title || 'video').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'video';
    const d = new Date();
    const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + String(d.getSeconds()).padStart(2, '0');
    return base + '-' + stamp + (lastBlob && lastBlob.type.includes('mp4') ? '.mp4' : '.webm');
  }
  function openReview(blob) {
    lastBlob = blob;
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(blob);
    video.src = lastUrl;
    const dl = $('rv-download');
    dl.href = lastUrl;
    dl.download = fileName();
    const mb = (blob.size / 1048576).toFixed(1);
    $('rv-meta').textContent = (blob.type.includes('mp4') ? 'Vidéo .mp4' : 'Vidéo .webm') + ' · ' + mb + ' Mo';
    // Silence the experience while the video plays.
    document.querySelectorAll('a-assets audio, a-assets video').forEach((m) => { if (!m.paused) { pausedMedia.push(m); m.pause(); } });
    review.classList.add('open');
    video.play().catch(() => {});
  }
  function closeReview() {
    video.pause();
    review.classList.remove('open');
    pausedMedia.splice(0).forEach((m) => m.play().catch(() => {}));
  }
  $('rv-close').addEventListener('click', closeReview);
  $('rv-retake').addEventListener('click', () => { closeReview(); setTimeout(start, 300); });
  $('rv-share').addEventListener('click', async () => {
    if (!lastBlob) return;
    const file = new File([lastBlob], fileName(), { type: lastBlob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: C.title || '' }); } catch (e) { if (e.name !== 'AbortError') toast('Partage impossible : ' + e.message); }
    } else {
      $('rv-download').click();
      toast('Le partage direct n\'est pas disponible ici : la vidéo a été téléchargée.');
    }
  });
})();
