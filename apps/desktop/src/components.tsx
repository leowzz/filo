import type { KeyboardEvent, ReactNode } from "react";
import {
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  Link2,
} from "lucide-react";
import { formatBytes, formatDateTime } from "@/lib/format";
import {
  Dialog,
  DialogBody,
  DialogHeader,
  cn,
  type DialogSize,
} from "@/ui";
import type { Entry } from "./types";
import { isDirectory } from "./types";

export function RequiredMark() {
  return (
    <span className="required-mark ml-0.5 text-danger" aria-hidden="true">
      *
    </span>
  );
}

export function EntryIcon({
  entry,
  size = 18,
}: {
  entry: Entry;
  size?: number;
}) {
  if (isDirectory(entry))
    return (
      <Folder
        size={size}
        strokeWidth={1.75}
        className="folder-icon shrink-0 text-accent"
        fill="currentColor"
        fillOpacity="0.18"
      />
    );
  if (entry.kind === "symlink")
    return (
      <Link2 size={size} strokeWidth={1.75} className="muted shrink-0 text-muted" />
    );
  const ext = entry.name.split(".").pop()?.toLowerCase() ?? "";
  if (
    ["png", "jpg", "jpeg", "svg", "webp", "gif", "heic", "nef", "arw", "cr3", "dng"].includes(
      ext,
    )
  )
    return (
      <FileImage
        size={size}
        strokeWidth={1.75}
        className="image-icon shrink-0"
      />
    );
  if (
    [
      "ts",
      "tsx",
      "rs",
      "js",
      "jsx",
      "json",
      "py",
      "html",
      "css",
      "toml",
      "yaml",
      "yml",
    ].includes(ext)
  )
    return (
      <FileCode2
        size={size}
        strokeWidth={1.75}
        className="code-icon shrink-0"
      />
    );
  if (["zip", "gz", "tar", "7z", "rar"].includes(ext))
    return (
      <FileArchive
        size={size}
        strokeWidth={1.75}
        className="archive-icon shrink-0"
      />
    );
  if (["md", "txt", "pdf", "docx"].includes(ext))
    return (
      <FileText
        size={size}
        strokeWidth={1.75}
        className="text-icon shrink-0"
      />
    );
  return <File size={size} strokeWidth={1.75} className="muted shrink-0 text-muted" />;
}

export function formatSize(size: number | null) {
  return formatBytes(size);
}

export function formatDate(date: string | null) {
  return formatDateTime(date);
}

export function typeName(entry: Entry) {
  if (isDirectory(entry)) return "文件夹";
  if (entry.kind === "symlink") return "符号链接";
  const dot = entry.name.lastIndexOf(".");
  return dot > 0 ? `${entry.name.slice(dot + 1).toUpperCase()} 文件` : "文件";
}

function inferDialogSize(className: string): DialogSize {
  if (className.includes("preview-modal")) return "full";
  if (
    className.includes("advanced-modal") ||
    className.includes("remote-storage-modal") ||
    className.includes("is-expanded")
  ) {
    return "xl";
  }
  if (
    className.includes("storage-add-modal") ||
    className.includes("selection-preview-modal") ||
    className.includes("photo-import-dialog") ||
    className.includes("upload-dialog")
  ) {
    return "lg";
  }
  return "md";
}

export function Modal({
  title,
  children,
  onClose,
  busy = false,
  className = "",
  onKeyDown,
  titleContent,
  headerActions,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  className?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void;
  titleContent?: ReactNode;
  headerActions?: ReactNode;
}) {
  const size = inferDialogSize(className);
  const isPreview = className.includes("preview-modal");

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      size={size}
      className={cn(className)}
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        onKeyDown={
          onKeyDown
            ? (event) =>
                onKeyDown(event as unknown as KeyboardEvent<HTMLDialogElement>)
            : undefined
        }
      >
        <DialogHeader actions={headerActions}>
          <span
            title={title}
            className="flex min-w-0 items-center gap-2 truncate"
          >
            {titleContent ?? title}
          </span>
        </DialogHeader>
        <DialogBody className={cn(isPreview && "flex flex-col p-4")}>
          {children}
        </DialogBody>
      </div>
    </Dialog>
  );
}
