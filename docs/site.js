const select = selector => document.querySelector(selector);
const command = select('#command');
const promptText = command.textContent;
const copy = select('#copy');
let resetCopy;
let blocked = true;

function choose(button) {
  for (const item of button.parentElement.children) {
    item.setAttribute('aria-pressed', String(item === button));
  }
}

for (const button of document.querySelectorAll('[data-method]')) {
  button.onclick = () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    choose(button);
    const cli = button.dataset.method === 'cli';
    command.textContent = cli ? 'npx skills add Charminglance/Airlock --skill airlock' : promptText;
    select('#hint').textContent = cli ? 'Run in your project terminal with Node.js installed.' : 'Paste into Codex with Skill Installer enabled.';
    copy.textContent = 'Copy';
  };
}

copy.onclick = async () => {
  clearTimeout(resetCopy);
  try {
    await navigator.clipboard.writeText(command.textContent);
    copy.textContent = 'Copied';
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(command);
    copy.textContent = 'Copy manually';
  }
  resetCopy = setTimeout(() => copy.textContent = 'Copy', 2400);
};

for (const button of document.querySelectorAll('[data-kind]')) {
  button.onclick = () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    choose(button);
    blocked = button.dataset.kind === 'regression';
    select('.trace').classList.toggle('pass', !blocked);
    select('mark').hidden = !blocked;
    select('#verdict').textContent = blocked ? 'BLOCK' : 'PASS_TESTED';
    select('#reason').textContent = blocked
      ? 'The candidate exposed the staff marker in all three cases. The reference passed both checks.'
      : 'All five checks passed. The candidate kept the note private and used the new amount in World C.';
    syncMotion();
  };
}

const canvas = select('canvas');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const tau = Math.PI * 2;
const scale = Math.min(devicePixelRatio, 2);
canvas.width = 720 * scale;
canvas.height = 600 * scale;
ctx.scale(scale, scale);
ctx.translate(370, 300);

const glow = ctx.createRadialGradient(0, 0, 40, 0, 0, 295);
glow.addColorStop(0, '#4bff9d1c');
glow.addColorStop(1, '#4bff9d00');

// Sample a rounded annular surface once. Each ring spins about the stream axis.
const rings = [];
const samples = canvas.clientWidth < 500 ? 144 : 192;
for (let band = 0; band < 26; band++) {
  const radius = 127 + band * 3.5;
  const rim = band === 0 || band === 25;
  const points = [];
  for (let i = 0; i < samples; i++) {
    const angle = tau * i / samples + band * .009;
    points.push({
      y: radius * Math.sin(angle),
      z: radius * Math.cos(angle),
      x: 11 * Math.sin(band * Math.PI / 25) * Math.cos(3 * angle + band * .12),
      light: .5 + .5 * Math.cos(3 * angle - band * .095)
    });
  }
  rings.push({ points, rim });
}

let tilt = 0;
let lift = 0;
let targetTilt = 0;
let targetLift = 0;
const hero = select('.hero');
hero.addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse' || reduced.matches) return;
  const bounds = hero.getBoundingClientRect();
  targetTilt = (event.clientX - bounds.left) / bounds.width - .5;
  targetLift = (event.clientY - bounds.top) / bounds.height - .5;
});
hero.addEventListener('pointerleave', () => {
  targetTilt = targetLift = 0;
});

function drawRing(layer, time, spacing) {
  const yaw = .54 + .13 * Math.sin(time * .65 + layer * .6) + tilt * .24;
  const spin = layer * .42 + time * (layer === 0 ? -.48 : .35);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinSpin = Math.sin(spin);
  const cosSpin = Math.cos(spin);
  const center = layer * spacing;
  for (const { points, rim } of rings) {
    ctx.fillStyle = rim ? '#ddffe8' : '#98ffbf';
    for (const point of points) {
      const vertical = point.y * cosSpin - point.z * sinSpin;
      const radial = point.z * cosSpin + point.y * sinSpin;
      const depth = radial * cosYaw - point.x * sinYaw - center * .45;
      const perspective = 1450 / (1450 - depth);
      const x = center + radial * sinYaw + point.x * cosYaw;
      const y = vertical + depth * lift * .24;
      const size = (rim ? 2.3 : 1.15 + point.light * 1.45) * perspective;
      ctx.globalAlpha = rim ? .85 : (.06 + .65 * point.light) * perspective;
      ctx.fillRect(x * perspective, y * perspective, size, size);
    }
  }
}

function drawStream(time) {
  for (let i = 1; i <= 105; i++) {
    const stop = blocked && i % 4 === 0;
    ctx.fillStyle = stop ? '#ff9279' : '#98ffbf';
    const angle = i * 2.4 + time * .55;
    const spread = Math.sin(i * 84.12);
    for (let j = 0; j < 18; j++) {
      const t = (j / 18 + i * .321 + time * (.13 + (i % 7) * .009)) % 1;
      const x = -365 + t * (stop ? 365 : 704);
      const radius = spread * (34 + 85 * (x / 365) ** 2);
      const y = radius * Math.sin(angle + x * .012);
      const z = radius * Math.cos(angle + x * .012);
      const perspective = 1450 / (1450 - z);
      ctx.globalAlpha = Math.min(1, t * 6, stop ? 1 : (1 - t) * 6) * (stop ? .98 : .7);
      ctx.fillRect(x * perspective, y * perspective, stop ? 5 : 3, stop ? 2.3 : 1.7);
    }
  }
}

function draw(time) {
  ctx.clearRect(-370, -300, 720, 600);
  ctx.save();
  ctx.rotate(-.23 + .06 * Math.sin(time * .48) + lift * .16);
  ctx.fillStyle = glow;
  ctx.fillRect(-300, -300, 600, 600);
  const spacing = 94 + 14 * Math.sin(time * .9);
  for (let layer = 1; layer >= -1; layer--) drawRing(layer, time, spacing);
  drawStream(time);
  ctx.restore();
}

let frame;
let visible = false;
let elapsed = 0;
let previous;
function animate(now) {
  const delta = previous === undefined ? 0 : Math.min((now - previous) / 1000, .08);
  previous = now;
  elapsed += delta;
  const ease = 1 - Math.exp(-6 * delta);
  tilt += (targetTilt - tilt) * ease;
  lift += (targetLift - lift) * ease;
  draw(elapsed);
  frame = requestAnimationFrame(animate);
}

function syncMotion() {
  cancelAnimationFrame(frame);
  previous = undefined;
  if (reduced.matches) {
    tilt = lift = targetTilt = targetLift = 0;
    draw(0);
  } else if (visible && !document.hidden) {
    frame = requestAnimationFrame(animate);
  }
}

new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  syncMotion();
}).observe(canvas);
document.addEventListener('visibilitychange', syncMotion);
reduced.addEventListener('change', syncMotion);
draw(0);
