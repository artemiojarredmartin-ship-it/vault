/* Vault — which sections of a campaign page are open on a phone.
 * Pure rules, no DOM: app.js draws the sections and keeps the store in localStorage (`vault.folds.v1`).
 * A store is { '<campaign id>:<lobby|live>': { <section>: true|false } } and only holds what the person changed;
 * everything else follows DEFAULT_OPEN. Works in the browser (window.Folds) and in node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Folds = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SECTIONS = {
    lobby: ['start', 'invite', 'seats', 'day1', 'lounge'],
    live: ['you', 'credits', 'everyone', 'proofs', 'streaks', 'lounge'],
  };
  // where you land: the lobby on its checklist, a live campaign on today's matchup
  const DEFAULT_OPEN = { lobby: ['start'], live: ['you'] };
  // the sample campaign (js/demo.js) also shows its lounge, because that's where a campaign lives
  const SAMPLE = 'example', SAMPLE_OPEN = ['you', 'lounge'];
  const KEEP = 30;   // campaigns remembered, newest last

  const slot = (id, phase) => `${id}:${phase}`;
  function isOpen(store, id, phase, key) {
    const s = store && store[slot(id, phase)];
    if (s && typeof s[key] === 'boolean') return s[key];
    return (id === SAMPLE && phase === 'live' ? SAMPLE_OPEN : DEFAULT_OPEN[phase] || []).includes(key);
  }
  // returns a new store; the old one is left alone
  function set(store, id, phase, key, open) {
    const out = Object.assign({}, store), k = slot(id, phase), cur = Object.assign({}, out[k]);
    if (!(SECTIONS[phase] || []).includes(key)) return out;
    cur[key] = !!open; delete out[k]; out[k] = cur;
    const all = Object.keys(out);
    all.slice(0, Math.max(0, all.length - KEEP)).forEach(x => { delete out[x]; });
    return out;
  }
  const toggle = (store, id, phase, key) => set(store, id, phase, key, !isOpen(store, id, phase, key));
  // saved text → store. Anything broken or unexpected becomes an empty store, so a bad save can't break the page.
  function parse(text) {
    try {
      const o = JSON.parse(text || '{}'); if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
      for (const k of Object.keys(o)) if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) delete o[k];
      return o;
    } catch (e) { return {}; }
  }
  return { SECTIONS, DEFAULT_OPEN, KEEP, isOpen, set, toggle, parse };
});
