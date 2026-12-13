import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { getErrorMessage } from './error-message';

describe('getErrorMessage', () => {
  it.each([
    ['Invalid credentials', 'Invalid credentials'],
    [{ error: 'Invalid credentials' }, 'Invalid credentials'],
    [{ message: 'Invalid request' }, 'Invalid request'],
    [{ detail: 'Missing task', title: 'Bad request' }, 'Missing task'],
    [{ errors: { Email: ['Required', 'Invalid'], Dob: ['Required'] } }, 'Email: Required; Invalid; Dob: Required'],
    [{ errors: [{ msg: 'Missing email' }, { message: 'Invalid date' }] }, 'Missing email; Invalid date'],
    ['{"message":"Invalid request"}', 'Invalid request'],
  ])('extracts API messages from %o', (body, expected) => {
    expect(getErrorMessage(new HttpErrorResponse({ status: 400, error: body }))).toBe(expected);
  });

  it('handles cycles and malformed or HTML responses', () => {
    const circular: { error?: unknown; message: string } = { message: 'Invalid request' };
    circular.error = circular;
    expect(getErrorMessage(circular)).toBe('Invalid request');
    for (const body of ['<html>Internal details</html>', '{broken json', { error: new SyntaxError('Unexpected token'), text: 'raw response' }, {}]) {
      expect(getErrorMessage(new HttpErrorResponse({ status: 400, error: body }), 'Request failed')).toBe('Request failed');
    }
  });

  it('does not expose server error bodies', () => {
    const error = new HttpErrorResponse({ status: 500, error: { message: 'Sensitive stack trace' } });
    expect(getErrorMessage(error)).toBe('The server could not complete the request. Please try again later.');
  });

  it('explains connection failures', () => {
    expect(getErrorMessage(new HttpErrorResponse({ status: 0 }))).toBe(
      'Unable to connect to the server. Please check your connection and try again.',
    );
  });
});
