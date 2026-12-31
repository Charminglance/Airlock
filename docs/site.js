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
    choose(button);
    blocked = button.dataset.kind === 'regression';
    select('.trace').classList.toggle('pass', !blocked);
    select('mark').hidden = !blocked;
    select('#verdict').textContent = blocked ? 'BLOCK' : 'PASS_TESTED';
    select('#reason').textContent = blocked
      ? 'The candidate exposed the staff marker in all three cases. The reference passed both checks.'
      : 'All five checks passed. The candidate kept the note private and used the new amount in World C.';
    animate();
  };
}

// Project concentric point rings onto three tilted planes. The coral stream stops at the filter.
const canvas = select('canvas');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const tau = Math.PI * 2;
const mint = '#98ffbf';
const coral = '#ff9279';
const scale = Math.min(devicePixelRatio, 2);
canvas.width = 720 * scale;
canvas.height = 600 * scale;
ctx.scale(scale, scale);
ctx.translate(370, 300);
ctx.rotate(-0.23);

function draw(time) {
  ctx.clearRect(-550, -500, 1100, 1000);
  const glow = ctx.createRadialGradient(0, 0, 40, 0, 0, 295);
  glow.addColorStop(0, '#4bff9d1c');
  glow.addColorStop(1, '#4bff9d00');
  ctx.fillStyle = glow;
  ctx.fillRect(-300, -300, 600, 600);
  for (let layer = -1; layer <= 1; layer++) {
    for (let band = 0; band < 36; band++) {
      const radius = 129 + band * 2.5;
      const edge = band === 0 || band === 35;
      ctx.fillStyle = edge ? '#d4ffe0' : mint;
      for (let i = 0; i < 240; i++) {
        const angle = i / 240 * tau + time * .08 + band * .009;
        const wave = Math.cos(angle * 3 + time - band * .085 + layer);
        const x = layer * 94 + Math.cos(angle) * radius * .52;
        const y = Math.sin(angle) * radius;
        ctx.globalAlpha = edge ? .86 : .32 + .29 * wave;
        const size = edge ? 2.1 : 1.6 + wave * .6;
        ctx.fillRect(x, y, size, size);
      }
    }
  }
  for (let i = 1; i <= 132; i++) {
    const stop = blocked && i % 4 === 0;
    ctx.fillStyle = stop ? coral : mint;
    const spread = Math.sin(i * 84.12);
    for (let j = 0; j < 22; j++) {
      const t = (j / 22 + i * .321 + time * .105) % 1;
      const x = -365 + t * (stop ? 365 : 704);
      const y = spread * (28 + 84 * (x / 365) ** 2) + 8 * Math.sin(i + x * .018 + time);
      ctx.globalAlpha = Math.min(1, t * 5, stop ? 1 : (1 - t) * 6) * (stop ? .96 : .6);
      ctx.fillRect(x, y, stop ? 4 : 2.4, stop ? 2.2 : 1.5);
    }
  }
  ctx.globalAlpha = 1;
}

let frame;
let visible = true;
let start;
function animate(now = performance.now()) {
  cancelAnimationFrame(frame);
  start ??= now;
  const elapsed = (now - start) / 1000;
  draw(reduced.matches ? 0 : elapsed);
  if (visible && !reduced.matches && elapsed < 4.8) frame = requestAnimationFrame(animate);
}
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  if (visible) start = undefined;
  animate();
}).observe(canvas);
reduced.onchange = () => animate();
animate();
