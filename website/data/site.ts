import type { SiteConfig } from '@/interface';

export const site: SiteConfig = {
  name: 'BlazeAudit',
  legalName: 'SubraLab',
  url: 'https://subralab.com',
  title: 'BlazeAudit - Fire inspection documentation',
  description:
    'BlazeAudit is the offline desktop app from SubraLab for fire inspection templates, reports, and PDF export.',
  email: 'support@subralab.com',
  careersEmail: 'support@subralab.com',
  accent: '#ff5b1f',
  cta: {
    primary: { label: 'Start free', href: '/pricing#sales' },
    secondary: { label: 'Book a demo', href: '/pricing?intent=demo#sales' },
  },
  socials: [
    { label: 'X', href: 'https://x.com', icon: 'x' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com', icon: 'linkedin' },
    { label: 'GitHub', href: 'https://github.com', icon: 'github' },
  ],
};
