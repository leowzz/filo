import { queryKeys } from "@/lib/queryKeys";
import { credentialInvoke as invoke } from "./credentialAccess";
import type { Entry, Locator, SortDirection } from "./types";

export { queryKeys };
export type { SortDirection };

export type Preview = {
  kind: "image" | "text" | "pdf";
  mime: string;
  content: string;
  truncated: boolean;
};
export type SearchState = {
  id: string;
  hits: { entry: Entry; line: number; snippet: string }[];
  scanned: number;
  skipped: number;
  errors: string[];
  done: boolean;
  cancelled: boolean;
  limited: boolean;
};
export type ObjectVersion = {
  key: string;
  version_id: string;
  latest: boolean;
  delete_marker: boolean;
  size: number;
  modified: string;
};
export type VersionPage = {
  versions: ObjectVersion[];
  next_key: string | null;
  next_version: string | null;
};
export type Properties = {
  etag: string;
  content_type: string;
  metadata: Record<string, string>;
};
export type S3Action =
  | { action: "storage_overview" }
  | { action: "bucket_status" | "properties" | "tags" | "acl" }
  | { action: "create_bucket"; name: string }
  | { action: "delete_bucket"; confirmation: string }
  | { action: "set_versioning"; enabled: boolean; confirmation: string }
  | {
      action: "versions";
      exact: boolean;
      key_marker: string | null;
      version_marker: string | null;
    }
  | {
      action: "delete_version" | "restore_version";
      version: string;
      confirmation: string;
    }
  | { action: "share"; expires: number; version: string | null }
  | {
      action: "set_metadata";
      etag: string;
      content_type: string;
      metadata: Record<string, string>;
    }
  | { action: "set_tags"; tags: Record<string, string> }
  | { action: "set_acl"; acl: string; confirmation: string };

export const browsingApi = {
  preview: (locator: Locator, thumbnail = false, signal?: AbortSignal) =>
    invoke<Preview>(
      "preview_entry",
      { locator, thumbnail },
      undefined,
      signal,
    ),
  stamp: (parent: Locator, signal?: AbortSignal) =>
    invoke<string>("directory_stamp", { parent }, undefined, signal),
  search: (
    parent: Locator,
    query: string,
    showHidden: boolean,
    signal?: AbortSignal,
  ) =>
    invoke<string>(
      "start_content_search",
      { parent, query, showHidden },
      undefined,
      signal,
    ),
  searchStatus: (id: string, cancel = false, signal?: AbortSignal) =>
    invoke<SearchState>(
      "content_search_status",
      { id, cancel },
      undefined,
      signal,
    ),
  s3: <T>(locator: Locator, action: S3Action, signal?: AbortSignal) =>
    invoke<T>("manage_s3", { locator, action }, undefined, signal),
};
