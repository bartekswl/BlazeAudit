import type { Moment } from '@/interface';

export const moments: Moment[] = [
  {
    client: 'Full control',
    label: 'Complete fire safety inspection and reporting suite',
    value: 1,
    prefix: '0',
    image: '/images/hero-laptop.jpg',
    alt: 'A laptop on a dark desk, BlazeAudit open on the screen',
    screen: true,
  },
  {
    client: 'Documentation',
    label: 'Annual fire alarm reports',
    value: 2,
    prefix: '0',
    image: '/images/hero-alarm-panel.png',
    alt: 'Fire alarm control panel with the display reading Fire, Zone 3 Corridor',
  },
  {
    client: 'Variety',
    label: 'Extinguisher, sprinkler and emergency light tests',
    value: 3,
    prefix: '0',
    image: '/images/hero-extinguisher.jpg',
    alt: 'A red fire extinguisher mounted on a metal wall',
  },
  {
    client: 'Compliance',
    label: 'Follows the most recent ULC 536:2019 (2024) regulations',
    value: 4,
    prefix: '0',
    image: '/images/hero-cfaa-center.png',
    alt: 'Canadian Fire Alarm Association sign',
  },
];
