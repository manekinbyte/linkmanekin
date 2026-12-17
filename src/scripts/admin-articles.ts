import type { Article } from '../data/articles';
import {
  ARTICLE_LIMITS, displayDate, publishProblem, slugify, validateArticle, type ArticlesCmsConfig,
} from '../lib/articles-schema';
import {
  action, api, byId, checkbox, confirmDialog, create, field, imageControls, pill,
  reportError, runTask, textArea, textInput, thumbnail, toast,
} from './admin-ui';

export type ArticlesPayload = {
  articles: Article[];
  baseSlugs: string[];
  hiddenSlugs: string[];
  cms: ArticlesCmsConfig;
};

let data: ArticlesPayload;
let query = '';
let status = 'all';
let editor: { snapshot: string; read: () => string } | null = null;

export const isArticleEditorDirty = () => !!editor && editor.read() !== editor.snapshot;

export function setArticles(next: ArticlesPayload) {
  data = next;
}

export function renderArticles() {
  if (editor) return;
  const panel = byId('workspace-articles');
  const heading = create('div', '', 'workspace-heading');
  const title = create('div');
  title.append(
    create('h2', 'Artikel & SEO'),
    create('p', `${data.articles.length} artikel · ${data.hiddenSlugs.length} draft`, 'editor-note'),
  );
  heading.append(title, action('+ Tulis Artikel', () => openEditor(), 'action-primary'));

  const search = textInput('article-search', query, 100);
  search.type = 'search';
  search.placeholder = 'Cari judul atau kategori…';
  search.addEventListener('input', () => {
    query = search.value;
    drawList();
  });
  const select = create('select');
  select.id = 'article-status';
  [['all', 'Semua status'], ['live', 'Tayang'], ['draft', 'Draft']].forEach(([value, label]) => select.add(new Option(label, value)));
  select.value = status;
  select.addEventListener('change', () => {
    status = select.value;
    drawList();
  });
  const filters = create('div', '', 'filter-bar');
  filters.append(field('Cari artikel', search), field('Status', select));
  const list = create('div', '', 'card-grid');
  list.id = 'article-list';
  panel.replaceChildren(heading, filters, list);
  drawList();
}

function drawList() {
  const drafts = new Set(data.hiddenSlugs);
  const needle = query.trim().toLowerCase();
  const list = data.articles.filter((article) =>
    (!needle || `${article.title} ${article.category}`.toLowerCase().includes(needle)) &&
    (status === 'all' || (status === 'draft') === drafts.has(article.slug)));
  const container = byId('article-list');
  container.replaceChildren(...list.map((article) => articleCard(article, drafts.has(article.slug))));
  if (!list.length) container.append(create('p', 'Tidak ada artikel yang cocok.', 'editor-note'));
}

async function update(method: string, body?: object, search = '') {
  setArticles(await api<ArticlesPayload>('articles' + search, method, body));
  renderArticles();
}

function articleCard(article: Article, isDraft: boolean) {
  const card = create('article', '', 'content-card');
  const body = create('div', '', 'card-body');
  const pills = create('div', '', 'pill-row');
  pills.append(isDraft ? pill('Draft') : pill('Tayang', 'live'));
  body.append(
    create('p', `${article.category} · ${article.date}`, 'card-kicker'),
    create('h3', article.title),
    create('p', article.excerpt, 'editor-note clamp'),
    pills,
  );
  const tools = create('div', '', 'card-tools');
  tools.append(
    action('Edit', () => openEditor(article)),
    action(isDraft ? 'Tayangkan' : 'Jadikan draft', () => {
      void runTask(async () => {
        await update('PUT', { slug: article.slug, published: isDraft });
        toast(isDraft ? 'Artikel tayang.' : 'Artikel dijadikan draft.');
      });
    }),
  );
  if (!data.baseSlugs.includes(article.slug)) {
    tools.append(action('Hapus', async () => {
      if (!await confirmDialog('Hapus artikel?', `"${article.title}" akan dihapus permanen.`, 'Hapus artikel')) return;
      await runTask(async () => {
        await update('DELETE', undefined, '?slug=' + encodeURIComponent(article.slug));
        toast('Artikel dihapus.');
      });
    }, 'action-danger'));
  }
  [...tools.children].forEach((button) => button.setAttribute('aria-label', `${button.textContent} ${article.title}`));
  if (!isDraft) {
    const link = create('a', 'Lihat ↗', 'action action-outline');
    link.href = `/artikel/${article.slug}/`;
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', 'Lihat ' + article.title);
    tools.append(link);
  }
  card.append(thumbnail(article.image), body, tools);
  return card;
}

const jakartaDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(iso));
const paragraphs = (value: string) => value.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
const lines = (value: string) => value.split('\n').map((item) => item.trim()).filter(Boolean);

let fieldId = 0;

