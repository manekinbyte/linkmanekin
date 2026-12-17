import {
  action, api, byId, confirmDialog, create, dropZone, field, media, mediaName, runTask,
  textInput, thumbnail, toast, uploadImage,
} from './admin-ui';

let query = '';
let source = 'all';
const isUpload = (url: string) => url.startsWith('/api/cms/media/');

export function renderMedia() {
  const panel = byId('workspace-media');
  const heading = create('div', '', 'workspace-heading');
  const title = create('div');
  title.append(create('h2', 'Galeri Media'), create('p', `${media.library.length} gambar`, 'editor-note'));
  heading.append(title);

  const zone = dropZone('media-upload', true, (files) => {
    void runTask(async () => {
      let done = 0;
      try {
        for (const file of files) {
          await uploadImage(file);
          done += 1;
        }
      } finally {
        if (done) toast(`${done} gambar terunggah.`);
        renderMedia();
      }
    });
  });

  const search = textInput('media-search', query, 100);
  search.type = 'search';
  search.placeholder = 'Cari nama berkas…';
  search.addEventListener('input', () => {
    query = search.value;
    drawMedia();
  });
  const select = create('select');
  select.id = 'media-source';
  [['all', 'Semua sumber'], ['upload', 'Unggahan'], ['builtin', 'Bawaan']].forEach(([value, label]) => select.add(new Option(label, value)));
  select.value = source;
  select.addEventListener('change', () => {
    source = select.value;
    drawMedia();
  });
  const filters = create('div', '', 'filter-bar');
  filters.append(field('Cari gambar', search), field('Sumber', select));
  const grid = create('div', '', 'card-grid media-grid');
  grid.id = 'media-grid';
  panel.replaceChildren(heading, zone, filters, grid);
  drawMedia();
}

function drawMedia() {
  const needle = query.trim().toLowerCase();
  const list = media.library
    .filter((url) => url.toLowerCase().includes(needle) && (source === 'all' || (source === 'upload') === isUpload(url)))
    .reverse();
  const grid = byId('media-grid');
  grid.replaceChildren(...list.map((url) => {
    const card = create('article', '', 'content-card');
    const body = create('div', '', 'card-body');
    body.append(create('p', isUpload(url) ? 'Unggahan' : 'Bawaan', 'card-kicker'), create('p', mediaName(url), 'file-name'));
    const tools = create('div', '', 'card-tools');
    const copy = action('Salin URL', () => {
      navigator.clipboard.writeText(url).then(
        () => toast('URL disalin.'),
        () => toast('Gagal menyalin. URL: ' + url, 'error'),
      );
    });
    copy.setAttribute('aria-label', 'Salin URL ' + mediaName(url));
    tools.append(copy);
    if (isUpload(url)) {
      const remove = action('Hapus', async () => {
        if (!await confirmDialog('Hapus gambar unggahan?', `Gambar "${mediaName(url)}" akan dihapus dari galeri.`, 'Hapus gambar')) return;
        await runTask(async () => {
          await api('upload?filename=' + encodeURIComponent(mediaName(url)), 'DELETE');
          media.library = media.library.filter((entry) => entry !== url);
          delete media.previews[url];
          renderMedia();
          toast('Gambar dihapus.');
        });
      }, 'action-danger');
      remove.setAttribute('aria-label', 'Hapus ' + mediaName(url));
      tools.append(remove);
    }
    card.append(thumbnail(url, mediaName(url)), body, tools);
    return card;
  }));
  if (!list.length) grid.append(create('p', 'Tidak ada gambar yang cocok.', 'editor-note'));
}
