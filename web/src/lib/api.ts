export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  body?: BodyInit | null;
};

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const isFormData =
    typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');

  if (options.body != null && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(
      'Não foi possível falar com o servidor. Confira a conexão e tente novamente.',
      'network_error',
      0,
    );
  }

  const body = response.status === 204 ? null : await response.json().catch(() => null);

  if (!response.ok) {
    const apiError = body?.error as { code?: string; message?: string } | undefined;
    throw new ApiError(
      apiError?.message ?? 'Não foi possível concluir esta ação.',
      apiError?.code ?? 'request_failed',
      response.status,
    );
  }

  return body as T;
}

export function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}
