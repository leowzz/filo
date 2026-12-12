import { isDirectory, type Entry } from "./types";

export type BrowserRow =
  | { entry: Entry; label?: never; count?: never; group?: never }
  | {
      entry?: never;
      label: string;
      count?: number;
      group?: "folders" | "files";
    };

// Listing pages already put directories first. Insert fixed-height headings
// without reordering pages, so selection and virtualization share one geometry.
export function browserRows(entries: Entry[], grouped: boolean): BrowserRow[] {
  if (!grouped) {
    return entries.map((entry) => ({ entry }));
  }

  let folderCount = 0;
  let fileCount = 0;
  for (const entry of entries) {
    if (isDirectory(entry)) folderCount += 1;
    else fileCount += 1;
  }

  const rows: BrowserRow[] = [];
  let previous: boolean | undefined;
  for (const entry of entries) {
    const directory = isDirectory(entry);
    if (directory !== previous) {
      rows.push({
        label: directory ? "文件夹" : "文件",
        count: directory ? folderCount : fileCount,
        group: directory ? "folders" : "files",
      });
    }
    rows.push({ entry });
    previous = directory;
  }
  return rows;
}
