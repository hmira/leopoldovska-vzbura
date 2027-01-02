// Leopoldovská vzbura — epilóg „Čo sa naozaj stalo“: história vzbury z marca 1990 podľa improve/canon.json
// (ten istý kánon, ktorý ukazuje /admin, takže epilóg rastie spolu so slučkou samovylepšovania).
// Otvára ho tlačidlo na úvodnej karte a samo sa ukáže po poslednej kapitole (Vpád). Do herného cyklu nezasahuje:
// pred otvorením uvoľní myš a hru pozastaví cez Escape, ako keby ho stlačil hráč.

const CSS = `
#epilog { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; padding: 24px; background: rgba(8, 11, 13, .86); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); animation: epIn .35s ease-out; }
#epilog[hidden] { display: none; }
@keyframes epIn { from { opacity: 0; } }
#epilog .ep { width: min(760px, 100%); max-height: calc(100vh - 48px); overflow-y: auto; background: #12181c; border: 1px solid var(--line); padding: 30px 34px 26px; display: grid; gap: 18px; scrollbar-color: #3a4248 transparent; }
#epilog .epTimeline { display: grid; gap: 10px; padding: 14px 16px; background: rgba(235, 230, 218, .03); border: 1px solid var(--line); border-left: 2px solid var(--hazard); }
#epilog .epTimeline h3 { margin: 0 0 2px; }
#epilog .epSteps { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
#epilog .epStep { display: grid; gap: 3px; align-content: start; padding-left: 12px; border-left: 1px solid var(--line); position: relative; }
#epilog .epStep::before { content: ""; position: absolute; left: -4px; top: 5px; width: 7px; height: 7px; border-radius: 50%; background: var(--hazard); }
#epilog .epStep.ok::before { background: var(--ok, #8fc46a); }
#epilog .epStep b { font: 700 13px var(--display); letter-spacing: .08em; text-transform: uppercase; color: var(--paper); }
#epilog .epStep span { font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--hazard); }
#epilog .epStep.ok span { color: var(--ok, #8fc46a); }
#epilog .epStep p { font-size: 11.5px; line-height: 1.5; color: #cfcac0; }
#epilog .epProg { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 9px 12px; background: rgba(235, 230, 218, .03); border: 1px solid var(--line); font-size: 10.5px; letter-spacing: .12em; text-transform: uppercase; color: var(--fog); }
#epilog .epProg b { color: var(--paper); font-weight: 500; margin-right: 4px; }
#epilog .epProg.all b { color: var(--hazard); }
#epilog .epProg span { padding: 2px 7px; border: 1px solid var(--line); }
#epilog .epProg span.done { color: var(--ok, #8fc46a); border-color: rgba(143, 196, 106, .42); background: rgba(143, 196, 106, .08); }
#epilog header { display: grid; gap: 6px; position: relative; padding-right: 40px; }
#epilog .xclose { position: absolute; top: 0; right: 0; background: transparent; color: var(--fog); border: 1px solid var(--line); width: 32px; height: 32px; padding: 0; font: 500 18px/1 var(--mono); letter-spacing: 0; display: grid; place-items: center; }
#epilog .xclose:hover { border-color: var(--hazard); color: var(--hazard); }
#epilog h2 { margin: 0; font: 800 clamp(30px, 5vw, 44px)/.95 var(--display); letter-spacing: .04em; text-transform: uppercase; }
#epilog h3 { margin: 0 0 6px; font: 600 13px var(--display); letter-spacing: .22em; text-transform: uppercase; color: var(--hazard); }
#epilog p { margin: 0; font-size: 12.5px; line-height: 1.65; }
#epilog .muted { color: var(--fog); }
#epilog ol { list-style: none; margin: 0; padding: 0; display: grid; }
#epilog li { display: grid; grid-template-columns: 128px 1fr; gap: 14px; padding: 8px 0; border-top: 1px solid var(--line); font-size: 12px; line-height: 1.6; }
#epilog li time { color: var(--fog); font-size: 11px; padding-top: 1px; }
#epilog li small { display: block; color: var(--rust, #d46a43); font-size: 11px; margin-top: 2px; }
#epilog .src { font-size: 11px; color: var(--fog); line-height: 1.7; }
#epilog .src a { color: #9ccdf0; }
#epilog .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-top: 1px solid var(--line); padding-top: 16px; }
#epilog button, #epLink { font: 800 16px var(--display); letter-spacing: .16em; text-transform: uppercase; color: var(--night); background: var(--hazard); border: 0; padding: 9px 22px 7px; cursor: pointer; }
#epilog .epActs { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
#epilog a.epBack { font: 700 14px var(--display); letter-spacing: .16em; text-transform: uppercase; text-decoration: none; color: var(--paper); border: 1px solid var(--line); padding: 9px 16px 7px; }
#epilog a.epBack:hover { border-color: var(--hazard); color: var(--hazard); }
#epLink { justify-self: start; background: transparent; color: var(--paper); border: 1px solid var(--line); font-size: 13px; padding: 7px 14px 5px; }
#epLink:hover { border-color: var(--hazard); color: var(--hazard); }
#epilog button:focus-visible, #epLink:focus-visible, #epilog a.epBack:focus-visible { outline: 2px solid var(--paper); outline-offset: 3px; }
@media (max-width: 560px) {
  #epilog { padding: 12px; }
  #epilog .ep { padding: 18px 16px; max-height: calc(100vh - 24px); gap: 14px; }
  #epilog .epSteps { grid-template-columns: 1fr; gap: 10px; }
  #epilog li { grid-template-columns: 1fr; gap: 2px; }
}
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let canon = null;
const load = () => (canon ??= fetch('improve/canon.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => null));

const style = document.createElement('style');
style.textContent = CSS;
document.head.append(style);

const box = document.createElement('div');
box.id = 'epilog';
box.hidden = true;
box.setAttribute('role', 'dialog');
box.setAttribute('aria-modal', 'true');
box.setAttribute('aria-labelledby', 'epTitle');
document.body.append(box);

const TIMELINE = [
  ['1. – 15. marec 1990', 'Hladovka a zabarikádovanie', 'Väzni v Hrade odmietajú nástup do práce, vyhlasujú hladovku a vytláčajú dozorcov z ubytovacej časti; k vzbure sa pridáva ~1 000 väzňov.', false],
  ['16. – 27. marec 1990', 'Požiar dielne a barikády', 'Vzbúrenci zapaľujú stolársku dielňu aj strechy objektov, budujú barikády na bránach a odmietajú rokovania; zbor a ZNB uzatvárajú perimetr.', false],
  ['28. marec 1990 · asi 17:00 – 19:30', 'Rozkaz „Pohyb“', 'Po hodinách rokovaní prelamujú jednotky ZNB, väzenskej stráže a armády barikády s obrnenými transportérmi, vodnými delami a vrtuľníkmi. Útvar rýchleho nasadenia pritom použil aj strelné zbrane, väzňov zasiahol do nôh.', false],
  ['Výsledok zásahu', 'Jeden mŕtvy a desiatky zranených', 'Vzbura je potlačená za niekoľko hodín. Zomrel jeden väzeň, 29 väzňov bolo zranených, zranení boli aj zasahujúci. Zničených je päť z jedenástich budov.', false],
];

function progressHtml() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem('leopoldov_progress') || '{}') || {}; } catch { p = {}; }
  const items = [['Prológ', !!p.prolog], ['Príjazd', !!p.arrival], ['Dvor', !!p.yard], ['Kanál K-7', !!p.canal], ['Brána', !!p.gate], ['Kotolňa', !!p.boiler], ['Strecha', !!p.roof], ['Zabarikádovaní', !!p.chodby], ['Vpád', !!p.vpad]];          // as in main.js
  const doneN = items.filter(([, ok]) => ok).length;
  return `<div class="epProg${doneN === items.length ? ' all' : ''}"><b>Splnené kapitoly: ${doneN}/${items.length}</b>${items.map(([l, ok]) => `<span class="${ok ? 'done' : ''}">${esc(l)}${ok ? ' ✓' : ''}</span>`).join('')}</div>`;
}

async function render() {
  const c = await load();
  const tlHtml = `<section class="epTimeline">
    <h3>Časová os · marec 1990</h3>
    <div class="epSteps">${TIMELINE.map(([when, title, desc, ok]) => `<div class="epStep${ok ? ' ok' : ''}"><span>${esc(when)}</span><b>${esc(title)}</b><p>${esc(desc)}</p></div>`).join('')}</div>
  </section>${progressHtml()}`;
  if (!c) { box.innerHTML = `<div class="ep"><header><button type="button" class="xclose" data-close aria-label="Zavrieť">×</button><h2 id="epTitle">Čo sa naozaj stalo</h2></header>${tlHtml}<p class="muted">Podrobný zoznam záznamov sa nepodarilo načítať.</p><div class="row"><span></span><button type="button" data-close>Späť</button></div></div>`; return; }
  const facts = Array.isArray(c.facts) ? c.facts : [];
  const sources = c.sources || {};
  const acts = [...new Set(facts.map((f) => f.act))];
  const used = [...new Set(facts.flatMap((f) => f.src || []))].filter((k) => sources[k]);
  box.innerHTML = `<div class="ep">
    <header>
      <button type="button" class="xclose" data-close aria-label="Zavrieť">×</button>
      <span class="muted" style="font-size:10px;letter-spacing:.22em;text-transform:uppercase">Leopoldov · december 1989 – apríl 1993 · ${facts.length} záznamov</span>
      <h2 id="epTitle">Čo sa naozaj stalo</h2>
      <p class="muted">Najväčšia väzenská vzbura v dejinách Československa. Postavy v hre sú vymyslené; udalosti nižšie sú zo zdrojov. Kde sa zdroje nezhodujú, je to uvedené.</p></header>
    ${tlHtml}
    ${acts.map((a) => `<section><h3>${esc(a)}</h3><ol>${facts.filter((f) => f.act === a).map((f) => `<li><time>${esc(f.when)}</time><div>${esc(f.text)}${f.disputed ? `<small>Zdroje sa líšia: ${esc(f.disputed)}</small>` : ''}</div></li>`).join('')}</ol></section>`).join('')}
    <p class="src">Zdroje: ${used.map((k) => `<a href="${esc(sources[k].url)}" target="_blank" rel="noopener">${esc(k)}: ${esc(sources[k].title)}</a>`).join(' · ')}</p>
    <div class="row"><span class="muted" style="font-size:11px">Klávesa Esc alebo Späť zavrie epilóg.</span><div class="epActs">${!document.getElementById('deploy') ? `<a class="epBack" href="./">Výber kapitol</a>` : ''}<button type="button" data-close>Späť</button></div></div>
  </div>`;
}

let lastFocus = null;
export async function openEpilogue() {
  lastFocus = document.activeElement;
  await render();
  box.hidden = false;
  const ep = box.querySelector('.ep'); if (ep) ep.scrollTop = 0;
  box.querySelector('[data-close]')?.focus();
}
function close() {
  box.hidden = true;
  lastFocus?.focus?.();
}
box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('[data-close]')) close(); });
// capture phase: Escape closes the epilogue without reaching the game's own Escape (pause / resume)
addEventListener('keydown', (e) => { if (!box.hidden && e.code === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(); } }, true);

// title card: a link under the deploy button
const deployBtn = document.getElementById('deploy');
if (deployBtn) {
  const link = document.createElement('button');
  link.type = 'button';
  link.id = 'epLink';
  link.textContent = 'Čo sa naozaj stalo v roku 1990';
  link.addEventListener('click', openEpilogue);
  deployBtn.after(link);
}

// the campaign's last banner (Vpád: a link with data-epilog): pause the game (as if the player pressed Escape) and show the history
const banner = document.getElementById('banner');
if (banner) {
  let shown = false, opened = false;
  banner.addEventListener('click', (e) => { if (e.target.closest('[data-epilog]')) { e.preventDefault(); opened = true; openEpilogue(); } });
  new MutationObserver(() => {
    if (banner.hidden || shown || !banner.querySelector('[data-epilog]')) return;
    shown = true;
    setTimeout(() => {
      if (opened) return;
      if (document.pointerLockElement) document.exitPointerLock();
      setTimeout(() => {
        if (document.body.classList.contains('playing')) dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
        openEpilogue();
      }, 150);
    }, 5200);
  }).observe(banner, { attributes: true, attributeFilter: ['hidden'] });
}
