/**
 * Entry point. Loading the script registers `<fivethree-view>`.
 * The core (parsers, analysis, detection) is also exported for use without the UI.
 * @module index
 */
import { define, FivethreeView } from './element.js';
export { define, FivethreeView };
export * from './core.js';

define();
