import { HttpErrorResponse } from '@angular/common/http';

const defaultMessage = 'An unexpected error occurred. Please try again.';

export function getErrorMessage(error: unknown, fallback = defaultMessage): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'Unable to connect to the server. Please check your connection and try again.';
    if (error.status >= 500) return 'The server could not complete the request. Please try again later.';
    return extractMessage(error.error, new Set<object>()) || fallback;
  }

  return extractMessage(error, new Set<object>()) || fallback;
}

function extractMessage(value: unknown, seen: Set<object>): string | undefined {
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text || /<\/?[a-z][^>]*>/i.test(text)) return undefined;
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        return extractMessage(JSON.parse(text) as unknown, seen);
      } catch {
        return undefined;
      }
    }
    return text;
  }
  if (value === null || typeof value !== 'object' || seen.has(value)) return undefined;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => extractMessage(item, seen)).filter(Boolean).join('; ') || undefined;
  }

  const record = value as Record<string, unknown>;
  if (record['error'] instanceof SyntaxError && typeof record['text'] === 'string') return undefined;
  const nested = extractMessage(record['error'], seen);
  if (nested) return nested;

  const validation = record['errors'];
  if (Array.isArray(validation)) {
    const details = extractMessage(validation, seen);
    if (details) return details;
  } else if (validation && typeof validation === 'object' && !seen.has(validation)) {
    seen.add(validation);
    const details = Object.entries(validation)
      .map(([field, messages]) => {
        const text = extractMessage(messages, seen);
        return text ? (field ? `${field}: ${text}` : text) : '';
      })
      .filter(Boolean)
      .join('; ');
    if (details) return details;
  }

  for (const key of ['detail', 'errorMessage', 'message', 'msg', 'title']) {
    const text = extractMessage(record[key], seen);
    if (text) return text;
  }
  return undefined;
}
