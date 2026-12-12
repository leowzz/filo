/**
 * Centralized React Query key factory.
 *
 * Every segment MUST be a primitive (string | number | boolean) so structural
 * sharing and prefix-based invalidation (`queryClient.invalidateQueries`) stay
 * deterministic and never break on object reference identity.
 */
export const queryKeys = {
  volumes: () => ["volumes"] as const,
  connections: () => ["connections"] as const,

  entriesRoot: () => ["entries"] as const,
  entriesVolume: (volumeId: string) => ["entries", volumeId] as const,
  entriesParent: (volumeId: string, path: string) =>
    ["entries", volumeId, path] as const,
  entries: (
    volumeId: string,
    path: string,
    sort: string,
    sortDir: string,
    showHidden: boolean,
    search: string,
    foldersOnly = false,
  ) =>
    [
      "entries",
      volumeId,
      path,
      sort,
      sortDir,
      showHidden,
      search,
      foldersOnly,
    ] as const,

  entryStat: (volumeId: string, path: string, versionId?: string | null) =>
    ["entry-stat", volumeId, path, versionId ?? ""] as const,

  directoryStamp: (volumeId: string, path: string) =>
    ["directory-stamp", volumeId, path] as const,

  thumbnailRoot: () => ["thumbnail"] as const,
  thumbnail: (
    volumeId: string,
    path: string,
    versionId?: string | null,
    stamp?: string | null,
  ) => ["thumbnail", volumeId, path, versionId ?? "", stamp ?? ""] as const,

  previewRoot: () => ["preview"] as const,
  preview: (
    volumeId: string,
    path: string,
    versionId?: string | null,
    stamp?: string | null,
  ) => ["preview", volumeId, path, versionId ?? "", stamp ?? ""] as const,

  contentSearch: (searchId: string) => ["content-search", searchId] as const,

  transfers: () => ["transfers"] as const,
  transferSettings: () => ["transfer-settings"] as const,

  s3Root: () => ["s3"] as const,
  s3Bucket: (volumeId: string, bucket: string, prefix = "") =>
    ["s3", "bucket", volumeId, bucket, prefix] as const,
  s3Overview: (volumeId: string, bucket: string, prefix = "") =>
    ["s3", "overview", volumeId, bucket, prefix] as const,
  s3Object: (
    volumeId: string,
    path: string,
    tab: string,
    keyMarker?: string | null,
    versionMarker?: string | null,
  ) =>
    [
      "s3",
      "object",
      volumeId,
      path,
      tab,
      keyMarker ?? "",
      versionMarker ?? "",
    ] as const,

  settings: () => ["settings"] as const,
  credentialSettings: () => ["credential-settings"] as const,
  previewCacheStats: () => ["preview-cache"] as const,

  photoCatalog: () => ["photo-catalog"] as const,
  photoActiveImports: () => ["photo-active-imports"] as const,
  photoPaths: (sessionId: string) => ["photo-paths", sessionId] as const,

  reviewCatalog: () => ["review-catalog"] as const,
  reviewPreview: (
    photoId: string,
    original = false,
    thumbnail = false,
    rawOnly = false,
  ) => ["review-preview", photoId, original, thumbnail, rawOnly] as const,
  reviewFocus: (photoId: string) => ["review-focus", photoId] as const,

  cardDrives: () => ["card-drives"] as const,
} as const;
