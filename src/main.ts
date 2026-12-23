import './style.css';
import { renderIntroPanel } from './ui/introPanel';
import { renderDelayPanel } from './ui/delayPanel';
import { renderCollectPanel } from './ui/collectPanel';
import { renderAttackPanel } from './ui/attackPanel';
import { renderXorPanel } from './ui/xorPanel';
import { renderMeaningPanel } from './ui/meaningPanel';

type PanelKey = 'intro' | 'delay' | 'collect' | 'attack' | 'xor' | 'meaning' | 'challenge';

/** Links that open the Challenge tab. The last two are older names for the same panel. */
const CHALLENGE_LINKS = new Set(['#challenge', '#student-adversary', '#attack-challenge']);
let challengeLoad: Promise<boolean> | null = null;

/**
 * The Challenge and its shared Python panel load only when the tab first opens, so the
 * exhibits keep their size budget. If the file cannot be loaded, the tab says so.
 */
function loadChallenge(): Promise<boolean> {
  challengeLoad ??= import('./student-challenge')
    .then(({ mountPufGateChallenge }) => {
      mountPufGateChallenge(document.getElementById('challenge') as HTMLElement);
      return true;
    })
    .catch(() => {
      const alert = document.createElement('p');
      alert.className = 'challenge-load-error';
      alert.setAttribute('role', 'alert');
      alert.textContent = 'The Challenge could not be loaded. Check your connection, then reload the page.';
      (document.getElementById('challenge') as HTMLElement).replaceChildren(alert);
      return false;
    });
  return challengeLoad;
}

const renderers: Record<PanelKey, (root: HTMLElement) => void> = {
  intro: renderIntroPanel,
  delay: renderDelayPanel,
  collect: renderCollectPanel,
  attack: renderAttackPanel,
  xor: renderXorPanel,
  meaning: renderMeaningPanel,
  challenge: () => void loadChallenge(),
};
const rendered = new Set<PanelKey>();

function panelEl(key: PanelKey): HTMLElement {
  return document.getElementById(`panel-${key}`) as HTMLElement;
}

function ensureRendered(key: PanelKey): void {
  if (rendered.has(key)) return;
  renderers[key](panelEl(key));
  rendered.add(key);
}

function selectTab(key: PanelKey): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-btn'));
  for (const tab of tabs) {
    const isActive = tab.dataset.panel === key;
    tab.setAttribute('aria-selected', String(isActive));
    tab.tabIndex = isActive ? 0 : -1;
    tab.classList.toggle('active', isActive);
    panelEl(tab.dataset.panel as PanelKey).hidden = !isActive;
  }
  ensureRendered(key);
}

/** A tab opened by hand: the Challenge tab puts #challenge in the address, any other tab takes it out. */
function selectTabByHand(key: PanelKey): void {
  const page = `${location.pathname}${location.search}`;
  if (key === 'challenge') {
    if (location.hash !== '#challenge') history.replaceState(null, '', `${page}#challenge`);
  } else if (CHALLENGE_LINKS.has(location.hash) || location.hash.startsWith('#share=')) {
    history.replaceState(null, '', page);
  }
  selectTab(key);
}

function wireTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-btn'));
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', (e) => {
      const key = tab.dataset.panel as PanelKey;
      selectTabByHand(key);
      // A pointer click scrolls the panel's top to just under the sticky top bar
      // (the panel's scroll-margin-top). Enter or Space on a focused tab (detail 0)
      // leaves the page where it is, so the focused tab stays in view.
      if (e.detail > 0) panelEl(key).scrollIntoView({ block: 'start' });
    });
    // Roving-tabindex arrow-key navigation across the tablist (WAI-ARIA pattern).
    tab.addEventListener('keydown', (e) => {
      let next = -1;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      if (next >= 0) {
        e.preventDefault();
        tabs[next].focus();
        selectTabByHand(tabs[next].dataset.panel as PanelKey);
      }
    });
  });
}

/** #challenge, an older Challenge link or a shared program opens the Challenge tab; it scrolls there once the panel is drawn. */
function openChallengeFromAddress(): void {
  const shared = location.hash.startsWith('#share=');
  if (!shared && !CHALLENGE_LINKS.has(location.hash)) return;
  if (!shared && location.hash !== '#challenge') {
    history.replaceState(null, '', `${location.pathname}${location.search}#challenge`);
  }
  selectTab('challenge');
  void loadChallenge().then(() => {
    if (!shared) (document.getElementById('challenge') as HTMLElement).scrollIntoView({ block: 'start' });
  });
}

wireTabs();
selectTab('intro');
openChallengeFromAddress();
window.addEventListener('hashchange', openChallengeFromAddress);
// A click on the callout while the address already ends in #challenge fires no hashchange.
document.querySelector('.challenge-callout a')?.addEventListener('click', () => {
  if (location.hash === '#challenge') queueMicrotask(openChallengeFromAddress);
});
