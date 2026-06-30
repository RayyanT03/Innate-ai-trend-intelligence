import crypto from "node:crypto";

export const INTERNAL_JOB_TOKEN_HEADER = "x-innate-internal-job-token";

export function getConfiguredInternalJobToken(
  env: Record<string, string | undefined> = process.env
): string | null {
  const token = env.INTERNAL_JOB_TOKEN?.trim();
  return token ? token : null;
}

export function getInternalJobAuthHeaders(
  env: Record<string, string | undefined> = process.env
): Record<string, string> {
  const token = getConfiguredInternalJobToken(env);
  return token ? { [INTERNAL_JOB_TOKEN_HEADER]: token } : {};
}

function timingSafeStringEqual(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

export function isInternalJobRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env
): boolean {
  const expected = getConfiguredInternalJobToken(env);
  const actual = request.headers.get(INTERNAL_JOB_TOKEN_HEADER)?.trim();
  return Boolean(expected && actual && timingSafeStringEqual(actual, expected));
}
