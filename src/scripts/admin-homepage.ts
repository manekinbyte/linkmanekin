import { DEFAULT_HOMEPAGE_CONFIG, type HomepageConfig } from '../lib/homepage-defaults';
import { HOMEPAGE_LIMITS, sanitizeHref, sanitizeImageSrc, validateAndNormalizeHomepageConfig } from '../lib/homepage-schema';
import { action, api, app, byId, create, imageControls, media, onBusyChange, reportError, runTask, toast } from './admin-ui';

export type ProductOption = { id: string; name: string };
export type HomepagePayload = {
  config: HomepageConfig;
  mode: 'github' | 'local';
  products: ProductOption[];
  mediaLibrary: string[];
  mediaPreviews?: Record<string, string>;
};
type Content = Record<string, unknown>;
type Tab = readonly [label: string, ...sections: (keyof HomepageConfig)[]];

const tabs: Tab[] = [
  ['Hero', 'hero'],
  ['Use Case', 'useCases'],
  ['Manifesto', 'manifesto'],
  ['Studio', 'studio'],
  ['Katalog & Finishing', 'catalog', 'finishing'],
  ['Lookbook', 'lookbook'],
  ['Jurnal & Sosial', 'journal', 'social'],
  ['SEO & Visibilitas', 'seo', 'announcement', 'sections'],
];

const labels: Readonly<Record<string, string>> = {
  seo: 'Metadata pencarian', announcement: 'Pengumuman', sections: 'Visibilitas bagian',
  hero: 'Hero', useCases: 'Use Case', manifesto: 'Manifesto', studio: 'Studio',
  catalog: 'Katalog', finishing: 'Finishing', lookbook: 'Lookbook',
  journal: 'Jurnal', social: 'Media sosial', instagram: 'Instagram', tiktok: 'TikTok',
  title: 'Judul', titleLine1: 'Baris pertama judul', titleEmphasis: 'Bagian judul yang diberi penekanan',
  eyebrow: 'Teks di atas judul', intro: 'Pengantar', description: 'Deskripsi',
  enabled: 'Tampilkan pengumuman', text: 'Isi pengumuman', quote: 'Kutipan',
  linkLabel: 'Teks tautan', linkHref: 'Tujuan tautan', label: 'Label', href: 'Tujuan tautan',
  image: 'Gambar', imageAlt: 'Teks alternatif gambar', id: 'Kode produk',
  primaryCta: 'Tombol utama', secondaryCta: 'Tautan kedua', annotation: 'Catatan visual',
  ctaLabel: 'Teks tombol', ctaHref: 'Tujuan tombol', ctaLinkLabel: 'Teks tautan',
  ctaLinkHref: 'Tujuan tautan', buttonLabel: 'Teks tombol', buttonHref: 'Tujuan tombol',
  featuredCards: 'Kartu produk', footerTags: 'Label kategori', leadStory: 'Sorotan utama',
  pairStories: 'Sorotan pendamping', featuredProductIds: 'Produk unggulan',
  showToolbar: 'Tampilkan filter katalog', swatches: 'Contoh finishing', note: 'Catatan katalog',
  links: 'Tautan manifesto', items: 'Galeri lookbook', banner: 'Ajakan konsultasi',
  steps: 'Langkah pemesanan', number: 'Nomor langkah', index: 'Nomor sorotan',
  articleCount: 'Jumlah artikel', handle: 'Nama akun', url: 'URL profil', embedUrl: 'URL sematan',
  uniqueId: 'ID akun TikTok', meta: 'Rincian produk', spec: 'Spesifikasi', concept: 'Konsep',
  tone: 'Warna', orientation: 'Orientasi gambar',
};
const listLimits: Readonly<Record<string, number>> = {
  featuredCards: HOMEPAGE_LIMITS.heroCards, footerTags: HOMEPAGE_LIMITS.footerTags,
  pairStories: HOMEPAGE_LIMITS.pairStories, links: HOMEPAGE_LIMITS.manifestoLinks,
  swatches: HOMEPAGE_LIMITS.swatches, items: HOMEPAGE_LIMITS.lookbookItems,
  steps: HOMEPAGE_LIMITS.studioSteps,
};
const itemLabels: Readonly<Record<string, string>> = {
  featuredCards: 'Kartu produk', footerTags: 'Label kategori', pairStories: 'Sorotan',
  links: 'Tautan', swatches: 'Contoh finishing', items: 'Foto lookbook', steps: 'Langkah',
};
const longFields = new Set(['description', 'intro', 'text', 'quote', 'note']);
const fieldOptions: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  tone: { noir: 'Hitam', white: 'Putih', linen: 'Linen', gold: 'Emas' },
  orientation: { portrait: 'Potret', landscape: 'Lanskap' },
};

