import { getLenis, scrollToTarget } from '@/components/animation/lenis-instance';
import { $ } from '@/utils/dom';

const pastMainView = () => {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  const y = getLenis()?.scroll ?? window.scrollY;
  if (hero) return y > hero.offsetTop + hero.offsetHeight * 0.85;
  return y > window.innerHeight * 0.85;
};

export default function init() {
  const button = $('[data-to-top]');
  if (!button) return;

  const update = () => {
    const show = pastMainView();
    button.toggleAttribute('data-shown', show);
    button.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (show) button.removeAttribute('tabindex');
    else button.setAttribute('tabindex', '-1');
  };

  button.addEventListener('click', () => scrollToTarget(0));

  const lenis = getLenis();
  if (lenis) lenis.on('scroll', update);
  else window.addEventListener('scroll', update, { passive: true });
  update();
}
