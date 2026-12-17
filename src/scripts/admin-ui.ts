import { sanitizeImageSrc } from '../lib/homepage-schema';
import { prepareUpload } from '../lib/image-shrink';

/** State bersama antar-workspace. */
export const media = { library: [] as string[], previews: {} as Record<string, string> };
export const app = { busy: false };
const uploadLimit = 2 * 1024 * 1024;

export function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function create<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function action(text: string, onClick: () => void, className = 'action-outline') {
  const button = create('button', text, 'action ' + className);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

export async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const multipart = body instanceof FormData;
  const response = await fetch('/api/cms/' + path, {
    method,
    credentials: 'same-origin',
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
    headers: body && !multipart ? { 'Content-Type': 'application/json' } : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) {
    throw new Error(result?.error || 'Permintaan gagal. Silakan coba lagi.');
  }
  return result as T;
}

export function toast(message: string, kind: 'success' | 'error' = 'success') {
  const item = create('p', message, 'toast toast-' + kind);
  byId('toast-region').append(item);
  window.setTimeout(() => item.remove(), kind === 'error' ? 8000 : 4000);
}

export function reportError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Terjadi kesalahan. Silakan coba lagi.';
  const dialogError = [...document.querySelectorAll<HTMLElement>('dialog[open] [data-dialog-error]')].at(-1);
  if (dialogError) dialogError.textContent = message;
  else {
    byId('admin-error').textContent = message;
    toast(message, 'error');
  }
}

const busyListeners = new Set<() => void>();
export function onBusyChange(listener: () => void) {
  busyListeners.add(listener);
}

/** Jalankan satu operasi jaringan sambil mengunci form agar tidak terkirim ganda. */
export async function runTask(work: () => Promise<void>): Promise<boolean> {
  if (app.busy) return false;
  app.busy = true;
  byId('admin-error').textContent = '';
  document.querySelectorAll('[data-dialog-error]').forEach((node) => (node.textContent = ''));
  const locked = [...document.querySelectorAll<HTMLElement>('[data-lockable]')];
  locked.forEach((node) => (node.inert = true));
  busyListeners.forEach((listener) => listener());
  try {
    await work();
    return true;
  } catch (error) {
    reportError(error);
    return false;
  } finally {
    app.busy = false;
    locked.forEach((node) => (node.inert = false));
    busyListeners.forEach((listener) => listener());
  }
}

export function confirmDialog(title: string, message: string, confirmLabel: string): Promise<boolean> {
  const dialog = byId<HTMLDialogElement>('admin-dialog');
  byId('dialog-title').textContent = title;
  byId('dialog-message').textContent = message;
  byId('dialog-confirm').textContent = confirmLabel;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
  });
}

export function field(labelText: string, control: HTMLElement, wide = false, hint = '') {
  const wrapper = create('div', '', 'cms-field' + (wide ? ' field-wide' : ''));
  const label = create('label', labelText);
  label.htmlFor = control.id;
  wrapper.append(label, control);
  if (hint) wrapper.append(create('p', hint, 'editor-note'));
  return wrapper;
}

export function textInput(id: string, value: string, maxLength = 200) {
  const input = create('input');
  input.id = id;
  input.value = value;
  input.maxLength = maxLength;
  return input;
}

export function textArea(id: string, value: string, maxLength: number, rows = 4) {
  const input = create('textarea');
  input.id = id;
  input.value = value;
  input.maxLength = maxLength;
  input.rows = rows;
  return input;
}

export function checkbox(id: string, labelText: string, checked: boolean) {
  const label = create('label', '', 'checkbox-field');
  const input = create('input');
  input.type = 'checkbox';
  input.id = id;
  input.checked = checked;
  label.append(input, document.createTextNode(labelText));
  return { label, input };
}

export function pill(text: string, tone: 'live' | 'muted' | 'gold' = 'muted') {
  return create('span', text, 'pill pill-' + tone);
}

