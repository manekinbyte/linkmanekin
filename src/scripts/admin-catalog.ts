import type { Product } from '../data/products';
import { validateProduct, type ProductsCmsConfig } from '../lib/products-schema';
import { getFeaturedIds, setHomepageProducts, syncFeatured } from './admin-homepage';
import {
  action, api, byId, checkbox, confirmDialog, create, field, imageControls, pill,
  runTask, textArea, textInput, thumbnail, toast,
} from './admin-ui';

export type ProductsPayload = {
  products: Product[];
  baseIds: string[];
  categories: string[];
  cms: ProductsCmsConfig;
  featuredProductIds?: string[];
};

let data: ProductsPayload;
let baseIds = new Set<string>();
let hidden = new Set<string>();
let query = '';
let category = 'Semua';
let status = 'all';
let editorSnapshot = '';
let readForm: (() => string) | null = null;
let guideOpen = false;

const dimensionPresets: [string, string[]][] = [
  ['Full Body', ['Tinggi', 'Lingkar Dada', 'Pinggang', 'Pinggul', 'Bahu']],
  ['Torso / Jahit', ['Tinggi Torso', 'Lingkar Dada', 'Pinggang', 'Pinggul', 'Bahu']],
  ['Kepala / Display', ['Tinggi', 'Lingkar Kepala', 'Diameter Alas']],
  ['Hanger / Gawangan', ['Panjang', 'Tinggi', 'Lebar']],
];
const dimensionSuggestions = [
  'Tinggi', 'Lingkar Dada', 'Pinggang', 'Pinggul', 'Bahu', 'Tinggi Torso', 'Lingkar Kepala',
  'Diameter Alas', 'Panjang', 'Lebar', 'Height', 'Bust', 'Waist', 'Hips', 'Shoulder',
];

const isOverridden = (id: string) => baseIds.has(id) && Object.hasOwn(data.cms.overrides, id);
const confirmReset = (id: string) => confirmDialog(
  `Reset ${id} ke bawaan?`,
  'Nama, foto, ukuran, dan teks yang Anda ubah akan diganti dengan data bawaan.',
  'Reset bawaan',
);

function guide() {
  const details = create('details', '', 'cms-guide');
  details.open = guideOpen;
  details.addEventListener('toggle', () => (guideOpen = details.open));
  const list = create('ul');
  [
    'Klik Edit pada produk untuk mengganti foto (dari HP/komputer, hingga 25 MiB, otomatis dikecilkan) dan mengubah ukuran (cm).',
    'Klik + Tambah Produk atau tombol Duplikat pada kartu produk untuk membuat produk baru sendiri dengan kategori dan pola ukuran serupa.',
    'Klik Simpan produk untuk langsung memperbarui halaman Beranda dan /katalog/ (mode GitHub Sync akan memicu rebuild otomatis bila ada aset/konfigurasi baru).',
  ].forEach((text) => list.append(create('li', text)));
  details.append(create('summary', 'Panduan cepat: edit foto, ukuran, & tambah produk baru'), list);
  return details;
}

function dimensionSummary({ dimensions }: Product) {
  if (!dimensions.length) return 'Belum ada ukuran';
  const shown = dimensions.slice(0, 3).map(({ label, value }) => `${label} ${value}`).join(' · ') + ' cm';
  return dimensions.length > 3 ? `${shown} · +${dimensions.length - 3} ukuran` : shown;
}

export const isProductEditorDirty = () =>
  byId<HTMLDialogElement>('product-dialog')?.open === true && !!readForm && readForm() !== editorSnapshot;

export function setProducts(next: ProductsPayload) {
  data = next;
  baseIds = new Set(next.baseIds);
  hidden = new Set(next.cms.hiddenIds);
  setHomepageProducts(next.products);
  byId('tab-products').textContent = `Produk (${next.products.length} SKU)`;
}

