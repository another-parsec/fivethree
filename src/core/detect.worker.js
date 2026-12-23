/**
 * Web Worker entry: runs feature detection off the main thread.
 * Bundled to a string by the build script and started from a Blob URL (no extra file to host).
 * Messages are described in `core/detectJob`.
 */
import { run_detect_job } from './detectJob.js';
self.onmessage = ({ data }) => self.postMessage(run_detect_job(data));
