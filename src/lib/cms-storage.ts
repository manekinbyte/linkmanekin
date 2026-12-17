import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export const cacheLifetime = 30_000;
const readTimeout = 2500;
export const writeTimeout = 8000;

/** Kesalahan input/kondisi konten yang aman ditampilkan ke editor. */
export class CmsInputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'CmsInputError';
    this.status = status;
  }
}

export function githubSettings(path: string) {
  const token = process.env.CMS_GITHUB_TOKEN;
  const repo = process.env.CMS_GITHUB_REPO;
  return token && repo ? { token, repo, branch: process.env.CMS_GITHUB_BRANCH || 'main', path } : null;
}

export type GithubSettings = NonNullable<ReturnType<typeof githubSettings>>;

export function settingsKey(settings: GithubSettings) {
  return JSON.stringify([settings.repo, settings.branch, settings.path]);
}

export function githubContents(settings: GithubSettings, path: string, options: {
  accept?: string;
  body?: Record<string, string>;
  method?: 'DELETE';
  timeout?: number;
} = {}) {
  const resource = [settings.repo, path].map((part) => part.split('/').map(encodeURIComponent).join('/'));
  const url = new URL('https://api.github.com/repos/' + resource[0] + '/contents/' + resource[1]);
  if (!options.body) url.searchParams.set('ref', settings.branch);

  return fetch(url, {
    method: options.method ?? (options.body ? 'PUT' : 'GET'),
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

export async function writeAtomic(path: string, data: string | Uint8Array) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, data, { flag: 'wx', flush: true });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

// Satu antrean untuk semua store: commit ke branch yang sama tidak boleh saling menyalip.
let pendingWrite: Promise<unknown> = Promise.resolve();

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const write = pendingWrite.then(work);
  pendingWrite = write.catch(() => {});
  return write;
}

type StoreOptions<T> = {
  localPath: string;
  githubPath: () => string;
  message: string;
  /** Harus melempar error bila isi tidak valid. */
  parse: (contents: string) => T;
  fallback: () => T;
};

export function createJsonStore<T>({ localPath, githubPath, message, parse, fallback }: StoreOptions<T>) {
  let cache: { key: string; value: T; until: number } | undefined;
  let pendingRead: { key: string; promise: Promise<T> } | undefined;
  let revision = 0;

  const settings = () => githubSettings(githubPath());
  const serialize = (value: T) => JSON.stringify(value, null, 2) + '\n';

  async function readLocal(): Promise<T> {
    let contents: string;
    try {
      contents = await readFile(resolve(localPath), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback();
      throw error;
    }
    return parse(contents);
  }

  async function decode(github: GithubSettings, data: { encoding?: unknown; content?: unknown }): Promise<T> {
    if (data.encoding === 'none') {
      // Contents API tidak menyertakan isi berkas di atas 1 MB.
      const raw = await githubContents(github, github.path, { accept: 'application/vnd.github.raw+json' });
      if (!raw.ok) throw new Error('GitHub HTTP ' + raw.status);
      return parse(await raw.text());
    }
    if (data.encoding !== 'base64' || typeof data.content !== 'string') throw new Error('Format konten GitHub tidak valid.');
    return parse(Buffer.from(data.content, 'base64').toString('utf8'));
  }

  async function fetchRemote(github: GithubSettings): Promise<T> {
    const response = await githubContents(github, github.path);
    if (response.status === 404) return fallback();
    if (!response.ok) throw new Error('GitHub HTTP ' + response.status);
    return decode(github, await response.json());
  }

  async function readRemote(github: GithubSettings, key: string): Promise<T> {
    const beforeRead = revision;
    let value: T;
    try {
      value = await fetchRemote(github);
    } catch {
      value = cache?.key === key ? cache.value : fallback();
    }
    if (revision !== beforeRead && cache?.key === key) return cache.value;
    cache = { key, value, until: Date.now() + cacheLifetime };
    return value;
  }

  /** Pembacaan untuk pengunjung: selalu menghasilkan konten, sekalipun sumbernya bermasalah. */
  async function read(): Promise<T> {
    const github = settings();
    if (!github) {
      try {
        return await readLocal();
      } catch {
        return fallback();
      }
    }

    const key = settingsKey(github);
    if (cache?.key === key && cache.until > Date.now()) return structuredClone(cache.value);
    if (pendingRead?.key === key) return structuredClone(await pendingRead.promise);

    const current = { key, promise: readRemote(github, key) };
    pendingRead = current;
    try {
      return structuredClone(await current.promise);
    } finally {
      if (pendingRead === current) pendingRead = undefined;
    }
  }

  /** Pembacaan untuk editor: gagal dengan jelas, agar konten bawaan tidak disangka konten tersimpan. */
  async function readStrict(): Promise<T> {
    const github = settings();
    return github ? fetchRemote(github) : readLocal();
  }

  async function commit(github: GithubSettings, next: (current: () => Promise<T>) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      const current = await githubContents(github, github.path, { timeout: writeTimeout });
      let data: { sha?: unknown; encoding?: unknown; content?: unknown } | undefined;
      if (current.ok) {
        data = await current.json();
        if (typeof data?.sha !== 'string' || !data.sha) throw new Error('SHA konten GitHub tidak tersedia.');
      } else if (current.status !== 404) {
        throw new Error('GitHub HTTP ' + current.status);
      }

      const value = await next(async () => (data ? decode(github, data) : fallback()));
      const body: Record<string, string> = {
        message,
        content: Buffer.from(serialize(value)).toString('base64'),
        branch: github.branch,
      };
      if (data) body.sha = data.sha as string;

      const saved = await githubContents(github, github.path, { body, timeout: writeTimeout });
      if (saved.ok) {
        revision += 1;
        cache = { key: settingsKey(github), value, until: Date.now() + cacheLifetime };
        return value;
      }
      if (saved.status !== 409 || attempt === 1) throw new Error('GitHub HTTP ' + saved.status);
    }
  }

  async function persist(next: (current: () => Promise<T>) => Promise<T>): Promise<T> {
    const github = settings();
    if (github) return structuredClone(await commit(github, next));
    const value = await next(readLocal);
    await writeAtomic(resolve(localPath), serialize(value));
    return structuredClone(value);
  }

  return {
    mode: (): 'github' | 'local' => (settings() ? 'github' : 'local'),
    read,
    readStrict,
    /** Ganti seluruh isi. */
    write: (value: T) => enqueue(() => persist(async () => value)),
    /** Baca-ubah-tulis; diulang dari data terbaru bila terjadi konflik. */
    update: (mutate: (current: T) => T) => enqueue(() => persist(async (current) => mutate(await current()))),
  };
}
