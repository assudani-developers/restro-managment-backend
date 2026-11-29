export function isAllowedOrigin(origin: string, allowed: Set<string>): boolean {
  if (allowed.has(origin)) return true;
  try {
    const { hostname } = new URL(origin);
    return (
      hostname === 'localhost' ||
      hostname === 'piyushassudani.in' ||
      hostname.endsWith('.piyushassudani.in')
    );
  } catch {
    return false;
  }
}
