import type {
  Connection,
  CopyDirectoryResult,
  DeleteMode,
  DeleteOutcome,
  Entry,
  EntryPage,
  EntrySort,
  ListOptions,
  Locator,
  PreviewCacheInfo,
  PreviewCacheSettings,
  RemovableVolume,
  RemoteInput,
  S3Input,
  SftpHostKeyInspection,
  SftpPrivateKey,
  TransferJob,
  TransferKind,
  TransferSettings,
  Volume,
} from "@/types";
import type {
  ObjectVersion,
  Preview,
  Properties,
  S3Action,
  SearchState,
  VersionPage,
} from "@/browsingApi";
import type {
  Photo,
  PhotoCatalog,
  PhotoDirectory,
  PhotoExport,
  PhotoExportFilter,
  PhotoFlag,
  PhotoFocus,
  PhotoHandoff,
  PhotoPlan,
  PhotoPosition,
  PhotoPreview,
  PhotoProgress,
  PhotoReviewInput,
  PhotoReviewProgress,
  PhotoSession,
} from "@/photoApi";
import type { CredentialMode, CredentialStatus } from "@/credentialAccess";
import { joinPath, parentPath, baseName, fileExtension } from "@/lib/format";
import {
  FILE_IMAGE_SCENES,
  PHOTO_SCENES,
  createSamplePdfBase64,
  getSceneBase64,
  type SceneSpec,
} from "./mockMedia";

type ProgressChannel<T> = {
  onmessage?: ((payload: T) => void) | null;
};

type ExtendedListOptions = ListOptions & {
  sort_dir?: "asc" | "desc";
  sortDir?: "asc" | "desc";
};

type MockNode = {
  entry: Entry;
  textContent?: string;
  imageSceneId?: string;
  pdfMeta?: { title: string; subtitle: string };
};

type MockUndoEntry = {
  photoId: string;
  rating: number;
  flag: PhotoFlag;
};

export type MockPhotoExif = {
  camera: string;
  lens: string;
  shutter: string;
  aperture: string;
  iso: number;
  focalLength: string;
};

type MockState = {
  volumes: Volume[];
  connections: Connection[];
  nodes: Map<string, MockNode[]>; // volumeId -> all nodes (flat list by logical_path)
  stamps: Map<string, number>; // `${volumeId}:${dirPath}` -> version counter
  transfers: TransferJob[];
  transferSettings: TransferSettings;
  previewCache: PreviewCacheInfo & { item_count: number };
  credentialStatus: CredentialStatus;
  removableVolumes: RemovableVolume[];
  searches: Map<string, SearchState>;
  s3Versioning: Map<string, "Enabled" | "Suspended" | "Disabled">;
  s3Metadata: Map<string, Properties>;
  s3Tags: Map<string, Record<string, string>>;
  s3Acl: Map<string, { owner: string; canned: string; grants: { grantee: string; permission: string }[] }>;
  s3Versions: Map<string, ObjectVersion[]>;
  photos: Photo[];
  photoExif: Map<string, MockPhotoExif>;
  photoFocus: Map<string, PhotoFocus>;
  photoSessions: PhotoSession[];
  reviewSessions: PhotoSession[];
  reviewUndo: Map<string, MockUndoEntry[]>;
  nextId: number;
};

function makeLocator(
  volumeId: string,
  logicalPath: string,
  versionId: string | null = null,
): Locator {
  return {
    volume_id: volumeId,
    logical_path: logicalPath,
    version_id: versionId,
  };
}

function makeNode(
  volumeId: string,
  logicalPath: string,
  kind: Entry["kind"],
  size: number | null,
  modifiedAt: string,
  extra?: Partial<Omit<MockNode, "entry">> & { etag?: string | null },
): MockNode {
  return {
    entry: {
      locator: makeLocator(volumeId, logicalPath),
      name: baseName(logicalPath),
      kind,
      size,
      modified_at: modifiedAt,
      etag: extra?.etag ?? null,
    },
    textContent: extra?.textContent,
    imageSceneId: extra?.imageSceneId,
    pdfMeta: extra?.pdfMeta,
  };
}

const SAMPLE_APP_TSX = `import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useNavigationStore, useUiStore } from "@/stores";

export function FiloWorkspace() {
  const page = useNavigationStore((s) => s.page);
  const theme = useUiStore((s) => s.theme);

  return (
    <QueryClientProvider client={queryClient}>
      <main data-page={page} data-theme={theme} className="h-screen w-screen">
        {/* Filo Desktop Shell */}
      </main>
    </QueryClientProvider>
  );
}
`;

const SAMPLE_STORAGE_RS = `use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageEntry {
    pub name: String,
    pub logical_path: String,
    pub size: Option<u64>,
    pub is_dir: bool,
}

pub fn normalize_logical_path(input: &str) -> PathBuf {
    let trimmed = input.trim_matches('/');
    PathBuf::from(trimmed)
}
`;

const SAMPLE_README_MD = `# Filo Desktop

Filo is a fast, native-feeling cross-storage file manager & photography culling workstation built with **Tauri v2**, **Rust**, **React 19**, and **Tailwind CSS v4**.

## Connected Storage Backends

- **Local Filesystem**: Native macOS / Windows / Linux browsing with Finder-like shortcuts
- **S3 / Aliyun OSS / TOS**: Virtual prefix browsing, versioning, presigned share links, and ACL/metadata management
- **SFTP / SMB / FTP**: High-throughput remote NAS management with host-key verification
- **Photography Workflow**: Instant RAW+JPG pairing, AF focus inspection, 0-5 star ratings, pick/reject flags, and Lightroom Classic handoff
`;

const SAMPLE_CARGO_TOML = `[workspace]
members = ["crates/core", "crates/providers", "apps/desktop/src-tauri"]
resolver = "2"

[workspace.package]
version = "0.1.26"
edition = "2024"
license = "MIT"
`;

const SAMPLE_PACKAGE_JSON = `{
  "name": "@filo/desktop",
  "version": "0.1.26",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite --host 127.0.0.1",
    "build": "tsc -b && vite build",
    "check": "tsc -b --pretty false"
  }
}
`;

const SAMPLE_ENV = `# Local development configuration
FILO_LOG_LEVEL=debug
FILO_PREVIEW_CACHE_MAX_MIB=512
FILO_S3_ENDPOINT=https://oss-cn-hangzhou.aliyuncs.com
FILO_NAS_HOST=192.168.1.20
`;

const SAMPLE_GITIGNORE = `node_modules/
dist/
target/
.DS_Store
*.log
.env.local
`;

const SAMPLE_DESIGN_TOKENS_JSON = `{
  "brand": {
    "sky500": "#639FDF",
    "sky600": "#4E7FB2"
  },
  "layout": {
    "topbarHeight": 44,
    "sidebarDefaultWidth": 220,
    "inspectorDefaultWidth": 280,
    "tableRowHeight": 32
  }
}
`;

const SAMPLE_PROD_TOML = `[storage]
bucket = "filo-prod-assets"
region = "cn-hangzhou"
versioning = true
max_concurrent_uploads = 4

[cdn]
origin = "https://cdn.filo.app"
cache_control = "public, max-age=31536000, immutable"
`;

const SAMPLE_FEATURE_FLAGS_JSON = `{
  "darkTheme": true,
  "commandPalette": true,
  "virtualizedFileTable": true,
  "ewmaTransferSpeed": true,
  "photoAfFocusOverlay": true
}
`;

