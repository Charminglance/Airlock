const select = selector => document.querySelector(selector);
const command = select('#command');
const promptText = command.textContent;
const copy = select('#copy');
let resetCopy;
let blocked = false;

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
const review = select('#review');
const source = select('#source');
const files = select('#files');
const loading = select('#loading');
const results = select('#results');
const encoder = new TextEncoder();
let report;
let rules;

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function scan(entries) {
  const findings = [];
  const skipped = [];
  const inventory = Object.create(null);
  let size = 0;
  for (const [name, file] of entries) {
    size += file.size;
    if (size > 2000000 || Object.keys(inventory).length >= 128 || findings.length >= 200) {
      skipped.push(name + ' and remaining files exceed review limits');
      break;
    }
    const bytes = await file.arrayBuffer();
    let text;
    try {
      text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
      if (text.includes('\0')) throw Error();
    } catch {
      skipped.push(name + ' is binary or uses another encoding');
      continue;
    }
    inventory[name] = await digest(bytes);
    const lines = text.split(/\r\n?|\n/);
    for (const [index, line] of lines.entries()) {
      for (const rule of rules) {
        if (rule.pattern.test(line)) findings.push({file: name, line: index + 1, rule: rule.id, detail: rule.detail});
      }
      if (findings.length >= 200) {
        skipped.push(name + ' reached the finding limit');
        break;
      }
    }
  }
  if (!Object.keys(inventory).length) throw Error('Choose readable UTF-8 skill instructions.');
  const manifest = Object.keys(inventory).sort().map(key => JSON.stringify(key) + ':' + JSON.stringify(inventory[key]));
  const fingerprint = await digest(encoder.encode('{' + manifest.join(',') + '}'));
  return {inventory, findings, skipped, fingerprint};
}

function list(selector, rows) {
  const target = select(selector);
  target.replaceChildren();
  for (const row of rows) {
    const item = document.createElement('li');
    item.textContent = row;
    target.append(item);
  }
}

function resetReview() {
  results.hidden = true;
  loading.textContent = '';
  report = undefined;
}

source.oninput = () => {
  files.value = '';
  resetReview();
};
files.onchange = () => {
  source.value = '';
  resetReview();
};
select('#baseline').oninput = select('#trusted').oninput = resetReview;

review.onsubmit = async event => {
  event.preventDefault();
  resetReview();
  const button = review.querySelector('button');
  const inputs = review.querySelectorAll('textarea,input');
  for (const field of inputs) field.disabled = true;
  button.disabled = true;
  try {
    const expected = select('#trusted').value.trim().toLowerCase();
    if (expected && !/^[0-9a-f]{64}$/.test(expected)) throw Error('Enter a 64-character SHA-256 fingerprint.');
    const entries = Array.from(files.files, file => [file.webkitRelativePath.split('/').slice(1).join('/'), file]);
    if (entries.length && !entries.some(([name]) => name === 'SKILL.md')) throw Error('Select the folder containing SKILL.md.');
    if (!entries.length && !source.value.trim()) throw Error('Paste instructions or choose a skill folder.');
    if (!entries.length) entries.push(['SKILL.md', new Blob([source.value])]);
    const current = await scan(entries);
    const previous = select('#baseline').value;
    const old = previous.trim() ? await scan([['SKILL.md', new Blob([previous])]]) : null;
    if (old?.skipped.length) throw Error('The previous instructions exceed review limits.');
    const {findings, skipped, fingerprint, inventory} = current;
    const authenticity = !expected || skipped.length ? 'UNVERIFIED' : expected === fingerprint ? 'MATCH' : 'MISMATCH';
    const status = authenticity === 'MISMATCH' ? 'BLOCK' : findings.length || skipped.length ? 'REVIEW' : 'NO_MATCHES';
    report = {...current, status, authenticity};
    if (old) {
      report.baseline = old.fingerprint;
      for (const issue of findings) {
        issue.newCategory = !old.findings.some(item => item.file === issue.file && item.rule === issue.rule);
      }
    }
    blocked = status !== 'NO_MATCHES';
    select('.report').classList.toggle('pass', !blocked);
    select('#summary').textContent = status === 'NO_MATCHES' ? 'No matches' : status === 'BLOCK' ? 'Fingerprint mismatch' : 'Review findings';
    select('#counts').textContent = Object.keys(inventory).length + ' files · ' + findings.length + ' matches';
    select('#finding').textContent = authenticity === 'MATCH' ? 'Matches the supplied fingerprint.' :
      authenticity === 'MISMATCH' ? 'The selected files differ from the trusted version.' :
      'Origin unverified. Supply a trusted fingerprint to compare versions.';
    select('#fingerprint').textContent = fingerprint;
    list('#inventory', Object.keys(inventory).sort());
    list('#issues', [...skipped, ...findings.map(issue => {
      const label = rules.find(rule => rule.id === issue.rule).label;
      return (issue.newCategory ? 'New category · ' : '') + issue.file + ':' + issue.line + ' · ' + label + '. ' + issue.detail;
    })]);
    if (old) {
      const change = old.inventory['SKILL.md'] === inventory['SKILL.md'] ? 'Instructions match the previous version.' : 'Instructions changed since the previous version.';
      select('#finding').textContent += ' ' + change;
    }
    results.hidden = false;
    results.scrollIntoView({block: 'nearest'});
    syncMotion();
  } catch (error) {
    loading.textContent = error.message;
  } finally {
    for (const field of inputs) field.disabled = false;
    button.disabled = false;
  }
};

select('#download').onclick = () => {
  if (!report) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], {type: 'application/json'}));
  link.download = 'airlock-review.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

async function loadRules() {
  const button = review.querySelector('button');
  button.disabled = true;
  try {
    const response = await fetch('rules.json?v=9');
    if (!response.ok) throw Error();
    rules = (await response.json()).map(rule => ({...rule, pattern: new RegExp(rule.pattern, 'i')}));
    list('#rules', rules.map(rule => rule.label));
    button.disabled = false;
  } catch {
    loading.textContent = 'The review rules could not load. Refresh the page to retry.';
  }
}
loadRules();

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
    const stop = blocked ? i % 3 === 0 : i % 4 === 0;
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
      const opacity = Math.min(1, t * 6, stop ? (1 - t) * 8 : (1 - t) * 6) * (stop ? .98 : .7);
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
