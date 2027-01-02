// Leopoldovská vzbura — what the game makes of a prisoner who was shot (what becomes of his body: src/wounded.js).
// The squad reports it, the men around him get down, he can be helped with [E], and the rule of the whole operation holds: it is to end
// without dead. When a prisoner dies, the mission is over.
import { casualties, toTreat, WHERE } from './wounded.js';
import { crowd } from './crowd.js';
import { sfx } from './audio.js';
import { wrapAngle } from './core.js';

const AID = 3.6;      // seconds of first aid
const $ = (s) => document.querySelector(s), nick = (m) => m.nick || m.name || 'Väzeň', pick = (l) => l[Math.floor(Math.random() * l.length)];
const CSS = `
#deathEnd { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: 20px; background: rgba(6, 8, 10, 0); transition: background 1.6s; pointer-events: none; }
#deathEnd.on { background: rgba(6, 8, 10, .8); pointer-events: auto; }
#deathEnd > div { opacity: 0; transform: translateY(10px); transition: opacity .9s .7s, transform .9s .7s; max-width: 560px; width: 100%; padding: 26px 30px 24px; text-align: left; display: grid; gap: 12px; border-left: 3px solid #a5281f; }
#deathEnd.on > div { opacity: 1; transform: none; }
#deathEnd small { font: 500 11px var(--mono, monospace); letter-spacing: .14em; text-transform: uppercase; color: #d0594e; }
#deathEnd b { font: 800 34px/1.1 var(--display, system-ui); letter-spacing: .04em; color: var(--paper, #eee); }
#deathEnd p { margin: 0; font-size: 14px; line-height: 1.55; color: #cfc9bc; }
#deathEnd dl { display: grid; grid-template-columns: repeat(4, auto); justify-content: start; gap: 2px 26px; margin: 2px 0 4px; font-variant-numeric: tabular-nums; }
#deathEnd dt { grid-row: 1; font-size: 11px; color: #8f8c84; } #deathEnd dd { grid-row: 2; margin: 0; font-size: 16px; color: var(--paper, #eee); }
#deathEnd nav { display: flex; flex-wrap: wrap; gap: 10px; }
#deathEnd nav > * { font: 600 13px var(--display, system-ui); letter-spacing: .1em; text-transform: uppercase; padding: 11px 18px; border: 1px solid rgba(255, 255, 255, .28); background: none; color: var(--paper, #eee); text-decoration: none; cursor: pointer; }
#deathEnd nav > button { background: var(--paper, #eee); color: #14181b; border-color: transparent; }
#deathEnd nav > *:focus-visible { outline: 2px solid var(--hazard, #f0b232); outline-offset: 2px; }
.manDead .hud, .manDead #hud { opacity: .25; transition: opacity 1.2s; }
@media (max-width: 560px) { #deathEnd > div { padding: 20px 18px; } #deathEnd b { font-size: 26px; } #deathEnd dl { gap: 2px 16px; } }`;

