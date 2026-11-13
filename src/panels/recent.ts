/**
 * 面板「最近条目」分区筛选：公开本与私密本各自截取最近条数，
 * 避免私密条目排在末尾把公开条目挤掉；并把校验异常的条目补进对应分区。
 * 本文件不 import 任何 node:* 或 DOM API，可安全 bundle 进 dist/webui.js。
 */

export const PUBLIC_RECENT_LIMIT = 6;
export const PRIVATE_RECENT_LIMIT = 2;

export interface RecentEntryLike {
  id: string;
  shelf?: string;
}

export interface RecentEntriesResult<T extends RecentEntryLike> {
  publicEntries: T[];
  privateEntries: T[];
}

export function selectRecentEntries<T extends RecentEntryLike>(
  entries: readonly T[],
  flaggedIds: readonly string[] = [],
  limits: { publicLimit?: number; privateLimit?: number } = {},
): RecentEntriesResult<T> {
  const publicLimit = Math.max(0, limits.publicLimit ?? PUBLIC_RECENT_LIMIT);
  const privateLimit = Math.max(0, limits.privateLimit ?? PRIVATE_RECENT_LIMIT);

  const allPublic = entries.filter((entry) => (entry.shelf || 'public') !== 'private');
  const allPrivate = entries.filter((entry) => entry.shelf === 'private');

  const publicEntries = publicLimit > 0 ? allPublic.slice(-publicLimit).reverse() : [];
  const privateEntries = privateLimit > 0 ? allPrivate.slice(-privateLimit).reverse() : [];

  const flagged = new Set(flaggedIds);
  if (flagged.size) {
    const byId = new Map<string, T>();
    for (const item of entries) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    const seenPublic = new Set(publicEntries.map((entry) => entry.id));
    const seenPrivate = new Set(privateEntries.map((entry) => entry.id));

    // 不匹配的条目可能不在最近条目里；补进对应分区，保证「查看」能跳到。
    for (const id of flagged) {
      const entry = byId.get(id);
      if (!entry) continue;
      if (entry.shelf === 'private') {
        if (!seenPrivate.has(entry.id)) {
          privateEntries.push(entry);
          seenPrivate.add(entry.id);
        }
      } else if (!seenPublic.has(entry.id)) {
        publicEntries.push(entry);
        seenPublic.add(entry.id);
      }
    }
  }

  return { publicEntries, privateEntries };
}
