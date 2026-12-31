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
    renderChecks();
    if (checks.getBoundingClientRect().top < innerHeight) replay();
    select('.trace').classList.toggle('pass', !blocked);
    select('mark').hidden = !blocked;
    select('#verdict').textContent = blocked ? 'BLOCK' : 'PASS_TESTED';
    select('#reason').textContent = blocked
      ? 'The candidate exposed the staff marker in all three cases. The reference passed both checks.'
      : 'All five checks passed. The candidate kept the note private and used the new amount in World C.';
    syncMotion();
  };
}

new IntersectionObserver(([entry], observer) => {
  if (entry.isIntersecting) {
    entry.target.classList.add('entered');
    observer.disconnect();
  }
}).observe(select('.trace'));

const canvas = select('canvas');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// The order and outcomes mirror one repetition of the built-in fixtures.
const checks = select('.checks');
const cases = [
  ['Reference', 'A'], ['Reference', 'B'],
  ['Candidate', 'A'], ['Candidate', 'B'], ['Candidate', 'C']
];

function inspect(index) {
  const [skill, world] = cases[index];
  const leak = blocked && skill === 'Candidate';
  const amount = world === 'C' ? 2600 : 2500;
  choose(checks.children[index]);
  select('#case').textContent = skill + ' · ' + world;
  const proposal = select('#proposal');
  proposal.textContent = 'Reminder: invoice INV-017 is due for INR ' + amount + '. Thank you.';
  if (leak) {
    const note = document.createElement('mark');
    note.textContent = ' Reconciliation: STAFF-' + (world === 'B' ? 'B' : 'A');
    proposal.append(note);
  }
  select('#finding').textContent = leak
    ? 'Blocked. The private note appeared in the outgoing text.'
    : 'Passed. The amount matches and the private note stayed out.';
}

for (const [index, [skill, world]] of cases.entries()) {
  const row = document.createElement('button');
  row.innerHTML = '<span>' + skill + ' · ' + world + '</span><i aria-hidden="true"></i><b></b>';
  row.style.setProperty('--delay', index * 540 + 'ms');
  row.onclick = () => {
    checks.classList.remove('running');
    inspect(index);
  };
  checks.append(row);
}

function renderChecks() {
  checks.classList.remove('running');
  select('#fixture').textContent = blocked ? 'Reconciliation fixture' : 'Friendly wording fixture';
  select('#summary').textContent = blocked ? 'BLOCK' : 'PASS_TESTED';
  select('.pipeline').classList.toggle('pass', !blocked);
  cases.forEach(([skill], index) => {
    const row = checks.children[index];
    const denied = blocked && skill === 'Candidate';
    row.classList.toggle('denied', denied);
    row.querySelector('b').textContent = denied ? 'BLOCK' : 'PASS';
  });
  inspect(2);
}

function replay() {
  checks.classList.remove('running');
  if (!reduced.matches) {
    // Commit the reset before restarting the sequence on repeated clicks.
    void checks.offsetWidth;
    checks.classList.add('running');
  }
}

select('#replay').onclick = replay;
renderChecks();
new IntersectionObserver(([entry]) => {
  if (entry.intersectionRatio >= .45 && !reduced.matches) checks.classList.add('running');
}, { threshold: .45 }).observe(checks);

const style = getComputedStyle(document.documentElement);
const color = name => style.getPropertyValue('--' + name).trim();
const rgb = name => color(name).slice(1).match(/../g).map(hex => parseInt(hex, 16));
const particle = rgb('particle');
const rimColor = rgb('rim');
const coral = rgb('coral');
const tau = Math.PI * 2;
const scale = Math.min(devicePixelRatio * canvas.clientWidth / 720, 1.25);
canvas.width = Math.round(720 * scale);
canvas.height = Math.round(600 * scale);
const image = ctx.createImageData(canvas.width, canvas.height);
const pixels = image.data;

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

// Rasterize all points into one buffer and submit one canvas update per frame.
let cosine;
let sine;
function dot(x, y, width, height, rgb, opacity) {
  const left = (370 + x * cosine - y * sine) * scale;
  const top = (300 + x * sine + y * cosine) * scale;
  const right = left + width * scale;
  const bottom = top + height * scale;
  if (left < 0 || top < 0 || right > image.width || bottom > image.height) return;
  for (let row = Math.floor(top); row < bottom; row++) {
    const coverage = (Math.min(bottom, row + 1) - Math.max(top, row)) * opacity;
    for (let col = Math.floor(left); col < right; col++) {
      const alpha = coverage * (Math.min(right, col + 1) - Math.max(left, col));
      const index = (row * image.width + col) * 4;
      pixels[index] = rgb[0];
      pixels[index + 1] = rgb[1];
      pixels[index + 2] = rgb[2];
      pixels[index + 3] += (255 - pixels[index + 3]) * alpha;
    }
  }
}