/** ctx: { state, player, radio, toast, tip, time(), level(), restart(), release() } */
export function setupCasualties(ctx) {
  const { state, radio } = ctx, C = { wounded: 0, treated: 0, aid: null, over: false, warned: new Set() };
  const men = () => casualties.list.map((m) => m.hurt);
  casualties.onWound = (m, w, h) => {
    if (h.wounds.length === 1) { C.wounded++; ctx.level()?.onHurt?.(m, h.wasPac); }
    for (const q of crowd) if (q !== m && !q.hurt && q.pos.distanceTo(m.pos) < 16) q.shotNear(q.pos.distanceTo(m.pos) < 6 ? 1.2 : 2.2, ctx.player.pos);
    if (w.region === 'head' || C.over) return;
    if (ctx.time() - (C.said ?? -99) > 4) { C.said = ctx.time(); radio('SOKOL-2', w.region === 'chest' ? `Dostal to ${WHERE.chest}! Ťažko dýcha, treba lekára!` : pick([`Zásah ${WHERE[w.region]}! Krváca!`, `Trafil si ho ${WHERE[w.region]}! Prestaň strieľať na ľudí!`])); }
    if (Number.isFinite(h.left) && w.region !== 'chest') setTimeout(() => { if (!C.over && !h.roof && h.canTreat) ctx.tip('aid', `${nick(m)} krváca. Dôjdi k nemu a zastav krvácanie [E], inak zomrie.`, 7000); }, 2600);
  };
  casualties.onTreated = (m, h) => { if (h.roof) { radio('SOKOL-2', 'Na streche mu ranu zaviazali vlastní. Žije.'); return; } C.treated++; sfx.done?.(); radio('SOKOL-1', pick([`${nick(m)} je obviazaný, prežije.`, 'Krvácanie stojí. Pošlite zdravotníkov.'])); };
  casualties.onDeath = (m, h) => {
    if (C.over) return; C.over = true; C.at = ctx.time(); state.manDead = true; if (C.aid) stopAid();
    document.body.classList.add('manDead'); $('#banner') && ($('#banner').hidden = true);
    setTimeout(() => radio('SOKOL-2', h.wounds.some((w) => w.region === 'head') ? 'Zastaviť paľbu! Je mŕtvy…' : 'Už nedýcha. Zastaviť paľbu!'), 700);
    setTimeout(() => radio('VELÍN', 'Všetkým: prerušiť zásah. Opakujem, prerušiť zásah.'), 2900);
    setTimeout(() => panel(m, h), 4600);
  };
  function panel(m) {
    const t = Math.max(0, Math.floor(ctx.time())), region = casualties.dead?.region ?? 'chest', el = document.createElement('div'); ctx.release(); state.ended = true;
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st); el.id = 'deathEnd'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'deathTitle');
    const home = './', who = nick(m);
    el.innerHTML = `<div class="panel"><small>Misia sa skončila</small><b id="deathTitle">Zomrel väzeň</b><p></p><dl><dt>Čas</dt><dd>${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}</dd><dt>Výstrely</dt><dd>${state.shots || 0}</dd><dt>Zranení</dt><dd>${C.wounded}</dd><dt>Ošetrení</dt><dd>${C.treated}</dd></dl><nav><button type="button">Skúsiť znova</button><a href="${home}">Výber kapitol</a></nav></div>`;
    el.querySelector('p').textContent = `${who === 'Väzeň' ? 'Väzeň' : who} dostal zásah ${WHERE[region]}${region === 'head' ? ' a zomrel na mieste' : region === 'chest' ? ' a zranenie neprežil' : ' a vykrvácal'}. Zásah sa mal skončiť bez mŕtvych: strieľaj do vzduchu a do múru, na ľudí nie.`;
    document.body.append(el); el.querySelector('button').addEventListener('click', ctx.restart); void el.offsetWidth; el.classList.add('on'); setTimeout(() => el.querySelector('button').focus(), 900);
  }
  function stopAid() { if (C.aid) { ctx.player.kneel = false; ctx.crouch(C.aid.crouch); C.aid = null; } }
  return {
    get over() { return C.over; },
    /** [E] by a wounded man. */
    key() { if (C.over || C.aid) return !!C.aid; const m = toTreat(ctx.player.pos); if (!m) return false; C.aid = { m, t: 0, crouch: !!state.crouch, x: ctx.player.pos.x, z: ctx.player.pos.z }; ctx.crouch(true); ctx.player.kneel = true; return true; },
    prompt() { if (C.over) return null; if (C.aid) return `Zastavujem krvácanie… ${Math.round(C.aid.t / AID * 100)} %`; const m = toTreat(ctx.player.pos); return m ? `E zastaviť krvácanie · ${nick(m)}` : null; },
    update(dt) {
      if (C.over) return;
      const A = C.aid; if (A) { A.t += dt; const P = ctx.player, a = Math.atan2(A.m.body.x - P.pos.x, A.m.body.z - P.pos.z); P.yaw += wrapAngle(a - P.yaw) * (1 - Math.exp(-6 * dt)); if (Math.hypot(ctx.player.pos.x - A.x, ctx.player.pos.z - A.z) > 0.45 || !A.m.hurt.canTreat) stopAid(); else if (A.t >= AID) { const h = A.m.hurt; stopAid(); h.treat(); } }
      for (const h of men()) if (h.roof && h.t > 20 && h.canTreat) h.treat();      // up there nobody of the squad can reach him: his mates tie it up
      for (const h of men()) if (h.canTreat && h.left < 30 && !C.warned.has(h)) { C.warned.add(h); radio('SOKOL-2', `${nick(h.m)} nám vykrváca! Pomôž mu, rýchlo!`); }
    },
  };
}
/** Nobody dead, nobody left bleeding: only then can a mission be won. */
export const allSafe = () => casualties.list.every((m) => !m.hurt.dead && !Number.isFinite(m.hurt.left));