let config = structuredClone(DEFAULT_HOMEPAGE_CONFIG);
let savedJson = '';
let products: ProductOption[] = [];
let active = 0;
let ready = false;
let productQuery = '';

export const getHomepageDraft = () => structuredClone(config);
export const getFeaturedIds = () => config.catalog.featuredProductIds;
export const isHomepageDirty = () => ready && JSON.stringify(config) !== savedJson;

export function setHomepageProducts(next: ProductOption[]) {
  products = next;
  if (ready) render();
}

/** Perubahan "unggulan" dari workspace Produk sudah tersimpan di server; samakan draf tanpa menimpa suntingan lain. */
export function syncFeatured(id: string, featured: boolean) {
  const apply = (target: HomepageConfig) => {
    const ids = target.catalog.featuredProductIds.filter((entry) => entry !== id);
    if (featured) ids.push(id);
    target.catalog.featuredProductIds = ids;
  };
  const saved = JSON.parse(savedJson) as HomepageConfig;
  apply(saved);
  apply(config);
  savedJson = JSON.stringify(saved);
  render();
}

export function setHomepage(next: HomepageConfig) {
  config = next;
  savedJson = JSON.stringify(config);
  ready = true;
  render();
}

/** Muat JSON cadangan sebagai draf yang belum disimpan. */
export function loadHomepageDraft(next: HomepageConfig) {
  config = next;
  active = 0;
  render();
}

export function updateStatus() {
  const save = byId<HTMLButtonElement>('save');
  const dirty = isHomepageDirty();
  save.disabled = !dirty || app.busy;
  save.textContent = app.busy ? 'Memproses…' : 'Simpan perubahan';
  const status = byId('admin-status');
  status.classList.toggle('is-dirty', dirty);
  const message = app.busy ? 'Memproses…' : ready
    ? dirty ? 'Ada perubahan beranda yang belum disimpan.' : 'Konten tersimpan.'
    : '';
  if (status.textContent !== message) status.textContent = message;
}

export async function saveHomepage(next: HomepageConfig) {
  const result = validateAndNormalizeHomepageConfig(next, { productIds: products.map(({ id }) => id) });
  if (!result.ok) throw new Error(result.error);
  const data = await api<{ config: HomepageConfig }>('homepage', 'PUT', result.data);
  setHomepage(data.config);
}

export function initHomepage() {
  onBusyChange(updateStatus);
  byId<HTMLFormElement>('editor-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!isHomepageDirty()) return;
    const invalid = findInvalid(config);
    if (invalid) {
      const [section] = invalid.path;
      active = tabs.findIndex(([, ...sections]) => sections.some((key) => key === section));
      rerender(invalid.path.join('-'), 'section-' + active);
      reportError(new Error(invalid.message));
      return;
    }
    void runTask(async () => {
      await saveHomepage(config);
      toast('Beranda tersimpan.');
    });
  });
}

function move<T>(list: T[], from: number, to: number) {
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
}

function render() {
  const nav = byId('editor-sections');
  const form = byId('editor-form');
  nav.replaceChildren();
  form.replaceChildren();
  tabs.forEach(([name], index) => {
    const button = action(name, () => {
      active = index;
      render();
      byId('section-' + index).focus();
    }, 'section-button');
    button.id = 'section-' + index;
    button.setAttribute('aria-current', String(active === index));
    nav.append(button);
  });
  const [name, ...sections] = tabs[active];
  const panel = create('div', '', 'editor-card');
  panel.append(create('h2', name));
  sections.forEach((key) => {
    const section = create('section');
    section.append(create('h3', labels[key]), renderObject(config[key] as Content, [key]));
    panel.append(section);
  });
  form.append(panel);
  updateStatus();
}

function renderObject(content: Content, path: string[]) {
  const group = create('div', '', 'cms-fields');
  for (const [key, value] of Object.entries(content)) {
    const next = [...path, key];
    let node: HTMLElement;
    if (Array.isArray(value)) {
      node = key === 'featuredProductIds' ? renderProducts(value as string[], next) : renderList(value, next);
    } else if (value && typeof value === 'object') {
      node = create('fieldset', '', 'field-wide nested-fields');
      node.append(create('legend', labels[key] || key), renderObject(value as Content, next));
    } else {
      const name = path[0] === 'sections' ? 'Tampilkan ' + labels[key] : labels[key] || key;
      node = renderField(name, value, next, (newValue) => { content[key] = newValue; });
    }
    group.append(node);
  }
  return group;
}