function openEditor(existing?: Article) {
  let isNew = !existing;
  let originalSlug = existing?.slug ?? '';
  const isBase = !!existing && data.baseSlugs.includes(existing.slug);
  const now = new Date().toISOString();
  const article: Article = existing ? structuredClone(existing) : {
    slug: '', category: 'Retail Display', title: '', excerpt: '', date: displayDate(now), datePublished: now,
    dateModified: now, readingTime: '', image: '/images/photos/mannequin-muse.webp', imageAlt: '', ogImage: '',
    intro: '', relatedLinks: [], sections: [{ heading: '', paragraphs: [] }],
  };

  const title = textInput('article-title', article.title, 160);
  title.required = true;
  const slug = textInput('article-slug', article.slug, ARTICLE_LIMITS.slug);
  slug.required = true;
  slug.readOnly = isBase;
  slug.pattern = '[a-z0-9]+(-[a-z0-9]+)*';
  let autoSlug = isNew;
  title.addEventListener('input', () => {
    if (autoSlug) slug.value = slugify(title.value);
  });
  slug.addEventListener('input', () => {
    autoSlug = false;
  });
  const categoryInput = textInput('article-category', article.category, 60);
  const categories = create('datalist');
  categories.id = 'article-categories';
  [...new Set(data.articles.map((entry) => entry.category))].forEach((value) => categories.append(new Option(value, value)));
  categoryInput.setAttribute('list', categories.id);
  const date = textInput('article-date', jakartaDay(article.datePublished));
  date.type = 'date';
  date.required = true;
  const readingTime = textInput('article-reading', article.readingTime, 30);
  readingTime.placeholder = 'Otomatis bila kosong';
  const excerpt = textArea('article-excerpt', article.excerpt, 400, 3);
  const intro = textArea('article-intro', article.intro, 1500);
  const image = textInput('article-image', article.image, 2048);
  const imageAlt = textInput('article-alt', article.imageAlt, 200);
  const ogImage = textInput('article-og', article.ogImage, 2048);

  const imageField = field('Gambar sampul', image, true);
  imageField.append(imageControls(image));
  const ogField = field('Gambar saat dibagikan (opsional)', ogImage, true, 'Kosongkan untuk memakai gambar sampul.');
  ogField.append(imageControls(ogImage));

  const sections = create('div', '', 'section-builder');
  const addSection = action('+ Tambah Bab', () => {
    addSectionRow({ heading: '', paragraphs: [] }).querySelector('input')!.focus();
  });
  function renumber() {
    [...sections.children].forEach((node, index) => {
      node.querySelector('legend')!.textContent = 'Bab ' + (index + 1);
    });
    addSection.disabled = sections.childElementCount >= ARTICLE_LIMITS.sections;
  }
  function addSectionRow(section: Article['sections'][number]) {
    const key = 'section-field-' + (fieldId += 1);
    const item = create('fieldset', '', 'list-item');
    const tools = create('div', '', 'item-tools');
    const up = action('Naik', () => {
      item.previousElementSibling?.before(item);
      renumber();
      up.focus();
    });
    const down = action('Turun', () => {
      item.nextElementSibling?.after(item);
      renumber();
      down.focus();
    });
    tools.append(up, down, action('Hapus', () => {
      item.remove();
      renumber();
      addSection.focus();
    }));
    const heading = textInput(key + '-heading', section.heading);
    heading.dataset.role = 'heading';
    const body = textArea(key + '-body', section.paragraphs.join('\n\n'), 20000, 7);
    body.dataset.role = 'paragraphs';
    const bullets = textArea(key + '-bullets', (section.bullets ?? []).join('\n'), 5000, 3);
    bullets.dataset.role = 'bullets';
    item.append(
      create('legend'), tools,
      field('Judul bab', heading, true),
      field('Paragraf', body, true, 'Pisahkan paragraf dengan satu baris kosong.'),
      field('Poin-poin (opsional)', bullets, true, 'Satu poin per baris.'),
    );
    sections.append(item);
    renumber();
    return item;
  }
  article.sections.forEach(addSectionRow);

  const links = create('div', '', 'dimension-rows');
  const addLink = action('+ Tambah tautan', () => {
    addLinkRow('', '').querySelector('input')!.focus();
  });
  const syncLinks = () => {
    addLink.disabled = links.childElementCount >= ARTICLE_LIMITS.links;
  };
  function addLinkRow(label: string, href: string) {
    const row = create('div', '', 'dimension-row link-row');
    const labelInput = create('input');
    labelInput.value = label;
    labelInput.maxLength = 120;
    labelInput.placeholder = 'Teks tautan';
    labelInput.setAttribute('aria-label', 'Teks tautan');
    const hrefInput = create('input');
    hrefInput.value = href;
    hrefInput.maxLength = 2048;
    hrefInput.placeholder = '/manekin-wanita/';
    hrefInput.setAttribute('aria-label', 'Tujuan tautan');
    const remove = action('Hapus', () => {
      row.remove();
      syncLinks();
    });
    remove.setAttribute('aria-label', 'Hapus tautan');
    row.append(labelInput, hrefInput, remove);
    links.append(row);
    syncLinks();
    return row;
  }
  article.relatedLinks.forEach(({ label, href }) => addLinkRow(label, href));

  const published = checkbox('article-published', 'Tayang (tidak dicentang = draft)', !!existing && !data.hiddenSlugs.includes(article.slug));

  const linkRows = () => [...links.children].map((row) => {
    const [label, href] = [...row.querySelectorAll('input')].map((input) => input.value.trim());
    return { label, href };
  });
  const collect = (): Article => {
    const builtSections = [...sections.children].map((node) => {
      const value = (role: string) => node.querySelector<HTMLInputElement>(`[data-role=${role}]`)!.value;
      const bullets = lines(value('bullets'));
      return { heading: value('heading'), paragraphs: paragraphs(value('paragraphs')), ...(bullets.length ? { bullets } : {}) };
    });
    const dateChanged = date.value && date.value !== jakartaDay(article.datePublished);
    const datePublished = dateChanged ? `${date.value}T09:00:00+07:00` : article.datePublished;
    const words = [intro.value, ...builtSections.flatMap((s) => [s.heading, ...s.paragraphs, ...(s.bullets ?? [])])]
      .join(' ').split(/\s+/).filter(Boolean).length;
    return {
      slug: slug.value.trim(),
      category: categoryInput.value,
      title: title.value,
      excerpt: excerpt.value,
      date: dateChanged ? displayDate(datePublished) : article.date,
      datePublished,
      dateModified: article.dateModified,
      readingTime: readingTime.value.trim() || `${Math.max(1, Math.ceil(words / 200))} menit`,
      image: image.value.trim(),
      imageAlt: imageAlt.value,
      ogImage: ogImage.value.trim(),
      intro: intro.value,
      relatedLinks: linkRows(),
      sections: builtSections,
    };
  };
  const read = () => JSON.stringify([collect(), published.input.checked]);

  const grid = create('div', '', 'cms-fields');
  const sectionSet = create('fieldset', '', 'field-wide nested-fields');
  sectionSet.append(create('legend', 'Isi artikel'), sections, addSection);
  const linkSet = create('fieldset', '', 'field-wide nested-fields');
  linkSet.append(create('legend', 'Tautan terkait'), links, addLink);
  grid.append(
    field('Judul', title, true),
    field('Slug URL', slug, true, isBase ? 'Slug artikel bawaan dikunci agar tautan terindeks tidak rusak.' : 'Dipakai di /artikel/slug/.'),
    field('Kategori', categoryInput), categories,
    field('Tanggal terbit', date),
    field('Waktu baca', readingTime),
    field('Ringkasan (SEO)', excerpt, true),
    field('Intro', intro, true),
    imageField,
    field('Teks alternatif gambar', imageAlt, true),
    ogField,
    sectionSet,
    linkSet,
    published.label,
  );

  const form = create('form', '', 'editor-card');
  form.noValidate = true;
  const tools = create('div', '', 'editor-actions dialog-actions');
  const save = create('button', 'Simpan artikel', 'action action-primary');
  save.type = 'submit';
  tools.append(action('Kembali ke daftar', () => void closeArticleEditor()), save);
  form.append(create('h2', isNew ? 'Tulis artikel' : 'Edit artikel'), grid, tools);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const draft = collect();
    const checked = validateArticle(draft);
    const problem = !checked.ok ? checked.error
      : draft.relatedLinks.filter((link) => link.label || link.href).length !== checked.data.relatedLinks.length
        ? 'Lengkapi teks dan tujuan tiap tautan terkait dengan URL yang valid.'
        : draft.image && checked.data.image !== draft.image ? 'URL gambar sampul tidak valid.'
          : published.input.checked ? publishProblem(checked.data) : '';
    if (!checked.ok || problem) {
      reportError(new Error(problem));
      return;
    }
    void runTask(async () => {
      setArticles(await api<ArticlesPayload>('articles', isNew ? 'POST' : 'PUT', {
        article: checked.data, isNew, originalSlug, published: published.input.checked,
      }));
      isNew = false;
      originalSlug = checked.data.slug;
      editor = null;
      renderArticles();
      toast(published.input.checked ? 'Artikel tersimpan dan tayang.' : 'Draft tersimpan.');
    });
  });

  byId('workspace-articles').replaceChildren(form);
  editor = { snapshot: read(), read };
  title.focus();
}

export async function closeArticleEditor() {
  if (isArticleEditorDirty() &&
      !await confirmDialog('Buang perubahan?', 'Perubahan artikel ini belum disimpan.', 'Buang perubahan')) return;
  editor = null;
  renderArticles();
}
