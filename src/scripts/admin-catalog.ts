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
  [['all', 'Semua status'], ['visible', 'Tampil'], ['hidden', 'Tersembunyi'], ['featured', 'Unggulan beranda'], ['custom', 'Produk baru']]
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
  panel.replaceChildren(heading, filters, pills, count, grid);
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
      (status === 'custom' && !baseIds.has(product.id))));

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
  body.append(
    create('p', `${product.id} · ${product.category}`, 'card-kicker'),
    create('h3', product.name),
    create('p', `${product.material} · ${product.finish}`, 'editor-note'),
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
  tools.append(edit, visibility, feature);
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

function openEditor(existing?: Product) {
  let isNew = !existing;
  const dialog = byId<HTMLDialogElement>('product-dialog');
  const form = byId<HTMLFormElement>('product-form');
  const product: Product = existing ? structuredClone(existing) : {
    id: suggestId(), name: '', category: data.categories[0] as Product['category'], description: '', image: '',
    material: 'Fiberglass Reinforced', finish: 'Matte White', dimensions: [{ label: 'Height', value: 0 }],
  };
  let wasHidden = hidden.has(product.id);
  let wasFeatured = getFeaturedIds().includes(product.id);

  const id = textInput('product-id', product.id, 32);
  id.readOnly = !isNew;
  id.required = true;
  id.pattern = '[A-Za-z0-9_\\-]{2,32}';
  const name = textInput('product-name', product.name, 120);
  name.required = true;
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
    labelInput.placeholder = 'Label (mis. Height)';
    labelInput.setAttribute('aria-label', 'Label ukuran');
    const valueInput = create('input');
    valueInput.type = 'number';
    valueInput.min = '0';
    valueInput.step = 'any';
    valueInput.value = value ? String(value) : '';
    valueInput.placeholder = 'cm';
    valueInput.setAttribute('aria-label', 'Nilai ukuran dalam cm');
    const remove = action('Hapus', () => {
      row.remove();
      syncRows();
    });
    remove.setAttribute('aria-label', 'Hapus baris ukuran');
    row.append(labelInput, valueInput, remove);
    dimensions.append(row);
    syncRows();
    return row;
  }
  product.dimensions.forEach(({ label, value }) => addRow(label, value));

  const visible = checkbox('product-visible', 'Tampil di katalog', !wasHidden);
  const featured = checkbox('product-featured', 'Tampilkan di Beranda', wasFeatured);

  const imageField = field('URL gambar', image, true);
  imageField.append(imageControls(image));
  const dimensionSet = create('fieldset', '', 'field-wide nested-fields');
  dimensionSet.append(create('legend', 'Ukuran (cm)'), dimensions, addDimension);
  const grid = create('div', '', 'cms-fields');
  grid.append(
    field('Kode SKU', id, false, isNew ? 'Unik, tidak bisa diubah setelah disimpan.' : ''),
    field('Nama produk', name),
    field('Kategori', categorySelect),
    field('Material', material),
    field('Finishing', finish),
    field('Deskripsi', description, true),
    imageField,
    dimensionSet,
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
  tools.append(action('Tutup', () => void closeEditor()), save);
  const title = create('h2', isNew ? 'Tambah produk' : `Edit ${product.id}`);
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
