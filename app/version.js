export const VERSION = "2.0.0";
export const PROJECT = "https://github.com/alamin0375/p2p-rate-alert";

/** Where the newest version number can be read. */
export const LATEST = `${PROJECT.replace("github.com", "raw.githubusercontent.com")}/main/package.json`;

/** Is version `a` newer than version `b`? */
export function isNewer(a, b) {
  const parts = (v) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split(".").map(Number) : [0, 0, 0]);
  const [x, y] = [parts(a), parts(b)];
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i] > y[i];
}