function rerender(focusId: string, fallbackId: string) {
  render();
  (document.getElementById(focusId) || byId(fallbackId)).focus();
}

function getDefault(path: string[]) {
  let value: unknown = DEFAULT_HOMEPAGE_CONFIG;
  for (const key of path) value = (value as Content)?.[key];
  return value;
}

function blankItem(template: unknown) {
  if (typeof template === 'string') return '';
  return Object.fromEntries(Object.entries(template as Content).map(([key, value]) => [
    key, fieldOptions[key] ? value : '',
  ]));
}

function renderList(list: unknown[], path: string[]) {
  const key = path.at(-1)!;
  const id = path.join('-');
  const itemLabel = itemLabels[key];
  const wrapper = create('fieldset', '', 'field-wide nested-fields');
  const limit = listLimits[key];
  wrapper.append(create('legend', labels[key]));
  const add = action('Tambah ' + itemLabel.toLowerCase(), () => {
    const [sample] = getDefault(path) as unknown[];
    list.push(blankItem(sample));
    rerender(id + '-' + (list.length - 1) + '-first', id + '-add');
  });
  add.id = id + '-add';
  add.disabled = list.length >= limit;
  wrapper.append(create('p', list.length + ' / ' + limit + ' · Minimal satu item', 'editor-note'));
  list.forEach((value, index) => {
    const item = create('fieldset', '', 'list-item');
    const prefix = id + '-' + index;
    const legend = create('legend', itemLabel + ' ' + (index + 1));
    legend.id = prefix + '-first';
    legend.tabIndex = -1;
    const tools = create('div', '', 'item-tools');
    const up = action('Naik', () => {
      move(list, index, index - 1);
      rerender(id + '-' + (index - 1) + '-first', add.id);
    });
    const down = action('Turun', () => {
      move(list, index, index + 1);
      rerender(id + '-' + (index + 1) + '-first', add.id);
    });
    const remove = action('Hapus', () => {
      list.splice(index, 1);
      rerender(prefix + '-first', add.id);
    });
    up.disabled = index === 0;
    down.disabled = index === list.length - 1;
    remove.disabled = list.length === 1;
    [up, down, remove].forEach((button) => button.setAttribute('aria-label', button.textContent + ' ' + legend.textContent));
    tools.append(up, down, remove);
    const itemPath = [...path, String(index)];
    const fields = typeof value === 'object' && value
      ? renderObject(value as Content, itemPath)
      : renderField(itemLabel, value, itemPath, (replacement) => { list[index] = replacement; });
    item.append(legend, tools, fields);
    wrapper.append(item);
  });
  wrapper.append(add);
  return wrapper;
}

function renderProducts(ids: string[], path: string[]) {
  const wrapper = create('fieldset', '', 'field-wide nested-fields');
  wrapper.append(create('legend', 'Produk unggulan'));
  wrapper.append(create('p', `${ids.length} dipilih. Pilih minimal satu; gunakan tombol urutan untuk mengatur tampilan.`, 'editor-note'));
  const search = create('input');
  search.type = 'search';
  search.id = 'featured-search';
  search.placeholder = 'Cari kode SKU atau nama…';
  search.setAttribute('aria-label', 'Cari produk unggulan');
  search.value = productQuery;
  const list = create('div', '', 'product-rows');
  wrapper.append(search, list);
  const ordered = [...ids.map((id) => products.find((product) => product.id === id)).filter(Boolean) as ProductOption[],
    ...products.filter((product) => !ids.includes(product.id))];
  ordered.forEach(({ id, name }) => {
    const row = create('div', '', 'product-row');
    row.dataset.search = (id + ' ' + name).toLowerCase();
    const input = create('input');
    input.type = 'checkbox';
    input.id = path.join('-') + '-' + id;
    const selected = ids.indexOf(id);
    input.checked = selected !== -1;
    input.disabled = input.checked && ids.length === 1;
    input.addEventListener('change', () => {
      if (input.checked) ids.push(id);
      else ids.splice(selected, 1);
      rerender(input.id, 'section-' + active);
    });
    const label = create('label');
    label.htmlFor = input.id;
    label.append(input, document.createTextNode(id + ' · ' + name));
    row.append(label);
    if (selected !== -1) {
      const tools = create('div', '', 'item-tools');
      const up = action('Naik', () => { move(ids, selected, selected - 1); rerender(input.id, 'section-' + active); });
      const down = action('Turun', () => { move(ids, selected, selected + 1); rerender(input.id, 'section-' + active); });
      up.setAttribute('aria-label', 'Naikkan ' + name);
      down.setAttribute('aria-label', 'Turunkan ' + name);
      up.disabled = selected === 0;
      down.disabled = selected === ids.length - 1;
      tools.append(up, down);
      row.append(tools);
    }
    list.append(row);
  });
  const filter = () => {
    productQuery = search.value;
    const query = productQuery.trim().toLowerCase();
    [...list.children].forEach((row) => {
      (row as HTMLElement).hidden = !(row as HTMLElement).dataset.search!.includes(query);
    });
  };
  search.addEventListener('input', filter);
  search.addEventListener('keydown', (event) => { if (event.key === 'Enter') event.preventDefault(); });
  filter();
  return wrapper;
}

