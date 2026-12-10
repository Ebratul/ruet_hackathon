/** A response that is not a 200 decision: 400/409/422 with {"error": code}. */
export interface HttpError {
  status: 400 | 404 | 405 | 409 | 422;
  error: string;
}

export function httpError(status: HttpError['status'], error: string): HttpError {
  return { status, error };
}

export function errorBody(error: string): string {
  return JSON.stringify({ error });
}
