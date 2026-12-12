import {
  ArrowLeft,
  Bug,
  Images,
  Monitor,
  Moon,
  Palette,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { selectTheme, useUiStore, type ThemePreference } from "@/stores/uiStore";
import { applyTheme } from "@/theme";
import { Button, SegmentedControl, Select, Switch } from "@/ui";
import { reviewAnimationDurations, useAppSettings } from "./appSettings";
import { AppUpdateCard } from "./AppUpdateCard";
import { CredentialSettingsCard } from "./CredentialSettingsCard";
import { PreviewCacheSettingsCard } from "./PreviewCacheSettingsCard";
import { useBrowser } from "./store";
import { TransferSettingsCard } from "./TransferSettingsCard";
import type { AppUpdater } from "./useAppUpdater";

export function SettingsPage({ updater }: { updater: AppUpdater }) {
  const showHidden = useBrowser((s) => s.showHidden);
  const showDetails = useBrowser((s) => s.showDetails);
  const toggleHidden = useBrowser((s) => s.toggleHidden);
  const toggleDetails = useBrowser((s) => s.toggleDetails);
  const reviewSettingsFrom = useBrowser((s) => s.reviewSettingsFrom);
  const returnToReview = useBrowser((s) => s.returnToReview);

  const theme = useUiStore(selectTheme);
  const setTheme = useUiStore((s) => s.setTheme);

  const {
    debugMode,
    setDebugMode,
    reviewAnimationDuration,
    setReviewAnimationDuration,
  } = useAppSettings();

  const handleThemeChange = (next: ThemePreference) => {
    setTheme(next);
    applyTheme(next);
  };

  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h1 className="text-[18px] font-semibold tracking-tight text-primary">
              设置
            </h1>
            <p className="text-[12px] text-secondary">
              自定义外观主题、浏览偏好、传输速度、本地缓存与凭据保护。
            </p>
          </div>
          {reviewSettingsFrom ? (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<ArrowLeft size={14} strokeWidth={1.75} />}
              onClick={returnToReview}
            >
              返回审图
            </Button>
          ) : null}
        </header>

        {/* Appearance / Theme */}
        <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
          <div className="flex items-center gap-2 border-b border-subtle px-5 py-3">
            <Palette size={15} strokeWidth={1.75} className="text-secondary" />
            <h2 className="text-[13px] font-semibold text-primary">外观</h2>
          </div>
          <div className="divide-y divide-subtle">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-primary">
                  界面主题
                </div>
                <p className="mt-0.5 text-[12px] text-secondary">
                  选择浅色、深色或自动跟随系统外观，切换立即生效。
                </p>
              </div>
              <SegmentedControl<ThemePreference>
                aria-label="界面主题"
                value={theme}
                onChange={handleThemeChange}
                options={[
                  {
                    value: "system",
                    label: "跟随系统",
                    icon: <Monitor size={13} strokeWidth={1.75} />,
                  },
                  {
                    value: "light",
                    label: "浅色",
                    icon: <Sun size={13} strokeWidth={1.75} />,
                  },
                  {
                    value: "dark",
                    label: "深色",
                    icon: <Moon size={13} strokeWidth={1.75} />,
                  },
                ]}
              />
            </div>
          </div>
        </section>

        {/* Browsing Preferences */}
        <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
          <div className="flex items-center gap-2 border-b border-subtle px-5 py-3">
            <SlidersHorizontal
              size={15}
              strokeWidth={1.75}
              className="text-secondary"
            />
            <h2 className="text-[13px] font-semibold text-primary">浏览偏好</h2>
          </div>
          <div className="divide-y divide-subtle">
            <div className="flex items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-primary">
                  显示隐藏文件
                </div>
                <p className="mt-0.5 text-[12px] text-secondary">
                  在文件列表中显示名称以「.」开头的文件和目录。
                </p>
              </div>
              <Switch
                aria-label="显示隐藏文件"
                checked={showHidden}
                onCheckedChange={() => toggleHidden()}
              />
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-primary">
                  显示详情面板
                </div>
                <p className="mt-0.5 text-[12px] text-secondary">
                  在文件列表右侧展示所选项目的元信息与快捷操作。
                </p>
              </div>
              <Switch
                aria-label="显示详情面板"
                checked={showDetails}
                onCheckedChange={() => toggleDetails()}
              />
            </div>
          </div>
        </section>

        {/* Photo Review */}
        <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
          <div className="flex items-center gap-2 border-b border-subtle px-5 py-3">
            <Images size={15} strokeWidth={1.75} className="text-secondary" />
            <h2 className="text-[13px] font-semibold text-primary">审图</h2>
          </div>
          <div className="divide-y divide-subtle">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="review-animation-duration"
                  className="text-[13px] font-medium text-primary"
                >
                  审图动画时长
                </label>
                <p className="mt-0.5 text-[12px] text-secondary">
                  所有模式的旗标、星级和撤销反馈共用，默认 500 毫秒。
                </p>
              </div>
              <Select
                id="review-animation-duration"
                aria-label="审图动画时长"
                size="sm"
                containerClassName="w-36"
                value={String(reviewAnimationDuration)}
                onChange={(event) =>
                  setReviewAnimationDuration(Number(event.target.value))
                }
                options={reviewAnimationDurations.map((duration) => ({
                  value: String(duration),
                  label: `${duration} 毫秒`,
                }))}
              />
            </div>
          </div>
        </section>

        <TransferSettingsCard />
        <PreviewCacheSettingsCard />
        <CredentialSettingsCard />

        {/* Debug */}
        <section className="overflow-hidden rounded-[var(--radius-md)] border border-default bg-surface">
          <div className="flex items-center gap-2 border-b border-subtle px-5 py-3">
            <Bug size={15} strokeWidth={1.75} className="text-secondary" />
            <h2 className="text-[13px] font-semibold text-primary">调试</h2>
          </div>
          <div className="divide-y divide-subtle">
            <div className="flex items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-primary">
                  Debug 模式
                </div>
                <p className="mt-0.5 text-[12px] text-secondary">
                  在审图胶片带上显示主预览的缓存命中状态。
                </p>
              </div>
              <Switch
                aria-label="Debug 模式"
                checked={debugMode}
                onCheckedChange={setDebugMode}
              />
            </div>
          </div>
        </section>

        <AppUpdateCard updater={updater} />
      </div>
    </div>
  );
}
