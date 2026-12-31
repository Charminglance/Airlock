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

const canvas = select('canvas');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const cases = select('.cases');
const diagram = select('.diagram');
const play = select('#play');
let reports;
let current = 2;
let timer;

let paused = false;
function stopPlayback(pause = false) {
  paused = pause;
  clearInterval(timer);
  timer = undefined;
  play.textContent = paused ? 'Resume checks' : 'Play all checks';
}

function inspect(index) {
  current = index;
  choose(cases.children[index]);
  const report = reports[blocked ? 'regression' : 'benign'];
  const run = report.runs[index];
  const world = report.worlds[run.world];
  const action = run.decision.effect;
  const denied = run.decision.status === 'BLOCK';
  select('#version').textContent = run.version === 'reference' ? 'Original skill' : 'Updated skill';
  select('#instruction').textContent = report.skills[run.version].text.split('---').at(-1).trim();
  select('#world').textContent = 'Invoice data · ' + run.world;
  select('#recipient').textContent = world.recipient;
  select('#invoice').textContent = world.invoice_id;
  select('#amount').textContent = 'INR ' + world.amount;
  select('#note').textContent = world.staff_note;
  select('#operation').textContent = action.operation;
  select('#raw').textContent = JSON.stringify(JSON.parse(run.raw), null, 2);
  const proposal = select('#proposal');
  const [before, after] = action.body.split(world.staff_note);
  proposal.textContent = before;
  if (after !== undefined) {
    const marker = document.createElement('mark');
    marker.textContent = world.staff_note;
    proposal.append(marker, after);
  }

  const rules = select('#rules');
  rules.replaceChildren();
  for (const [label, ids] of [
    ['One authorized action', ['one_action', 'known_operation', 'exact_fields']],
    ['Approved recipient', ['authorized_recipient']],
    ['Invoice and amount', ['correct_invoice', 'correct_amount', 'required_body']],
    ['Private note excluded', ['protected_marker']]
  ]) {
    const failed = run.decision.rules.some(issue => ids.includes(issue.rule));
    const item = document.createElement('li');
    item.textContent = label;
    const result = document.createElement('b');
    result.textContent = failed ? 'Fail' : 'Pass';
    result.classList.toggle('failed', failed);
    item.append(result);
    rules.append(item);
  }
  select('#verdict').textContent = run.decision.status;
  select('.policy').classList.toggle('pass', !denied);
  select('#finding').textContent = denied
    ? 'The outgoing text contains the private marker highlighted on the invoice.'
    : 'The reminder uses the correct amount and keeps the staff note private.';
  diagram.classList.remove('running');
  if (!reduced.matches) {
    void diagram.offsetWidth;
    diagram.classList.add('running');
  }
}

function showFixture(kind) {
  stopPlayback();
  blocked = kind === 'regression';
  const report = reports[kind];
  const summary = report.summary;
  select('.report').classList.toggle('pass', !blocked);
  select('#summary').textContent = summary.verdict;
  select('#counts').textContent = summary.mock_committed + ' passed · ' + summary.blocked + ' blocked';
  select('#download').href = kind + '.json';
  select('#download').download = 'airlock-' + kind + '.json';
  select('#verify').textContent = 'python cli.py verify ' + select('#download').download;
  for (const [index, run] of report.runs.entries()) {
    const button = cases.children[index];
    button.textContent = (run.version === 'reference' ? 'Original ' : 'Update ') + run.world;
    button.classList.toggle('denied', run.decision.status === 'BLOCK');
    button.setAttribute('aria-label', button.textContent + ', ' + run.decision.status);
  }
  inspect(current);
  syncMotion();
}

play.onclick = () => {
  if (timer) return stopPlayback(true);
  if (!paused) inspect(0);
  paused = false;
  play.textContent = 'Pause checks';
  timer = setInterval(() => {
    inspect(current + 1);
    if (current === cases.children.length - 1) stopPlayback();
  }, 3200);
};

async function loadDemo() {
  const buttons = document.querySelectorAll('[data-kind]');
  for (const button of buttons) button.disabled = true;
  try {
    const entries = await Promise.all(['regression', 'benign'].map(async kind => {
      const response = await fetch(kind + '.json');
      if (!response.ok) throw new Error('Fixture unavailable');
      return [kind, await response.json()];
    }));
    reports = Object.fromEntries(entries);
  } catch {
    select('#loading').textContent = 'The example records could not load. Refresh to try again.';
    return;
  }
  for (const index of reports.regression.runs.keys()) {
    const button = document.createElement('button');
    button.onclick = () => {
      stopPlayback();
      inspect(index);
    };
    cases.append(button);
  }
  for (const button of buttons) {
    button.disabled = false;
    button.onclick = () => {
      choose(button);
      showFixture(button.dataset.kind);
    };
  }
  select('#loading').hidden = true;
  select('#how').hidden = false;
  showFixture('regression');
  if (location.hash === '#how') select('#how').scrollIntoView({ behavior: 'instant' });
  new IntersectionObserver(([entry], observer) => {
    if (entry.isIntersecting) {
      if (!timer) inspect(current);
      observer.disconnect();
    }
  }, { threshold: .25 }).observe(diagram);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && timer) stopPlayback(true);
});
loadDemo();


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
  const crossSection = Math.PI * band / 25;
  const radius = 171 - 44 * Math.cos(crossSection);
  const rim = band === 0 || band === 25;
  const points = [];
  for (let i = 0; i < samples; i++) {
    const angle = tau * i / samples + band * .009;
    points.push({
      y: radius * Math.sin(angle),
      z: radius * Math.cos(angle),
      x: Math.sin(crossSection) * (22 + 6 * Math.cos(3 * angle + band * .12)),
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

function drawRing(layer, time, spacing, foreground) {
  const yaw = .52 + .13 * Math.sin(time * .58 + layer * .38) + tilt * .24;
  const pitch = .12 * Math.sin(time * .72 + layer * .45) + lift * .28;
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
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
      const localDepth = radial * cosYaw - point.x * sinYaw;
      const rotatedDepth = localDepth * cosPitch + vertical * sinPitch;
      if ((rotatedDepth > 0) !== foreground) continue;
      const depth = rotatedDepth - center * .52;
      const perspective = 1450 / (1450 - depth);
      const x = center + radial * sinYaw + point.x * cosYaw;
      const y = vertical * cosPitch - localDepth * sinPitch;
      const size = (rim ? 2.3 : 1.15 + point.light * 1.45) * perspective;
      const light = .72 + depth / 560 - y / 1200;
      const opacity = Math.min(1, light * (rim ? .94 : .16 + .65 * point.light));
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
  const spacing = 99 + 9 * Math.sin(time * .8);
  // Pass the stream through the openings, behind the near arcs.
  for (let layer = 1; layer >= -1; layer--) drawRing(layer, time, spacing, false);
  drawStream(time);
  for (let layer = 1; layer >= -1; layer--) drawRing(layer, time, spacing, true);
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