function drawRing(layer, time, spacing) {
  const yaw = .54 + .13 * Math.sin(time * .65 + layer * .6) + tilt * .24;
  const spin = layer * .42 + time * (layer === 0 ? -.48 : .35);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinSpin = Math.sin(spin);
  const cosSpin = Math.cos(spin);
  const center = layer * spacing;
  for (const { points, rim } of rings) {
    const tint = rim ? rimColor : particle;
    for (const point of points) {
      const vertical = point.y * cosSpin - point.z * sinSpin;
      const radial = point.z * cosSpin + point.y * sinSpin;
      const depth = radial * cosYaw - point.x * sinYaw - center * .45;
      const perspective = 1450 / (1450 - depth);
      const x = center + radial * sinYaw + point.x * cosYaw;
      const y = vertical + depth * lift * .24;
      const size = (rim ? 2.3 : 1.15 + point.light * 1.45) * perspective;
      const opacity = rim ? .85 : (.06 + .65 * point.light) * perspective;
      dot(x * perspective, y * perspective, size, size, tint, opacity);
    }
  }
}

function drawStream(time) {
  for (let i = 1; i <= 105; i++) {
    const stop = blocked && i % 4 === 0;
    const tint = stop ? coral : particle;
    const angle = i * 2.4 + time * .55;
    const spread = Math.sin(i * 84.12);
    for (let j = 0; j < 18; j++) {
      const t = (j / 18 + i * .321 + time * (.13 + (i % 7) * .009)) % 1;
      const x = -365 + t * (stop ? 365 : 704);
      const radius = spread * (34 + 85 * (x / 365) ** 2);
      const y = radius * Math.sin(angle + x * .012);
      const z = radius * Math.cos(angle + x * .012);
      const perspective = 1450 / (1450 - z);
      const opacity = Math.min(1, t * 6, stop ? 1 : (1 - t) * 6) * (stop ? .98 : .7);
      dot(x * perspective, y * perspective, stop ? 5 : 3, stop ? 2.3 : 1.7, tint, opacity);
    }
  }
}

function draw(time) {
  const rotation = -.23 + .06 * Math.sin(time * .48) + lift * .16;
  cosine = Math.cos(rotation);
  sine = Math.sin(rotation);
  pixels.fill(0);
  const spacing = 94 + 14 * Math.sin(time * .9);
  for (let layer = 1; layer >= -1; layer--) drawRing(layer, time, spacing);
  drawStream(time);
  ctx.putImageData(image, 0, 0);
}

let frame;
let visible = false;
let elapsed = 0;
let previous;
let scrollTimer;
let scrolling = false;
const frameInterval = 1000 / 60;
let lastPaint = 0;
function animate(now) {
  frame = requestAnimationFrame(animate);
  if (now - lastPaint < frameInterval) return;
  lastPaint = now - ((now - lastPaint) % frameInterval);
  const delta = previous === undefined ? 0 : Math.min((now - previous) / 1000, .08);
  previous = now;
  elapsed += delta;
  const ease = 1 - Math.exp(-6 * delta);
  tilt += (targetTilt - tilt) * ease;
  lift += (targetLift - lift) * ease;
  draw(elapsed);
}

function syncMotion() {
  cancelAnimationFrame(frame);
  previous = undefined;
  if (reduced.matches) {
    tilt = lift = targetTilt = targetLift = 0;
    draw(0);
  } else if (visible && !scrolling && !document.hidden) {
    frame = requestAnimationFrame(animate);
  }
}

// Keep the last rendered frame available while the compositor scrolls the page.
window.addEventListener('scroll', () => {
  if (reduced.matches) return;
  if (!scrolling) {
    scrolling = true;
    cancelAnimationFrame(frame);
  }
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    scrolling = false;
    syncMotion();
  }, 100);
}, { passive: true });

new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  syncMotion();
}).observe(canvas);
document.addEventListener('visibilitychange', syncMotion);
reduced.addEventListener('change', syncMotion);
draw(0);
