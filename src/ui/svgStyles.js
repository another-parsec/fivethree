/**
 * Styles for the SVG parts of the viewer (linear track and circular map). They live here, as the
 * single source of truth, so the build can add them to fivethree.css and SVG exports can embed
 * them to stay self-contained.
 * @module ui/svgStyles
 */

export const SVG_CSS = `
.f3-svg { font-family: var(--fivethree-font); display: block; }
.f3-svg text { user-select: none; }
.f3-svg-axis { stroke: var(--fivethree-border-strong); stroke-width: 1; }
.f3-svg-tick { stroke: var(--fivethree-muted); stroke-width: 1; }
.f3-svg-tick-minor { stroke: var(--fivethree-border-strong); stroke-width: 1; }
.f3-svg-ruler { font-family: var(--fivethree-mono); paint-order: stroke; stroke: var(--fivethree-bg); stroke-width: 3px; stroke-linejoin: round; font-variant-numeric: tabular-nums; font-size: 10px; fill: var(--fivethree-muted); text-anchor: middle; }
.f3-svg-origin-flag { fill: var(--fivethree-muted); stroke: none; }
.f3-svg-origin-text { font-family: var(--fivethree-mono); font-size: 10px; font-weight: 600; fill: var(--fivethree-muted); text-anchor: middle; }
.f3-svg-backbone { fill: none; stroke: var(--fivethree-border-strong); stroke-width: 3; }
.f3-lin-backbone { fill: none; stroke: var(--fivethree-border-strong); stroke-width: 1; opacity: 0.6; pointer-events: none; }
.f3-svg-bar, .f3-svg-arc {
  /* Transparent by default. A host can set --fivethree-feature-border (and -width).
     Light gray is only the hairline on a fill too close to the page to see. */
  stroke: var(--fivethree-feature-border, none);
  stroke-width: var(--fivethree-feature-border-width, 1);
  stroke-linejoin: round;
}
.f3-svg-bar.f3-bar-light, .f3-svg-arc.f3-bar-light {
  stroke: var(--fivethree-feature-border, var(--fivethree-border-strong));
  stroke-width: var(--fivethree-feature-border-width, 1);
  stroke-opacity: 1;
}
.f3-svg-primer-hit { fill: transparent; stroke: none; }
.f3-svg-primer-line { stroke-width: 2; stroke-linecap: butt; }
.f3-svg-primer-marker { stroke: none; stroke-linejoin: round; }
.f3-primer-marker:hover .f3-svg-primer-marker { filter: brightness(1.1); }
.f3-feat.f3-primer-marker.f3-selected .f3-svg-primer-hit { stroke: none; }
.f3-feat.f3-primer-marker.f3-selected .f3-svg-primer-marker { stroke: var(--fivethree-text); stroke-width: 1.5; }
.f3-svg-primer-label { font-size: 10.5px; font-weight: 500; fill: var(--fivethree-text); paint-order: stroke; stroke: var(--fivethree-bg); stroke-width: 3px; stroke-linejoin: round; pointer-events: none; }
.f3-svg-join { stroke: var(--fivethree-muted); stroke-width: 1; }
.f3-svg-mark { fill: var(--fivethree-mark-text); paint-order: stroke; stroke: var(--fivethree-mark); stroke-width: 6px; stroke-linejoin: round; }
.f3-svg-label-in { font-size: 10.5px; font-weight: 500; fill: #fff; text-anchor: middle; pointer-events: none; }
.f3-svg-label-out, .f3-svg-label-flip, .f3-svg-label { font-size: 11px; font-weight: 500; fill: var(--fivethree-text); }
.f3-svg-label-out { text-anchor: start; }
.f3-svg-label-flip { text-anchor: end; }
.f3-svg-site { fill: var(--fivethree-cut); stroke: none; font-size: 10.5px; font-weight: 500; }
.f3-svg-site-line { fill: none; stroke: var(--fivethree-cut); stroke-width: 1.25; }
.f3-svg-cut-step { fill: none; stroke: var(--fivethree-cut); stroke-width: 2; }
.f3-svg-cut-low { fill: none; stroke: var(--fivethree-cut); stroke-width: 2; stroke-linecap: butt; }
.f3-svg-recog { opacity: 0; pointer-events: none; }
.f3-svg-recog-band { fill: var(--fivethree-site); fill-opacity: 0.18; }
.f3-svg-recog-cut { stroke: var(--fivethree-cut); stroke-width: 2; }
.f3-svg-pcut-halo { stroke: var(--fivethree-protease-halo); stroke-width: 5; }
.f3-svg-pcut { stroke: var(--fivethree-protease-cut); stroke-width: 2; }
.f3-svg-pcut-aa { stroke-width: 2; }
.f3-svg-pcut-tri { fill: var(--fivethree-protease-cut); stroke: var(--fivethree-protease-halo); stroke-width: 2.5; stroke-linejoin: round; paint-order: stroke fill; }
.f3-svg-pcut-hit { fill: transparent; stroke: none; }
.f3-pcut.f3-selected .f3-svg-pcut { stroke-dasharray: none; stroke-width: 2.5; }
.f3-svg-site-line-more { stroke-width: 1; opacity: 0.7; }
.f3-svg-site-more { fill: var(--fivethree-muted); stroke: none; font-size: 10px; font-weight: 600; }
.f3-svg-leader { pointer-events: none; fill: none; stroke: var(--fivethree-border-strong); stroke-width: 0.75; opacity: 0.7; }
.f3-svg-leader-site { stroke: var(--fivethree-muted); opacity: 0.55; }
.f3-svg-leader-cut { stroke: var(--fivethree-cut); stroke-width: 1.25; opacity: 1; }
.f3-layer-item { cursor: pointer; }
.f3-layer-hit { fill: transparent; stroke: none; }
.f3-layer-bar { stroke: none; }
.f3-layer-bar-text { font-size: 10.5px; font-weight: 500; text-anchor: middle; pointer-events: none; }
.f3-layer-text { font-size: 10.5px; font-weight: 500; fill: var(--fivethree-text); paint-order: stroke; stroke: var(--fivethree-bg); stroke-width: 3px; stroke-linejoin: round; pointer-events: none; }
.f3-layer-text-mid { text-anchor: middle; }
.f3-layer-text-end { text-anchor: end; }
.f3-layer-line { fill: none; stroke-width: 1.5; pointer-events: none; }
.f3-layer-glyph { stroke: none; }
.f3-layer-through { fill: none; stroke-width: 2; pointer-events: none; }
.f3-layer-leader { fill: none; stroke-width: 1; stroke-dasharray: 2 2; opacity: 0.6; pointer-events: none; }
.f3-layer-item:hover .f3-layer-bar { filter: brightness(1.1); }
.f3-layer-edge-text { font-size: 10px; font-weight: 600; }
.f3-layer-edge { stroke: none; }
.f3-layer-edge-halo { fill: none; stroke: var(--fivethree-bg); stroke-width: 3.5; pointer-events: none; }
.f3-track-bg { fill: var(--fivethree-surface, rgba(128, 128, 128, 0.05)); stroke: var(--fivethree-border, rgba(128, 128, 128, 0.16)); stroke-width: 0.75; }
.f3-track-baseline { fill: none; stroke: var(--fivethree-border-strong); stroke-width: 0.75; stroke-dasharray: 3 3; pointer-events: none; }
.f3-track-line { fill: none; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; pointer-events: none; }
.f3-track-area { stroke: none; fill-opacity: 0.22; pointer-events: none; }
.f3-track-envelope { stroke: none; fill-opacity: 0.16; pointer-events: none; }
.f3-track-bar, .f3-track-heat { stroke: none; pointer-events: none; }
.f3-track-label { font-size: 10px; font-weight: 600; fill: var(--fivethree-text); paint-order: stroke; stroke: var(--fivethree-bg); stroke-width: 3px; stroke-linejoin: round; pointer-events: none; }
.f3-track-axis { font-family: var(--fivethree-mono); font-variant-numeric: tabular-nums; font-size: 9.5px; fill: var(--fivethree-muted); paint-order: stroke; stroke: var(--fivethree-bg); stroke-width: 3px; stroke-linejoin: round; pointer-events: none; }
.f3-track-axis-end { text-anchor: end; }
.f3-track-hit { fill: transparent; stroke: none; cursor: crosshair; }
.f3-svg-center-name { font-family: var(--fivethree-mono); font-variant-ligatures: none; font-size: 15px; font-weight: 500; fill: var(--fivethree-text); text-anchor: middle; }
.f3-svg-center-meta { font-family: var(--fivethree-mono); font-size: 12px; fill: var(--fivethree-muted); text-anchor: middle; }
.f3-svg-sel { fill: var(--fivethree-sel); pointer-events: none; }
.f3-svg-hit { fill: var(--fivethree-hit); pointer-events: none; }
.f3-svg-hit-current { fill: var(--fivethree-hit-current); pointer-events: none; }
.f3-svg-caret { stroke: var(--fivethree-sel-edge); stroke-width: 3; fill: none; pointer-events: none; animation: f3-blink 1.1s steps(2, start) infinite; }
.f3-svg-sel-tri { fill: var(--fivethree-sel-edge); stroke: none; pointer-events: none; }
.f3-svg-sel-edge { stroke: var(--fivethree-sel-edge); stroke-width: 3; fill: none; pointer-events: none; }
.f3-svg-comp { opacity: 0.72; }
@keyframes f3-blink { to { visibility: hidden; } }
.f3-svg-base { font-variant-ligatures: none; font-family: var(--fivethree-mono); font-size: 13px; font-weight: 400; text-anchor: middle; fill: var(--fivethree-text); }
.f3-svg-aa { font-variant-ligatures: none; font-family: var(--fivethree-mono); font-size: 11px; font-weight: 400; text-anchor: middle; fill: #000; pointer-events: none; }
.f3-svg-aa-index { font-family: var(--fivethree-mono); font-size: 8px; text-anchor: middle; fill: currentColor; opacity: 0.7; pointer-events: none; }
.f3-svg-aa-polar { fill: var(--fivethree-aa-polar); }
.f3-svg-aa-acidic { fill: var(--fivethree-aa-acidic); }
.f3-svg-aa-hydro { fill: var(--fivethree-aa-hydro); }
.f3-svg-aa-cys { fill: var(--fivethree-aa-cys); }
.f3-svg-aa-basic { fill: var(--fivethree-aa-basic); }
.f3-svg-aa-stop { fill: var(--fivethree-stop); }
.f3-svg-aa-start { fill: var(--fivethree-start); }
.f3-svg-codon-a { fill: var(--fivethree-accent-soft); }
.f3-svg-codon-b { fill: var(--fivethree-accent-soft); opacity: 0.55; }
.f3-svg-strip { stroke: none; }
.f3-n-A { fill: var(--fivethree-nt-a); } .f3-n-T { fill: var(--fivethree-nt-t); }
.f3-n-G { fill: var(--fivethree-nt-g); } .f3-n-C { fill: var(--fivethree-nt-c); }
.f3-r-A { fill: var(--fivethree-nt-a); } .f3-r-T { fill: var(--fivethree-nt-t); }
.f3-r-G { fill: var(--fivethree-nt-g); } .f3-r-C { fill: var(--fivethree-nt-c); }
.f3-r-N { fill: var(--fivethree-border-strong); }
.f3-feat, .f3-site-hit, .f3-label-hit, .f3-more-hit { cursor: pointer; }
.f3-feat:hover .f3-svg-bar, .f3-feat:hover .f3-svg-arc { filter: brightness(1.08); }
.f3-orf .f3-svg-bar, .f3-orf .f3-svg-arc { stroke: var(--fivethree-orf-stroke, var(--fivethree-f-orf)); stroke-opacity: 0.85; stroke-width: 1.25; stroke-dasharray: 4 2.5; }
.f3-orf:hover .f3-svg-bar, .f3-orf:hover .f3-svg-arc { filter: none; stroke-opacity: 1; stroke-width: 1.5; }
.f3-feat.f3-selected .f3-svg-bar, .f3-feat.f3-selected .f3-svg-arc { stroke: var(--fivethree-text); stroke-opacity: 1; stroke-width: 2; stroke-dasharray: none; }
.f3-label-hit:hover .f3-svg-label, .f3-label-hit:hover .f3-svg-site, .f3-more-hit:hover .f3-svg-site-more { text-decoration: underline; }
`;
