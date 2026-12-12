import { useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "./api";
import { queryKeys } from "@/lib/queryKeys";
import { useNavigationStore, type SortDirection } from "@/stores";
import type { EntrySort, ListOptions, Locator } from "./types";

export type DirectoryListOptions = ListOptions & {
  sort_dir?: SortDirection;
  sortDir?: SortDirection;
};

export function defaultSortDirection(sort: EntrySort): SortDirection {
  return sort === "size" || sort === "modified" ? "desc" : "asc";
}

export function useDirectoryQuery(
  parent: Locator,
  options: DirectoryListOptions,
  enabled = true,
) {
  const volumeSort = useNavigationStore(
    (state) => state.volumeSorts[parent.volume_id],
  );

  const effectiveSortDir: SortDirection =
    options.sort_dir ??
    options.sortDir ??
    (volumeSort?.sort === options.sort
      ? volumeSort.sortDir
      : defaultSortDirection(options.sort));

  const requestOptions = useMemo<DirectoryListOptions>(() => {
    if (options.sort === "provider") {
      return {
        search: options.search,
        show_hidden: options.show_hidden,
        folders_only: options.folders_only,
        sort: options.sort,
      };
    }
    return {
      search: options.search,
      show_hidden: options.show_hidden,
      folders_only: options.folders_only,
      sort: options.sort,
      sort_dir: effectiveSortDir,
    };
  }, [
    options.search,
    options.show_hidden,
    options.folders_only,
    options.sort,
    effectiveSortDir,
  ]);

  const queryKey = queryKeys.entries(
    parent.volume_id,
    parent.logical_path,
    options.sort,
    options.sort === "provider" ? "provider" : effectiveSortDir,
    options.show_hidden,
    options.search,
    options.folders_only,
  );

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      api.entriesPage(parent, requestOptions as ListOptions, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled: enabled && !!parent.volume_id,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const entries = useMemo(
    () => query.data?.pages.flatMap((page) => page.entries) ?? [],
    [query.data],
  );
  const latest = query.data?.pages.at(-1);

  return {
    ...query,
    entries,
    total: latest?.total ?? 0,
    totalIsExact: latest?.total_is_exact !== false,
    sortDir: effectiveSortDir,
  };
}
