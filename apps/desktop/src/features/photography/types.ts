import type { Photo, PhotoFlag, PhotoPreview } from "@/photoApi";

export type ReviewMode = "manual" | "flags" | "rating";
export type ReviewViewMode = "loupe" | "grid";
export type ZoomMode = "fit" | "100" | "200";
export type FilterFlag = "all" | "pick" | "reject" | "none";

export type ReviewCounts = {
  all: number;
  pick: number;
  reject: number;
  none: number;
  rated3Plus: number;
};

export type ActivePreviewImage = {
  id: string;
  preview: PhotoPreview;
  url: string;
  original: boolean;
  rawOnly: boolean;
};

export const FLAG_LABELS: Record<PhotoFlag, string> = {
  pick: "留用",
  reject: "排除",
  none: "未标",
};

export const FILTER_FLAG_LABELS: Record<FilterFlag, string> = {
  all: "全部",
  pick: "留用",
  reject: "排除",
  none: "未标",
};

export function photoDisplayPath(photo: Photo, rawOnly: boolean): string {
  if (rawOnly) {
    return photo.files.find((file) => file.kind === "raw")?.path ?? photo.original_path;
  }
  return photo.original_path;
}

export function photoFileName(photo: Photo, rawOnly: boolean): string {
  const path = photoDisplayPath(photo, rawOnly);
  return path.split(/[\\/]/).at(-1) ?? path;
}

export function computeReviewCounts(photos: Photo[]): ReviewCounts {
  let pick = 0;
  let reject = 0;
  let none = 0;
  let rated3Plus = 0;
  for (const photo of photos) {
    if (photo.flag === "pick") pick += 1;
    else if (photo.flag === "reject") reject += 1;
    else none += 1;
    if (photo.rating >= 3) rated3Plus += 1;
  }
  return { all: photos.length, pick, reject, none, rated3Plus };
}
