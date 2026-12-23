/**
 * The Download menu, shared by the toolbar button and the floating Download control.
 * @module ui/downloadMenu
 */

/**
 * @param {Object} deps
 * @param {(name: string) => string} deps.icon
 * @param {any} deps.actions
 * @param {import('./store.js').Store} deps.store
 * @returns {() => import('./menu.js').MenuItem[]}
 */
export const download_items =
  ({ icon, actions, store }) =>
  () => [
    {
      label: 'FASTA file',
      icon: icon('file'),
      on_select: () => actions.download('fasta'),
    },
    {
      label: 'GenBank file',
      icon: icon('file'),
      on_select: () => actions.download('genbank'),
    },
    {
      separator: true,
    },
    {
      label: 'SVG image',
      icon: icon('download'),
      disabled: store.state.view === 'sequence',
      on_select: () => actions.download('svg'),
    },
    {
      label: 'PNG image',
      icon: icon('download'),
      disabled: store.state.view === 'sequence',
      on_select: () => actions.download('png'),
    },
  ];
