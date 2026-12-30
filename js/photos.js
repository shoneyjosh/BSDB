// Player photos: showing, adding and removing them.
//
// Photos are saved in photos.json as small square JPEGs, by player name.

import { getPhoto, removePhoto, savePhoto } from './store.js';
import { escapeHtml, onClick, refresh } from './ui.js';

const PHOTO_SIZE = 160; // pixels
const PHOTO_QUALITY = 0.8;

// The player's photo, or their initials on a color that's always the same for that name.
export function renderAvatar(name, className = '') {
  const photo = getPhoto(name);
  if (photo) return `<img class="avatar ${className}" src="data:image/jpeg;base64,${photo}" alt="">`;

  let hue = 0;
  for (let i = 0; i < name.length; i++) hue = (hue * 31 + name.charCodeAt(i)) % 360;
  const initials = name.slice(0, 2).toUpperCase();
  return `<span class="avatar ${className}" style="background: hsl(${hue}, 40%, 32%)">${escapeHtml(initials)}</span>`;
}

export function renderPhotoButtons(name) {
  const hasPhoto = Boolean(getPhoto(name));
  const player = escapeHtml(name);
  return `
    <button class="button secondary" data-choose-photo="${player}">${hasPhoto ? 'Change photo' : 'Add photo'}</button>
    ${hasPhoto ? `<button class="button secondary" data-remove-photo="${player}">Remove photo</button>` : ''}`;
}

export function addPhotoEvents() {
  onClick('[data-choose-photo]', (button) => choosePhoto(button.dataset.choosePhoto));
  onClick('[data-remove-photo]', async (button) => {
    await removePhoto(button.dataset.removePhoto);
    refresh();
  });
}

function choosePhoto(name) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.addEventListener('change', async () => {
    const [file] = input.files;
    if (!file) return;
    try {
      const photo = await shrinkPhoto(file);
      await savePhoto(name, photo);
      refresh('');
    } catch {
      refresh('That file could not be read as a picture. Try a JPG or PNG.');
    }
  });
  input.click();
}

// Crops the middle square out of a picture and returns it as a small base64 JPEG.
async function shrinkPhoto(file) {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  await image.decode();

  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const left = (image.naturalWidth - side) / 2;
  const top = (image.naturalHeight - side) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  const context = canvas.getContext('2d');
  context.fillStyle = '#1b1e2a'; // shows behind pictures with a transparent background
  context.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  context.drawImage(image, left, top, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  URL.revokeObjectURL(image.src);

  return canvas.toDataURL('image/jpeg', PHOTO_QUALITY).split(',')[1];
}
