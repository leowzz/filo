import type { Submenu } from "@tauri-apps/api/menu";
import { create } from "zustand";
import { isTauri } from "@/lib/ipc";

export const windowsDesktop =
  isTauri() && navigator.platform.toLowerCase().includes("win");

export const useWindowMenu = create<{
  items: { label: string; menu: Submenu }[];
}>(() => ({ items: [] }));
