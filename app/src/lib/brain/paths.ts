/**
 * Path provenance: a path the model passes to a capability must be one the USER wrote (as a whole path, or a folder
 * inside one), or live under the fabric's workspaces folder where modules put their own output. A small model that
 * invents "C:\\Users" or a path lifted from web text can therefore never point a coding agent, a download or a file
 * read at an arbitrary place.
 */
const norm = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/g, "").toLowerCase();

function isBoundary(t: string, j: number): boolean {
  if (j >= t.length) return true;
  const c = t[j];
  if (/[\s"'`,;)\]>]/.test(c)) return true;
  if (/[.?!:]/.test(c)) return j + 1 >= t.length || /\s/.test(t[j + 1]);
  return false;
}

export function pathAllowed(path: string, userTexts: string[], workspaces: string): boolean {
  if (!/[\\/:]/.test(path)) {
    // Reject bare sensitive dotfiles (e.g. ".env", ".npmrc") while allowing plain enum words such as "auto".
    return !/^\.(?:env|ssh|git|npmrc|pypirc|aws|netrc)(?:\.|$)/i.test(path.trim());
  }
  const n = norm(path);
  if (!/^[a-z]:\\/.test(n) || /(^|\\)\.\.(\\|$)/.test(n)) return false;
  const w = norm(workspaces);
  if (n === w || n.startsWith(w + "\\")) return true;
  for (const raw of userTexts) {
    const t = norm(raw);
    const re = /[a-z]:\\/g;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      for (let j = m.index + 3; j <= t.length; j++) {
        if (!isBoundary(t, j)) continue;
        const cand = t.slice(m.index, j).replace(/\\+$/g, "");
        if (cand.length <= 2) continue; // never let bare drive root "C:\" match from trailing whitespace
        if (n === cand || n.startsWith(cand + "\\")) return true;
      }
    }
  }
  return false;
}
