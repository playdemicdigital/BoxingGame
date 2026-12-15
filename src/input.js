// Touch joystick + buttons, with a keyboard fallback for desktop.
export class Input {
  constructor() {
    this.jx = 0; this.jy = 0;      // joystick: x right, y up, each -1..1
    this.block = false;
    this.q = [];                   // queued presses: 'jl' 'jr' 'hl' 'hr' 'mash'
    this.rot = false;              // true when the stage is CSS-rotated to force landscape
    this.keys = {};
    this.stickId = null; this.sx = 0; this.sy = 0;
  }
  bind(el) {
    this.el = el;
    const zone = el.zone, base = el.base, knob = el.knob;
    const R = 46;
    const local = (e) => (this.rot ? { x: e.clientY, y: window.innerWidth - e.clientX } : { x: e.clientX, y: e.clientY });
    const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px,${dy}px)`; };
    zone.addEventListener('pointerdown', (e) => {
      if (this.stickId !== null) return;
      e.preventDefault();
      this.stickId = e.pointerId; try { zone.setPointerCapture(e.pointerId); } catch (_) {}
      const p = local(e), zr = this.zoneRect();
      this.sx = p.x; this.sy = p.y;
      base.style.left = (p.x - zr.x) + 'px'; base.style.top = (p.y - zr.y) + 'px'; base.classList.add('on');
      setKnob(0, 0);
    });
    const move = (e) => {
      if (e.pointerId !== this.stickId) return;
      e.preventDefault();
      const p = local(e); let dx = p.x - this.sx, dy = p.y - this.sy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      setKnob(dx, dy);
      const dead = 0.12; let nx = dx / R, ny = -dy / R; const nl = Math.hypot(nx, ny);
      if (nl < dead) { nx = 0; ny = 0; }
      this.jx = nx; this.jy = ny;
    };
    const end = (e) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null; this.jx = 0; this.jy = 0; setKnob(0, 0); base.classList.remove('on');
      base.style.left = ''; base.style.top = '';
    };
    zone.addEventListener('pointermove', move); zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);

    const press = (btn, act) => {
      const down = (e) => { e.preventDefault(); btn.classList.add('down'); if (act === 'block') this.block = true; else this.q.push(act); };
      const up = (e) => { e.preventDefault(); btn.classList.remove('down'); if (act === 'block') this.block = false; };
      btn.addEventListener('pointerdown', down); btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up); btn.addEventListener('pointerleave', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    press(el.jl, 'jl'); press(el.jr, 'jr'); press(el.hl, 'hl'); press(el.hr, 'hr'); press(el.block, 'block'); press(el.getup, 'mash');

    const kmap = { KeyJ: 'jl', KeyK: 'jr', KeyU: 'hl', KeyI: 'hr' };
    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.repeat) return;
      this.keys[e.code] = true;
      if (kmap[e.code]) { this.q.push(kmap[e.code]); this.q.push('mash'); }
      if (e.code === 'Space') { this.block = true; this.q.push('mash'); e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; if (e.code === 'Space') this.block = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.block = false; });
  }
  zoneRect() {
    // zone position in stage-local coordinates
    const r = this.el.zone.getBoundingClientRect();
    return this.rot ? { x: r.top, y: window.innerWidth - r.right } : { x: r.left, y: r.top };
  }
  // combined move vector (x right, y forward)
  move() {
    let x = this.jx, y = this.jy;
    const k = this.keys;
    if (k.KeyA || k.ArrowLeft) x -= 1; if (k.KeyD || k.ArrowRight) x += 1;
    if (k.KeyW || k.ArrowUp) y += 1; if (k.KeyS || k.ArrowDown) y -= 1;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    return [x, y];
  }
}
