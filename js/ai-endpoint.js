export function normalizeAiBaseUrl(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('endpoint is empty');
  }
  let url;
  try {
    url = new URL(input.trim());
  } catch (err) {
    throw new Error('endpoint must be a full URL');
  }
  if (url.username || url.password) throw new Error('endpoint must not embed credentials');
  if (url.search || url.hash) throw new Error('endpoint must not include a query or fragment');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (url.protocol === 'http:' && !isLoopback) {
    throw new Error('http endpoints are only allowed on localhost');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new Error('endpoint must use https (or http on localhost)');
  }
  const path = url.pathname.replace(/\/+$/, '');
  return url.origin + path;
}
