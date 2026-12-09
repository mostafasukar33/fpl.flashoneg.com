import { FPL_BASE, FPL_UA } from './fplProxy';

export class FplError extends Error {
  constructor(
    public status: number,
    public path: string,
  ) {
    super(status === 503 ? `FPL بيتحدّث (503) على ${path}` : status === 0 ? `FPL مش بيرد على ${path}` : `FPL رجّع ${status} على ${path}`);
  }
}

export async function fplFetch(path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(FPL_BASE + path, { headers: { 'User-Agent': FPL_UA, Accept: 'application/json' } });
  } catch {
    throw new FplError(0, path);
  }
  if (!res.ok) throw new FplError(res.status, path);
  return res;
}

export const fplText = async (path: string) => (await fplFetch(path)).text();
export const fplJson = async <T>(path: string): Promise<T> => (await fplFetch(path)).json() as Promise<T>;