function validationMessage(key: string, value: unknown) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (key === 'articleCount' && (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 6)) {
    return 'Masukkan jumlah artikel dari 1 sampai 6.';
  }
  if (key === 'image' && text && !sanitizeImageSrc(text, '')) return 'Gunakan URL gambar yang valid.';
  if (key === 'embedUrl' && !validateInstagramEmbed(text)) return 'Gunakan URL sematan HTTPS dari Instagram.';
  if (/href$|url$/i.test(key) && text && !sanitizeHref(text, '')) return 'Gunakan tautan situs atau URL web yang valid.';
  if (key === 'uniqueId' && text && !/^[\w.]{1,64}$/.test(text)) return 'Gunakan ID TikTok tanpa tanda @ atau spasi.';
  return '';
}

function findInvalid(content: Content, path: string[] = []): { path: string[]; message: string } | null {
  for (const [key, value] of Object.entries(content)) {
    const next = [...path, key];
    const message = path[0] === 'hero' && path[1] === 'footerTags' && typeof value === 'string' && !value.trim()
      ? 'Isi label kategori sebelum menyimpan.' : validationMessage(key, value);
    if (message) return { path: next, message };
    if (value && typeof value === 'object') {
      const invalid = findInvalid(value as Content, next);
      if (invalid) return invalid;
    }
  }
  return null;
}

function renderField(name: string, value: unknown, path: string[], update: (value: unknown) => void) {
  const key = path.at(-1)!;
  const id = path.join('-');
  const isImage = key === 'image';
  const multiline = longFields.has(key);
  const options = fieldOptions[key];
  const wrapper = create('div', '', 'cms-field' + (multiline || isImage ? ' field-wide' : ''));
  const label = create('label', name);
  label.htmlFor = id;
  let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  if (options) {
    input = create('select');
    for (const [option, text] of Object.entries(options)) input.add(new Option(text, option));
  } else if (multiline) {
    input = create('textarea');
    input.maxLength = 1500;
  } else {
    input = create('input');
    if (typeof value === 'boolean') input.type = 'checkbox';
    else if (typeof value === 'number') {
      input.type = 'number';
      input.min = '1';
      input.max = '6';
      input.step = '1';
      input.required = true;
    } else {
      input.maxLength = isImage || /href$|url$/i.test(key) ? 2048 : 200;
    }
  }
  if (path[0] === 'hero' && path[1] === 'footerTags' && input instanceof HTMLInputElement) input.required = true;
  input.id = id;
  if (input instanceof HTMLInputElement && input.type === 'checkbox') {
    input.checked = Boolean(value);
    label.className = 'checkbox-field';
    label.prepend(input);
    wrapper.append(label);
  } else {
    input.value = String(value ?? '');
    wrapper.append(label, input);
  }
  input.setCustomValidity(validationMessage(key, value));
  input.addEventListener('input', () => {
    let replacement: unknown = input.value;
    if (input instanceof HTMLInputElement) {
      if (input.type === 'checkbox') replacement = input.checked;
      else if (input.type === 'number') replacement = input.valueAsNumber;
    }
    input.setCustomValidity(validationMessage(key, replacement));
    update(replacement);
    updateStatus();
  });
  if (isImage) wrapper.append(imageControls(input as HTMLInputElement));
  return wrapper;
}

function validateInstagramEmbed(value: string) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      ['instagram.com', 'www.instagram.com'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function loadHomepage(data: HomepagePayload) {
  products = data.products;
  media.library = data.mediaLibrary.filter((url) => sanitizeImageSrc(url, ''));
  media.previews = data.mediaPreviews ?? {};
  setHomepage(data.config);
}
