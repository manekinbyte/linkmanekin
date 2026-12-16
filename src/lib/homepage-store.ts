import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { products } from '../data/products.ts';
import { DEFAULT_HOMEPAGE_CONFIG, type HomepageConfig } from './homepage-defaults.ts';
import { validateAndNormalizeHomepageConfig } from './homepage-schema.ts';

const configPath = 'src/data/homepage.json';
const uploadsPath = 'public/uploads/homepage';
export const homepageMediaPath = '/api/cms/media/';
export const homepageMediaFilename = /^[a-z0-9][a-z0-9._-]{0,120}\.(webp|png|jpe?g|avif)$/;
export const homepageUploadLimit = 2 * 1024 * 1024;
const cacheLifetime = 30_000;
const readTimeout = 2500;
const writeTimeout = 8000;
const maxCachedMedia = 12;

const builtInMedia = [...new Set([
  ...products.map(product => product.image),
  '/images/photos/mannequin-muse.webp',
  ...DEFAULT_HOMEPAGE_CONFIG.lookbook.items.map(item => item.image),
])];

function githubSettings() {
  const token = process.env.CMS_GITHUB_TOKEN;
  const repo = process.env.CMS_GITHUB_REPO;
  return token && repo ? {
    token,
    repo,
    branch: process.env.CMS_GITHUB_BRANCH || 'main',
    path: process.env.CMS_GITHUB_PATH || configPath,
  } : null;
}

type GithubSettings = NonNullable<ReturnType<typeof githubSettings>>;
type CacheEntry<T> = { key: string; value: T; until: number };
let configCache: CacheEntry<HomepageConfig> | undefined;
let configRead: { key: string; promise: Promise<HomepageConfig> } | undefined;
let mediaListCache: CacheEntry<string[]> | undefined;
let revision = 0;
const mediaCache = new Map<string, { bytes: Uint8Array<ArrayBuffer>; until: number }>();

export function getHomepageStoreMode(): 'github' | 'local' {
  return githubSettings() ? 'github' : 'local';
}

function settingsKey(settings: GithubSettings) {
  return JSON.stringify([settings.repo, settings.branch, settings.path]);
}

function githubContents(settings: GithubSettings, path: string, options: {
  accept?: string;
  body?: Record<string, string>;
  timeout?: number;
} = {}) {
  const resource = [settings.repo, path].map((part) => part.split('/').map(encodeURIComponent).join('/'));
  const url = new URL('https://api.github.com/repos/' + resource[0] + '/contents/' + resource[1]);
  if (!options.body) url.searchParams.set('ref', settings.branch);

  return fetch(url, {
    method: options.body ? 'PUT' : 'GET',
    headers: {
      accept: options.accept || 'application/vnd.github+json',
      authorization: 'Bearer ' + settings.token,
      'x-github-api-version': '2022-11-28',
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    body: options.body && JSON.stringify(options.body),
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeout ?? readTimeout),
  });
}

function parseConfig(contents: string): HomepageConfig {
  const result = validateAndNormalizeHomepageConfig(JSON.parse(contents));
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

async function readGithubConfig(settings: GithubSettings, key: string): Promise<HomepageConfig> {
  const beforeRead = revision;
  let config: HomepageConfig;
  try {
    const response = await githubContents(settings, settings.path);
    if (!response.ok) throw new Error('GitHub HTTP ' + response.status);
    const data = await response.json();
    if (data.encoding !== 'base64' || typeof data.content !== 'string') throw new Error('Format konten GitHub tidak valid.');
    config = parseConfig(Buffer.from(data.content, 'base64').toString('utf8'));
  } catch {
    config = structuredClone(DEFAULT_HOMEPAGE_CONFIG);
  }

  if (revision !== beforeRead && configCache?.key === key) return configCache.value;
  configCache = { key, value: config, until: Date.now() + cacheLifetime };
  return config;
}

export async function readHomepageConfig(): Promise<HomepageConfig> {
  const settings = githubSettings();
  if (!settings) {
    try {
      return parseConfig(await readFile(resolve(configPath), 'utf8'));
    } catch {
      return structuredClone(DEFAULT_HOMEPAGE_CONFIG);
    }
  }

  const key = settingsKey(settings);
  if (configCache?.key === key && configCache.until > Date.now()) return structuredClone(configCache.value);
  if (configRead?.key === key) return structuredClone(await configRead.promise);

  const read = { key, promise: readGithubConfig(settings, key) };
  configRead = read;
  try {
    return structuredClone(await read.promise);
  } finally {
    if (configRead === read) configRead = undefined;
  }
}

async function writeAtomic(path: string, data: string | Uint8Array) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, data, { flag: 'wx', flush: true });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

async function saveGithubConfig(settings: GithubSettings, contents: string) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await githubContents(settings, settings.path, { timeout: writeTimeout });
    const body = {
      message: 'chore(cms): update homepage content',
      content: Buffer.from(contents).toString('base64'),
      branch: settings.branch,
    };

    if (current.ok) {
      const data = await current.json();
      if (typeof data.sha !== 'string' || !data.sha) throw new Error('SHA konten GitHub tidak tersedia.');
      Object.assign(body, { sha: data.sha });
    } else if (current.status !== 404) {
      throw new Error('GitHub HTTP ' + current.status);
    }

    const saved = await githubContents(settings, settings.path, { body, timeout: writeTimeout });
    if (saved.ok) return;
    if (saved.status !== 409 || attempt === 1) throw new Error('GitHub HTTP ' + saved.status);
  }
}

let pendingWrite: Promise<unknown> = Promise.resolve();

export function writeHomepageConfig(config: HomepageConfig): Promise<HomepageConfig> {
  const checked = validateAndNormalizeHomepageConfig(config);
  if (!checked.ok) return Promise.reject(new Error(checked.error));

  const write = pendingWrite.then(async () => {
    const settings = githubSettings();
    const contents = JSON.stringify(checked.data, null, 2) + '\n';
    if (settings) {
      await saveGithubConfig(settings, contents);
      revision += 1;
      configCache = { key: settingsKey(settings), value: checked.data, until: Date.now() + cacheLifetime };
    } else {
      await writeAtomic(resolve(configPath), contents);
    }
    return structuredClone(checked.data);
  });

  pendingWrite = write.catch(() => {});
  return write;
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
  const settings = githubSettings();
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

export async function readHomepageMedia(filename: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!homepageMediaFilename.test(filename)) return null;
  const settings = githubSettings();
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
  const settings = githubSettings();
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
