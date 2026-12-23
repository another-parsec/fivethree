/**
 * Downloads: text files, SVG and PNG snapshots of the current view.
 * @module ui/export
 */

/**
 * Trigger a browser download.
 * @param {string} file_name
 * @param {Blob} blob
 */
export function download_blob(file_name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file_name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * @param {string} file_name
 * @param {string} text
 * @param {string} [mime]
 */
export function download_text(file_name, text, mime = 'text/plain') {
  download_blob(
    file_name,
    new Blob([text], {
      type: `${mime};charset=utf-8`,
    }),
  );
}

/**
 * Rasterize SVG markup to a PNG blob.
 * @param {string} markup  complete SVG document with explicit width/height
 * @param {number} width
 * @param {number} height
 * @param {number} [scale]  pixel density multiplier
 * @returns {Promise<Blob>}
 */
export function svg_to_png(markup, width, height, scale = 2) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(
      new Blob([markup], {
        type: 'image/svg+xml;charset=utf-8',
      }),
    );
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.drawImage(image, 0, 0, width, height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))),
        'image/png',
      );
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not render the view to an image.'));
    };
    image.src = url;
  });
}
