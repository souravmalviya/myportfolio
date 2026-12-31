/* Loaded at /?check only: a panel that tells what works on this very device. It sends nothing anywhere. */
(function () {
  'use strict';
  const panel = document.createElement('pre');
  panel.style.cssText = 'position: fixed; left: 8px; right: 8px; bottom: 8px; z-index: 99; margin: 0; padding: 12px;'
    + 'border-radius: 8px; background: #fff; color: #000; font: 13px/1.5 monospace; white-space: pre-wrap;';
  document.body.append(panel);

  const yes = (is) => (is ? 'yes' : 'no'), agent = navigator.userAgent;
  let frames = 0, since = performance.now();

  function chip(gl) {
    if (!gl) return 'unknown';
    const more = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  }
  setInterval(() => {
    const now = window.report(), time = performance.now(), rate = ((now.frames - frames) * 1000) / (time - since);
    frames = now.frames;
    since = time;
    panel.textContent = [
      'The room: ' + (now.trouble ? 'only a picture. ' + now.trouble.slice(0, 300) : now.gl ? 'runs in 3D' : 'still starting'),
      'Ready after: ' + (now.ready / 1000).toFixed(1) + ' s',
      'Pictures a second: ' + Math.round(rate) + ', at ' + Math.round(now.scale * 100) + ' % of the size',
      'Paused here: ' + yes(now.paused),
      'This device asks for less motion: ' + yes(matchMedia('(prefers-reduced-motion: reduce)').matches),
      'Unpacks by itself: ' + yes(window.DecompressionStream),
      'Graphics: ' + chip(now.gl),
      'Window: ' + innerWidth + ' by ' + innerHeight + ', ' + devicePixelRatio + ' pixels each way',
      'Browser: ' + agent,
    ].join('\n');
  }, 1000);
})();
