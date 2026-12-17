import { readFile, readdir, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { articles } from '../data/articles.ts';
import { products } from '../data/products.ts';
import { cacheLifetime, CmsInputError, createJsonStore, githubContents, githubSettings, settingsKey, writeAtomic, writeTimeout, type GithubSettings } from './cms-storage.ts';
import { DEFAULT_HOMEPAGE_CONFIG, type HomepageConfig } from './homepage-defaults.ts';
import { validateAndNormalizeHomepageConfig } from './homepage-schema.ts';

const configPath = 'src/data/homepage.json';
const uploadsPath = 'public/uploads/homepage';
export const homepageMediaPath = '/api/cms/media/';
export const homepageMediaFilename = /^[a-z0-9][a-z0-9._-]{0,120}\.(webp|png|jpe?g|avif)$/;
export const homepageUploadLimit = 2 * 1024 * 1024;
const maxCachedMedia = 12;

const builtInMedia = [...new Set([
  ...products.map(product => product.image),
  '/images/photos/mannequin-muse.webp',
  ...articles.flatMap(article => [article.image, article.ogImage]),
  ...DEFAULT_HOMEPAGE_CONFIG.lookbook.items.map(item => item.image),
])];

let mediaListCache: { key: string; value: string[]; until: number } | undefined;
const mediaCache = new Map<string, { bytes: Uint8Array<ArrayBuffer>; until: number }>();

const store = createJsonStore<HomepageConfig>({
  localPath: configPath,
  githubPath: () => process.env.CMS_GITHUB_PATH || configPath,
  message: 'chore(cms): update homepage content',
  parse: parseConfig,
  fallback: () => structuredClone(DEFAULT_HOMEPAGE_CONFIG),
});

function mediaSettings() {
  return githubSettings(process.env.CMS_GITHUB_PATH || configPath);
}

export function getHomepageStoreMode(): 'github' | 'local' {
  return store.mode();
}

// Konten tersimpan boleh memuat SKU buatan CMS; keberadaannya dicek saat katalog dirender.
function parseConfig(contents: string): HomepageConfig {
  const result = validateAndNormalizeHomepageConfig(JSON.parse(contents), { allowUnknownProductIds: true });
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

export function readHomepageConfig(): Promise<HomepageConfig> {
  return store.read();
}

export function readHomepageConfigStrict(): Promise<HomepageConfig> {
  return store.readStrict();
}

export function writeHomepageConfig(config: HomepageConfig): Promise<HomepageConfig> {
  const checked = validateAndNormalizeHomepageConfig(config, { allowUnknownProductIds: true });
  if (!checked.ok) return Promise.reject(new Error(checked.error));
  return store.write(checked.data);
}

export function updateHomepageConfig(mutate: (current: HomepageConfig) => HomepageConfig): Promise<HomepageConfig> {
  return store.update((current) => {
    const checked = validateAndNormalizeHomepageConfig(mutate(current), { allowUnknownProductIds: true });
    if (!checked.ok) throw new Error(checked.error);
    return checked.data;
  });
}

export function resetHomepageConfig(): Promise<HomepageConfig> {
  return writeHomepageConfig(structuredClone(DEFAULT_HOMEPAGE_CONFIG));
}

function mediaKey(settings: GithubSettings | null, filename: string) {
  return (settings ? settingsKey(settings) : 'local') + '/' + filename;
}

function cacheMedia(key: string, bytes: Uint8Array<ArrayBuffer>) {
  mediaCache.set(key, { bytes, until: Date.now() + cacheLifetime });
  if (mediaCache.size > maxCachedMedia) {
    const oldest = mediaCache.keys().next().value;
    if (oldest !== undefined) mediaCache.delete(oldest);
  }
}

export async function uploadHomepageImage(filename: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!homepageMediaFilename.test(filename)) throw new Error('Nama berkas tidak valid.');
  const settings = mediaSettings();
  const path = uploadsPath + '/' + filename;
  if (settings) {
    const response = await githubContents(settings, path, {
      body: { message: 'chore(cms): upload homepage image', content: Buffer.from(bytes).toString('base64'), branch: settings.branch },
      timeout: writeTimeout,
    });
    if (!response.ok) throw new Error('GitHub HTTP ' + response.status);
  } else {
    await writeAtomic(resolve(path), bytes);
  }
  const key = settings ? settingsKey(settings) : 'local';
  if (mediaListCache?.key === key && mediaListCache.until > Date.now()) {
    mediaListCache.value = [filename, ...mediaListCache.value];
  }
  cacheMedia(mediaKey(settings, filename), bytes);
  return homepageMediaPath + filename;
}

/** Cocokkan path URL secara utuh di setiap nilai string, agar nama yang mirip (.jpg/.jpeg) tidak tertukar. */
export function referencesMedia(value: unknown, url: string): boolean {
  if (typeof value === 'string') {
    try {
      return decodeURIComponent(new URL(value, 'https://cms.invalid').pathname) === url;
    } catch {
      return false;
    }
  }
  return value !== null && typeof value === 'object' && Object.values(value).some((entry) => referencesMedia(entry, url));
}

export async function deleteHomepageImage(filename: string): Promise<void> {
  if (!homepageMediaFilename.test(filename)) throw new CmsInputError('Nama berkas gambar tidak valid.');
  const settings = mediaSettings();
  const path = uploadsPath + '/' + filename;
  const missing = () => new CmsInputError('Gambar tidak ditemukan.', 404);

  if (settings) {
    for (let attempt = 0; ; attempt += 1) {
      const current = await githubContents(settings, path, { timeout: writeTimeout });
      if (current.status === 404) throw missing();
      if (!current.ok) throw new Error('GitHub HTTP ' + current.status);
      const { sha } = await current.json();
      if (typeof sha !== 'string' || !sha) throw new Error('SHA konten GitHub tidak tersedia.');
      const removed = await githubContents(settings, path, {
        method: 'DELETE',
        body: { message: 'chore(cms): delete uploaded image', sha, branch: settings.branch },
        timeout: writeTimeout,
      });
      if (removed.ok) break;
      if (removed.status !== 409 || attempt === 1) throw new Error('GitHub HTTP ' + removed.status);
    }
  } else {
    try {
      await unlink(resolve(path));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw missing();
      throw error;
    }
  }

  mediaCache.delete(mediaKey(settings, filename));
  if (mediaListCache) mediaListCache.value = mediaListCache.value.filter((name) => name !== filename);
}

export async function readHomepageMedia(filename: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!homepageMediaFilename.test(filename)) return null;
  const settings = mediaSettings();
  const key = mediaKey(settings, filename);
  const cached = mediaCache.get(key);
  if (cached && cached.until > Date.now()) return cached.bytes;
  const path = uploadsPath + '/' + filename;
  let bytes: Uint8Array<ArrayBuffer>;

  try {
    bytes = new Uint8Array(await readFile(resolve(path)));
  } catch {
    if (!settings) return null;
    try {
      const response = await githubContents(settings, path, { accept: 'application/vnd.github.raw+json' });
      if (!response.ok) return null;
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
      return null;
    }
  }

  if (!bytes.length || bytes.length > homepageUploadLimit) return null;
  cacheMedia(key, bytes);
  return bytes;
}

