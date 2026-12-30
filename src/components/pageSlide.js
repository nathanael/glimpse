// Phone page moves, like iOS: a page with a "‹ Back" link slides in from the right, and going back
// slides it off to the right with the page underneath easing in from the left. Uses the View
// Transitions API (Safari 18+); browsers without it, desktop and reduced motion just switch.
// Styles: html[data-slide] rules in ui.css.
import { flushSync } from 'react-dom';
import { reducedMotion } from './motion';

let sliding = false;
// True while a slide renders the new page: useRiseIn skips its own rise so the two don't stack.
export const isSliding = () => sliding;

export function slide(dir, fn) {
  const doc = typeof document !== 'undefined' ? document : null;
  const phone = typeof matchMedia !== 'undefined' && !matchMedia('(min-width: 1024px)').matches;
  if (!doc?.startViewTransition || !phone || reducedMotion() || doc.documentElement.dataset.slide) { fn(); return; }
  const html = doc.documentElement;
  html.dataset.slide = dir;
  let t;
  try {
    t = doc.startViewTransition(() => {
      sliding = true;
      try { flushSync(fn); } finally { sliding = false; }
    });
  } catch {
    delete html.dataset.slide;
    fn();
    return;
  }
  t.finished.finally(() => { delete html.dataset.slide; });
}

// Wraps a handler so calling it slides: push(fn) opens a page, back(fn) leaves one.
export const push = (fn) => fn && ((...a) => slide('push', () => fn(...a)));
export const back = (fn) => fn && ((...a) => slide('back', () => fn(...a)));
