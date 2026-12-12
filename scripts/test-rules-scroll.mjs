// Copyright (C) 2026 SCKC. SPDX-License-Identifier: GPL-3.0-or-later
// Guards the Automations page scroll layout for Pi, web, desktop and ESP32 editions.
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const closingBrace = (src, open) => {
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    if (src[i] === '}') { depth -= 1; if (!depth) return i; }
  }
  throw new Error('Unbalanced brace in stylesheet');
};

function parseRules(css, media = null) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open < 0) break;
    const prelude = src.slice(i, open).trim();
    const close = closingBrace(src, open);
    const body = src.slice(open + 1, close);
    if (prelude.startsWith('@media')) {
      const condition = prelude.replace(/^@media\s*/, '').trim();
      rules.push(...parseRules(body, media ? `${media} and ${condition}` : condition));
    } else if (!prelude.startsWith('@')) {
      rules.push({ selector: prelude, body, media });
    }
    i = close + 1;
  }
  return rules;
}

// Specificity is counted from the whole selector list, so an id rule cannot beat a later page rule by accident.
const specificity = selector => Math.max(...selector.split(',').map(part => {
  const clean = part
    .replace(/#[\w-]+/g, '\u0001')
    .replace(/\[[^\]]+\]/g, '\u0002')
    .replace(/\.[\w-]+/g, '\u0003')
    .replace(/:[\w-]+(\([^)]*\))?/g, '\u0004');
  const count = marker => clean.split(marker).length - 1;
  const elements = clean.split(/[\s>+~]+/).filter(Boolean).length - count('\u0004');
  return count('\u0001') * 100 + (count('\u0002') + count('\u0003')) * 10 + Math.max(elements, 0);
}));

