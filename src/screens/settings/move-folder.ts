import { describeError } from "../../lib/errors";
import { moveKendallHome } from "../../lib/native";
import { describePath, getKendallHome } from "../../lib/paths";
import { execute } from "../../services/database";
import { setSetting } from "../../services/settings";

const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";

/** Points everything saved about `from` at `to`. Compares whole prefixes, so % and _ mean nothing. */
async function repoint(from: string, to: string) {
  await setSetting("kendall_home", to);
  for (const table of ["files", "moves"]) {
    await execute(
      `UPDATE OR REPLACE ${table} SET path = $2 || substr(path, length($1) + 1)
       WHERE substr(path, 1, length($1) + 1) = $1 || '/'`,
      [from, to],
    );
  }
  // Answers keep their sources as JSON, where a path starts with a quote.
  const quoted = (path: string) => JSON.stringify(`${path}/`).slice(0, -1);
  await execute("UPDATE messages SET sources = replace(sources, $1, $2)", [quoted(from), quoted(to)]);
}

export async function moveFolder(parent: string): Promise<void> {
  const from = await getKendallHome();
  const to = await moveKendallHome(parent);
  try {
    await repoint(from, to);
  } catch (err) {
    try {
      await moveKendallHome(parentOf(from));
      await repoint(to, from);
    } catch {
      throw new Error(
        `Your files are safe, but Kendall couldn't finish moving them. Look in ${await describePath(to)} ` +
          `and ${await describePath(from)}, then quit and reopen Kendall.`,
      );
    }
    throw new Error(`Couldn't save the new place, so the folder was put back. ${describeError(err)}`);
  }
}
