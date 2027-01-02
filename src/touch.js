// Touch controls for phones and tablets, laid out and behaving like a mobile shooter (Cryzen.io is the model the user
// picked): the left half of the screen is the stick, the right half looks round, buttons sit where the thumbs are, every
// button on the right also turns the view while it is held, and the player can move and resize all of it.
//
// A game sets window.__touch before importing this file:
//   { kind: 'main' | 'arrival' | 'ug' | 'chodby' | 'strecha' | 'prolog',
//     look(dx, dy)   mouse pixels at mouse sensitivity 1 (the game must not multiply in its own sensitivity setting),
//     fire(down), aim(down), isAim(), isCrouch(), onTarget() (aim assist), point(x, y), pause() }
// and reads window.__touch.vec = { x: right, y: forward } (length 0…1, null = stick at rest). The same keys as on the
// keyboard are pressed too, for code that only asks "is he walking". On a desktop this file does nothing.
const coarse = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches);
if (coarse) {
  const T = window.__touch || (window.__touch = {});
  const kind = T.kind || 'main', body = document.body, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  body.classList.add('touch', 'k-' + kind);
  // no mouse to capture: Android would take the lock and pause the game when it lets go
  HTMLCanvasElement.prototype.requestPointerLock = () => {};

  /* ───────────── Settings (shared by all chapters) ───────────── */
  const DEF = { sens: 40, scope: 40, sniper: 40, size: 1, sprint: true, assist: true, left: false, layout: {} };
  let set = { ...DEF, layout: {} };
  const num = (v, a, b, d) => (Number.isFinite(+v) ? clamp(+v, a, b) : d);
  try {
    const s = JSON.parse(localStorage.getItem('vzbura.touch') || '{}') || {};
    set = { sens: num(s.sens, 1, 150, 40), scope: num(s.scope, 1, 150, 40), sniper: num(s.sniper, 1, 150, 40), size: num(s.size, 0.6, 1.6, 1),
      sprint: s.sprint !== false, assist: s.assist !== false, left: !!s.left, layout: s.layout && typeof s.layout === 'object' ? s.layout : {} };
  } catch { /* private mode */ }
  const save = () => { try { localStorage.setItem('vzbura.touch', JSON.stringify(set)); } catch { /* private mode */ } };

  /* ───────────── Icons ───────────── */
  const S = (d, x = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${x}>${d}</svg>`;
  const F = 'fill="currentColor" stroke="none"';
  const I = {
    fire: S(`<g transform="rotate(45 12 12)" ${F}><path d="M8.5 9.5C8.5 5.5 10.3 3 12 1.5c1.700 1.500 3.500 4 3.500 8z"/><rect x="8.500" y="10.500" width="7" height="8.500"/><rect x="7.500" y="20" width="9" height="2.500" rx=".6"/></g>`),
    baton: S('<path d="M5 19 18.500 5.500" stroke-width="3.600"/><path d="m8.500 11.500 4 4"/>'),
    reload: S('<path d="M20 11a8 8 0 0 0-14.500-3.600M4 13a8 8 0 0 0 14.500 3.600"/><path d="M5 3v4.500h4.500M19 21v-4.500h-4.500"/>'),
    jump: S('<path d="m5 12 7-7 7 7M5 19l7-7 7 7"/>'),
    crouch: S('<path d="m5 5 7 7 7-7M5 12l7 7 7-7"/>'),
    aim: S('<circle cx="12" cy="12" r="7"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>'),
    menu: S('<path d="M5 6h14M5 12h14M5 18h14"/>'),
    hand: S('<path d="M8 13V5.500a1.500 1.500 0 0 1 3 0V11m0-6.500a1.500 1.500 0 0 1 3 0V11m0-5a1.500 1.500 0 0 1 3 0v6m0-3a1.500 1.500 0 0 1 3 0v5.500a6.500 6.500 0 0 1-6.500 6.500h-1a7 7 0 0 1-5.600-2.800L4 14.500a1.600 1.600 0 0 1 2.500-2L8 14"/>'),
    kick: S(`<path ${F} d="M7 2h6v9.500l7 3.800c1.300.700 2 1.900 2 3.200V20H7z"/>`),
    gas: S('<rect x="7" y="8" width="8" height="13" rx="1.500"/><path d="M9 8V5h4v3M13 5h3.500l2 5M7 13h8"/>'),
    shield: S('<path d="M12 2.500 4.500 5v6c0 5 3.200 8.500 7.500 10.500 4.300-2 7.500-5.500 7.500-10.500V5z"/>'),
    shout: S('<path d="M4 10v4h3l7 4.500v-13L7 10zM17.500 9a4 4 0 0 1 0 6M20 6.500a8 8 0 0 1 0 11"/>'),
    torch: S('<path d="M9 13h6v8H9zM6.500 6h11L15 13H9zM12 16.500v1M8 3l-.5-1M12 3V1.500M16 3l.500-1"/>'),
    breath: S('<path d="M3 8h10.500a2.500 2.500 0 1 0-2.500-2.500M3 12h15a2.500 2.500 0 1 1-2.500 2.500M3 16h7.500a2.500 2.500 0 1 1-2.500 2.500"/>'),
    cam: S('<path d="M3 7h4l2-2.500h6L17 7h4v12H3z"/><circle cx="12" cy="13" r="3.500"/>'),
    chest: S('<circle cx="12" cy="6" r="3.500"/><path d="M5 21v-4a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v4"/><rect x="10" y="15" width="4" height="3.500"/>'),
    swap: S('<path d="M4 8h15l-4-4M20 16H5l4 4"/>'),
    stay: S('<circle cx="12" cy="12" r="9"/><path d="M9 9v6M15 9v6"/>'),
    go: S('<path d="M12 21s-6.500-6-6.500-11a6.500 6.500 0 0 1 13 0c0 5-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2"/>'),
    sprint: S('<path d="m6 5 6 7-6 7M13 5l6 7-6 7" transform="rotate(-90 12 12)"/>'),
    gear: S(`<path ${F} fill-rule="evenodd" d="M10 2h4l.6 2.700 1.900.800 2.300-1.500 2.800 2.800-1.500 2.300.8 1.900 2.700.6v0 3.800l-2.700.6-.8 1.900 1.500 2.300-2.800 2.800-2.300-1.500-1.900.8L14 23h-4l-.6-2.700-1.900-.8-2.300 1.500-2.800-2.800 1.500-2.300-.8-1.900L.400 13.400V10.600l2.700-.6.8-1.900L2.400 5.800 5.200 3l2.300 1.500 1.900-.8zM12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z"/>`),
    full: S('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'),
  };

  /* ───────────── What each chapter has. x, y = % of the safe area (as in Cryzen's own layout), s = size in px ───────────── */
  const q = new URLSearchParams(location.search).get('level') || '';
  const FIRE = [83.1, 59.8, 68], FIRE2 = [23.4, 55.5, 44], RELOAD = [78.6, 85, 44], CROUCH = [86.5, 91.4, 44], JUMP = [94.2, 52, 44], AIM = [87.1, 34.7, 44], TOP1 = [87.8, 13, 44], TOP2 = [95.4, 11, 44], ACT = [73, 58, 52];
  const key4 = (code) => ({ code });
  const MENU = { id: 'menu', name: 'Pauza', icon: 'menu', at: [97.1, 31.4, 44], run: () => { reset(); T.pause?.(); } };
  const fires = (icon = 'fire', name = 'Streľba') => [{ id: 'fire', name, icon, at: FIRE, fire: 1 }, { id: 'fire2', name: name + ' (vľavo)', icon, at: FIRE2, fire: 1 }];
  const crouch = { id: 'crouch', name: 'Podrep', icon: 'crouch', at: CROUCH, ...key4('KeyC'), lit: () => T.isCrouch?.() };
  const jump = { id: 'jump', name: 'Skok', icon: 'jump', at: JUMP, ...key4('Space') };
  const act = (at = ACT) => ({ id: 'act', name: 'Akcia', icon: 'hand', at, ...key4('KeyE'), label: 'Akcia' });
  const aim = (icon = 'aim', name = 'Mierenie') => ({ id: 'aim', name, icon, at: AIM, aim: 1, lit: () => T.isAim?.() });
  const small = (id, name, icon, code, i, n, label) => ({ id, name, icon, code, label, at: [50 + (i - (n - 1) / 2) * 7.2, 91, 38] });
  const SETS = {
    main: () => [...fires(), aim(), { id: 'reload', name: 'Prebitie', icon: 'reload', at: RELOAD, code: 'KeyR' }, crouch, jump, act(),
      { id: 'kick', name: 'Kop', icon: 'kick', at: TOP2, code: 'KeyX', label: 'Kop' },
      ...(q ? [{ id: 'gas', name: 'Slzotvorný plyn', icon: 'gas', at: TOP1, code: 'KeyT', label: 'Plyn' }] : []),
      small('cam', 'Kamera zhora', 'cam', 'KeyV', 0, 5, 'Zhora'), small('chest', 'Hrudná kamera', 'chest', 'KeyK', 1, 5, 'Hruď'), small('side', 'Druhé rameno', 'swap', 'KeyQ', 2, 5, 'Rameno'),
      small('stay', 'Tím: stoj / za mnou', 'stay', 'KeyF', 3, 5, 'Stoj'), small('go', 'Tím: choď, kam mierim', 'go', 'KeyG', 4, 5, 'Choď'), MENU],
    arrival: () => [act(FIRE), aim('shield', 'Štít'), crouch, jump, MENU],
    ug: () => [...fires(), act(), { id: 'torch', name: 'Baterka', icon: 'torch', at: CROUCH, code: 'KeyF', label: 'Svetlo' }, MENU],
    chodby: () => [...fires('baton', 'Úder'), aim('shield', 'Štít'), act(), { id: 'shout', name: 'Zakričať', icon: 'shout', at: RELOAD, code: 'KeyR', label: 'Krik' }, crouch,
      { id: 'nade', name: 'Výbuška (podrž a pusti)', icon: 'gas', at: JUMP, code: 'KeyG', label: 'Výbuška' }, { id: 'cam', name: 'Obraz z kamery', icon: 'cam', at: TOP2, code: 'KeyV' }, MENU],
    strecha: () => [...fires(), aim('aim', 'Optika'), { id: 'reload', name: 'Nabiť', icon: 'reload', at: RELOAD, code: 'KeyR' }, crouch,
      { id: 'breath', name: 'Zadržať dych', icon: 'breath', at: JUMP, code: 'ShiftLeft', label: 'Dych' }, MENU],
    prolog: () => [act(FIRE), MENU],
  };
  const canSprint = kind !== 'strecha';
  const JOY = { id: 'joy', name: 'Joystick', at: [12.5, 76, 100] };

  /* ───────────── Look ───────────── */
  const css = document.createElement('style');
  css.textContent = `
  html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  body.touch { overscroll-behavior: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
  body.touch #game { touch-action: none; }
  #tc { position: fixed; inset: 0; z-index: 30; display: none; touch-action: none; pointer-events: none; }
  #tc.on, #tc.edit { display: block; }
  #tc .zone { position: absolute; top: 0; bottom: 0; width: 50%; pointer-events: auto; touch-action: none; }
  #tc .zm { left: 0; } #tc .zl { right: 0; }
  #tc.left .zm { left: auto; right: 0; } #tc.left .zl { right: auto; left: 0; }
  #tc .area { position: absolute; top: calc(8px + env(safe-area-inset-top, 0px)); right: calc(8px + env(safe-area-inset-right, 0px)); bottom: calc(8px + env(safe-area-inset-bottom, 0px)); left: calc(8px + env(safe-area-inset-left, 0px)); pointer-events: none; }
  #tc .c { position: absolute; box-sizing: border-box; transform: translate(-50%, -50%); border-radius: 50%; display: grid; place-items: center; color: rgba(255,255,255,.78); background: rgba(0,0,0,.16); border: 3px solid rgba(0,0,0,.16); }
  #tc .c svg { width: 62%; height: 62%; max-width: 38px; max-height: 38px; filter: drop-shadow(0 0 1.5px rgba(0,0,0,.55)); }
  #tc .b { pointer-events: auto; touch-action: none; }
  #tc .b::after { content: ""; position: absolute; inset: -5px; border-radius: 50%; }
  #tc .b small { position: absolute; top: calc(100% + 1px); left: 50%; transform: translateX(-50%); font: 600 9px/1 "Saira Condensed", system-ui, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: rgba(255,255,255,.72); text-shadow: 0 0 3px #000; white-space: nowrap; }
  #tc .on, #tc .lit { background: rgba(72,234,255,.25); border-color: rgba(39,224,221,.35); }
  #tc .joy { background: rgba(0,0,0,.16); opacity: .75; } #tc .joy.held { opacity: 1; }
  #tc .joy i { width: 50%; height: 50%; border-radius: 50%; background: rgba(255,255,255,.3); will-change: transform; }
  #tc .lock { opacity: 0; transition: opacity .15s, transform .15s; } #tc .lock.show, #tc .lock.lit { opacity: 1; } #tc .lock.armed { transform: translate(-50%, -50%) scale(1.15); }
  #tc.edit { z-index: 90; background: #171b24; pointer-events: auto; background-image: linear-gradient(#ffffff06 1px, #0000 1px), linear-gradient(90deg, #ffffff06 1px, #0000 1px); background-size: 24px 24px; }
  #tc.edit .zone { pointer-events: none; } #tc.edit .zm { background: #48eaff0a; } #tc.edit .area { outline: 1px dashed #ffffff38; }
  #tc.edit .c { pointer-events: auto; touch-action: none; border-color: #ffffff30; opacity: 1; } #tc.edit .lock { display: none; } #tc.edit .c.sel { border-color: #48eaff; background: #48eaff30; }
  .tsbar { position: fixed; z-index: 91; left: 50%; top: calc(8px + env(safe-area-inset-top, 0px)); transform: translateX(-50%); display: flex; gap: 6px; padding: 6px; background: #292d36; max-width: calc(100vw - 16px); box-sizing: border-box; }
  .tsins { position: fixed; z-index: 91; left: 50%; top: 45%; transform: translate(-50%, -50%); width: min(300px, 44vw); padding: 10px 14px; background: #292d36ee; display: grid; gap: 6px; font: 600 14px "Saira Condensed", system-ui, sans-serif; color: #ebebeb; pointer-events: none; }
  .tsins input { width: 100%; pointer-events: auto; accent-color: #48eaff; height: 32px; margin: 0; }
  .tsb { font: 700 14px "Saira Condensed", system-ui, sans-serif; letter-spacing: .05em; text-transform: uppercase; color: #ebebeb; background: #ffffff14; border: 1px solid #ffffff26; min-height: 40px; padding: 0 12px; white-space: nowrap; }
  .tsb.ok { background: #2a9d5f; } .tsb.no { background: #a62a3f; } .tsb:disabled { opacity: .35; }
  #tsTop { position: fixed; z-index: 70; top: calc(8px + env(safe-area-inset-top, 0px)); right: calc(8px + env(safe-area-inset-right, 0px)); display: flex; gap: 8px; }
  #tsTop[hidden] { display: none; }
  #tsTop button { width: 44px; height: 44px; padding: 9px; box-sizing: border-box; color: #ebe6da; background: rgba(13,17,20,.72); border: 1px solid rgba(235,230,218,.25); }
  .tsdlg { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; background: rgba(5,8,12,.72); padding: max(8px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right, 0px)) max(8px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px)); }
  .tsdlg[hidden] { display: none; }
  .tsdlg .box { width: min(560px, 100%); max-height: 100%; box-sizing: border-box; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; touch-action: pan-y; background: #20242e; border: 1px solid #ffffff2e; color: #ebe6da; font: 500 15px "Saira Condensed", system-ui, sans-serif; padding: 0 14px 14px; }
  .tsdlg header { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; background: #20242e; padding: 8px 0; font: 700 18px "Saira Condensed", system-ui, sans-serif; letter-spacing: .1em; text-transform: uppercase; }
  .tsdlg .r { display: grid; grid-template-columns: minmax(0, 1fr) minmax(90px, 1fr) 44px; gap: 12px; align-items: center; min-height: 44px; padding: 0 10px; margin-top: 5px; background: #ffffff0d; }
  .tsdlg .r.two { grid-template-columns: 1fr auto; } .tsdlg .r output { text-align: right; font-variant-numeric: tabular-nums; }
  .tsdlg input[type=range] { width: 100%; height: 40px; margin: 0; accent-color: #48eaff; } .tsdlg input[type=checkbox] { width: 26px; height: 26px; accent-color: #48eaff; }
  .tsdlg p { margin: 10px 0; line-height: 1.45; } .tsdlg footer { display: flex; justify-content: flex-end; margin-top: 10px; }
  #tsTurn { position: fixed; inset: 0; z-index: 65; display: none; place-content: center; justify-items: center; gap: 14px; background: rgba(8,11,14,.94); color: #ebe6da; text-align: center; font: 700 22px "Saira Condensed", system-ui, sans-serif; letter-spacing: .06em; padding: 24px; }
  #tsTurn i { width: 44px; height: 78px; border: 4px solid #f0b232; border-radius: 9px; animation: tsturn 2.200s ease-in-out infinite; }
  @keyframes tsturn { 0%, 25% { transform: rotate(0); } 60%, 100% { transform: rotate(-90deg); } }
  @media (orientation: portrait) { body.touch.tlive:not(.upright) #tsTurn { display: grid; } }
  .tk { display: inline-grid; place-items: center; width: 20px; height: 20px; vertical-align: -5px; border-radius: 50%; background: rgba(72,234,255,.25); color: #fff; } .tk svg { width: 14px; height: 14px; } kbd:has(> .tk) { border: 0; padding: 0; background: none; }
  /* the page round it: on a phone lying down a title card is taller than the screen, so it scrolls */
  body.touch .hint, body.touch #lockHint, body.touch .keys:not(.touchkeys) { display: none !important; }
  body.touch #intro, body.touch #end, body.touch #pause, body.touch #brief, body.touch .cardwrap { overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; }
  body.touch #intro, body.touch #end, body.touch #pause { align-content: safe center; padding-top: 14px; padding-bottom: 14px; box-sizing: border-box; }
  body.touch .card { max-height: none; overflow: visible; padding-left: 0; }
  body.touch.k-main .corner.tl, body.touch.k-main .corner.tr, body.touch.k-main .corner.bl, body.touch.k-arrival .corner.tl, body.touch.k-arrival .corner.tr, body.touch.k-arrival .corner.bl { display: none !important; }
  body.touch .weapon { top: calc(8px + env(safe-area-inset-top, 0px)) !important; left: calc(8px + env(safe-area-inset-left, 0px)) !important; bottom: auto !important; right: auto !important; min-width: 0 !important; padding: 4px 9px !important; z-index: 35; pointer-events: auto; }
  body.touch.k-arrival .weapon { display: none !important; }
  body.touch .weapon #pips { display: none !important; } body.touch .weapon #ammoLabel { display: block !important; font-size: 8.5px; letter-spacing: .08em; } body.touch .weapon .ammo { font-size: 28px !important; }
  body.touch.k-main #radio { top: calc(80px + env(safe-area-inset-top, 0px)) !important; bottom: auto !important; left: calc(8px + env(safe-area-inset-left, 0px)) !important; transform: none !important; max-width: 25vw; font-size: 10px; } body.touch.k-main #radio li { font-size: 10px; line-height: 1.35; padding: 4px 8px; } body.touch.k-main #radio li:not(:last-child) { display: none; }
  body.touch.k-main #tip { max-width: 40vw !important; top: 26% !important; bottom: auto !important; }
  body.arrival.touch.k-arrival #radio { top: auto !important; bottom: calc(8px + env(safe-area-inset-bottom, 0px)) !important; left: 48% !important; right: auto !important; width: 40vw; max-width: 40vw; transform: translateX(-50%) !important; } body.arrival.touch.k-arrival #radio li { font-size: 12px; } body.arrival.touch.k-arrival #radio li:not(:nth-last-child(-n+2)) { display: none; }
  body.touch.level.k-main #siege { top: calc(8px + env(safe-area-inset-top, 0px)) !important; right: 24% !important; width: 200px !important; transform: scale(.7); transform-origin: 100% 0; }
  body.touch.k-main .compass { top: calc(8px + env(safe-area-inset-top, 0px)) !important; bottom: auto !important; left: calc(118px + env(safe-area-inset-left, 0px)) !important; }
  body.touch:is(.k-chodby, .k-strecha, .k-prolog) .hud .tl { top: calc(8px + env(safe-area-inset-top, 0px)); left: calc(8px + env(safe-area-inset-left, 0px)); transform: scale(.72); transform-origin: 0 0; } body.touch:is(.k-chodby, .k-strecha, .k-prolog) .hud .tl > .panel:first-child { display: none; }
  body.touch:is(.k-chodby, .k-strecha) .hud .tr { top: calc(8px + env(safe-area-inset-top, 0px)); right: 24%; transform: scale(.62); transform-origin: 100% 0; }
  body.touch:is(.k-chodby, .k-strecha, .k-prolog) #subs { width: 40vw; left: 48%; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); gap: 3px; } body.touch:is(.k-chodby, .k-strecha, .k-prolog) #subs p { font-size: 11px; line-height: 1.35; padding: 3px 8px; }
  body.touch:is(.k-chodby, .k-strecha) #tip { white-space: normal; max-width: 40vw; width: max-content; font-size: 11px; top: calc(50% + 40px); }
  body.touch #brief #deploy { position: fixed; z-index: 2; right: calc(12px + env(safe-area-inset-right, 0px)); bottom: calc(12px + env(safe-area-inset-bottom, 0px)); width: auto; min-width: 190px; min-height: 56px; margin: 0; }
  body.touch.k-ug:not(.control) #tc .c:not([aria-label=Pauza]) { display: none; }
  body.touch.k-ug .hud .tl > div:first-child { display: none; } body.touch.k-ug #radio { top: calc(34px + env(safe-area-inset-top, 0px)); left: 52%; max-width: 38vw; font-size: 11px; }
  body.touch.k-ug .br { right: calc(64px + env(safe-area-inset-right, 0px)) !important; }
  `;
  document.head.appendChild(css);

  /* ───────────── Build ───────────── */
  const el = (cls, parent, tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.appendChild(e); return e; };
  const root = el('', body); root.id = 'tc';
  const zm = el('zone zm', root), zl = el('zone zl', root), area = el('area', root);
  const joyEl = el('c joy', area), thumb = el('', joyEl, 'i'), lockEl = el('c lock', area); lockEl.innerHTML = I.sprint;
  const items = [{ ...JOY, el: joyEl }];

  const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
  const held = new Map();                       // code → how many fingers / the stick hold it
  const press = (code, by, down) => { const s = held.get(code) || new Set(), n = s.size; down ? s.add(by) : s.delete(by); held.set(code, s); if (!n && s.size) key(code, true); else if (n && !s.size) key(code, false); };

  const place = () => {
    root.classList.toggle('left', set.left);
    for (const it of items) {
      const l = set.layout[kind + '.' + it.id] || {}, x = num(l.x, 0, 100, it.at[0]), y = num(l.y, 0, 100, it.at[1]), s = it.at[2] * num(l.s, 0.5, 2, 1) * set.size;
      Object.assign(it, { x: set.left ? 100 - x : x, y, s });
      // in % of the safe area, but never sticking out of it
      it.el.style.left = `clamp(${s / 2}px, ${it.x}%, calc(100% - ${s / 2}px))`; it.el.style.top = `clamp(${s / 2}px, ${y}%, calc(100% - ${s / 2}px))`;
      it.el.style.width = it.el.style.height = s + 'px';
    }
    lockEl.style.width = lockEl.style.height = items[0].s * 0.42 + 'px';
    restStick();
  };

  /* ───────────── Stick: stands at its place, jumps under the thumb wherever it lands in its half ───────────── */
  let stick = null, locked = false, armed = false;
  const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  function stickAt(cx, cy) {
    const a = area.getBoundingClientRect(); joyEl.style.left = cx - a.left + 'px'; joyEl.style.top = cy - a.top + 'px';
    lockEl.style.left = cx - a.left + 'px'; lockEl.style.top = cy - a.top - items[0].s * 1.05 + 'px';
  }
  function restStick() {
    const it = items[0]; joyEl.classList.remove('held'); thumb.style.transform = '';
    joyEl.style.left = `clamp(${it.s / 2}px, ${it.x}%, calc(100% - ${it.s / 2}px))`; joyEl.style.top = `clamp(${it.s / 2}px, ${it.y}%, calc(100% - ${it.s / 2}px))`;
    lockEl.classList.toggle('lit', locked); lockEl.classList.remove('armed', 'show');
    if (locked && root.isConnected) { const b = joyEl.getBoundingClientRect(); stickAt(b.left + b.width / 2, b.top + b.height / 2); thumb.style.transform = `translateY(${-it.s / 2}px)`; }
  }
  function steer(x, y, m, sprint) {             // x right, y forward (unit), m 0…1
    T.vec = m ? { x: x * m, y: y * m } : null;
    const on = [m && y > 0.38, m && x < -0.38, m && y < -0.38, m && x > 0.38];
    MOVE.forEach((c, i) => press(c, 'stick', !!on[i]));
    if (canSprint) press('ShiftLeft', 'stick', !!(m && sprint));
  }
  zm.addEventListener('pointerdown', (e) => {
    if (stick) return; e.preventDefault(); try { zm.setPointerCapture(e.pointerId); } catch { /* gone already */ }
    locked = armed = false; const r = items[0].s / 2;
    stick = { id: e.pointerId, x: clamp(e.clientX, r, innerWidth - r), y: clamp(e.clientY, r, innerHeight - r), t: performance.now(), far: 0 };
    lockEl.classList.remove('lit'); joyEl.classList.add('held'); thumb.style.transform = ''; stickAt(stick.x, stick.y); steerTo(e);
  });
  function steerTo(e) {
    const R = items[0].s / 2, dx = e.clientX - stick.x, dy = e.clientY - stick.y, d = Math.hypot(dx, dy), k = d > R ? R / d : 1, m = Math.min(1, d / R);
    stick.far = Math.max(stick.far, d); thumb.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    if (m < 0.16) { steer(0, 0, 0); armed = false; } else {
      const x = dx / d, y = -dy / d;
      armed = canSprint && dy < -R * 1.7 && Math.abs(dx) < R;           // up on the lock above the stick: let go there and he keeps running
      steer(x, y, clamp(0.4 + (m - 0.16) / 0.55 * 0.6, 0.4, 1), armed || (set.sprint && m > 0.85 && y > 0.5));
    }
    lockEl.classList.toggle('show', canSprint && m > 0.9 && dy < 0 && Math.abs(dx) < R * 1.2); lockEl.classList.toggle('armed', armed); lockEl.classList.toggle('lit', armed);
  }
  zm.addEventListener('pointermove', (e) => { if (stick && e.pointerId === stick.id) steerTo(e); });
  const endStick = (e) => {
    if (!stick || e.pointerId !== stick.id) return; const tapped = stick.far < 8 && performance.now() - stick.t < 300; stick = null;
    locked = armed && e.type === 'pointerup'; armed = false;
    if (locked) steer(0, 1, 1, true); else steer(0, 0, 0);
    restStick(); if (tapped) skip();
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) zm.addEventListener(t, endStick);
  const skip = () => { if (body.classList.contains('cine') && kind === 'ug') { key('Space', true); key('Space', false); } };

  /* ───────────── Looking round: from the free half and from every button held there ───────────── */
  // 40 (the default) turns 0.0065 rad per CSS px: a swipe over half a phone's width turns him about 130°
  const PER = 0.0065 / 0.0022;
  const fingers = new Map();
  function lookFrom(target, free) {
    target.addEventListener('pointerdown', (e) => { if (editing) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0, t: performance.now(), free }); if (free) { e.preventDefault(); try { target.setPointerCapture(e.pointerId); } catch { /* gone */ } T.point?.(e.clientX, e.clientY); } });
    target.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; f.far += Math.abs(dx) + Math.abs(dy);
      if (free) T.point?.(e.clientX, e.clientY);
      const own = T.isAim?.() ? (kind === 'strecha' ? set.sniper : kind === 'main' ? set.scope : set.sens) : set.sens;
      const k = PER * own / 40 * (set.assist && T.onTarget?.() ? 0.55 : 1);     // aim assist: slower across a target
      if (dx || dy) T.look?.(dx * k, dy * k);
    });
    const end = (e) => { const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId); if (free && f.far < 8 && performance.now() - f.t < 300) skip(); };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) target.addEventListener(t, end);
  }
  lookFrom(zl, true);

  /* ───────────── Buttons ───────────── */
  const firing = new Set();
  for (const d of (SETS[kind] || SETS.main)()) {
    const b = el('c b', area); b.innerHTML = I[d.icon] + (d.label ? `<small>${d.label}</small>` : ''); b.setAttribute('role', 'button'); b.setAttribute('aria-label', d.name);
    const it = { ...d, el: b, by: new Set() }; items.push(it);
    b.addEventListener('pointerdown', (e) => {
      if (editing) return; e.preventDefault(); e.stopPropagation(); try { b.setPointerCapture(e.pointerId); } catch { /* gone */ }
      it.by.add(e.pointerId); b.classList.add('on');
      if (d.fire) { firing.add(d.id); if (firing.size === 1) T.fire?.(true); } else if (d.aim) T.aim?.(!T.isAim?.()); else if (d.code) press(d.code, d.id, true);
    });
    const end = (e) => {
      if (!it.by.delete(e.pointerId) || it.by.size) return; b.classList.remove('on');
      if (d.fire) { firing.delete(d.id); if (!firing.size) T.fire?.(false); } else if (d.code) press(d.code, d.id, false);
      if (d.run && e.type === 'pointerup') d.run();
    };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, end);
    if (d.id !== 'menu') lookFrom(b, false);
  }

  function reset() {
    stick = null; locked = armed = false; T.vec = null; fingers.clear();
    for (const it of items) { it.by?.clear(); it.el.classList.remove('on'); }
    for (const [code, s] of held) if (s.size) { s.clear(); key(code, false); }
    if (firing.size) { firing.clear(); T.fire?.(false); }
    if (T.isAim?.()) T.aim?.(false);
    restStick();
  }
  T.reset = reset;
  addEventListener('blur', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });

  /* ───────────── Is the game being played now? ───────────── */
  const shown = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; };
  let live = false;
  function sync() {
    const c = body.classList, now = !editing && (T.live ? T.live() : c.contains('playing')) && !c.contains('modalopen') && !['pause', 'help', 'mapView', 'end', 'banner'].some(shown);
    if (now !== live) { live = now; root.classList.toggle('on', live); c.toggle('tlive', live); if (!live) reset(); else place(); }
    top.hidden = live || editing || !dlg.hidden;
    if (live) for (const it of items) if (it.lit) it.el.classList.toggle('lit', !!it.lit());
  }

  /* ───────────── Full screen ───────────── */
  const doc = document.documentElement, standalone = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  const ask = doc.requestFullscreen || doc.webkitRequestFullscreen, isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  let wasFull = false, left = false;
  function goFull() {
    if (!ask || isFull()) return;
    try { Promise.resolve(ask.call(doc, { navigationUI: 'hide' })).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch { /* not allowed now */ }
  }
  for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, () => { if (isFull()) wasFull = true; else if (wasFull) left = true; settle(); });
  // browsers grant it only when the finger lifts (not when it lands); tried with each touch until it works, and never again
  // on its own once the player has left it
  addEventListener('touchend', () => { if (!left && !standalone) goFull(); }, { passive: true });
  // Safari reports the new size late after a turn
  const settle = () => { for (const ms of [120, 450]) setTimeout(() => { scrollTo(0, 0); dispatchEvent(new Event('resize')); }, ms); };
  addEventListener('orientationchange', () => { reset(); settle(); });

  /* ───────────── Settings dialog ───────────── */
  const top = el('', body); top.id = 'tsTop';
  top.innerHTML = `${standalone ? '' : `<button type="button" id="tsFull" aria-label="Celá obrazovka">${I.full}</button>`}<button type="button" id="tsGear" aria-label="Nastavenia ovládania">${I.gear}</button>`;
  const dlg = el('tsdlg', body); dlg.hidden = true;
  const turn = el('', body); turn.id = 'tsTurn'; turn.innerHTML = '<i></i>Otoč telefón naležato<button type="button" class="tsb">Hrať takto</button>';
  turn.querySelector('button').addEventListener('click', () => body.classList.add('upright'));
  const range = (k, name, a, b, step) => `<label class="r"><span>${name}</span><input type="range" data-k="${k}" min="${a}" max="${b}" step="${step}" value="${set[k]}"><output>${set[k]}</output></label>`;
  const check = (k, name) => `<label class="r two"><span>${name}</span><input type="checkbox" data-k="${k}" ${set[k] ? 'checked' : ''}></label>`;
  const openDlg = (html) => { dlg.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`; dlg.hidden = false; sync(); };
  const closeDlg = () => { dlg.hidden = true; sync(); };
  function openSettings() {
    openDlg(`<header>Ovládanie<button type="button" class="tsb" data-do="close">Zavrieť</button></header>
      <div class="r two"><span>Dotykové rozloženie</span><button type="button" class="tsb ok" data-do="edit">Upraviť rozloženie</button></div>
      ${range('sens', 'Citlivosť', 1, 150, 1)}${range('scope', 'Citlivosť pri mierení', 1, 150, 1)}${range('sniper', 'Citlivosť v optike', 1, 150, 1)}${range('size', 'Veľkosť ovládania', 0.6, 1.6, 0.05)}
      ${check('sprint', 'Automatický šprint')}${check('assist', 'Pomoc s mierením')}${check('left', 'Zrkadliť ovládanie (ľavák)')}
      <footer><button type="button" class="tsb no" data-do="defaults">Obnoviť</button></footer>`);
  }
  dlg.addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; set[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value; const o = e.target.parentNode.querySelector('output'); if (o) o.textContent = set[k]; place(); save(); });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) return closeDlg(); const a = e.target.closest('[data-do]')?.dataset.do;
    if (a === 'close') closeDlg(); else if (a === 'edit') { dlg.hidden = true; edit(); } else if (a === 'defaults') { set = { ...DEF, layout: set.layout }; place(); save(); openSettings(); }
  });
  top.querySelector('#tsGear').addEventListener('click', openSettings);
  top.querySelector('#tsFull')?.addEventListener('click', () => {
    if (isFull()) { left = true; (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); return; }
    left = false; if (ask) return goFull();
    openDlg('<header>Celá obrazovka<button type="button" class="tsb" data-do="close">Zavrieť</button></header><p>iPhone nedovolí stránke skryť lištu prehliadača. Pridaj si hru na plochu a spusti ju odtiaľ, pôjde na celú obrazovku:</p><p>1. V Safari ťukni na Zdieľať.<br>2. Vyber „Pridať na plochu“.<br>3. Otvor hru ikonou na ploche.</p>');
  });

  /* ───────────── Layout editor ───────────── */
  var editing = false;
  function edit() {
    reset(); editing = true; root.classList.add('edit'); place();
    const before = JSON.stringify(set.layout), past = []; let sel = items.find((i) => i.fire) || items[0], drag = null;
    const bar = el('tsbar', body), ins = el('tsins', body);
    bar.innerHTML = '<button type="button" class="tsb" data-do="cancel">Zrušiť</button><button type="button" class="tsb" data-do="undo">Späť</button><button type="button" class="tsb no" data-do="reset">Resetovať</button><button type="button" class="tsb ok" data-do="save">Uložiť</button>';
    ins.innerHTML = '<span></span><input type="range" min="50" max="200" step="5" aria-label="Veľkosť">';
    const size = ins.querySelector('input'), mine = () => (set.layout[kind + '.' + sel.id] ||= {});
    const mark = () => { for (const i of items) i.el.classList.toggle('sel', i === sel); const s = Math.round(num(set.layout[kind + '.' + sel.id]?.s, 0.5, 2, 1) * 100); size.value = s; ins.firstChild.textContent = `${sel.name} · veľkosť ${s} %`; bar.querySelector('[data-do=undo]').disabled = !past.length; };
    const remember = () => past.push(JSON.stringify(set.layout));
    const down = (e) => { const it = items.find((i) => i.el.contains(e.target)); if (!it) return; e.preventDefault(); sel = it; const r = it.el.getBoundingClientRect(); remember(); drag = { id: e.pointerId, ox: r.left + r.width / 2 - e.clientX, oy: r.top + r.height / 2 - e.clientY, moved: false }; try { root.setPointerCapture(e.pointerId); } catch { /* gone */ } mark(); };
    const move = (e) => { if (!drag || e.pointerId !== drag.id) return; const a = area.getBoundingClientRect(), x = clamp((e.clientX + drag.ox - a.left) / a.width * 100, 0, 100), y = clamp((e.clientY + drag.oy - a.top) / a.height * 100, 0, 100); drag.moved = true; bar.style.opacity = ins.style.opacity = 0.25; Object.assign(mine(), { x: +(set.left ? 100 - x : x).toFixed(1), y: +y.toFixed(1) }); place(); };
    const up = () => { if (drag && !drag.moved) past.pop(); drag = null; bar.style.opacity = ins.style.opacity = ''; mark(); };
    root.addEventListener('pointerdown', down); root.addEventListener('pointermove', move); root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
    size.addEventListener('pointerdown', remember); size.addEventListener('input', () => { mine().s = size.value / 100; place(); mark(); });
    const close = () => { editing = false; root.classList.remove('edit'); for (const i of items) i.el.classList.remove('sel'); root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up); bar.remove(); ins.remove(); place(); openSettings(); };
    bar.addEventListener('click', (e) => {
      const a = e.target.dataset.do; if (a === 'cancel') { set.layout = JSON.parse(before); close(); } else if (a === 'save') { save(); close(); }
      else if (a === 'undo' && past.length) { set.layout = JSON.parse(past.pop()); place(); mark(); } else if (a === 'reset') { remember(); for (const k of Object.keys(set.layout)) if (k.startsWith(kind + '.')) delete set.layout[k]; place(); mark(); }
    });
    mark(); sync();
  }

  /* ───────────── Hints say "press E": show the button's picture instead of the key ───────────── */
  const pic = {}; for (const it of items) if (it.code) pic[it.code.replace('Key', '')] = I[it.icon]; pic.W = I.jump; if (pic.ShiftLeft) pic.Shift = pic.ShiftLeft;
  if (items.some((i) => i.fire)) pic['ĽTM'] = pic['ľavé tlačidlo'] = I[items.find((i) => i.fire).icon]; if (items.some((i) => i.aim)) pic.PTM = pic['pravé tlačidlo'] = I[items.find((i) => i.aim).icon];
  const img = (k) => `<span class="tk">${pic[k]}</span>`;
  const SKIP = '#intro, #brief, #help, #controlsModal, .keys, .kbhint';
  function redraw(n) {
    if (n.nodeType === 3) n = n.parentElement; if (!n?.isConnected || n.closest(SKIP)) return;
    for (const k of n.tagName === 'KBD' ? [n] : n.querySelectorAll('kbd')) { const t = k.textContent.trim(); if (!pic[t] || k.closest(SKIP)) continue; if (k.id) k.innerHTML = img(t); else k.outerHTML = img(t); }          // (one with an id is written to by its level: it stays, only what is in it changes)
    const t = n.closest('#tip, #interact, #hudToast'); if (!t || t.querySelector('.tk')) return;
    const h = t.innerHTML, r = h.replace(/\[([A-Z])\]|\((PTM|ĽTM)\)|^([EX])(?= )/g, (m, a, b, c) => (pic[a || b || c] ? img(a || b || c) : m)); if (r !== h) t.innerHTML = r;
  }
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) redraw(n); }).observe(body, { childList: true, subtree: true });
  for (const k of document.querySelectorAll('.hud kbd')) redraw(k);

  // the browser's own gestures: pinch, double-tap zoom, pull to refresh, swipe back
  addEventListener('touchmove', (e) => { if ((live || editing) && !e.target.closest?.('.tsins, .tsdlg') && e.cancelable) e.preventDefault(); }, { passive: false });
  root.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  for (const t of ['gesturestart', 'dblclick', 'contextmenu']) document.addEventListener(t, (e) => { if (live || editing) e.preventDefault(); }, { passive: false });
  addEventListener('resize', () => { if (!stick) place(); });
  document.getElementById('mapView')?.addEventListener('click', () => { key('KeyE', true); key('KeyE', false); });

  place(); sync(); setInterval(sync, 120);
}
