/* Vault — the order of the setup questions and what each one needs before you can go on.
 * Pure rules, no DOM: app.js draws the steps. The avatar's body (male or female) is asked before the plan, and the
 * avatar page asks for it too when it is still missing (invited friends and "Skip setup" never see these steps).
 * Works in the browser (window.Setup) and in node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Setup = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STEPS = ['name', 'goals', 'mode', 'level', 'body', 'plan'];
  const BODIES = ['male', 'female'];
  const body = (x) => BODIES.includes(x) ? x : null;   // anything else (null, old or broken saves) counts as not chosen
  const NEEDS = {
    name: (o) => !!String(o.name || '').trim(),
    goals: (o) => Array.isArray(o.goals) && o.goals.length > 0 && o.goals.length <= 3,
    mode: (o) => ['friends', 'solo', 'both'].includes(o.mode),
    level: (o) => !!o.level,
    body: (o) => !!body(o.sex),
    plan: () => true,
  };
  const answered = (o, key) => NEEDS[key](o || {});
  // the step you may really be on: never past the first question that has no answer
  function at(o, step) {
    const want = Math.max(0, Math.min(STEPS.length - 1, Number(step) || 0)), miss = STEPS.findIndex(k => !answered(o, k));
    return miss < 0 ? want : Math.min(want, miss);
  }
  const ready = (o) => STEPS.every(k => answered(o, k));
  return { STEPS, BODIES, body, answered, at, ready };
});
