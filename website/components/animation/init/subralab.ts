import gsap from 'gsap';
import { $$, finePointer, motionEnabled } from '@/utils/dom';

export default function init() {
  if (!motionEnabled()) return;

  $$('[data-subralab]').forEach((name) => {
    let shake: gsap.core.Timeline | null = null;
    name.addEventListener('mouseenter', () => {
      if (!finePointer()) return;
      shake?.kill();
      gsap.set(name, { x: 0, scale: 1, rotation: 0, transformOrigin: '50% 50%' });
      shake = gsap
        .timeline()
        .to(name, { scale: 1.16, duration: 0.26, ease: 'back.out(2.4)' }, 0)
        .to(name, { x: -3, duration: 0.045, ease: 'power4.out' }, 0)
        .to(name, { x: 3, duration: 0.05, ease: 'power2.inOut' })
        .to(name, { x: -2, duration: 0.045, ease: 'power2.inOut' })
        .to(name, { x: 1.5, duration: 0.04, ease: 'power2.inOut' })
        .to(name, { x: 0, duration: 0.05, ease: 'power2.out' })
        .to(name, { scale: 1, duration: 0.4, ease: 'power3.out' }, '>-0.02');
    });
  });
}
