type CollectionTopic =
  | 'artworks'
  | 'photos'
  | 'recommendations'
  | 'listening'
  | 'guestbook';

let memoryAdminToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();
const topicListeners = new Map<CollectionTopic, Set<() => void>>();

export function setAdminToken(token: string | null): void {
  memoryAdminToken = token && token.trim() ? token.trim() : null;
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

export function onUnauthorizedSession(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function subscribeTopicChange(
  topic: CollectionTopic,
  listener: () => void,
): () => void {
  let set = topicListeners.get(topic);
  if (!set) {
    set = new Set();
    topicListeners.set(topic, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

export function notifyTopicChanged(topic: CollectionTopic): void {
  const set = topicListeners.get(topic);
  if (!set) return;
  for (const listener of set) {
    listener();
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  requireAuth?: boolean;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { body, requireAuth = false, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);

  if (body !== undefined && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', 'application/json');
  }

  if (memoryAdminToken) {
    reqHeaders.set('Authorization', `Bearer ${memoryAdminToken}`);
  } else if (requireAuth) {
    throw new ApiError('Faça login como administrador para continuar.', 401);
  }

  const response = await fetch(path, {
    ...rest,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    if (response.status === 401 && memoryAdminToken) {
      memoryAdminToken = null;
      for (const listener of unauthorizedListeners) {
        listener();
      }
    }
    const serverMsg =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Erro na requisição (${response.status}).`;
    throw new ApiError(serverMsg, response.status, payload);
  }

  return payload as T;
}