export function thumbnail(url: string, alt = '') {
  const image = create('img');
  const safe = sanitizeImageSrc(url, '');
  if (safe) image.src = media.previews[safe] ?? safe;
  image.alt = alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.width = 320;
  image.height = 320;
  return image;
}

export async function uploadImage(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
    throw new Error(`${file.name}: format harus JPEG, PNG, WebP, atau AVIF.`);
  }
  const data = new FormData();
  data.append('file', await prepareUpload(file, uploadLimit));
  const { url } = await api<{ url: string }>('upload', 'POST', data);
  if (!media.library.includes(url)) media.library.push(url);
  return url;
}

export function dropZone(
  id: string,
  multiple: boolean,
  onFiles: (files: File[]) => void,
  copy: { label?: string; note?: string } = {},
) {
  const zone = create('div', '', 'drop-zone');
  const input = create('input');
  input.type = 'file';
  input.id = id;
  input.multiple = multiple;
  input.accept = 'image/jpeg,image/png,image/webp,image/avif';
  const label = create('label', copy.label ?? (multiple ? 'Tarik gambar ke sini atau pilih berkas' : 'Unggah gambar (tarik ke sini atau pilih)'));
  label.htmlFor = id;
  zone.append(label, input, create('p', copy.note ?? 'JPEG, PNG, WebP, atau AVIF · foto besar (hingga 25 MiB) otomatis dikecilkan', 'editor-note'));
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length) onFiles(files);
  });
  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    zone.classList.add('is-over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('is-over');
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  });
  return zone;
}

export function mediaName(url: string) {
  return url.split('/').pop() || url;
}

/** Dialog pustaka gambar; mengembalikan URL terpilih. */
export function pickMedia(onPick: (url: string) => void) {
  const dialog = byId<HTMLDialogElement>('media-picker');
  const search = byId<HTMLInputElement>('picker-search');
  const grid = byId('picker-grid');
  const draw = () => {
    const query = search.value.trim().toLowerCase();
    grid.replaceChildren(...media.library.filter((url) => url.toLowerCase().includes(query)).reverse().map((url) => {
      const button = create('button', '', 'picker-item');
      button.type = 'button';
      button.append(thumbnail(url), create('span', mediaName(url)));
      button.addEventListener('click', () => {
        onPick(url);
        dialog.close();
      });
      return button;
    }));
    if (!grid.childElementCount) grid.append(create('p', 'Tidak ada gambar yang cocok.', 'editor-note'));
  };
  search.value = '';
  search.oninput = draw;
  draw();
  dialog.showModal();
}

/** Pratinjau, tombol galeri, dan unggah untuk sebuah input URL gambar. */
export function imageControls(
  input: HTMLInputElement,
  options: { photoFirst?: boolean; uploadLabel?: string; uploadNote?: string } = {},
) {
  const box = create('div', '', 'image-controls');
  const preview = create('img', '', 'image-preview');
  preview.alt = 'Pratinjau gambar';
  preview.referrerPolicy = 'no-referrer';
  preview.width = 240;
  preview.height = 160;
  const refresh = () => {
    const url = sanitizeImageSrc(input.value, '');
    preview.hidden = !url;
    const source = media.previews[url] ?? url;
    if (url && preview.getAttribute('src') !== source) preview.src = source;
    if (!url) preview.removeAttribute('src');
  };
  const choose = (url: string) => {
    input.value = url;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  input.addEventListener('input', refresh);
  const pick = action('Pilih dari galeri', () => pickMedia(choose));
  pick.id = input.id + '-pick';
  const zone = dropZone(input.id + '-upload', false, ([file]) => {
    void runTask(async () => {
      choose(await uploadImage(file));
      toast('Gambar terunggah.');
    });
  }, { label: options.uploadLabel, note: options.uploadNote });
  if (options.photoFirst) box.append(preview, zone, pick, field('URL foto (otomatis terisi setelah unggah)', input));
  else box.append(preview, pick, zone);
  refresh();
  return box;
}