export function renderCatalog() {
  const panel = byId('workspace-products');
  const heading = create('div', '', 'workspace-heading');
  const title = create('div');
  title.append(create('h2', 'Produk & Katalog'), create('p', `${data.products.length} SKU · ${hidden.size} tersembunyi`, 'editor-note'));
  heading.append(title, action('+ Tambah Produk', () => openEditor(), 'action-primary'));

  const search = textInput('product-search', query, 100);
  search.type = 'search';
  search.placeholder = 'Cari kode SKU atau nama…';
  search.addEventListener('input', () => {
    query = search.value;
    drawGrid();
  });
  const statusSelect = create('select');
  statusSelect.id = 'product-status';
  [['all', 'Semua status'], ['visible', 'Tampil'], ['hidden', 'Tersembunyi'], ['featured', 'Unggulan beranda'], ['custom', 'Produk baru'], ['edited', 'Sudah diedit']]
    .forEach(([value, label]) => statusSelect.add(new Option(label, value)));
  statusSelect.value = status;
  statusSelect.addEventListener('change', () => {
    status = statusSelect.value;
    drawGrid();
  });
  const filters = create('div', '', 'filter-bar');
  filters.append(field('Cari produk', search), field('Status', statusSelect));

  const pills = create('div', '', 'category-pills');
  pills.setAttribute('role', 'group');
  pills.setAttribute('aria-label', 'Filter kategori');
  ['Semua', ...data.categories].forEach((name) => {
    const button = action(name, () => {
      category = name;
      [...pills.children].forEach((node) => node.setAttribute('aria-pressed', String(node === button)));
      drawGrid();
    }, 'filter-pill');
    button.setAttribute('aria-pressed', String(name === category));
    pills.append(button);
  });

  const count = create('p', '', 'editor-note');
  count.id = 'product-count';
  count.setAttribute('role', 'status');
  const grid = create('div', '', 'card-grid');
  grid.id = 'product-grid';
  panel.replaceChildren(guide(), heading, filters, pills, count, grid);
  drawGrid();
}

function drawGrid() {
  const featured = new Set(getFeaturedIds());
  const needle = query.trim().toLowerCase();
  const list = data.products.filter((product) =>
    (category === 'Semua' || product.category === category) &&
    (!needle || `${product.id} ${product.name}`.toLowerCase().includes(needle)) &&
    (status === 'all' ||
      (status === 'visible' && !hidden.has(product.id)) ||
      (status === 'hidden' && hidden.has(product.id)) ||
      (status === 'featured' && featured.has(product.id)) ||
      (status === 'custom' && !baseIds.has(product.id)) ||
      (status === 'edited' && Object.hasOwn(data.cms.overrides, product.id))));

  byId('product-count').textContent = `${list.length} produk ditampilkan`;
  byId('product-grid').replaceChildren(...list.map((product) => productCard(product, featured.has(product.id))));
}

function productCard(product: Product, featured: boolean) {
  const card = create('article', '', 'content-card');
  const isHidden = hidden.has(product.id);
  if (isHidden) card.classList.add('is-muted');
  const body = create('div', '', 'card-body');
  const pills = create('div', '', 'pill-row');
  pills.append(isHidden ? pill('Tersembunyi') : pill('Tampil', 'live'));
  if (featured) pills.append(pill('Unggulan Beranda', 'gold'));
  if (Object.hasOwn(data.cms.overrides, product.id)) pills.append(pill('Diedit', 'gold'));
  if (!baseIds.has(product.id)) pills.append(pill('Produk Baru', 'live'));
  body.append(
    create('p', `${product.id} · ${product.category}`, 'card-kicker'),
    create('h3', product.name),
    create('p', `${product.material} · ${product.finish}`, 'editor-note'),
    create('p', dimensionSummary(product), 'editor-note card-dimensions'),
    pills,
  );
  const tools = create('div', '', 'card-tools');
  const edit = action('Edit', () => openEditor(product));
  const visibility = action(isHidden ? 'Tampilkan' : 'Sembunyikan', () => {
    void runTask(async () => {
      await update('PUT', { id: product.id, hidden: !isHidden });
      toast(isHidden ? `${product.id} ditampilkan.` : `${product.id} disembunyikan.`);
    });
  });
  const feature = action(featured ? 'Lepas unggulan' : 'Jadikan unggulan', () => {
    void runTask(async () => {
      await setFeatured(product.id, !featured);
      toast('Produk unggulan beranda diperbarui.');
    });
  });
  const duplicate = action('Duplikat', () => openEditor(undefined, product));
  tools.append(edit, visibility, feature, duplicate);
  if (isOverridden(product.id)) {
    tools.append(action('Reset bawaan', async () => {
      if (!await confirmReset(product.id)) return;
      await runTask(async () => {
        await update('PUT', { id: product.id, resetOverride: true });
        toast(`${product.id} dikembalikan ke bawaan.`);
      });
    }));
  }
  if (!baseIds.has(product.id)) {
    tools.append(action('Hapus', async () => {
      if (!await confirmDialog(`Hapus ${product.id}?`, `"${product.name}" akan dihapus permanen dari katalog.`, 'Hapus produk')) return;
      await runTask(async () => {
        await update('DELETE', undefined, '?id=' + encodeURIComponent(product.id));
        toast(`${product.id} dihapus.`);
      });
    }, 'action-danger'));
  }
  [...tools.children].forEach((button) => button.setAttribute('aria-label', `${button.textContent} ${product.id} ${product.name}`));
  card.append(thumbnail(product.image), body, tools);
  return card;
}

