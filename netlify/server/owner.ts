import type { Context } from '@netlify/server';

const ownerEmail = 'yanyongjie1991@gmail.com';
const ownerRole = 'portfolio-owner';

export function authorizedIdentity(value: unknown): string | null {
  const user = value as { id?: unknown; email?: string; confirmed_at?: string; app_metadata?: { roles?: unknown } } | null;
  const roles = user?.app_metadata?.roles;
  if (typeof user?.id !== 'string' || !user.id || typeof user.email !== 'string' || user.email.toLowerCase() !== ownerEmail ||
      typeof user.confirmed_at !== 'string' || !Number.isFinite(Date.parse(user.confirmed_at)) ||
      !Array.isArray(roles) || !roles.includes(ownerRole)) return null;
  return user.id;
}

export async function verifyOwner(context: Pick<Context, 'cookies' | 'deploy' | 'site' | 'url'>): Promise<string | null> {
  const token = context.cookies.get('nf_jwt');
  if (!token || token.length > 8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  try {
    const site = new URL(context.site.url ?? '');
    if (site.protocol !== 'https:' && site.protocol !== 'http:') return null;
    site.protocol = 'https:';
    const previewSuffix = `--${context.site.name}.netlify.app`;
    const requestHost = context.url.hostname;
    const previewName = requestHost.slice(0, -previewSuffix.length);
    const trustedPreview = context.site.name && context.url.protocol === 'https:' &&
      !context.url.port && requestHost.endsWith(previewSuffix) &&
      (previewName === context.deploy.id || /^deploy-preview-\d+$/.test(previewName) || /^agent-[a-f0-9]+$/.test(previewName));
    const hosts = trustedPreview ? new Set([context.url.origin, site.origin]) : [site.origin];
    for (const host of hosts) {
      const response = await fetch(new URL('/.netlify/identity/user', host), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(3500),
        redirect: 'error',
      });
      if (response.ok) return authorizedIdentity(await response.json());
    }
  } catch {
    return null;
  }
  return null;
}