const decl = (rule, prop) => {
  const match = rule.body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;}]+)`));
  return match ? match[1].trim() : null;
};

const endsWithToken = (selector, token) => selector.split(',').some(part => part.trim().endsWith(token));
const strongest = rules => rules.reduce((best, rule) => (specificity(rule.selector) > specificity(best.selector) ? rule : best));
// The cascade answer for one property comes from the strongest rule that declares that property.
const winning = (rules, prop) => strongest(rules.filter(rule => decl(rule, prop) !== null));
const style = (rules, prop) => decl(winning(rules, prop), prop);

const uiRules = parseRules(await readFile('dev/ui.css', 'utf8'));
const espRules = parseRules(await readFile('esp32/dashboard/styles.css', 'utf8'));

const desktopGrid = uiRules.filter(rule => rule.selector === '.desktop-viewport .dev-page-grid');
assert.equal(desktopGrid.length, 1, 'One desktop rule sizes every page grid');

const rulesGrid = uiRules.filter(rule => !rule.media
  && rule.selector.includes('.dev-page-grid')
  && /\[data-page=rules\]/.test(rule.selector));
assert.equal(rulesGrid.length >= 1, true, 'The Automations page keeps its own grid rule');
const rulesGridLayout = strongest(rulesGrid);
assert.ok(specificity(rulesGridLayout.selector) > specificity(desktopGrid[0].selector),
  'The Automations grid rule must out-rank the desktop page grid rule');
assert.equal(style(rulesGrid, 'overflow'), 'auto', 'The Automations page scrolls as one region');
assert.equal(style(rulesGrid, 'grid-auto-rows'), 'min-content', 'Grid rows follow panel height, so no panel is clipped');
assert.equal(style(rulesGrid, 'align-content'), 'start', 'Panel rows pack from the top of the page');
assert.equal(style(rulesGrid, 'align-items'), 'start', 'Panels do not stretch to fill an empty row');

const panelOverflow = uiRules.filter(rule => endsWithToken(rule.selector, '.next-panel') && decl(rule, 'overflow'));
const rulesPanel = panelOverflow.filter(rule => !rule.media && /\[data-page=rules\]/.test(rule.selector));
assert.equal(rulesPanel.length >= 1, true, 'The Automations panels keep their own overflow rule');
const rulesPanelOverflow = strongest(rulesPanel);
assert.equal(style(rulesPanel, 'overflow'), 'visible', 'Automations panels show all of their content');
const pageShellRules = panelOverflow
  .filter(rule => !/\[data-page=rules\]|esp-rules-form|settings-account-grid|settings-pane/.test(rule.selector));
assert.ok(pageShellRules.length >= 1, 'The desktop shell still scrolls other panels');
assert.ok(specificity(rulesPanelOverflow.selector) > Math.max(...pageShellRules.map(rule => specificity(rule.selector))),
  'The Automations panel rule must out-rank the shell panel rule');

const singleColumn = uiRules.filter(rule => rule.selector.includes('.dev-page-grid')
  && /\[data-visible-panels="1"\]/.test(rule.selector));
assert.equal(singleColumn.length >= 1, true, 'A hidden rule panel must not leave an empty column');
assert.match(decl(winning(singleColumn, 'grid-template-columns'), 'grid-template-columns'), /^minmax\(0,\s*min\(760px,\s*100%\)\)$/,
  'One visible rule panel uses one readable column');

const narrowRulesGrid = uiRules.filter(rule => rule.media && /max-width:\s*1100px/.test(rule.media)
  && rule.selector.includes('.dev-page-grid') && /\[data-page=rules\]/.test(rule.selector));
assert.equal(narrowRulesGrid.length >= 1, true, 'Narrow desktop windows stack the rule panels');
assert.match(decl(winning(narrowRulesGrid, 'grid-template-columns'), 'grid-template-columns'), /^minmax\(0,\s*1fr\)$/,
  'Narrow desktop windows use one rule column');

const ruleBody = uiRules.filter(rule => endsWithToken(rule.selector, '.next-rule-body') && /\[data-page=rules\]/.test(rule.selector));
assert.equal(decl(winning(ruleBody, 'justify-content'), 'justify-content'), 'flex-start',
  'Rule fields stay together instead of spreading down a tall panel');

const hiddenHint = uiRules.filter(rule => endsWithToken(rule.selector, '.dev-hidden-panel-hint') && decl(rule, 'align-self'));
assert.equal(decl(winning(hiddenHint, 'align-self'), 'align-self'), 'start',
  'A hidden panel hint stays a compact bar instead of filling the page');

const espGridWide = espRules.filter(rule => rule.selector.includes('.dev-page-grid') && /#esp-rules-form/.test(rule.selector));
const espGridLayout = strongest(espGridWide.filter(rule => !rule.media));
assert.equal(style(espGridWide, 'overflow'), 'auto', 'The ESP32 Automations page scrolls as one region');
assert.equal(style(espGridWide, 'grid-auto-rows'), 'min-content', 'ESP32 grid rows follow panel height');
assert.equal(style(espGridWide, 'align-content'), 'start', 'ESP32 panel rows pack from the top');
const espSingleColumn = espGridWide.filter(rule => /\[data-visible-panels="1"\]/.test(rule.selector));
assert.match(style(espSingleColumn, 'grid-template-columns'), /min\(760px,\s*100%\)/,
  'ESP32 matches the single-column Automations layout');
const espPanelRules = espRules.filter(rule => endsWithToken(rule.selector, '.next-panel') && /#esp-rules-form/.test(rule.selector));
const espPanel = winning(espPanelRules, 'overflow');
assert.equal(style(espPanelRules, 'overflow'), 'visible', 'ESP32 rule panels show all of their content');
assert.ok(specificity(espPanel.selector) > Math.max(...pageShellRules.map(rule => specificity(rule.selector))),
  'The ESP32 panel rule must out-rank the shell panel rule');
assert.equal(espRules.some(rule => rule.media && /max-width:\s*1100px/.test(rule.media)
  && /#esp-rules-form/.test(rule.selector)), true, 'ESP32 narrow windows stack the rule panels');

const views = await readFile('dev/views.js', 'utf8');
const engine = await readFile('src/app.js', 'utf8');
assert.match(views, /dataset\.visiblePanels\s*=/, 'The shared view records visible rule panels');
assert.match(views, /addEventListener\?\.\('dashboard-visibility-change',/, 'The shared view re-counts panels after a visibility change');
assert.match(engine, /dispatchEvent\?\.\(new Event\('dashboard-visibility-change'\)\)/, 'The engine announces panel visibility changes');

// Bundles are checked only when they are newer than the source, so a stale build cannot fail the suite.
const sourceTime = Math.max(...['dev/ui.css', 'dev/views.js'].map(file => statSync(file).mtimeMs));
for (const bundle of ['dist/pi-dev.html', 'dist/Smart_Charging.html', 'dist/Smart_Charging_Desktop.html', '.build/esp32-ui/dashboard.html']) {
  if (!existsSync(bundle) || statSync(bundle).mtimeMs <= sourceTime) continue;
  const text = await readFile(bundle, 'utf8');
  assert.match(text, /\[data-visible-panels="1"\]/, `${bundle} carries the single-column Automations rule`);
  assert.match(text, /dataset\.visiblePanels\s*=/, `${bundle} carries the visible panel counter`);
}

console.log('Automations scroll layout passed: one page scroll bar, clipped-panel guard, hidden-panel column collapse and ESP32 alignment.');