async function update(method: string, body?: object, search = '') {
  setProducts(await api<ProductsPayload>('products' + search, method, body));
  renderCatalog();
}

async function setFeatured(id: string, featured: boolean) {
  setProducts(await api<ProductsPayload>('products', 'PUT', { id, featured }));
  syncFeatured(id, featured);
  renderCatalog();
}

function suggestId() {
  let number = 1;
  const taken = new Set(data.products.map(({ id }) => id.toLowerCase()));
  while (taken.has(`new-${String(number).padStart(3, '0')}`)) number += 1;
  return `NEW-${String(number).padStart(3, '0')}`;
}

function openEditor(existing?: Product, duplicateFrom?: Product) {
  let isNew = !existing;
  const dialog = byId<HTMLDialogElement>('product-dialog');
  const form = byId<HTMLFormElement>('product-form');
  const blankDimensions = [{ label: 'Tinggi', value: 0 }];
  const product: Product = existing ? structuredClone(existing) : {
    id: suggestId(),
    name: '',
    image: '',
    category: duplicateFrom?.category ?? data.categories[0] as Product['category'],
    description: duplicateFrom?.description ?? '',
    material: duplicateFrom?.material ?? 'Fiberglass Reinforced',
    finish: duplicateFrom?.finish ?? 'Matte White',
    dimensions: duplicateFrom?.dimensions.length ? structuredClone(duplicateFrom.dimensions) : blankDimensions,
  };
  let wasHidden = hidden.has(product.id);
  let wasFeatured = getFeaturedIds().includes(product.id);

  const id = textInput('product-id', product.id, 32);
  id.readOnly = !isNew;
  id.required = true;
  id.pattern = '[A-Za-z0-9_\\-]{2,32}';
  const name = textInput('product-name', product.name, 120);
  name.required = true;
  name.placeholder = 'Mis. Manekin Hijab Gamis Stand Kayu';
  const categorySelect = create('select');
  categorySelect.id = 'product-category';
  data.categories.forEach((value) => categorySelect.add(new Option(value, value)));
  categorySelect.value = product.category;
  const description = textArea('product-description', product.description, 600);
  const material = textInput('product-material', product.material, 80);
  const finish = textInput('product-finish', product.finish, 80);
  const image = textInput('product-image', product.image, 2048);
  image.required = true;

  const dimensions = create('div', '', 'dimension-rows');
  const addDimension = action('+ Tambah ukuran', () => {
    addRow('', 0).querySelector('input')!.focus();
  });
  const syncRows = () => {
    addDimension.disabled = dimensions.childElementCount >= 8;
  };
  function addRow(label: string, value: number) {
    const row = create('div', '', 'dimension-row');
    const labelInput = create('input');
    labelInput.value = label;
    labelInput.maxLength = 40;
    labelInput.placeholder = 'Label (mis. Tinggi)';
    labelInput.setAttribute('list', 'dimension-label-suggestions');
    labelInput.setAttribute('aria-label', 'Label ukuran');
    const valueInput = create('input');
    valueInput.type = 'number';
    valueInput.min = '0';
    valueInput.step = 'any';
    valueInput.value = value ? String(value) : '';
    valueInput.placeholder = '0';
    valueInput.setAttribute('aria-label', 'Nilai ukuran dalam cm');
    const remove = action('Hapus', () => {
      row.remove();
      syncRows();
    });
    remove.setAttribute('aria-label', 'Hapus baris ukuran');
    const amount = create('div', '', 'dimension-value');
    const unit = create('span', 'cm', 'dimension-unit');
    unit.setAttribute('aria-hidden', 'true');
    amount.append(valueInput, unit);
    row.append(labelInput, amount, remove);
    dimensions.append(row);
    syncRows();
    return row;
  }
  product.dimensions.forEach(({ label, value }) => addRow(label, value));

  const visible = checkbox('product-visible', 'Tampil di katalog', !wasHidden);
  const featured = checkbox('product-featured', 'Tampilkan di Beranda', wasFeatured);

  const imageField = create('fieldset', '', 'field-wide nested-fields');
  imageField.append(create('legend', 'Foto produk'), imageControls(image, {
    photoFirst: true,
    uploadLabel: 'Unggah foto dari HP / komputer',
    uploadNote: 'Maks 25 MiB · otomatis dikecilkan & dikonversi agar cepat',
  }));

  const presets = create('div', '', 'dimension-presets');
  presets.setAttribute('role', 'group');
  presets.setAttribute('aria-label', 'Template ukuran');
  dimensionPresets.forEach(([presetLabel, labels]) => {
    presets.append(action(presetLabel, async () => {
      const filled = [...dimensions.children].some((row) => Number(row.querySelectorAll('input')[1].value));
      if (filled && !await confirmDialog(
        'Ganti daftar ukuran?',
        `Baris ukuran yang sudah terisi akan diganti dengan template "${presetLabel}".`,
        'Ganti ukuran',
      )) return;
      dimensions.replaceChildren();
      labels.forEach((label) => addRow(label, 0));
      dimensions.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
    }, 'action-outline action-compact'));
  });
  const suggestions = create('datalist');
  suggestions.id = 'dimension-label-suggestions';
  dimensionSuggestions.forEach((value) => suggestions.append(new Option(value)));
  const dimensionSet = create('fieldset', '', 'field-wide nested-fields');
  dimensionSet.append(
    create('legend', 'Ukuran / Dimensi (cm)'),
    create('p', 'Ukuran awal adalah referensi katalog. Ubah angka sesuai pengukuran fisik produk Anda, atau pilih template di bawah.', 'editor-note'),
    presets,
    dimensions,
    addDimension,
    suggestions,
  );
  const grid = create('div', '', 'cms-fields');
  grid.append(
    field('Nama produk', name),
    field('Kategori', categorySelect),
    field('Kode SKU', id, false, isNew
      ? 'Dibuat otomatis; bisa diubah sesuai kode toko Anda (huruf/angka/-/_).'
      : 'Kode SKU bawaan tidak diubah agar link tetap konsisten.'),
    imageField,
    dimensionSet,
    field('Material', material),
    field('Finishing', finish),
    field('Deskripsi', description, true),
    visible.label,
    featured.label,
  );

  const collect = (): Product => ({
    id: id.value.trim(),
    name: name.value,
    category: categorySelect.value as Product['category'],
    description: description.value,
    image: image.value.trim(),
    material: material.value,
    finish: finish.value,
    dimensions: [...dimensions.children].map((row) => {
      const [label, value] = row.querySelectorAll('input');
      return { label: label.value, value: Number(value.value) };
    }),
  });
  readForm = () => JSON.stringify([collect(), visible.input.checked, featured.input.checked]);
  editorSnapshot = readForm();

  const error = create('p', '', 'admin-error');
  error.setAttribute('role', 'alert');
  error.dataset.dialogError = '';
  const tools = create('div', '', 'editor-actions dialog-actions');
  const save = create('button', 'Simpan produk', 'action action-primary');
  save.type = 'submit';
  if (!isNew && isOverridden(product.id)) {
    tools.append(action('Reset ke bawaan', async () => {
      if (!await confirmReset(product.id)) return;
      await runTask(async () => {
        await update('PUT', { id: product.id, resetOverride: true });
        readForm = null;
        dialog.close();
        toast(`${product.id} dikembalikan ke bawaan.`);
      });
    }));
  }
  tools.append(action('Tutup', () => void closeEditor()), save);
  const title = create('h2', duplicateFrom ? `Tambah produk (duplikat ${duplicateFrom.id})` : isNew ? 'Tambah produk' : `Edit ${product.id}`);
  title.id = 'product-dialog-title';
  form.replaceChildren(title, grid, error, tools);

  form.onsubmit = (event) => {
    event.preventDefault();
    const checked = validateProduct(collect());
    if (!checked.ok) {
      error.textContent = checked.error;
      return;
    }
    const next = checked.data;
    void runTask(async () => {
      setProducts(await api<ProductsPayload>('products', 'POST', { product: next, isNew }));
      // Produk sudah ada di server; percobaan ulang harus memperbarui, bukan membuat lagi.
      isNew = false;
      id.readOnly = true;
      if (visible.input.checked === wasHidden) {
        setProducts(await api<ProductsPayload>('products', 'PUT', { id: next.id, hidden: !visible.input.checked }));
        wasHidden = !visible.input.checked;
      }
      if (featured.input.checked !== wasFeatured) {
        await setFeatured(next.id, featured.input.checked);
        wasFeatured = featured.input.checked;
      }
      readForm = null;
      dialog.close();
      renderCatalog();
      toast(`${next.id} tersimpan.`);
    }).then((ok) => {
      if (!ok) renderCatalog();
    });
  };
  dialog.showModal();
}

export async function closeEditor() {
  if (isProductEditorDirty() &&
      !await confirmDialog('Buang perubahan?', 'Perubahan produk ini belum disimpan.', 'Buang perubahan')) return;
  readForm = null;
  byId<HTMLDialogElement>('product-dialog').close();
}

export function initCatalog() {
  byId('product-dialog').addEventListener('cancel', (event) => {
    event.preventDefault();
    void closeEditor();
  });
}
