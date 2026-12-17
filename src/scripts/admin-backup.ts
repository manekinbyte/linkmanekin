import type { HomepageConfig } from '../lib/homepage-defaults';
import { validateAndNormalizeHomepageConfig } from '../lib/homepage-schema';
import { validateAndNormalizeArticlesCms, type ArticlesCmsConfig } from '../lib/articles-schema';
import { validateAndNormalizeProductsCms, type ProductsCmsConfig } from '../lib/products-schema';
import { setArticles, type ArticlesPayload } from './admin-articles';
import { setProducts, type ProductsPayload } from './admin-catalog';
import { loadHomepageDraft, saveHomepage, setHomepage, type HomepagePayload } from './admin-homepage';
import { action, api, byId, confirmDialog, create, field, reportError, runTask, textArea, toast } from './admin-ui';

type Restore =
  | { kind: 'homepage'; homepage: HomepageConfig }
  | { kind: 'full'; homepage: HomepageConfig; products: ProductsCmsConfig; articles: ArticlesCmsConfig };

function parseBackup(text: string): Restore | { error: string } {
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return { error: 'JSON belum valid.' };
  }
  const full = !!input && typeof input === 'object' && 'homepage' in input;
  // Kode SKU tak dikenal dipertahankan: SKU baru bisa ikut di dalam cadangan yang sama.
  const homepage = validateAndNormalizeHomepageConfig(full ? input.homepage : input, { allowUnknownProductIds: true });
  if (!homepage.ok) return { error: homepage.error };
  if (!full) return { kind: 'homepage', homepage: homepage.data };
  const products = validateAndNormalizeProductsCms(input.products);
  if (!products.ok) return { error: products.error };
  const articles = validateAndNormalizeArticlesCms(input.articles);
  if (!articles.ok) return { error: articles.error };
  return { kind: 'full', homepage: homepage.data, products: products.data, articles: articles.data };
}

async function download() {
  await runTask(async () => {
    const [home, products, articles] = await Promise.all([
      api<HomepagePayload>('homepage'),
      api<ProductsPayload>('products'),
      api<ArticlesPayload>('articles'),
    ]);
    const snapshot = {
      version: 1,
      exportedAt: new Date().toISOString(),
      homepage: home.config,
      products: products.cms,
      articles: articles.cms,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2) + '\n'], { type: 'application/json' }));
    const link = create('a');
    link.href = url;
    link.download = `link-manekin-backup-${snapshot.exportedAt.slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Cadangan lengkap diunduh.');
  });
}

export function renderBackup(showHomepage: () => void, hasUnsaved: () => boolean) {
  const panel = byId('workspace-backup');
  const card = create('div', '', 'editor-card');
  const textarea = textArea('backup-json', '', 3_000_000, 10);
  textarea.spellcheck = false;
  const message = create('p', 'Tempel atau pilih berkas cadangan untuk memeriksanya lebih dulu.', 'editor-note');
  message.setAttribute('role', 'status');
  const apply = action('Pulihkan cadangan', async () => {
    const restore = parseBackup(textarea.value);
    if ('error' in restore) return;
    if (restore.kind === 'homepage') {
      loadHomepageDraft(restore.homepage);
      showHomepage();
      toast('Draf beranda dimuat. Periksa lalu simpan.');
      return;
    }
    if (hasUnsaved()) {
      reportError(new Error('Simpan atau buang dulu perubahan yang belum disimpan.'));
      return;
    }
    const { products, articles } = restore;
    const summary = `Produk: ${products.customProducts.length} baru, ${Object.keys(products.overrides).length} diubah, ${products.hiddenIds.length} tersembunyi. ` +
      `Artikel: ${articles.customArticles.length} baru, ${Object.keys(articles.overrides).length} diubah, ${articles.hiddenSlugs.length} draft. ` +
      'Beranda, produk, dan artikel saat ini akan DIGANTI.';
    if (!await confirmDialog('Pulihkan cadangan lengkap?', summary, 'Ganti konten')) return;
    await runTask(async () => {
      // Produk lebih dulu agar SKU unggulan di beranda sudah dikenal.
      setProducts(await api<ProductsPayload>('products', 'PUT', { cms: products }));
      setArticles(await api<ArticlesPayload>('articles', 'PUT', { cms: articles }));
      await saveHomepage(restore.homepage);
      toast('Cadangan lengkap dipulihkan.');
    });
  });
  apply.disabled = true;
  textarea.addEventListener('input', () => {
    const result = parseBackup(textarea.value);
    apply.disabled = 'error' in result;
    message.textContent = 'error' in result ? result.error
      : result.kind === 'full' ? 'Cadangan lengkap valid.' : 'Cadangan beranda valid. Akan dimuat sebagai draf.';
  });
  const upload = create('input');
  upload.type = 'file';
  upload.accept = '.json,application/json';
  upload.id = 'backup-file';
  upload.addEventListener('change', async () => {
    const file = upload.files?.[0];
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Ukuran file JSON melebihi 2 MB.');
      textarea.value = await file.text();
      textarea.dispatchEvent(new Event('input'));
    } catch (error) {
      reportError(error);
    } finally {
      upload.value = '';
    }
  });
  const reset = action('Reset beranda ke bawaan', async () => {
    if (!await confirmDialog('Reset beranda?', 'Seluruh perubahan pada beranda akan dikembalikan ke konten bawaan. Produk dan artikel tidak disentuh.', 'Reset beranda')) return;
    await runTask(async () => {
      const data = await api<{ config: HomepageConfig }>('reset', 'POST');
      setHomepage(data.config);
      toast('Beranda dikembalikan ke bawaan.');
    });
  }, 'action-danger');

  const tools = create('div', '', 'item-tools');
  tools.append(action('Unduh cadangan lengkap', () => void download(), 'action-primary'), apply, reset);
  const fields = create('div', '', 'cms-field');
  fields.append(tools, field('Berkas cadangan (.json)', upload), field('JSON cadangan', textarea), message);
  card.append(create('h2', 'Backup & Reset'), fields);
  panel.replaceChildren(card);
}
