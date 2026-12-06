import type { NavLink } from '@/interface';

export const navLinks: NavLink[] = [
  { label: 'Discover', href: '/#capabilities' },
  { label: 'Customers', href: '/customers' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Blog', href: '/journal' },
  { label: 'About', href: '/about' },
];

export const menuLinks: NavLink[] = [{ label: 'Home', href: '/' }, ...navLinks];

export const routeLabels: Record<string, string> = {
  '/': 'Home',
  '/customers': 'Customers',
  '/pricing': 'Pricing',
  '/journal': 'Blog',
  '/about': 'About',
  '/login': 'Login',
  '/signup': 'Sign up',
};
