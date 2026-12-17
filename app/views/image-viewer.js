// Shows an image from rendered Markdown at full size, on top of the app.

const IMAGE_SELECTOR = '.md img';

/**
 * Let a click on any image in rendered Markdown open it in a viewer. An image
 * that cannot be loaded is replaced by a message with its path.
 *
 * @param {HTMLElement} mount_element - Container to attach the viewer to.
 */
export function createImageViewer(mount_element) {
  const dialog = document.createElement('dialog');
  dialog.id = 'image-viewer';
  dialog.setAttribute('aria-label', 'Image');
  dialog.innerHTML = `
    <header class="image-viewer__header">
      <span class="image-viewer__title"></span>
      <button type="button" class="image-viewer__zoom" aria-pressed="false">Actual size</button>
      <button type="button" class="image-viewer__close">Close</button>
    </header>
    <div class="image-viewer__body"><img alt="" /></div>
  `;
  mount_element.appendChild(dialog);

  const title_el = /** @type {HTMLElement} */ (
    dialog.querySelector('.image-viewer__title')
  );
  const body_el = /** @type {HTMLElement} */ (
    dialog.querySelector('.image-viewer__body')
  );
  const image_el = /** @type {HTMLImageElement} */ (
    dialog.querySelector('.image-viewer__body img')
  );
  const btn_zoom = /** @type {HTMLButtonElement} */ (
    dialog.querySelector('.image-viewer__zoom')
  );
  const btn_close = /** @type {HTMLButtonElement} */ (
    dialog.querySelector('.image-viewer__close')
  );

  /**
   * @param {boolean} is_actual_size
   */
  function setActualSize(is_actual_size) {
    dialog.classList.toggle('is-actual-size', is_actual_size);
    btn_zoom.setAttribute('aria-pressed', String(is_actual_size));
    body_el.scrollTo(0, 0);
  }

  /** Switch between the size of the window and the real size. */
  function toggleZoom() {
    setActualSize(!dialog.classList.contains('is-actual-size'));
  }

  /**
   * @param {HTMLImageElement} image
   */
  function open(image) {
    image_el.src = image.currentSrc || image.src;
    image_el.alt = image.alt;
    title_el.textContent = image.alt;
    dialog.showModal();
    setActualSize(false);
    // The image is already loaded, so its size is known here.
    btn_zoom.hidden = image.naturalWidth <= image_el.clientWidth;
    dialog.classList.toggle('can-zoom', !btn_zoom.hidden);
  }

  btn_close.addEventListener('click', () => dialog.close());
  btn_zoom.addEventListener('click', toggleZoom);
  body_el.addEventListener('click', (ev) => {
    if (ev.target !== image_el) {
      dialog.close();
    } else if (!btn_zoom.hidden) {
      toggleZoom();
    }
  });

  document.addEventListener('click', (ev) => {
    const image = toViewableImage(ev.target);
    if (image) {
      open(image);
    }
  });
  document.addEventListener('keydown', (ev) => {
    const image = toViewableImage(ev.target);
    if (image && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      open(image);
    }
  });

  // `load` and `error` do not bubble, so these listen in the capture phase.
  document.addEventListener(
    'load',
    (ev) => {
      const image = toViewableImage(ev.target);
      if (image) {
        image.tabIndex = 0;
        image.setAttribute('role', 'button');
        image.setAttribute('aria-label', `Enlarge image: ${image.alt}`);
      }
    },
    true
  );
  document.addEventListener(
    'error',
    (ev) => {
      const { target } = ev;
      if (
        target instanceof HTMLImageElement &&
        target.matches(IMAGE_SELECTOR)
      ) {
        const message = document.createElement('span');
        message.className = 'md-missing-image';
        message.textContent = `Image not found: ${target.getAttribute('src')}`;
        target.replaceWith(message);
      }
    },
    true
  );
}

/**
 * @param {EventTarget | null} target
 * @returns {HTMLImageElement | null} Null when it is not an image, or when the image is a link.
 */
function toViewableImage(target) {
  return target instanceof HTMLImageElement &&
    target.matches(IMAGE_SELECTOR) &&
    !target.closest('a')
    ? target
    : null;
}
