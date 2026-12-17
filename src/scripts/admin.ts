import { isArticleEditorDirty, renderArticles, setArticles, type ArticlesPayload } from './admin-articles';
import { renderBackup } from './admin-backup';
import { initCatalog, isProductEditorDirty, renderCatalog, setProducts, type ProductsPayload } from './admin-catalog';
import { initHomepage, isHomepageDirty, loadHomepage, updateStatus, type HomepagePayload } from './admin-homepage';
import { renderMedia } from './admin-media';
import { action, api, byId, confirmDialog, runTask } from './admin-ui';

type Workspace = 'home' | 'products' | 'articles' | 'media' | 'backup';

const workspaces: [Workspace, string][] = [
  ['home', 'Beranda'],
  ['products', 'Produk'],
  ['articles', 'Artikel & SEO'],
  ['media', 'Galeri Media'],
  ['backup', 'Backup & Reset'],
];

const requestedTab = new URLSearchParams(location.search).get('tab');
let active: Workspace = workspaces.find(([key]) => key === requestedTab)?.[0] ?? 'home';
let loaded = false;

const hasUnsaved = () => isHomepageDirty() || isProductEditorDirty() || isArticleEditorDirty();

function show(next: Workspace) {
  active = next;
  workspaces.forEach(([key]) => {
    byId('workspace-' + key).hidden = key !== active;
    byId('tab-' + key).setAttribute('aria-current', String(key === active));
  });
  byId('save').hidden = active !== 'home';
  byId('admin-status').hidden = active !== 'home';
  byId('admin-error').textContent = '';
  if (!loaded) return;
  if (active === 'products') renderCatalog();
  if (active === 'articles') renderArticles();
  if (active === 'media') renderMedia();
  if (active === 'backup') renderBackup(() => show('home'), hasUnsaved);
}

function initStudio() {
  const nav = byId('workspace-nav');
  workspaces.forEach(([key, label]) => {
    const button = action(label, () => show(key), 'workspace-tab');
    button.id = 'tab-' + key;
    nav.append(button);
  });
  initHomepage();
  initCatalog();
  show(active);

  void runTask(async () => {
    const [home, products, articles] = await Promise.all([
      api<HomepagePayload>('homepage'),
      api<ProductsPayload>('products'),
      api<ArticlesPayload>('articles'),
    ]);
    loadHomepage(home);
    setProducts(products);
    setArticles(articles);
    loaded = true;
    byId('mode-badge').textContent = home.mode === 'github' ? 'GitHub Sync' : 'Lokal';
    show(active);
    updateStatus();
  });

  byId('logout').addEventListener('click', async () => {
    if (hasUnsaved() && !await confirmDialog('Keluar?', 'Perubahan yang belum disimpan akan dibuang.', 'Keluar')) return;
    await runTask(async () => {
      await api('logout', 'POST');
      leaving = true;
      location.reload();
    });
  });
  window.addEventListener('beforeunload', (event) => {
    if (!leaving && hasUnsaved()) event.preventDefault();
  });
}

let leaving = false;

const login = document.querySelector<HTMLFormElement>('#login-form');
login?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = login.querySelector<HTMLButtonElement>('button[type=submit]')!;
  if (submit.disabled) return;
  const credentials = Object.fromEntries(new FormData(login));
  submit.disabled = true;
  submit.textContent = 'Memeriksa…';
  byId('admin-error').textContent = '';
  try {
    await api('login', 'POST', credentials);
    location.reload();
  } catch (error) {
    byId('admin-error').textContent = error instanceof Error ? error.message : 'Gagal masuk.';
    submit.disabled = false;
    submit.textContent = 'Masuk';
  }
});

if (document.body.dataset.authenticated === 'true') initStudio();
