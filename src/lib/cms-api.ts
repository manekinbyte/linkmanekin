import { cmsError } from './cms-auth';
import { CmsInputError } from './cms-storage';
import { isRecord } from './products-schema';

const bodyLimit = 2 * 1024 * 1024;

export async function readCmsBody(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length')) > bodyLimit) throw new CmsInputError('Data terlalu besar.', 413);
  const text = await request.text();
  if (text.length > bodyLimit) throw new CmsInputError('Data terlalu besar.', 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new CmsInputError('Permintaan harus berupa JSON yang valid.');
  }
  if (!isRecord(body)) throw new CmsInputError('Permintaan harus berupa objek JSON.');
  return body;
}

export async function handleCms(failure: string, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    return error instanceof CmsInputError ? cmsError(error.message, error.status) : cmsError(failure, 500);
  }
}
