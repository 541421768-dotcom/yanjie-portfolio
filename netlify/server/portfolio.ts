import type { Documents } from '../../db/documents.ts';
import { renderFooter, validateFooter } from '../../lib/footer.ts';
import { renderIntro, validateIntro } from '../../lib/intro.ts';
import { imageExtension, validateProjects, type Project } from '../../lib/portfolio-validation.ts';

const imageTypes: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
const imagePath = /^\/media\/([0-9a-f-]{36}\.(jpg|png|webp|gif))$/;
const maxImageBytes = 30 * 1024 * 1024;
const validators = { projects: validateProjects, intro: validateIntro, footer: validateFooter };
const documentPaths = new Map([['/api/portfolio', 'projects'], ['/api/intro', 'intro'], ['/api/footer', 'footer']] as const);
type DocumentName = keyof typeof validators;
type Media = { body: ReadableStream | null; etag?: string; bytes?: number };
type Templates = { home: string; admin: string; login: string };
type Dependencies = {
  documents: Documents;
  templates: Templates;
  putImage: (key: string, value: ArrayBuffer) => Promise<void>;
  getImage: (key: string, imported: boolean, head: boolean) => Promise<Media | null>;
};

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: privateHeaders });
const error = (message: string, status: number) => json({ error: message }, status);
const denied = () => error('请使用网站所有者账号登录', 403);
const notFound = () => new Response('Not found', { status: 404, headers: privateHeaders });
const html = (body: string, status = 200) => new Response(body, {
  status,
  headers: {
    ...privateHeaders,
    'Content-Type': 'text/html; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  },
});

async function readBody(request: Request, max: number): Promise<ArrayBuffer> {
  if (Number(request.headers.get('content-length')) > max) throw new HttpError(413, '数据过大');
  if (!request.body) throw new HttpError(400, '请求内容为空');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        throw new HttpError(413, '数据过大');
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data.buffer;
}

export function createPortfolioHandler({ documents, templates, putImage, getImage }: Dependencies) {
  return async (request: Request, origin: string, verify: () => Promise<string | null>): Promise<Response> => {
    const { pathname, searchParams } = new URL(request.url);
    const path = pathname !== '/' ? pathname.replace(/\/$/, '') : pathname;
    const method = request.method;
    let owner: Promise<string | null> | undefined;
    const getOwner = () => owner ??= verify();
    try {
      if (path === '/' && method === 'GET') {
        const [intro, footer] = await Promise.all([documents.read('intro'), documents.read('footer')]);
        return html(renderFooter(renderIntro(templates.home, intro.data), footer.data));
      }
      if (path === '/admin' && method === 'GET') {
        const id = await getOwner();
        return html(id ? templates.admin : templates.login, id ? 200 : 403);
      }
      const image = imagePath.exec(path);
      if (image && (method === 'GET' || method === 'HEAD')) {
        const [, key, extension] = image;
        const published = await documents.isPublicImage(path);
        if (!published && !await getOwner()) return notFound();
        const head = method === 'HEAD';
        const item = await getImage(key, true, head) ?? await getImage(key, false, head);
        if (!item) return notFound();
        const headers = new Headers({ ...privateHeaders, 'Content-Type': imageTypes[extension] });
        if (published) headers.set('Cache-Control', 'public, max-age=60');
        if (item.etag) headers.set('ETag', item.etag);
        if (item.bytes !== undefined) headers.set('Content-Length', String(item.bytes));
        if (item.etag && request.headers.get('If-None-Match') === item.etag) {
          await item.body?.cancel();
          headers.delete('Content-Length');
          return new Response(null, { status: 304, headers });
        }
        return new Response(item.body, { headers });
      }
      const key = documentPaths.get(path as '/api/portfolio' | '/api/intro' | '/api/footer');
      if (key && method === 'GET') {
        const admin = key !== 'projects' || searchParams.get('admin') === '1';
        const id = await getOwner();
        if (admin && !id) return denied();
        const document = await documents.read(key);
        if (key === 'projects' && !admin) {
          const projects = document.data as Project[];
          return json({ projects: projects.filter(project => project.published), canManage: !!id });
        }
        return json({ [key]: document.data, revision: document.revision, updatedAt: document.updatedAt });
      }
      if ((key && method === 'PUT') || (path === '/api/upload' && method === 'POST')) {
        if (request.headers.get('Origin') !== origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
          return error('无效的请求来源', 403);
        }
        const ownerId = await getOwner();
        if (!ownerId) return denied();
        if (key) return await saveDocument(request, key, ownerId, documents);
        const type = request.headers.get('Content-Type') ?? '';
        if (!type.startsWith('multipart/form-data;')) return error('无效的上传格式', 415);
        const body = await readBody(request, maxImageBytes + 65536);
        const form = await new Response(body, { headers: { 'Content-Type': type } }).formData().catch(() => null);
        const file = form?.get('file');
        if (!(file instanceof File) || !file.size || file.size > maxImageBytes) return error('请选择 30MB 以内的图片', 400);
        const buffer = await file.arrayBuffer();
        const ext = imageExtension(new Uint8Array(buffer));
        if (!ext) return error('支持 JPG、PNG、WebP、GIF 图片', 415);
        const imageKey = `${crypto.randomUUID()}.${ext}`;
        await putImage(imageKey, buffer);
        return json({ url: `/media/${imageKey}` });
      }
      return notFound();
    } catch (cause) {
      if (cause instanceof HttpError) return error(cause.message, cause.status);
      console.error('Portfolio request failed', method, cause instanceof Error ? cause.name : 'UnknownError');
      return error('暂时无法连接，请稍后重试', 503);
    }
  };
}

async function saveDocument(request: Request, key: DocumentName, ownerId: string, documents: Documents) {
  if (request.headers.get('Content-Type')?.split(';', 1)[0] !== 'application/json') return error('无效的数据格式', 415);
  const body = await readBody(request, key === 'projects' ? 2_000_000 : 16_000);
  let data, revision;
  try {
    const payload = JSON.parse(new TextDecoder().decode(body));
    revision = payload.revision;
    if (!Number.isInteger(revision) || revision < 0 || revision >= 2_147_483_647) throw Error('版本无效，请刷新重试');
    data = validators[key](payload[key]);
  } catch (cause) {
    return error(cause instanceof SyntaxError ? '数据格式无效' : (cause as Error).message, 400);
  }
  if ('greeting' in data && data.portrait === undefined) {
    data.portrait = (await documents.read('intro')).data.portrait ?? null;
  }
  const saved = await documents.save(key, data, revision, ownerId);
  if (!saved) return error('内容已在其他窗口更新。请保留当前编辑，刷新后重试。', 409);
  return json(key === 'projects' ? saved : { ...saved, [key]: data });
}
