/** Shared by the server-to-server routes: one uncached JSON shape and one constant-time token check. */
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Fails closed when the secret is missing or shorter than 32 characters. */
export async function validBearerToken(header: string | null, secret: string | undefined) {
  if (!secret || secret.length < 32 || !header?.startsWith("Bearer ")) return false;
  const encode = new TextEncoder();
  const [expected, received] = await Promise.all([secret, header.slice(7)].map(value => crypto.subtle.digest("SHA-256", encode.encode(value))));
  const a = new Uint8Array(expected), b = new Uint8Array(received);
  return a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0) === 0;
}