const PHOTO_METADATA: Array<{
  filename: string;
  captureDate: string;
  captureTime: string;
  rating: number;
  flag: PhotoFlag;
  focus: PhotoFocus;
  exif: MockPhotoExif;
  rawSize: number;
  jpgSize: number;
}> = [
  {
    filename: "DSC_8001",
    captureDate: "2026-12-08",
    captureTime: "2026-12-08T06:42:18+09:00",
    rating: 5,
    flag: "pick",
    focus: { x: 0.56, y: 0.41, width: 0.06, height: 0.08 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 50mm f/1.2 S", shutter: "1/1000s", aperture: "f/1.8", iso: 100, focalLength: "50mm" },
    rawSize: 52_428_800,
    jpgSize: 11_820_400,
  },
  {
    filename: "DSC_8002",
    captureDate: "2026-12-08",
    captureTime: "2026-12-08T18:14:05+09:00",
    rating: 5,
    flag: "pick",
    focus: { x: 0.49, y: 0.35, width: 0.05, height: 0.06 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 50mm f/1.2 S", shutter: "1/250s", aperture: "f/1.2", iso: 400, focalLength: "50mm" },
    rawSize: 54_912_000,
    jpgSize: 12_410_200,
  },
  {
    filename: "DSC_8003",
    captureDate: "2026-12-08",
    captureTime: "2026-12-08T19:08:44+09:00",
    rating: 4,
    flag: "pick",
    focus: { x: 0.51, y: 0.52, width: 0.07, height: 0.07 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 35mm f/1.4", shutter: "1/125s", aperture: "f/2.0", iso: 800, focalLength: "35mm" },
    rawSize: 51_104_000,
    jpgSize: 10_950_000,
  },
  {
    filename: "DSC_8004",
    captureDate: "2026-12-09",
    captureTime: "2026-12-09T16:51:22+09:00",
    rating: 4,
    flag: "none",
    focus: { x: 0.52, y: 0.4, width: 0.06, height: 0.08 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 24-70mm f/2.8 S", shutter: "1/2000s", aperture: "f/4.0", iso: 64, focalLength: "28mm" },
    rawSize: 49_820_000,
    jpgSize: 9_840_000,
  },
  {
    filename: "DSC_8005",
    captureDate: "2026-12-09",
    captureTime: "2026-12-09T13:20:11+09:00",
    rating: 3,
    flag: "none",
    focus: { x: 0.46, y: 0.32, width: 0.08, height: 0.07 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 24-70mm f/2.8 S", shutter: "1/800s", aperture: "f/5.6", iso: 100, focalLength: "42mm" },
    rawSize: 47_600_000,
    jpgSize: 8_910_000,
  },
  {
    filename: "DSC_8006",
    captureDate: "2026-12-09",
    captureTime: "2026-12-09T22:15:39+09:00",
    rating: 5,
    flag: "pick",
    focus: { x: 0.68, y: 0.49, width: 0.05, height: 0.05 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 14-24mm f/2.8 S", shutter: "8s", aperture: "f/2.8", iso: 1600, focalLength: "16mm" },
    rawSize: 58_320_000,
    jpgSize: 13_120_000,
  },
  {
    filename: "DSC_8007",
    captureDate: "2026-12-10",
    captureTime: "2026-12-10T10:05:19+09:00",
    rating: 2,
    flag: "reject",
    focus: { x: 0.47, y: 0.36, width: 0.06, height: 0.06 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 50mm f/1.2 S", shutter: "1/500s", aperture: "f/1.4", iso: 200, focalLength: "50mm" },
    rawSize: 50_210_000,
    jpgSize: 9_420_000,
  },
  {
    filename: "DSC_8008",
    captureDate: "2026-12-10",
    captureTime: "2026-12-10T08:30:55+09:00",
    rating: 4,
    flag: "pick",
    focus: { x: 0.36, y: 0.56, width: 0.06, height: 0.06 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 70-200mm f/2.8 VR S", shutter: "1/1600s", aperture: "f/4.0", iso: 64, focalLength: "135mm" },
    rawSize: 53_400_000,
    jpgSize: 11_200_000,
  },
  {
    filename: "DSC_8009",
    captureDate: "2026-12-10",
    captureTime: "2026-12-10T20:48:10+09:00",
    rating: 3,
    flag: "none",
    focus: { x: 0.51, y: 0.55, width: 0.05, height: 0.06 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 50mm f/1.2 S", shutter: "1/160s", aperture: "f/1.8", iso: 1250, focalLength: "50mm" },
    rawSize: 55_100_000,
    jpgSize: 12_040_000,
  },
  {
    filename: "DSC_8010",
    captureDate: "2026-12-11",
    captureTime: "2026-12-11T15:12:03+09:00",
    rating: 0,
    flag: "none",
    focus: { x: 0.72, y: 0.58, width: 0.06, height: 0.06 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 24-70mm f/2.8 S", shutter: "1/1250s", aperture: "f/5.6", iso: 100, focalLength: "32mm" },
    rawSize: 48_900_000,
    jpgSize: 8_750_000,
  },
  {
    filename: "DSC_8011",
    captureDate: "2026-12-11",
    captureTime: "2026-12-11T17:29:47+09:00",
    rating: 1,
    flag: "reject",
    focus: { x: 0.5, y: 0.44, width: 0.07, height: 0.07 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 24-70mm f/2.8 S", shutter: "1/60s", aperture: "f/2.8", iso: 640, focalLength: "24mm" },
    rawSize: 49_300_000,
    jpgSize: 9_120_000,
  },
  {
    filename: "DSC_8012",
    captureDate: "2026-12-11",
    captureTime: "2026-12-11T23:41:30+09:00",
    rating: 4,
    flag: "pick",
    focus: { x: 0.44, y: 0.48, width: 0.05, height: 0.05 },
    exif: { camera: "Nikon Z8", lens: "NIKKOR Z 14-24mm f/2.8 S", shutter: "15s", aperture: "f/2.8", iso: 3200, focalLength: "14mm" },
    rawSize: 59_120_000,
    jpgSize: 13_540_000,
  },
];

function createInitialState(): MockState {
  const volumes: Volume[] = [
    {
      id: "vol-local-mac",
      connection_id: "conn-local-mac",
      name: "MacBook Pro 本地盘",
      read_only: false,
      root: { type: "local", root_path: "/Users/leo/Projects" },
      capabilities: {
        hierarchy: "native_directory",
        rename: "atomic",
        create_directory: true,
        write: true,
        delete: true,
        trash: true,
        native_open: true,
        native_copy: true,
      },
    },
    {
      id: "vol-s3-oss",
      connection_id: "conn-s3-oss",
      name: "Production Assets (OSS)",
      read_only: false,
      root: { type: "s3", bucket: "filo-prod-assets", prefix: "" },
      capabilities: {
        hierarchy: "virtual_prefix",
        rename: "copy_then_delete",
        create_directory: true,
        write: true,
        delete: true,
        trash: false,
        native_open: false,
        native_copy: true,
      },
    },
    {
      id: "vol-sftp-nas",
      connection_id: "conn-sftp-nas",
      name: "Studio NAS (SFTP)",
      read_only: false,
      root: { type: "remote", path: "/volume1/media" },
      capabilities: {
        hierarchy: "native_directory",
        rename: "atomic",
        create_directory: true,
        write: true,
        delete: true,
        trash: false,
        native_open: false,
        native_copy: false,
      },
    },
  ];

  const connections: Connection[] = [
    {
      id: "conn-local-mac",
      name: "MacBook Pro 本地盘",
      provider: "local_fs",
      config: {
        provider: null,
        endpoint: null,
        region: "",
        force_path_style: false,
      },
    },
    {
      id: "conn-s3-oss",
      credential_ref: "oss:filo-prod-assets",
      name: "Production Assets (OSS)",
      provider: "s3",
      config: {
        provider: "oss",
        endpoint: "https://oss-cn-hangzhou.aliyuncs.com",
        region: "cn-hangzhou",
        force_path_style: false,
      },
    },
    {
      id: "conn-sftp-nas",
      credential_ref: "sftp:192.168.1.20:22",
      name: "Studio NAS (SFTP)",
      provider: "remote",
      config: {
        provider: null,
        endpoint: null,
        region: "",
        force_path_style: false,
        protocol: "sftp",
        host: "192.168.1.20",
        port: 22,
        share: "",
        known_hosts: "~/.ssh/known_hosts",
      },
    },
  ];

  const nodes = new Map<string, MockNode[]>();

  // 1. Local volume tree
  nodes.set("vol-local-mac", [
    makeNode("vol-local-mac", "filo-desktop", "directory", null, "2026-12-12T09:40:00Z"),
    makeNode("vol-local-mac", "design-assets", "directory", null, "2026-12-11T17:15:00Z"),
    makeNode("vol-local-mac", "docs", "directory", null, "2026-12-10T14:22:00Z"),
    makeNode("vol-local-mac", "shoots-2026", "directory", null, "2026-12-11T22:05:00Z"),
    makeNode("vol-local-mac", ".env", "file", SAMPLE_ENV.length, "2026-12-12T08:10:00Z", {
      textContent: SAMPLE_ENV,
    }),
    makeNode("vol-local-mac", ".gitignore", "file", SAMPLE_GITIGNORE.length, "2026-12-01T10:00:00Z", {
      textContent: SAMPLE_GITIGNORE,
    }),
    makeNode("vol-local-mac", "README.md", "file", SAMPLE_README_MD.length, "2026-12-12T09:12:00Z", {
      textContent: SAMPLE_README_MD,
    }),
    makeNode("vol-local-mac", "Cargo.toml", "file", SAMPLE_CARGO_TOML.length, "2026-12-11T20:30:00Z", {
      textContent: SAMPLE_CARGO_TOML,
    }),
    makeNode("vol-local-mac", "package.json", "file", SAMPLE_PACKAGE_JSON.length, "2026-12-12T09:05:00Z", {
      textContent: SAMPLE_PACKAGE_JSON,
    }),
    makeNode("vol-local-mac", "architecture-overview.pdf", "file", 1_428_920, "2026-12-09T11:45:00Z", {
      pdfMeta: {
        title: "Filo Architecture Overview",
        subtitle: "Multi-Storage Core, Transfer Engine & Photography Pipeline",
      },
    }),
    makeNode("vol-local-mac", "hero-banner.png", "file", 2_845_120, "2026-12-11T16:40:00Z", {
      imageSceneId: "hero-banner",
    }),
    makeNode("vol-local-mac", "archive-v0.1.26.tar.gz", "file", 48_920_112, "2026-12-08T19:00:00Z"),

    // filo-desktop/
    makeNode("vol-local-mac", "filo-desktop/src", "directory", null, "2026-12-12T09:38:00Z"),
    makeNode("vol-local-mac", "filo-desktop/src/App.tsx", "file", SAMPLE_APP_TSX.length, "2026-12-12T09:36:00Z", {
      textContent: SAMPLE_APP_TSX,
    }),
    makeNode("vol-local-mac", "filo-desktop/src/storage_service.rs", "file", SAMPLE_STORAGE_RS.length, "2026-12-12T09:18:00Z", {
      textContent: SAMPLE_STORAGE_RS,
    }),
    makeNode("vol-local-mac", "filo-desktop/tsconfig.json", "file", 542, "2026-12-12T09:30:00Z", {
      textContent: `{\n  "compilerOptions": {\n    "strict": true,\n    "paths": { "@/*": ["./src/*"] }\n  }\n}\n`,
    }),

    // design-assets/
    makeNode("vol-local-mac", "design-assets/brand-mark.svg", "file", 12_480, "2026-12-10T10:15:00Z", {
      imageSceneId: "brand-mark",
    }),
    makeNode("vol-local-mac", "design-assets/light-shell-mockup.png", "file", 1_940_220, "2026-12-11T15:30:00Z", {
      imageSceneId: "light-shell",
    }),
    makeNode("vol-local-mac", "design-assets/dark-shell-mockup.png", "file", 2_104_800, "2026-12-11T15:32:00Z", {
      imageSceneId: "dark-shell",
    }),
    makeNode("vol-local-mac", "design-assets/sunset-mountain.jpg", "file", 4_215_900, "2026-12-09T18:20:00Z", {
      imageSceneId: "sunset-mountain",
    }),
    makeNode("vol-local-mac", "design-assets/tokyo-street.jpg", "file", 3_812_440, "2026-12-09T21:10:00Z", {
      imageSceneId: "tokyo-street",
    }),

    // docs/
    makeNode("vol-local-mac", "docs/design-tokens.json", "file", SAMPLE_DESIGN_TOKENS_JSON.length, "2026-12-11T12:00:00Z", {
      textContent: SAMPLE_DESIGN_TOKENS_JSON,
    }),
    makeNode("vol-local-mac", "docs/product-brief.pdf", "file", 984_320, "2026-12-07T09:20:00Z", {
      pdfMeta: {
        title: "Filo 2026 Product Brief",
        subtitle: "Design System, Dark Theme & Browser Mock Verification Spec",
      },
    }),

    // shoots-2026/
    makeNode("vol-local-mac", "shoots-2026/kyoto-winter", "directory", null, "2026-12-11T22:00:00Z"),
    ...PHOTO_METADATA.slice(0, 6).map((meta, idx) =>
      makeNode(
        "vol-local-mac",
        `shoots-2026/kyoto-winter/${meta.filename}.JPG`,
        "file",
        meta.jpgSize,
        meta.captureTime,
        { imageSceneId: PHOTO_SCENES[idx].id },
      ),
    ),
  ]);

  // 2. S3 (Aliyun OSS) volume tree
  nodes.set("vol-s3-oss", [
    makeNode("vol-s3-oss", "releases", "virtual_prefix", null, "2026-12-12T08:00:00Z"),
    makeNode("vol-s3-oss", "media", "virtual_prefix", null, "2026-12-11T19:45:00Z"),
    makeNode("vol-s3-oss", "configs", "virtual_prefix", null, "2026-12-12T07:30:00Z"),
    makeNode("vol-s3-oss", "backups", "virtual_prefix", null, "2026-12-12T03:00:00Z"),
    makeNode("vol-s3-oss", "manifest.json", "file", 4_820, "2026-12-12T08:02:00Z", {
      etag: '"9e2c14f8a6b01f2d8c7b3a11"',
      textContent: `{\n  "latest": "0.1.26",\n  "bucket": "filo-prod-assets",\n  "region": "cn-hangzhou",\n  "artifacts": ["filo-0.1.26-arm64.dmg", "filo-0.1.26-x64.msi"]\n}\n`,
    }),
    makeNode("vol-s3-oss", "releases/filo-0.1.26-arm64.dmg", "file", 50_960_793, "2026-12-12T07:55:00Z", {
      etag: '"a41b77c2d9910e52f11a98c0"',
    }),
    makeNode("vol-s3-oss", "releases/filo-0.1.26-x64.msi", "file", 54_630_809, "2026-12-12T07:56:00Z", {
      etag: '"b82c88d3ea021f63022ba9d1"',
    }),
    makeNode("vol-s3-oss", "releases/checksums.sha256", "file", 312, "2026-12-12T07:57:00Z", {
      etag: '"c93d99e4fb132074133cbae2"',
      textContent:
        "7d91e2f4b8c3a0194e55f0a21c840b7c2d6e1f89  filo-0.1.26-arm64.dmg\n3a45b1c2d9e0f876543210abcdef0123456789ab  filo-0.1.26-x64.msi\n",
    }),
    makeNode("vol-s3-oss", "media/hero-4k.webp", "file", 3_420_190, "2026-12-11T19:40:00Z", {
      etag: '"d04e00f50c243185244dcbf3"',
      imageSceneId: "hero-4k",
    }),
    makeNode("vol-s3-oss", "media/product-demo-poster.jpg", "file", 2_180_500, "2026-12-11T19:42:00Z", {
      etag: '"e15f11061d354296355edcg4"',
      imageSceneId: "demo-poster",
    }),
    makeNode("vol-s3-oss", "configs/production.toml", "file", SAMPLE_PROD_TOML.length, "2026-12-12T07:30:00Z", {
      etag: '"f26022172e4653a7466fedh5"',
      textContent: SAMPLE_PROD_TOML,
    }),
    makeNode("vol-s3-oss", "configs/feature-flags.json", "file", SAMPLE_FEATURE_FLAGS_JSON.length, "2026-12-12T07:31:00Z", {
      etag: '"037133283f5764b85770fei6"',
      textContent: SAMPLE_FEATURE_FLAGS_JSON,
    }),
    makeNode("vol-s3-oss", "backups/db-2026-12-12.sql.gz", "file", 195_454_566, "2026-12-12T03:00:00Z", {
      etag: '"14824439406875c968810fj7"',
    }),
  ]);

  // 3. SFTP NAS volume tree
  nodes.set("vol-sftp-nas", [
    makeNode("vol-sftp-nas", "Photography", "directory", null, "2026-12-11T23:50:00Z"),
    makeNode("vol-sftp-nas", "Video-RAW", "directory", null, "2026-12-10T21:15:00Z"),
    makeNode("vol-sftp-nas", "Shared-Team", "directory", null, "2026-12-12T06:10:00Z"),
    makeNode("vol-sftp-nas", ".DS_Store", "file", 6_148, "2026-12-11T12:00:00Z"),
    makeNode("vol-sftp-nas", ".nas-sync-state", "file", 128, "2026-12-12T09:00:00Z", {
      textContent: `{"lastSync":"2026-12-12T09:00:00Z","healthy":true}\n`,
    }),
    makeNode("vol-sftp-nas", "NAS-README.md", "file", 412, "2026-12-04T09:00:00Z", {
      textContent: `# Studio NAS (/volume1/media)\n\nPrimary 10GbE media archive for Kyoto shoots, ProRes footage, and shared design docs.\n`,
    }),
    makeNode("vol-sftp-nas", "Photography/2026-12-Kyoto", "directory", null, "2026-12-11T23:45:00Z"),
    ...PHOTO_METADATA.map((meta, idx) =>
      makeNode(
        "vol-sftp-nas",
        `Photography/2026-12-Kyoto/${meta.filename}.NEF`,
        "file",
        meta.rawSize,
        meta.captureTime,
        { imageSceneId: PHOTO_SCENES[idx].id },
      ),
    ),
    makeNode("vol-sftp-nas", "Video-RAW/A001_C012_PRO.mov", "file", 1_524_713_390, "2026-12-10T21:12:00Z"),
    makeNode("vol-sftp-nas", "Shared-Team/Q4-Roadmap.pdf", "file", 2_310_400, "2026-12-12T06:08:00Z", {
      pdfMeta: {
        title: "Studio Q4 Delivery Roadmap",
        subtitle: "Media Pipeline, OSS Distribution & Color Grading Milestones",
      },
    }),
    makeNode("vol-sftp-nas", "Shared-Team/color-grading-lut.cube", "file", 1_048_576, "2026-12-08T14:00:00Z", {
      textContent: `TITLE "Kyoto Warm Film"\nLUT_3D_SIZE 33\n0.000000 0.000000 0.000000\n`,
    }),
  ]);

  // Realistic transfer jobs: 1 running, 1 queued, 2 completed, 1 failed
  const transfers: TransferJob[] = [
    {
      id: "job-running-1",
      kind: "copy",
      source: makeLocator("vol-local-mac", "shoots-2026/kyoto-winter/DSC_8001.JPG"),
      destination: makeLocator("vol-s3-oss", "media/kyoto-winter-export.zip"),
      state: "running",
      bytes_total: 268_435_456, // 256 MB
      bytes_transferred: 112_721_920, // ~42%
      error_code: null,
      error_message: null,
      created_at: "2026-12-12T10:22:10Z",
      updated_at: "2026-12-12T10:25:42Z",
    },
    {
      id: "job-queued-1",
      kind: "copy",
      source: makeLocator("vol-sftp-nas", "Video-RAW/A001_C012_PRO.mov"),
      destination: makeLocator("vol-local-mac", "shoots-2026/A001_C012_PRO.mov"),
      state: "queued",
      bytes_total: 1_524_713_390,
      bytes_transferred: 0,
      error_code: null,
      error_message: null,
      created_at: "2026-12-12T10:24:05Z",
      updated_at: "2026-12-12T10:24:05Z",
    },
    {
      id: "job-completed-1",
      kind: "copy",
      source: makeLocator("vol-local-mac", "archive-v0.1.26.tar.gz"),
      destination: makeLocator("vol-s3-oss", "releases/filo-0.1.26-arm64.dmg"),
      state: "completed",
      bytes_total: 50_960_793,
      bytes_transferred: 50_960_793,
      error_code: null,
      error_message: null,
      created_at: "2026-12-12T09:50:12Z",
      updated_at: "2026-12-12T09:51:04Z",
    },
    {
      id: "job-completed-2",
      kind: "move",
      source: makeLocator("vol-local-mac", "docs/design-tokens.json"),
      destination: makeLocator("vol-s3-oss", "configs/feature-flags.json"),
      state: "completed",
      bytes_total: 14_820,
      bytes_transferred: 14_820,
      error_code: null,
      error_message: null,
      created_at: "2026-12-12T09:15:00Z",
      updated_at: "2026-12-12T09:15:02Z",
    },
    {
      id: "job-failed-1",
      kind: "copy",
      source: makeLocator("vol-sftp-nas", "Photography/2026-12-Kyoto/DSC_8006.NEF"),
      destination: makeLocator("vol-s3-oss", "backups/DSC_8006.NEF"),
      state: "failed",
      bytes_total: 58_320_000,
      bytes_transferred: 21_495_808,
      error_code: "timeout",
      error_message: "连接 Studio NAS 超时（15s），可点击重试继续传输",
      created_at: "2026-12-12T09:42:30Z",
      updated_at: "2026-12-12T09:43:11Z",
    },
  ];

  // Photography catalog with 12 distinct photos
  const photoExif = new Map<string, MockPhotoExif>();
  const photoFocus = new Map<string, PhotoFocus>();
  const photos: Photo[] = PHOTO_METADATA.map((meta, idx) => {
    const id = `photo-${String(idx + 1).padStart(2, "0")}`;
    photoExif.set(id, meta.exif);
    photoFocus.set(id, meta.focus);
    return {
      id,
      archive_id: "arch-kyoto-2026",
      original_path: `DCIM/100NCZ_8/${meta.filename}.NEF`,
      capture_date: meta.captureDate,
      capture_time: meta.captureTime,
      capture_time_loaded: true,
      issues: [],
      files: [
        {
          id: `${id}-jpg`,
          kind: "jpg",
          original_name: `${meta.filename}.JPG`,
          path: `shoots-2026/kyoto-winter/${meta.filename}.JPG`,
          sha256: `sha256-jpg-${id}`,
          size: meta.jpgSize,
          verified: true,
          error: null,
        },
        {
          id: `${id}-raw`,
          kind: "raw",
          original_name: `${meta.filename}.NEF`,
          path: `Photography/2026-12-Kyoto/${meta.filename}.NEF`,
          sha256: `sha256-raw-${id}`,
          size: meta.rawSize,
          verified: true,
          error: null,
        },
      ],
      rating: meta.rating,
      flag: meta.flag,
      excluded: false,
      revision: 1,
      xmp_hash: `xmp-${id}-v1`,
      xmp_synced_revision: 1,
    };
  });

  const reviewSession: PhotoSession = {
    id: "review-kyoto-2026",
    archive_id: "arch-kyoto-2026",
    name: "京都冬季外拍 · Nikon Z8",
    card_name: "NIKON_Z8_CF",
    created_at: "2026-12-11T23:55:00Z",
    source: makeLocator("vol-local-mac", "shoots-2026/kyoto-winter"),
    directory: makeLocator("vol-local-mac", "shoots-2026/kyoto-winter"),
    photo_ids: photos.map((p) => p.id),
    revision: 3,
    synced_revision: 3,
    nas_hash: "nas-kyoto-v3",
    sync_error: null,
    handed_off: false,
    last_export: null,
    position: {
      current: photos[0].id,
      sort: "capture_asc",
      filter: "all",
      minimum_rating: 0,
      auto_advance: true,
      raw_only: false,
    },
    undo: [],
    layout: "date",
    keep_hierarchy: false,
  };

  const s3Versioning = new Map<string, "Enabled" | "Suspended" | "Disabled">([
    ["filo-prod-assets", "Enabled"],
  ]);

  const s3Metadata = new Map<string, Properties>([
    [
      "manifest.json",
      {
        etag: '"9e2c14f8a6b01f2d8c7b3a11"',
        content_type: "application/json",
        metadata: { "x-amz-meta-release": "0.1.26", "x-amz-meta-owner": "filo-ci" },
      },
    ],
  ]);

  const s3Tags = new Map<string, Record<string, string>>([
    ["manifest.json", { env: "production", service: "filo-desktop" }],
  ]);

  const s3Acl = new Map([
    [
      "manifest.json",
      {
        owner: "filo-prod-owner",
        canned: "private",
        grants: [{ grantee: "filo-prod-owner", permission: "FULL_CONTROL" }],
      },
    ],
  ]);

  const s3Versions = new Map<string, ObjectVersion[]>([
    [
      "manifest.json",
      [
        {
          key: "manifest.json",
          version_id: "v0126-current-8a2f",
          latest: true,
          delete_marker: false,
          size: 4_820,
          modified: "2026-12-12T08:02:00Z",
        },
        {
          key: "manifest.json",
          version_id: "v0125-prev-3d11",
          latest: false,
          delete_marker: false,
          size: 4_610,
          modified: "2026-12-05T11:20:00Z",
        },
      ],
    ],
  ]);

  return {
    volumes,
    connections,
    nodes,
    stamps: new Map(),
    transfers,
    transferSettings: {
      upload_kib_per_second: 0,
      download_kib_per_second: 0,
    },
    previewCache: {
      settings: {
        max_bytes: 512 * 1024 * 1024, // 512 MiB
        max_age_days: 30,
      },
      used_bytes: 142 * 1024 * 1024, // 142 MiB
      directory: "/Users/leo/Library/Caches/com.filo.desktop/previews",
      item_count: 318,
    },
    credentialStatus: {
      mode: "plain",
      locked: false,
      legacy_import_available: false,
    },
    removableVolumes: [
      {
        id: "card-nikon-z8-cf",
        drive_letter: "NIKON_Z8_CF",
        path: "/Volumes/NIKON_Z8_CF/",
        label: "NIKON_Z8_CF",
        file_system: "exFAT",
        volume_serial: "Z8CF-2026-8841",
        size: 128 * 1024 * 1024 * 1024, // 128 GB
        free_bytes: Math.round(128 * 1024 * 1024 * 1024 * 0.62),
        has_dcim: true,
        removable: true,
      },
    ],
    searches: new Map(),
    s3Versioning,
    s3Metadata,
    s3Tags,
    s3Acl,
    s3Versions,
    photos,
    photoExif,
    photoFocus,
    photoSessions: [structuredClone(reviewSession)],
    reviewSessions: [reviewSession],
    reviewUndo: new Map(),
    nextId: 100,
  };
}

let state: MockState = createInitialState();
let liveTickerStarted = false;

function ensureLiveTransferTicker(): void {
  if (liveTickerStarted || typeof window === "undefined") return;
  liveTickerStarted = true;
  window.setInterval(() => {
    const running = state.transfers.find((job) => job.id === "job-running-1");
    if (!running || running.state !== "running" || !running.bytes_total) return;
    // Advance smoothly at ~10-14 MB/s and wrap gracefully near 94% so screenshots
    // and live transfer monitors always observe an active, realistic speed curve.
    const stepBytes = Math.round((9.5 + Math.sin(Date.now() / 1800) * 2.5) * 1024 * 1024);
    let nextBytes = running.bytes_transferred + stepBytes;
    const cap = Math.round(running.bytes_total * 0.94);
    if (nextBytes >= cap) {
      nextBytes = Math.round(running.bytes_total * 0.28);
    }
    running.bytes_transferred = nextBytes;
    running.updated_at = new Date().toISOString();
  }, 1000);
}

/** Reset the in-memory mock backend to its initial seeded state (useful for tests). */
export function resetMockState(): void {
  state = createInitialState();
}

/** Expose EXIF metadata for a mock photo ID (used by mock photography views/tests). */
export function getMockPhotoExif(photoId: string): MockPhotoExif | null {
  return state.photoExif.get(photoId) ?? null;
}

function nextId(prefix: string): string {
  state.nextId += 1;
  return `${prefix}-${state.nextId}`;
}

function bumpStamp(volumeId: string, dirPath: string): void {
  const key = `${volumeId}:${dirPath}`;
  state.stamps.set(key, (state.stamps.get(key) ?? 1) + 1);
}

function getVolumeNodes(volumeId: string): MockNode[] {
  const list = state.nodes.get(volumeId);
  if (!list) throw new Error(`存储空间不存在：${volumeId}`);
  return list;
}

function directChildren(volumeId: string, dirPath: string): MockNode[] {
  const normalizedDir = dirPath.replace(/^\/+|\/+$/g, "");
  return getVolumeNodes(volumeId).filter(
    (node) => parentPath(node.entry.locator.logical_path) === normalizedDir,
  );
}

function sortEntries(
  entries: Entry[],
  sort: EntrySort,
  direction: "asc" | "desc" = "asc",
): Entry[] {
  const factor = direction === "desc" ? -1 : 1;
  return [...entries].sort((a, b) => {
    const aDir = a.kind === "directory" || a.kind === "virtual_prefix";
    const bDir = b.kind === "directory" || b.kind === "virtual_prefix";
    if (aDir !== bDir) return aDir ? -1 : 1;

    if (sort === "size") {
      const diff = (a.size ?? -1) - (b.size ?? -1);
      if (diff !== 0) return diff * factor;
    } else if (sort === "modified") {
      const aTime = a.modified_at ? Date.parse(a.modified_at) : 0;
      const bTime = b.modified_at ? Date.parse(b.modified_at) : 0;
      if (aTime !== bTime) return (aTime - bTime) * factor;
    }
    return a.name.localeCompare(b.name, "zh-CN", { numeric: true }) * factor;
  });
}

function findSceneForNode(node: MockNode): SceneSpec {
  if (node.imageSceneId) {
    const fileScene = FILE_IMAGE_SCENES[node.imageSceneId];
    if (fileScene) return fileScene;
    const photoScene = PHOTO_SCENES.find((s) => s.id === node.imageSceneId);
    if (photoScene) return photoScene;
  }
  return FILE_IMAGE_SCENES["sunset-mountain"];
}

function buildPreviewForNode(node: MockNode, thumbnail: boolean): Preview {
  const ext = fileExtension(node.entry.name);
  if (
    ["png", "jpg", "jpeg", "webp", "gif", "svg", "nef", "heic"].includes(ext) ||
    node.imageSceneId
  ) {
    const scene = findSceneForNode(node);
    return {
      kind: "image",
      mime: "image/svg+xml",
      content: getSceneBase64(scene, thumbnail),
      truncated: false,
    };
  }
  if (ext === "pdf" || node.pdfMeta) {
    const meta = node.pdfMeta ?? {
      title: node.entry.name,
      subtitle: "Filo PDF Preview",
    };
    return {
      kind: "pdf",
      mime: "application/pdf",
      content: createSamplePdfBase64(meta.title, meta.subtitle),
      truncated: false,
    };
  }
  const text =
    node.textContent ??
    `// ${node.entry.name}\n// Size: ${node.entry.size ?? 0} bytes\n// Modified: ${node.entry.modified_at ?? "unknown"}\n`;
  return {
    kind: "text",
    mime: "text/plain; charset=utf-8",
    content: text,
    truncated: false,
  };
}

function applyCopyOrMove(
  kind: TransferKind,
  source: Locator,
  destination: Locator,
): void {
  const sourceNodes = getVolumeNodes(source.volume_id);
  const destNodes = getVolumeNodes(destination.volume_id);
  const srcPath = source.logical_path.replace(/^\/+|\/+$/g, "");
  const dstPath = destination.logical_path.replace(/^\/+|\/+$/g, "");
  const matched = sourceNodes.filter(
    (node) =>
      node.entry.locator.logical_path === srcPath ||
      node.entry.locator.logical_path.startsWith(`${srcPath}/`),
  );
  const now = new Date().toISOString();

  for (const node of matched) {
    const suffix = node.entry.locator.logical_path.slice(srcPath.length);
    const targetPath = `${dstPath}${suffix}`;
    const existingIdx = destNodes.findIndex(
      (n) => n.entry.locator.logical_path === targetPath,
    );
    const cloned: MockNode = {
      ...node,
      entry: {
        ...node.entry,
        name: baseName(targetPath),
        locator: makeLocator(destination.volume_id, targetPath),
        modified_at: now,
      },
    };
    if (existingIdx >= 0) destNodes[existingIdx] = cloned;
    else destNodes.push(cloned);
  }

  if (kind === "move" && matched.length > 0) {
    const removed = new Set(matched.map((n) => n.entry.locator.logical_path));
    state.nodes.set(
      source.volume_id,
      sourceNodes.filter((n) => !removed.has(n.entry.locator.logical_path)),
    );
    bumpStamp(source.volume_id, parentPath(srcPath));
  }
  bumpStamp(destination.volume_id, parentPath(dstPath));
}

async function runSimulatedTransfer(
  job: TransferJob,
  channel?: ProgressChannel<TransferJob>,
): Promise<TransferJob> {
  const total = job.bytes_total ?? 1_048_576;
  job.bytes_total = total;
  job.state = "running";
  job.bytes_transferred = Math.round(total * 0.35);
  job.updated_at = new Date().toISOString();
  channel?.onmessage?.({ ...job });

  await new Promise((resolve) => setTimeout(resolve, 60));
  job.bytes_transferred = Math.round(total * 0.8);
  job.updated_at = new Date().toISOString();
  channel?.onmessage?.({ ...job });

  await new Promise((resolve) => setTimeout(resolve, 60));
  applyCopyOrMove(job.kind, job.source, job.destination);
  job.bytes_transferred = total;
  job.state = "completed";
  job.error_code = null;
  job.error_message = null;
  job.updated_at = new Date().toISOString();
  channel?.onmessage?.({ ...job });
  return { ...job };
}

function handleManageS3(locator: Locator, action: S3Action): unknown {
  const volume = state.volumes.find((v) => v.id === locator.volume_id);
  const bucket = volume?.root.type === "s3" ? volume.root.bucket : "filo-prod-assets";
  const key = locator.logical_path;

  switch (action.action) {
    case "storage_overview": {
      const files = getVolumeNodes(locator.volume_id).filter(
        (n) => n.entry.kind === "file",
      );
      const totalSize = files.reduce((sum, n) => sum + (n.entry.size ?? 0), 0);
      return {
        object_count: files.length,
        total_size: totalSize,
        complete: true,
      };
    }
    case "bucket_status":
      return { versioning: state.s3Versioning.get(bucket) ?? "Enabled" };
    case "set_versioning":
      state.s3Versioning.set(bucket, action.enabled ? "Enabled" : "Suspended");
      return {};
    case "create_bucket":
      state.s3Versioning.set(action.name, "Disabled");
      return {};
    case "delete_bucket":
      state.s3Versioning.delete(bucket);
      return {};
    case "versions": {
      const all = Array.from(state.s3Versions.values()).flat();
      const versions = action.exact ? all.filter((v) => v.key === key) : all;
      const page: VersionPage = {
        versions,
        next_key: null,
        next_version: null,
      };
      return page;
    }
    case "delete_version": {
      const list = state.s3Versions.get(key) ?? [];
      state.s3Versions.set(
        key,
        list.filter((v) => v.version_id !== action.version),
      );
      return {};
    }
    case "restore_version": {
      const list = state.s3Versions.get(key) ?? [];
      const found = list.find((v) => v.version_id === action.version);
      if (found) {
        for (const item of list) item.latest = false;
        list.unshift({
          ...found,
          version_id: nextId("v-restored"),
          latest: true,
          modified: new Date().toISOString(),
        });
      }
      return {};
    }
    case "share": {
      const vq = action.version ? `&versionId=${encodeURIComponent(action.version)}` : "";
      return {
        url: `https://${bucket}.oss-cn-hangzhou.aliyuncs.com/${encodeURI(key)}?Expires=${Math.floor(Date.now() / 1000) + action.expires}&Signature=mock-filo-sig${vq}`,
      };
    }
    case "properties":
      return (
        state.s3Metadata.get(key) ?? {
          etag: '"mock-etag-001"',
          content_type: "application/octet-stream",
          metadata: {},
        }
      );
    case "set_metadata":
      state.s3Metadata.set(key, {
        etag: action.etag,
        content_type: action.content_type,
        metadata: { ...action.metadata },
      });
      return {};
    case "tags":
      return state.s3Tags.get(key) ?? {};
    case "set_tags":
      state.s3Tags.set(key, { ...action.tags });
      return {};
    case "acl":
      return (
        state.s3Acl.get(key) ?? {
          owner: "filo-prod-owner",
          canned: "private",
          grants: [{ grantee: "filo-prod-owner", permission: "FULL_CONTROL" }],
        }
      );
    case "set_acl":
      state.s3Acl.set(key, {
        owner: "filo-prod-owner",
        canned: action.acl,
        grants: [{ grantee: "filo-prod-owner", permission: "FULL_CONTROL" }],
      });
      return {};
  }
}

function matchesExportFilter(photo: Photo, filter: PhotoExportFilter): boolean {
  if (filter.flag !== null && photo.flag !== filter.flag) return false;
  if (filter.rating_mode === "at_least") return photo.rating >= filter.rating;
  if (filter.rating_mode === "exactly") return photo.rating === filter.rating;
  if (filter.rating_mode === "at_most") return photo.rating <= filter.rating;
  return true;
}

/**
 * Stateful in-memory Tauri IPC mock handler for browser development and E2E verification.
 */
export async function mockInvoke<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  ensureLiveTransferTicker();

  switch (command) {
    // --- Volumes & Connections ---
    case "list_volumes":
      return structuredClone(state.volumes) as T;

    case "list_connections":
      return structuredClone(state.connections) as T;

    case "create_local_storage": {
      const readOnly = Boolean(args.readOnly);
      const id = nextId("vol-local");
      const connId = nextId("conn-local");
      const volume: Volume = {
        id,
        connection_id: connId,
        name: `本地目录 ${state.volumes.length + 1}`,
        read_only: readOnly,
        root: { type: "local", root_path: `/Users/leo/Folder-${state.nextId}` },
        capabilities: {
          hierarchy: "native_directory",
          rename: "atomic",
          create_directory: !readOnly,
          write: !readOnly,
          delete: !readOnly,
          trash: !readOnly,
          native_open: true,
          native_copy: true,
        },
      };
      state.volumes.push(volume);
      state.connections.push({
        id: connId,
        name: volume.name,
        provider: "local_fs",
        config: { provider: null, endpoint: null, region: "", force_path_style: false },
      });
      state.nodes.set(id, []);
      return structuredClone(volume) as T;
    }

    case "update_local_storage": {
      const volumeId = String(args.volumeId ?? "");
      const volume = state.volumes.find((v) => v.id === volumeId);
      if (!volume) return null as T;
      if (typeof args.name === "string" && args.name.trim()) {
        volume.name = args.name.trim();
      }
      if (typeof args.readOnly === "boolean") {
        volume.read_only = args.readOnly;
      }
      const { capabilities: _unused, ...rest } = volume;
      void _unused;
      return structuredClone(rest) as T;
    }

    case "remove_local_storage": {
      const volumeId = String(args.volumeId ?? "");
      const volume = state.volumes.find((v) => v.id === volumeId);
      state.volumes = state.volumes.filter((v) => v.id !== volumeId);
      if (volume) {
        state.connections = state.connections.filter(
          (c) => c.id !== volume.connection_id,
        );
      }
      state.nodes.delete(volumeId);
      return undefined as T;
    }

    case "save_s3_storage": {
      const volumeId = args.volumeId as string | null;
      const input = args.input as S3Input;
      const existing = volumeId
        ? state.volumes.find((v) => v.id === volumeId)
        : undefined;
      if (existing) {
        existing.name = input.name;
        existing.read_only = input.read_only;
        existing.root = { type: "s3", bucket: input.bucket, prefix: input.prefix };
        const conn = state.connections.find((c) => c.id === existing.connection_id);
        if (conn) {
          conn.name = input.name;
          conn.config = { ...conn.config, ...input.config };
        }
        const { capabilities: _unused, ...rest } = existing;
        void _unused;
        return structuredClone(rest) as T;
      }
      const id = nextId("vol-s3");
      const connId = nextId("conn-s3");
      const created: Volume = {
        id,
        connection_id: connId,
        name: input.name,
        read_only: input.read_only,
        root: { type: "s3", bucket: input.bucket, prefix: input.prefix },
        capabilities: {
          hierarchy: "virtual_prefix",
          rename: "copy_then_delete",
          create_directory: !input.read_only,
          write: !input.read_only,
          delete: !input.read_only,
          trash: false,
          native_open: false,
          native_copy: true,
        },
      };
      state.volumes.push(created);
      state.connections.push({
        id: connId,
        name: input.name,
        provider: "s3",
        config: { ...input.config },
      });
      state.nodes.set(id, []);
      const { capabilities: _unused, ...rest } = created;
      void _unused;
      return structuredClone(rest) as T;
    }

    case "test_s3_connection":
    case "test_remote_connection":
      return undefined as T;

    case "save_remote_storage": {
      const volumeId = args.volumeId as string | null;
      const input = args.input as RemoteInput;
      const existing = volumeId
        ? state.volumes.find((v) => v.id === volumeId)
        : undefined;
      if (existing) {
        existing.name = input.name;
        existing.read_only = input.read_only;
        existing.root = { type: "remote", path: input.path };
        const conn = state.connections.find((c) => c.id === existing.connection_id);
        if (conn) {
          conn.name = input.name;
          conn.config = {
            ...conn.config,
            protocol: input.protocol,
            host: input.host,
            port: input.port,
            share: input.share,
            known_hosts: input.known_hosts,
          };
        }
        const { capabilities: _unused, ...rest } = existing;
        void _unused;
        return structuredClone(rest) as T;
      }
      const id = nextId("vol-remote");
      const connId = nextId("conn-remote");
      const created: Volume = {
        id,
        connection_id: connId,
        name: input.name,
        read_only: input.read_only,
        root: { type: "remote", path: input.path },
        capabilities: {
          hierarchy: "native_directory",
          rename: "atomic",
          create_directory: !input.read_only,
          write: !input.read_only,
          delete: !input.read_only,
          trash: false,
          native_open: false,
          native_copy: false,
        },
      };
      state.volumes.push(created);
      state.connections.push({
        id: connId,
        name: input.name,
        provider: "remote",
        config: {
          provider: null,
          endpoint: null,
          region: "",
          force_path_style: false,
          protocol: input.protocol,
          host: input.host,
          port: input.port,
          share: input.share,
          known_hosts: input.known_hosts,
        },
      });
      state.nodes.set(id, []);
      const { capabilities: _unused, ...rest } = created;
      void _unused;
      return structuredClone(rest) as T;
    }

    case "inspect_sftp_host_key": {
      const inspection: SftpHostKeyInspection = {
        status: "trusted",
        known_hosts: String(args.knownHosts ?? "~/.ssh/known_hosts"),
        fingerprint: "SHA256:FiloMockEd25519HostKeyFingerprint9xK2mP",
        algorithm: "ssh-ed25519",
      };
      return inspection as T;
    }

    case "load_default_sftp_private_key":
    case "pick_sftp_private_key": {
      const key: SftpPrivateKey = {
        path: "~/.ssh/id_ed25519",
        private_key: "-----BEGIN OPENSSH PRIVATE KEY-----\nMOCK-KEY\n-----END OPENSSH PRIVATE KEY-----",
      };
      return key as T;
    }

    // --- Directory Listing & File Operations ---
    case "list_entries": {
      const parent = args.parent as Locator;
      const entries = directChildren(parent.volume_id, parent.logical_path).map(
        (n) => structuredClone(n.entry),
      );
      return sortEntries(entries, "name", "asc") as T;
    }

    case "list_entries_page": {
      const parent = args.parent as Locator;
      const options = (args.options ?? {}) as ExtendedListOptions;
      const cursor = (args.cursor as string | null) ?? null;
      const limit = Math.max(1, Number(args.limit ?? 200));

      let entries = directChildren(parent.volume_id, parent.logical_path).map(
        (n) => structuredClone(n.entry),
      );

      if (!options.show_hidden) {
        entries = entries.filter((entry) => !entry.name.startsWith("."));
      }
      if (options.folders_only) {
        entries = entries.filter(
          (entry) =>
            entry.kind === "directory" || entry.kind === "virtual_prefix",
        );
      }
      const query = (options.search ?? "").trim().toLowerCase();
      if (query) {
        entries = entries.filter((entry) =>
          entry.name.toLowerCase().includes(query),
        );
      }

      const defaultDir =
        options.sort === "size" || options.sort === "modified" ? "desc" : "asc";
      const direction = options.sort_dir ?? options.sortDir ?? defaultDir;
      entries = sortEntries(entries, options.sort ?? "name", direction);

      const offset = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
      const slice = entries.slice(offset, offset + limit);
      const nextOffset = offset + slice.length;
      const page: EntryPage = {
        entries: slice,
        total: entries.length,
        total_is_exact: true,
        next_cursor: nextOffset < entries.length ? String(nextOffset) : null,
      };
      return page as T;
    }

    case "directory_stamp": {
      const parent = args.parent as Locator;
      const key = `${parent.volume_id}:${parent.logical_path}`;
      return `stamp-${state.stamps.get(key) ?? 1}` as T;
    }

    case "create_directory": {
      const parent = args.parent as Locator;
      const name = String(args.name ?? "").trim();
      if (!name) throw new Error("文件夹名称不能为空");
      const list = getVolumeNodes(parent.volume_id);
      const logicalPath = joinPath(parent.logical_path, name);
      if (list.some((n) => n.entry.locator.logical_path === logicalPath)) {
        throw new Error(`「${name}」已存在`);
      }
      const volume = state.volumes.find((v) => v.id === parent.volume_id);
      const kind: Entry["kind"] =
        volume?.root.type === "s3" ? "virtual_prefix" : "directory";
      list.push(
        makeNode(parent.volume_id, logicalPath, kind, null, new Date().toISOString()),
      );
      bumpStamp(parent.volume_id, parent.logical_path);
      return undefined as T;
    }

    case "rename_entry": {
      const source = args.source as Locator;
      const name = String(args.name ?? "").trim();
      if (!name) throw new Error("新名称不能为空");
      const list = getVolumeNodes(source.volume_id);
      const oldPath = source.logical_path.replace(/^\/+|\/+$/g, "");
      const parent = parentPath(oldPath);
      const newPath = joinPath(parent, name);
      if (
        oldPath !== newPath &&
        list.some((n) => n.entry.locator.logical_path === newPath)
      ) {
        throw new Error(`目标名称「${name}」已存在`);
      }
      for (const node of list) {
        const current = node.entry.locator.logical_path;
        if (current === oldPath) {
          node.entry.locator = makeLocator(source.volume_id, newPath);
          node.entry.name = name;
          node.entry.modified_at = new Date().toISOString();
        } else if (current.startsWith(`${oldPath}/`)) {
          const updated = `${newPath}${current.slice(oldPath.length)}`;
          node.entry.locator = makeLocator(source.volume_id, updated);
          node.entry.name = baseName(updated);
        }
      }
      bumpStamp(source.volume_id, parent);
      return "completed" as T;
    }

    case "delete_entry": {
      const locator = args.locator as Locator;
      const mode = (args.mode as DeleteMode) ?? "default";
      const list = getVolumeNodes(locator.volume_id);
      const target = locator.logical_path.replace(/^\/+|\/+$/g, "");
      state.nodes.set(
        locator.volume_id,
        list.filter(
          (n) =>
            n.entry.locator.logical_path !== target &&
            !n.entry.locator.logical_path.startsWith(`${target}/`),
        ),
      );
      bumpStamp(locator.volume_id, parentPath(target));
      const volume = state.volumes.find((v) => v.id === locator.volume_id);
      const outcome: DeleteOutcome =
        mode === "permanent" || !volume?.capabilities.trash
          ? "permanently_deleted"
          : "trashed";
      return outcome as T;
    }

    case "open_entry":
      return undefined as T;

    case "preview_entry": {
      const locator = args.locator as Locator;
      const thumbnail = Boolean(args.thumbnail);
      const list = getVolumeNodes(locator.volume_id);
      const node = list.find(
        (n) => n.entry.locator.logical_path === locator.logical_path,
      );
      if (!node) throw new Error(`找不到文件：${locator.logical_path}`);
      return buildPreviewForNode(node, thumbnail) as T;
    }

    case "start_content_search": {
      const parent = args.parent as Locator;
      const query = String(args.query ?? "").trim();
      const showHidden = Boolean(args.showHidden);
      const searchId = nextId("search");
      const list = getVolumeNodes(parent.volume_id);
      const prefix = parent.logical_path.replace(/^\/+|\/+$/g, "");
      const needle = query.toLowerCase();
      const hits: SearchState["hits"] = [];
      let scanned = 0;
      let skipped = 0;

      for (const node of list) {
        if (node.entry.kind !== "file") continue;
        const path = node.entry.locator.logical_path;
        if (prefix && path !== prefix && !path.startsWith(`${prefix}/`)) continue;
        if (
          !showHidden &&
          path.split("/").some((segment) => segment.startsWith("."))
        ) {
          skipped += 1;
          continue;
        }
        if (!node.textContent) {
          skipped += 1;
          continue;
        }
        scanned += 1;
        const lines = node.textContent.split(/\r?\n/);
        lines.forEach((lineText, idx) => {
          if (needle && lineText.toLowerCase().includes(needle)) {
            hits.push({
              entry: structuredClone(node.entry),
              line: idx + 1,
              snippet: lineText.trim().slice(0, 140),
            });
          }
        });
      }

      state.searches.set(searchId, {
        id: searchId,
        hits,
        scanned,
        skipped,
        errors: [],
        done: true,
        cancelled: false,
        limited: false,
      });
      return searchId as T;
    }

    case "content_search_status": {
      const id = String(args.id ?? "");
      const cancel = Boolean(args.cancel);
      const search = state.searches.get(id);
      if (!search) {
        return {
          id,
          hits: [],
          scanned: 0,
          skipped: 0,
          errors: [],
          done: true,
          cancelled: true,
          limited: false,
        } as T;
      }
      if (cancel) {
        search.cancelled = true;
        search.done = true;
      }
      return structuredClone(search) as T;
    }

    case "manage_s3": {
      const locator = args.locator as Locator;
      const action = args.action as S3Action;
      return handleManageS3(locator, action) as T;
    }

    // --- Transfers ---
    case "list_transfers":
      return structuredClone(state.transfers) as T;

    case "cancel_transfer": {
      const jobId = String(args.jobId ?? "");
      const job = state.transfers.find((j) => j.id === jobId);
      if (job) {
        job.state = "cancelled";
        job.updated_at = new Date().toISOString();
      }
      return undefined as T;
    }

    case "clear_completed_transfers": {
      state.transfers = state.transfers.filter(
        (j) => j.state === "queued" || j.state === "running" || j.state === "verifying",
      );
      return undefined as T;
    }

    case "retry_transfer": {
      const jobId = String(args.jobId ?? "");
      const channel = args.onProgress as ProgressChannel<TransferJob> | undefined;
      const existing = state.transfers.find((j) => j.id === jobId);
      if (!existing) throw new Error(`传输任务不存在：${jobId}`);
      return (await runSimulatedTransfer(existing, channel)) as T;
    }

    case "start_transfer": {
      const kind = (args.kind as TransferKind) ?? "copy";
      const source = args.source as Locator;
      const destination = args.destination as Locator;
      const channel = args.onProgress as ProgressChannel<TransferJob> | undefined;
      const srcNode = getVolumeNodes(source.volume_id).find(
        (n) => n.entry.locator.logical_path === source.logical_path,
      );
      const now = new Date().toISOString();
      const job: TransferJob = {
        id: nextId("job"),
        kind,
        source,
        destination,
        state: "queued",
        bytes_total: srcNode?.entry.size ?? 2_097_152,
        bytes_transferred: 0,
        error_code: null,
        error_message: null,
        created_at: now,
        updated_at: now,
      };
      state.transfers.unshift(job);
      return (await runSimulatedTransfer(job, channel)) as T;
    }

    case "preflight_transfer_conflicts": {
      const destination = args.destination as Locator;
      const sources = (args.sources as Locator[]) ?? [];
      const destNodes = getVolumeNodes(destination.volume_id);
      const conflicts = sources
        .filter((src) => {
          const target = joinPath(destination.logical_path, baseName(src.logical_path));
          return destNodes.some((n) => n.entry.locator.logical_path === target);
        })
        .map((src) => baseName(src.logical_path));
      return conflicts as T;
    }

    case "preflight_upload": {
      const paths = (args.paths as string[] | null) ?? [
        "/Users/leo/Desktop/sample-upload.png",
      ];
      return { paths, conflicts: [] } as T;
    }

    case "transfer_local_file":
    case "upload_dropped_files":
    case "download_files": {
      const channel = args.onProgress as ProgressChannel<TransferJob> | undefined;
      const now = new Date().toISOString();
      const remote = (args.remote as Locator | undefined) ??
        ((args.sources as Locator[] | undefined)?.[0]) ??
        makeLocator("vol-local-mac", "sample-transfer.bin");
      const job: TransferJob = {
        id: nextId("job"),
        kind: "copy",
        source: remote,
        destination: makeLocator("vol-local-mac", joinPath("downloads", baseName(remote.logical_path) || "file.bin")),
        state: "queued",
        bytes_total: 4_194_304,
        bytes_transferred: 0,
        error_code: null,
        error_message: null,
        created_at: now,
        updated_at: now,
      };
      state.transfers.unshift(job);
      const completed = await runSimulatedTransfer(job, channel);
      return { jobs: [completed], failures: [] } as T;
    }

    case "open_transfer_file":
      return "/Users/leo/Projects" as T;

    case "get_transfer_settings":
      return structuredClone(state.transferSettings) as T;

    case "save_transfer_settings": {
      const settings = args.settings as TransferSettings;
      state.transferSettings = { ...settings };
      return structuredClone(state.transferSettings) as T;
    }

    // --- Preview Cache, Credentials, Diagnostics ---
    case "get_preview_cache":
      return structuredClone(state.previewCache) as T;

    case "save_preview_cache_settings": {
      const settings = args.settings as PreviewCacheSettings;
      state.previewCache.settings = { ...settings };
      return structuredClone(state.previewCache) as T;
    }

    case "clear_preview_cache": {
      state.previewCache.used_bytes = 0;
      state.previewCache.item_count = 0;
      return structuredClone(state.previewCache) as T;
    }

    case "open_preview_cache_directory":
      return undefined as T;

    case "get_credential_settings":
      return structuredClone(state.credentialStatus) as T;

    case "save_credential_settings": {
      const mode = (args.mode as CredentialMode) ?? "plain";
      state.credentialStatus = {
        ...state.credentialStatus,
        mode,
        locked: false,
      };
      return structuredClone(state.credentialStatus) as T;
    }

    case "unlock_credentials": {
      state.credentialStatus.locked = false;
      return structuredClone(state.credentialStatus) as T;
    }

    case "reset_credentials": {
      state.credentialStatus = {
        mode: "plain",
        locked: false,
        legacy_import_available: false,
      };
      return structuredClone(state.credentialStatus) as T;
    }

    case "import_legacy_credentials":
      return 0 as T;

    case "provide_connection_credentials":
      return undefined as T;

    case "recent_backend_errors":
      return [] as T;

    // --- Removable Volumes & Card Copy ---
    case "list_removable_volumes":
      return structuredClone(state.removableVolumes) as T;

    case "copy_local_directory": {
      await new Promise((resolve) => setTimeout(resolve, 180));
      const conflictPolicy = String(args.conflictPolicy ?? "skip_identical");
      const totalFiles = 42;
      const totalBytes = 1_845_493_760;
      const skipped = conflictPolicy === "skip_identical" ? 4 : 0;
      const renamed = conflictPolicy === "rename" ? 2 : 0;
      const overwritten = conflictPolicy === "overwrite" ? 2 : 0;
      const result: CopyDirectoryResult = {
        files: totalFiles - skipped,
        bytes: totalBytes,
        skipped,
        renamed,
        overwritten,
        total_files: totalFiles,
        total_bytes: totalBytes,
        cancelled: false,
      };
      return result as T;
    }

    case "cancel_card_copy":
      return undefined as T;

    // --- Photography & Review ---
    case "photo_pick_directory": {
      const dir: PhotoDirectory = {
        locator: makeLocator("vol-local-mac", "shoots-2026/kyoto-winter"),
        path: "/Users/leo/Projects/shoots-2026/kyoto-winter",
      };
      return dir as T;
    }

    case "photo_has_active_imports":
      return false as T;

    case "photo_paths":
      return {
        source_root: "/Volumes/NIKON_Z8_CF/DCIM",
        targets: {
          jpg: "/Users/leo/Projects/shoots-2026/kyoto-winter",
          raw: "/volume1/media/Photography/2026-12-Kyoto",
        },
      } as T;

    case "photo_catalog": {
      const catalog: PhotoCatalog = {
        photos: structuredClone(state.photos),
        sessions: structuredClone(state.photoSessions),
        archives: [
          {
            id: "arch-kyoto-2026",
            jpg: makeLocator("vol-local-mac", "shoots-2026/kyoto-winter"),
            raw: makeLocator("vol-sftp-nas", "Photography/2026-12-Kyoto"),
          },
        ],
        preset: null,
      };
      return catalog as T;
    }

    case "photo_plan": {
      const input = args.input as PhotoPlan;
      const session: PhotoSession = {
        ...structuredClone(state.reviewSessions[0]),
        id: nextId("import"),
        name: input.name,
        card_name: input.card_name,
        source: input.source,
        layout: input.layout,
        keep_hierarchy: input.keep_hierarchy,
        created_at: new Date().toISOString(),
      };
      state.photoSessions.unshift(session);
      return structuredClone(session) as T;
    }

    case "photo_import": {
      const sessionId = String(args.sessionId ?? "");
      const channel = args.onProgress as ProgressChannel<PhotoProgress> | undefined;
      const session =
        state.photoSessions.find((s) => s.id === sessionId) ??
        state.photoSessions[0];
      channel?.onmessage?.({
        session_id: session.id,
        completed: session.photo_ids.length,
        total: session.photo_ids.length,
        path: "DCIM/100NCZ_8/DSC_8012.NEF",
      });
      return structuredClone(session) as T;
    }

    case "photo_cancel_import":
    case "photo_rebind_source":
    case "photo_resolve_date":
    case "photo_sync":
    case "review_cancel_scan":
    case "review_sync":
    case "review_open_raw_directory":
    case "review_launch_lrc":
      return undefined as T;

    case "photo_exclude": {
      const photoId = String(args.photoId ?? "");
      const photo = state.photos.find((p) => p.id === photoId);
      if (photo) photo.excluded = Boolean(args.excluded);
      return undefined as T;
    }

    case "photo_restore":
    case "review_restore":
      return state.photos.length as T;

    case "review_catalog": {
      const catalog: PhotoCatalog = {
        photos: structuredClone(state.photos),
        sessions: structuredClone(state.reviewSessions),
        archives: [
          {
            id: "arch-kyoto-2026",
            jpg: makeLocator("vol-local-mac", "shoots-2026/kyoto-winter"),
            raw: makeLocator("vol-sftp-nas", "Photography/2026-12-Kyoto"),
          },
        ],
        preset: null,
      };
      return catalog as T;
    }

    case "review_scan": {
      const input = args.input as PhotoReviewInput;
      const channel = args.onProgress as
        | ProgressChannel<PhotoReviewProgress>
        | undefined;
      channel?.onmessage?.({
        stage: "listing",
        found: state.photos.length,
        completed: state.photos.length,
        total: state.photos.length,
        path: input.jpg.logical_path,
      });
      channel?.onmessage?.({
        stage: "saving",
        found: state.photos.length,
        completed: state.photos.length,
        total: state.photos.length,
        path: input.jpg.logical_path,
      });
      return structuredClone(state.reviewSessions[0]) as T;
    }

    case "review_load_capture_times": {
      const channel = args.onProgress as
        | ProgressChannel<PhotoReviewProgress>
        | undefined;
      channel?.onmessage?.({
        stage: "saving",
        found: state.photos.length,
        completed: state.photos.length,
        total: state.photos.length,
        path: "",
      });
      return state.photos.map((p) => ({
        id: p.id,
        capture_time: p.capture_time ?? null,
      })) as T;
    }

    case "review_open_directory":
    case "review_open":
      return structuredClone(state.reviewSessions[0]) as T;

    case "review_mark": {
      const sessionId = String(args.sessionId ?? "");
      const photoId = String(args.photoId ?? "");
      const rating = Math.max(0, Math.min(5, Number(args.rating ?? 0)));
      const flag = (args.flag as PhotoFlag) ?? "none";
      const photo = state.photos.find((p) => p.id === photoId);
      if (!photo) throw new Error(`找不到照片：${photoId}`);

      const undoStack = state.reviewUndo.get(sessionId) ?? [];
      undoStack.push({
        photoId: photo.id,
        rating: photo.rating,
        flag: photo.flag,
      });
      state.reviewUndo.set(sessionId, undoStack.slice(-50));

      photo.rating = rating;
      photo.flag = flag;
      photo.revision += 1;

      const session = state.reviewSessions.find((s) => s.id === sessionId);
      if (session) {
        session.revision += 1;
        session.undo = [...undoStack];
      }
      return structuredClone(photo) as T;
    }

    case "review_undo": {
      const sessionId = String(args.sessionId ?? "");
      const undoStack = state.reviewUndo.get(sessionId) ?? [];
      const last = undoStack.pop();
      if (!last) return null as T;
      const photo = state.photos.find((p) => p.id === last.photoId);
      if (!photo) return null as T;
      photo.rating = last.rating;
      photo.flag = last.flag;
      photo.revision += 1;
      const session = state.reviewSessions.find((s) => s.id === sessionId);
      if (session) {
        session.revision += 1;
        session.undo = [...undoStack];
      }
      return structuredClone(photo) as T;
    }

    case "review_save_position": {
      const sessionId = String(args.sessionId ?? "");
      const position = args.position as PhotoPosition;
      const session = state.reviewSessions.find((s) => s.id === sessionId);
      if (session) {
        session.position = { ...position };
      }
      return undefined as T;
    }

    case "review_focus": {
      const photoId = String(args.photoId ?? "");
      return structuredClone(state.photoFocus.get(photoId) ?? null) as T;
    }

    case "review_preview": {
      const photoId = String(args.photoId ?? "");
      const thumbnail = Boolean(args.thumbnail);
      const idx = state.photos.findIndex((p) => p.id === photoId);
      const scene = PHOTO_SCENES[idx >= 0 ? idx % PHOTO_SCENES.length : 0];
      const preview: PhotoPreview = {
        mime: "image/svg+xml",
        content: getSceneBase64(scene, thumbnail),
        width: thumbnail
          ? Math.round((scene.width / Math.max(scene.width, scene.height)) * 320)
          : scene.width,
        height: thumbnail
          ? Math.round((scene.height / Math.max(scene.width, scene.height)) * 320)
          : scene.height,
        embedded: !thumbnail,
      };
      return preview as T;
    }

    case "review_export": {
      const sessionId = String(args.sessionId ?? "");
      const destination = args.destination as Locator;
      const filter = args.filter as PhotoExportFilter;
      const channel = args.onProgress as ProgressChannel<PhotoProgress> | undefined;
      const matching = state.photos.filter((p) => matchesExportFilter(p, filter));
      channel?.onmessage?.({
        session_id: sessionId,
        completed: matching.length,
        total: matching.length,
        path: destination.logical_path,
      });
      const result: PhotoExport = {
        filter,
        directory: destination.logical_path || "/Users/leo/Exports/Kyoto-Selects",
        exported_at: new Date().toISOString(),
        total: matching.length,
        copied: matching.length,
        skipped: 0,
        failures: [],
      };
      const session = state.reviewSessions.find((s) => s.id === sessionId);
      if (session) session.last_export = result;
      return result as T;
    }

    case "review_prepare_lrc": {
      const handoff: PhotoHandoff = {
        directories: ["/volume1/media/Photography/2026-12-Kyoto"],
        failures: [],
        jpg_only: 0,
      };
      return handoff as T;
    }

    default:
      throw new Error(`未实现的 Mock IPC 命令：${command}`);
  }
}
