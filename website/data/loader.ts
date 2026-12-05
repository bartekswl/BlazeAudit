export const loader = {
  modules: [
    { label: 'CFAA templates', count: 4, note: 'Built in' },
    { label: 'Custom templates', figure: 'Own', note: 'From scratch' },
    { label: 'Desktop app', figure: 'App', note: 'BlazeAudit' },
    { label: 'Client reports', figure: 'PDF', note: 'Every report' },
  ],
  status: { waiting: 'Ready', syncing: 'Loading', live: 'Ready' },
  caption: { loading: 'Loading', done: 'Loading' },
};