async function listUploadedMedia(settings: GithubSettings | null): Promise<string[]> {
  if (!settings) {
    try {
      const entries = await readdir(resolve(uploadsPath), { withFileTypes: true });
      return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    } catch {
      return [];
    }
  }

  const key = settingsKey(settings);
  if (mediaListCache?.key === key && mediaListCache.until > Date.now()) return mediaListCache.value;
  try {
    const response = await githubContents(settings, uploadsPath);
    if (!response.ok && response.status !== 404) return [];
    const entries: unknown = response.ok ? await response.json() : [];
    if (!Array.isArray(entries)) return [];
    const value = entries.filter((entry) => entry?.type === 'file' && typeof entry.name === 'string').map((entry) => entry.name as string);
    mediaListCache = { key, value, until: Date.now() + cacheLifetime };
    return value;
  } catch {
    return [];
  }
}

export async function listCmsMediaOptions(): Promise<string[]> {
  const settings = mediaSettings();
  const prefix = (settings ? settingsKey(settings) : 'local') + '/';
  const uploads = [...await listUploadedMedia(settings)];
  for (const [key, item] of mediaCache) {
    if (key.startsWith(prefix) && item.until > Date.now()) uploads.push(key.slice(prefix.length));
  }
  const urls = Array.from(new Set(uploads.filter((name) => homepageMediaFilename.test(name))))
    .map((filename) => homepageMediaPath + filename);
  return [...builtInMedia, ...urls];
}

export function imageExtension(bytes: Buffer): string | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (bytes.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('ascii', 8, 12))) return 'avif';
  return null;
}
